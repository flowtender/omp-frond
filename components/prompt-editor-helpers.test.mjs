import assert from "node:assert/strict";
import test from "node:test";
import { createJiti } from "jiti";

const jiti = createJiti(import.meta.url, { tsconfigPaths: true });
const {
  baseSourceText,
  BUNDLED_TAB_PATH,
  bundledState,
  bundledTab,
  draftsAfterEdit,
  draftsAfterSave,
  initialTabKey,
  matchingTemplatePattern,
  needsBlankPromptConfirmation,
  newFilePath,
  previewKindOf,
  suggestedTemplateFileName,
  tabForFile,
  tabKeyOf,
  tabTone,
  templateFileProblem,
  templateTabs,
  typedDirectoryProblem,
} = await jiti.import("./prompt-editor-helpers.ts");

const candidate = (path, state, extra = {}) => ({
  path,
  level: "project",
  kind: "text",
  providerId: "native",
  providerName: "OMP",
  exists: state !== "open",
  content: "",
  hash: null,
  state,
  ...extra,
});

const base = {
  id: "base",
  winnerPath: "/repo/.omp/SYSTEM.md",
  candidates: [
    candidate("/repo/.omp/SYSTEM.md", "winner"),
    candidate("/repo/.omp/SYSTEM_TEMPLATE.md", "superseded"),
    candidate("/home/me/.omp/agent/SYSTEM.md", "superseded", { level: "user" }),
  ],
  scopes: [
    { id: "cwd", dir: "/repo/packages/app/.omp", level: "project" },
    { id: "user", dir: "/home/me/.omp/agent", level: "user" },
  ],
};
const append = { ...base, id: "append", candidates: [candidate("/repo/.omp/APPEND_SYSTEM.md", "open")], winnerPath: null };

test("a block opens on the tab in effect, or on the first tab when none is", () => {
  assert.equal(initialTabKey(base.candidates), "/repo/.omp/SYSTEM.md");
  assert.equal(initialTabKey([candidate("/a/SYSTEM.md", "open"), candidate("/b/SYSTEM.md", "open")]), "/a/SYSTEM.md");
  assert.equal(initialTabKey([]), undefined);
});

test("omp's bundled prompt is in effect only when no file wins, and a model template may still replace it", () => {
  assert.equal(bundledState("/repo/.omp/SYSTEM.md", false), "superseded");
  assert.equal(bundledState("/repo/.omp/SYSTEM.md", true, { kind: "bundled" }), "superseded");
  assert.equal(bundledState(null, false), "winner");
  assert.equal(bundledState(null, true), "open");
  assert.equal(bundledState(null, true, { kind: "bundled" }), "winner");
  assert.equal(bundledState(null, true, { kind: "model-template", path: "/t.md", pattern: "claude" }), "superseded");
});

test("the bundled tab is read-only and opens a block that no file overrides", () => {
  const tab = bundledTab("omp's prompt", "winner");
  assert.equal(tab.editable, false);
  assert.equal(tab.path, BUNDLED_TAB_PATH);
  assert.equal(initialTabKey([...base.candidates.map((item) => ({ ...item, state: "open" })), tab]), BUNDLED_TAB_PATH);
});

test("the winner is highlighted, an overridden file is grey whether or not it exists, and an empty candidate is plain", () => {
  assert.equal(tabTone("winner"), "highlight");
  assert.equal(tabTone("superseded"), "grey");
  assert.equal(tabTone("open"), "white");
});

test("only SYSTEM_TEMPLATE.md is previewed as a template", () => {
  assert.equal(previewKindOf("/repo/.omp/SYSTEM_TEMPLATE.md"), "template");
  assert.equal(previewKindOf("C:\\repo\\.omp\\SYSTEM.md"), "text");
  assert.equal(previewKindOf("/repo/.omp/APPEND_SYSTEM.md"), "text");
});

test("only a whitespace-only SYSTEM.md needs the blank-prompt confirmation", () => {
  assert.equal(needsBlankPromptConfirmation("/x/.omp/SYSTEM.md", "  \n"), true);
  assert.equal(needsBlankPromptConfirmation("/x/.omp/SYSTEM.md", ""), false);
  assert.equal(needsBlankPromptConfirmation("/x/.omp/SYSTEM.md", "text"), false);
  assert.equal(needsBlankPromptConfirmation("/x/.omp/SYSTEM_TEMPLATE.md", "  "), false);
  assert.equal(needsBlankPromptConfirmation("/x/.omp/APPEND_SYSTEM.md", "  "), false);
});

test("a typed directory is accepted as the write route accepts it", () => {
  assert.equal(typedDirectoryProblem(base, "relative/.omp"), "relative");
  assert.equal(typedDirectoryProblem(base, "/repo/.agents"), null);
  assert.equal(typedDirectoryProblem(base, "/repo/.agents/"), null);
  assert.equal(typedDirectoryProblem(base, "/repo/.claude"), "unread");
  assert.equal(typedDirectoryProblem(base, "/home/me/.omp/agent"), null);
  assert.equal(typedDirectoryProblem(append, "/repo/.agents"), "unread");
  assert.equal(typedDirectoryProblem(append, "/repo/.omp"), "unread");
  assert.equal(typedDirectoryProblem(append, "/repo/packages/app/.omp"), null);
});

test("a new tab writes the block's own file, and the base block's chosen kind", () => {
  assert.equal(newFilePath(base, "/repo/.omp", "SYSTEM_TEMPLATE.md"), "/repo/.omp/SYSTEM_TEMPLATE.md");
  assert.equal(newFilePath(append, "/repo/.omp/", "SYSTEM.md"), "/repo/.omp/APPEND_SYSTEM.md");
  assert.equal(newFilePath({ ...base, id: "title" }, "C:\\repo\\.omp", "SYSTEM.md"), "C:\\repo\\.omp\\TITLE_SYSTEM.md");
});

test("choosing a file that already has a tab selects it instead of adding an empty one", () => {
  assert.equal(tabForFile(base, "/repo/.omp/SYSTEM_TEMPLATE.md"), base.candidates[1]);
  const added = tabForFile(base, "/repo/packages/app/.omp/SYSTEM_TEMPLATE.md");
  assert.deepEqual(
    { exists: added.exists, hash: added.hash, state: added.state, kind: added.kind, level: added.level },
    { exists: false, hash: null, state: "open", kind: "template", level: "project" },
  );
  assert.equal(tabForFile(base, "/home/me/.omp/agent/SYSTEM_TEMPLATE.md").level, "user");
});

test("the pattern the editor marks matches omp's own choice for every model name and pattern order", async () => {
  const { compileModelPatterns, matchModelPattern } = await import("@oh-my-pi/pi-coding-agent/utils/model-patterns");
  const patternSets = [["claude", "claude-sonnet", "sonnet"], ["sonnet", "CLAUDE"], ["gpt-5", "gpt-4.1", "o3"], ["abc", "xyz"]];
  const models = ["anthropic/claude-sonnet-4-5", "openai/GPT-5-mini", "openai/gpt-4.1", "google/gemini", ""];
  for (const patterns of patternSets) {
    const compiled = compileModelPatterns(Object.fromEntries(patterns.map((pattern) => [pattern, pattern])), (value) => value);
    for (const model of models) {
      const sdk = matchModelPattern(compiled, model);
      const ours = matchingTemplatePattern(patterns, model);
      assert.equal(ours?.toLowerCase(), sdk?.toLowerCase(), `${patterns.join(",")} for ${model}`);
    }
  }
});

const entry = (pattern, extra = {}) => ({ pattern, configuredPath: `/a/${pattern}.md`, path: `/a/${pattern}.md`, editable: true, exists: true, content: "x", hash: "h", ...extra });

test("a template tab is in effect only when the chat's base prompt was built from its pattern and file, and flags files omp ignores", () => {
  const entries = [entry("claude"), entry("gpt", { exists: false, content: "", hash: null })];
  const tabs = templateTabs(entries, "claude", { kind: "model-template", pattern: "claude", path: "/a/claude.md" });
  assert.deepEqual(tabs.map((tab) => [tab.pattern, tab.state, tab.matchesModel, tab.level, tab.kind]), [["claude", "winner", true, "user", "template"], ["gpt", "open", false, "user", "template"]]);
  assert.equal(templateFileProblem(tabs[0]), null);
  assert.equal(templateFileProblem(tabs[1]), "missing");
  assert.equal(templateFileProblem({ exists: true, content: " \n" }), "empty");

  // The global map matches the chat's model, but the chat's prompt came from elsewhere.
  for (const base of [undefined, { kind: "bundled" }, { kind: "file", path: "/p/.omp/SYSTEM.md", template: false }, { kind: "model-template", pattern: "claude", path: "/p/other.md" }]) {
    const [claude] = templateTabs([entry("claude")], "claude", base);
    assert.deepEqual([claude.state, claude.matchesModel], ["open", true], JSON.stringify(base));
  }
});

test("two patterns that name one file stay separate tabs, and the file's draft is shared", () => {
  const [first, second] = templateTabs([entry("claude", { path: "/a/shared.md" }), entry("sonnet", { path: "/a/shared.md" })], undefined, undefined);
  assert.notEqual(tabKeyOf(first), tabKeyOf(second));
  assert.equal(tabKeyOf(first), "claude");
  assert.equal(tabKeyOf({ path: "/p/.omp/SYSTEM.md" }), "/p/.omp/SYSTEM.md");
  assert.deepEqual(Object.keys(draftsAfterEdit({}, first, "typed")), ["/a/shared.md"]);
});

test("a draft begun on a missing file keeps checking against the missing file after the file appears", () => {
  const missing = { path: "/a/new.md", content: "", hash: null };
  const started = draftsAfterEdit({}, missing, "mine");
  assert.deepEqual(started["/a/new.md"], { content: "mine", baseHash: null });
  // Another writer created the file and the editor reloaded it; typing on goes on checking against the hash the draft began from.
  const appeared = { path: "/a/new.md", content: "theirs", hash: "their-hash" };
  assert.equal(draftsAfterEdit(started, appeared, "mine, more")["/a/new.md"].baseHash, null);
});

test("typing that arrives while a save is pending survives it and is based on the saved version", () => {
  const tab = { path: "/a/x.md", content: "old", hash: "old-hash" };
  const submitted = "first";
  const sent = draftsAfterEdit({}, tab, submitted);
  assert.deepEqual(draftsAfterSave(sent, "/a/x.md", submitted, "saved-hash"), {});
  const typedMeanwhile = draftsAfterEdit(sent, tab, "first and more");
  assert.deepEqual(draftsAfterSave(typedMeanwhile, "/a/x.md", submitted, "saved-hash"), { "/a/x.md": { content: "first and more", baseHash: "saved-hash" } });
  assert.deepEqual(draftsAfterSave({}, "/a/x.md", submitted, "saved-hash"), {});
});

test("the base source reads as the file, the model template, or the bundled prompt with the reason a template was dropped", () => {
  const translate = (key, params = {}) => `${key}:${Object.values(params).join("|")}`;
  assert.equal(baseSourceText({ kind: "file", path: "/p/SYSTEM.md", template: false }, translate), "system.baseFile:/p/SYSTEM.md");
  assert.equal(baseSourceText({ kind: "model-template", path: "/t.md", pattern: "claude" }, translate), "system.baseModelTemplate:/t.md|claude");
  assert.equal(baseSourceText({ kind: "bundled" }, translate), "system.baseBundled:");
  assert.equal(baseSourceText({ kind: "bundled", fallback: { path: "/t.md", reason: "invalid" } }, translate), "system.baseFallback.invalid:/t.md");
});

test("a suggested template file name is a single lowercase .md name the write route accepts", () => {
  assert.equal(suggestedTemplateFileName("Claude-Sonnet"), "claude-sonnet.md");
  assert.equal(suggestedTemplateFileName("anthropic/claude:4.5*"), "anthropic-claude-4.5.md");
  assert.equal(suggestedTemplateFileName("../.."), "template.md");
  assert.equal(suggestedTemplateFileName("  "), "template.md");
});
