import assert from "node:assert/strict";
import test from "node:test";
import { createJiti } from "jiti";

const jiti = createJiti(import.meta.url, { jsx: { runtime: "automatic" }, tsconfigPaths: true });
const React = await jiti.import("react");
const { renderToStaticMarkup } = await jiti.import("react-dom/server");
const { ModelRoleEditor } = await jiti.import("./ModelRoleEditor.tsx");
const { NO_PENDING, buildRoleRows, choosePreset, chooseActiveRole } = await jiti.import("@/lib/model-role-edits");
const { I18nProvider } = await jiti.import("@/hooks/useI18n");

const view = (role, model, selector) => ({
  role, tag: role.toUpperCase(), name: role, color: "warning", builtin: true, hidden: false, section: "chat", source: "global", provenance: "global",
  selector, resolved: { provider: "acme", modelId: model },
});
const views = [view("default", "primary", "acme/primary"), view("smol", "small", "acme/small")];
const modelOptions = [
  { provider: "acme", modelId: "primary", name: "Primary" },
  { provider: "acme", modelId: "small", name: "Small" },
];
const deep = { name: "deep", source: "global", active: false, modelRoles: { default: "acme/small:high", smol: "acme/small" }, resolved: { default: "acme/small", smol: "acme/small" } };

function render({ pending = NO_PENDING, snapshot = null, presets = [deep] } = {}) {
  const rows = buildRoleRows(views);
  const ctx = { views, rows, snapshot, presets, activeRole: "default" };
  return renderToStaticMarkup(React.createElement(I18nProvider, null, React.createElement(ModelRoleEditor, {
    ctx, pending, onPending() {}, modelOptions, modelThinkingLevels: {}, applying: false, onApply() {}, onReset() {},
  })));
}

test("the table lists each role once with its tag, and marks the role the chat runs on", () => {
  const html = render();
  assert.equal([...html.matchAll(/aria-pressed="(true|false)"[^>]*aria-label="Run this chat on/g)].length, 2);
  assert.match(html, /aria-pressed="true"[^>]*title="Run this chat on default"/);
  assert.match(html, /aria-pressed="false"[^>]*title="Run this chat on smol"/);
  assert.match(html, />DEFAULT</);
  assert.match(html, />SMOL</);
  assert.match(html, /aria-label="default: Primary, Automatically select reasoning effort"/);
});

test("an unset role shows its fallback's model and names the role it falls back to", () => {
  const tiny = { ...view("tiny", "small"), resolved: undefined, fallback: { role: "smol", model: { provider: "acme", modelId: "small" }, priorityChain: [] } };
  const withTiny = [...views, tiny];
  const ctx = { views: withTiny, rows: buildRoleRows(withTiny), snapshot: null, presets: [], activeRole: "default" };
  const html = renderToStaticMarkup(React.createElement(I18nProvider, null, React.createElement(ModelRoleEditor, {
    ctx, pending: NO_PENDING, onPending() {}, modelOptions, modelThinkingLevels: {}, applying: false, onApply() {}, onReset() {},
  })));
  assert.match(html, />TINY</);
  assert.match(html, /aria-label="tiny: Not set — defaults to smol: Small, Automatically select reasoning effort"/);
});

test("a role nothing is pending for shows a dot, and a pending change shows its arrow and Apply enables", () => {
  const idle = render();
  assert.match(idle, />·</);
  assert.match(idle, /<button type="button" class="role-widget-button" data-primary="" disabled=""/);

  const pending = render({ pending: choosePreset(NO_PENDING, "deep") });
  assert.match(pending, /aria-label="Choose the model for default: Small"/);
  assert.match(pending, /<button type="button" class="role-widget-button" data-primary=""( title="[^"]*")?>Apply/);
  assert.doesNotMatch(pending, /data-primary="" disabled/);
});

test("the presets column marks the preset the chat's roles came from, or calls a hand-edited set custom", () => {
  const named = render({ snapshot: { presetName: "deep", modelRoles: deep.modelRoles } });
  assert.match(named, />✓ deep</);
  assert.doesNotMatch(named, />✓ custom</);

  const custom = render({ snapshot: { modelRoles: { default: "acme/primary" } } });
  assert.match(custom, /✓ custom/);
  assert.match(custom, />deep</);
});

test("making another role active alone is a pending change", () => {
  const ctx = { views, rows: buildRoleRows(views), snapshot: null, presets: [], activeRole: "default" };
  const html = render({ pending: chooseActiveRole(ctx, NO_PENDING, "smol"), presets: [] });
  assert.match(html, /aria-pressed="true"[^>]*title="Run this chat on smol"/);
  assert.doesNotMatch(html, /data-primary="" disabled/);
});
