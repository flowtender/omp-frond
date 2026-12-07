import assert from "node:assert/strict";
import test from "node:test";
import { createJiti } from "jiti";

const {
  NO_PENDING, buildApplication, buildRoleRows, changedCell, chooseActiveRole, choosePreset, clampLevel, editRole,
  levelOfSelector, nextChatChoiceOf, nextLevel, roleApplicationCommand,
} = await createJiti(import.meta.url).import("./model-role-edits.ts");

const view = (role, model, { level, selector, hidden = false, section = "chat" } = {}) => ({
  role, tag: role.toUpperCase(), name: role, color: "success", builtin: true, hidden, section, source: "global", provenance: "global",
  ...(selector ? { selector } : {}),
  ...(model ? { resolved: { provider: "acme", modelId: model, ...(level ? { thinkingLevel: level } : {}) } } : {}),
});

const views = [
  view("default", "primary", { selector: "acme/primary:high", level: "high" }),
  view("smol", "small", { selector: "acme/small" }),
  view("slow", "deep", { selector: "acme/deep:low", level: "low" }),
  view("commit", "small", { selector: "acme/small", hidden: true }),
  view("image", "painter", { selector: "acme/painter", section: "kind" }),
  view("plan", undefined),
];

const preset = (name, modelRoles, defaultThinkingLevel) => ({
  name, source: "global", active: false, modelRoles,
  resolved: Object.fromEntries(Object.entries(modelRoles).map(([role, selector]) => [role, selector.replace(/:(off|minimal|low|medium|high|xhigh|max)$/, "")])),
  ...(defaultThinkingLevel ? { defaultThinkingLevel } : {}),
});
const fast = preset("fast", { default: "acme/small:minimal", smol: "acme/small" }, "low");
const deep = preset("deep", { default: "acme/deep:high", smol: "acme/small", slow: "acme/deep:low" });

function context({ snapshot = null, presets = [fast, deep], activeRole = "default", live } = {}) {
  const rows = buildRoleRows(views, { role: activeRole, cell: live ?? null });
  return { views, rows, snapshot, presets, activeRole };
}

test("a selector's level is its :level suffix, never a model id's own colon", () => {
  assert.equal(levelOfSelector("acme/primary:high"), "high");
  assert.equal(levelOfSelector("acme/primary"), "auto");
  assert.equal(levelOfSelector("openrouter/vendor/model:free"), "auto");
  assert.equal(levelOfSelector("openrouter/vendor/model:free:low"), "low");
  assert.equal(levelOfSelector(undefined), "auto");
});

test("rows are the visible chat roles that resolve to a model, with the live model on the active role", () => {
  assert.deepEqual(buildRoleRows(views).map((row) => row.role), ["default", "smol", "slow"]);
  const rows = buildRoleRows(views, { role: "smol", cell: { provider: "acme", modelId: "other", level: "off" } });
  assert.deepEqual(rows.find((row) => row.role === "smol").current, { provider: "acme", modelId: "other", level: "off" });
  assert.deepEqual(rows.find((row) => row.role === "default").current, { provider: "acme", modelId: "primary", level: "high" });
});

test("an unset role shows its fallback's model, and a preset that leaves it out leaves it inherited", () => {
  const tiny = { ...view("tiny", undefined), fallback: { role: "smol", model: { provider: "acme", modelId: "small" }, priorityChain: [] } };
  const withTiny = [...views, tiny];
  const rows = buildRoleRows(withTiny);
  const tinyRow = rows.find((row) => row.role === "tiny");
  assert.deepEqual(tinyRow.current, { provider: "acme", modelId: "small", level: "auto" });
  assert.deepEqual(tinyRow.inherited, { role: "smol" });
  assert.equal(rows.find((row) => row.role === "smol").inherited, undefined);
  const ctx = { views: withTiny, rows, snapshot: null, presets: [fast], activeRole: "default" };
  const sparse = choosePreset(NO_PENDING, "fast");
  assert.equal(changedCell(ctx, sparse, tinyRow), undefined);
  assert.deepEqual(editRole(ctx, sparse, "tiny", tinyRow.current).edits, {}, "picking the fallback's own cell pins nothing");
  const pinned = buildApplication(ctx, editRole(ctx, NO_PENDING, "tiny", { provider: "acme", modelId: "primary", level: "low" }));
  assert.equal(pinned.chatRoles.modelRoles.tiny, "acme/primary:low");
});

test("choosing a preset fills the selected column, and only the cells that differ count as changes", () => {
  const ctx = context();
  const pending = choosePreset(NO_PENDING, "deep");
  const [defaultRow, smolRow, slowRow] = ctx.rows;
  assert.deepEqual(changedCell(ctx, pending, defaultRow), { provider: "acme", modelId: "deep", level: "high" });
  assert.equal(changedCell(ctx, pending, smolRow), undefined, "smol already runs what the preset gives it");
  assert.equal(changedCell(ctx, pending, slowRow), undefined);
  assert.equal(changedCell(ctx, choosePreset(pending, "deep"), defaultRow), undefined, "choosing it again drops it");
  const sparse = choosePreset(NO_PENDING, "fast");
  assert.equal(changedCell(ctx, sparse, slowRow), null, "a preset that leaves a role out clears it");
});

test("an edit equal to what the role would be without it leaves no edit", () => {
  const ctx = context();
  const raised = editRole(ctx, NO_PENDING, "smol", { provider: "acme", modelId: "small", level: "medium" });
  assert.deepEqual(Object.keys(raised.edits), ["smol"]);
  const restored = editRole(ctx, raised, "smol", { provider: "acme", modelId: "small", level: "auto" });
  assert.deepEqual(restored.edits, {});
  const overPreset = editRole(ctx, choosePreset(NO_PENDING, "deep"), "default", { provider: "acme", modelId: "deep", level: "high" });
  assert.deepEqual(overPreset.edits, {}, "matches the preset's own cell");
});

test("nothing pending, or only what the chat already has, applies nothing", () => {
  const ctx = context();
  assert.equal(buildApplication(ctx, NO_PENDING), null);
  assert.equal(buildApplication(ctx, chooseActiveRole(ctx, NO_PENDING, "default")), null);
  const snapshot = { presetName: "deep", modelRoles: deep.modelRoles };
  const live = { provider: "acme", modelId: "deep", level: "high" };
  assert.equal(buildApplication(context({ snapshot, live }), choosePreset(NO_PENDING, "deep")), null, "the preset the chat already runs on");
});

test("a preset alone is pinned whole, under its own name and thinking level", () => {
  const application = buildApplication(context(), choosePreset(NO_PENDING, "fast"));
  assert.equal(application.source, "preset");
  assert.deepEqual(application.chatRoles, { presetName: "fast", modelRoles: fast.modelRoles, defaultThinkingLevel: "low" });
  assert.equal(application.activeRole, "default");
  assert.deepEqual(application.activeCell, { provider: "acme", modelId: "small", level: "minimal" });
});

test("hand edits make a custom snapshot over the chat's own roles, without a preset name", () => {
  const ctx = context({ snapshot: { presetName: "deep", modelRoles: { default: "acme/primary:high", smol: "acme/small", commit: "acme/small" }, defaultThinkingLevel: "medium" } });
  const pending = editRole(ctx, NO_PENDING, "smol", { provider: "acme", modelId: "deep", level: "off" });
  const application = buildApplication(ctx, pending);
  assert.equal(application.source, "custom");
  assert.deepEqual(application.chatRoles, {
    modelRoles: { default: "acme/primary:high", smol: "acme/deep:off", commit: "acme/small" },
    defaultThinkingLevel: "medium",
  }, "roles the table hides stay, and no presetName survives the edit");
});

test("without a snapshot a hand edit pins every configured role, hidden ones included", () => {
  const ctx = context();
  const application = buildApplication(ctx, editRole(ctx, NO_PENDING, "slow", { provider: "acme", modelId: "deep", level: "xhigh" }));
  assert.deepEqual(application.chatRoles.modelRoles, {
    default: "acme/primary:high", smol: "acme/small", slow: "acme/deep:xhigh", commit: "acme/small", image: "acme/painter",
  });
});

test("edits over a chosen preset start from the preset's roles", () => {
  const ctx = context();
  const pending = editRole(ctx, choosePreset(NO_PENDING, "deep"), "smol", { provider: "acme", modelId: "primary", level: "auto" });
  const application = buildApplication(ctx, pending);
  assert.equal(application.source, "custom");
  assert.deepEqual(application.chatRoles, { modelRoles: { default: "acme/deep:high", smol: "acme/primary", slow: "acme/deep:low" } });
});

test("switching the active role alone pins nothing", () => {
  const ctx = context();
  const application = buildApplication(ctx, chooseActiveRole(ctx, NO_PENDING, "slow"));
  assert.equal(application.chatRoles, undefined);
  assert.equal(application.source, null);
  assert.equal(application.activeRole, "slow");
  assert.deepEqual(application.activeCell, { provider: "acme", modelId: "deep", level: "low" });
  assert.deepEqual(roleApplicationCommand(application), { type: "set_chat_model_roles", activeRole: "slow", activeThinkingLevel: "low" });
});

test("a level change on the active role is a hand edit of its role", () => {
  const ctx = context({ live: { provider: "acme", modelId: "primary", level: "high" } });
  const application = buildApplication(ctx, editRole(ctx, NO_PENDING, "default", { provider: "acme", modelId: "primary", level: "auto" }));
  assert.equal(application.source, "custom", "an edit is a roles change");
  assert.equal(application.chatRoles.modelRoles.default, "acme/primary");
});

test("a pending change that leaves the active role without a model has no active cell", () => {
  const ctx = context({ activeRole: "slow" });
  const application = buildApplication(ctx, choosePreset(NO_PENDING, "fast"));
  assert.equal(application.activeCell, null);
});

test("the next chat keeps the roles an apply leaves alone, and drops the default role as the active one", () => {
  const previous = { presetName: "fast", activeRole: "smol" };
  const activeOnly = { source: null, activeRole: "default", activeCell: { provider: "acme", modelId: "x", level: "auto" } };
  assert.deepEqual(nextChatChoiceOf(activeOnly, previous), { presetName: "fast" });
  const custom = { chatRoles: { modelRoles: { default: "acme/x" } }, source: "custom", activeRole: "slow", activeCell: activeOnly.activeCell };
  assert.deepEqual(nextChatChoiceOf(custom, previous), { roles: { modelRoles: { default: "acme/x" } }, activeRole: "slow" });
  const named = { chatRoles: { presetName: "deep", modelRoles: deep.modelRoles }, source: "preset", activeRole: "default", activeCell: activeOnly.activeCell };
  assert.deepEqual(nextChatChoiceOf(named, { roles: { modelRoles: {} } }), { presetName: "deep" });
});

test("the level cycle visits auto and the levels a model offers, and a stale level restarts it", () => {
  assert.equal(nextLevel("auto", ["low", "high"]), "low");
  assert.equal(nextLevel("low", ["low", "high"]), "high");
  assert.equal(nextLevel("high", ["low", "high"]), "auto");
  assert.equal(nextLevel("max", ["low", "high"]), "auto");
  assert.equal(nextLevel("auto", null), "off");
  assert.equal(clampLevel("xhigh", ["low", "high"]), "auto");
  assert.equal(clampLevel("high", ["low", "high"]), "high");
});
