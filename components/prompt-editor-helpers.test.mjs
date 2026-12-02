import assert from "node:assert/strict";
import test from "node:test";
import { createJiti } from "jiti";

const jiti = createJiti(import.meta.url, { tsconfigPaths: true });
const {
  initialTabPath,
  matchingTemplatePattern,
  needsBlankPromptConfirmation,
  newFilePath,
  previewKindOf,
  suggestedTemplateFileName,
  tabForFile,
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

test("a block opens on the file in effect, or on the first candidate when none is", () => {
  assert.equal(initialTabPath(base), "/repo/.omp/SYSTEM.md");
  assert.equal(initialTabPath({ ...base, candidates: [candidate("/a/SYSTEM.md", "open"), candidate("/b/SYSTEM.md", "open")] }), "/a/SYSTEM.md");
  assert.equal(initialTabPath({ ...base, candidates: [] }), undefined);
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

test("template tabs mark only the entry the open chat's model selects, and flag files omp ignores", () => {
  const tabs = templateTabs([entry("claude"), entry("gpt", { exists: false, content: "", hash: null })], "claude");
  assert.deepEqual(tabs.map((tab) => [tab.pattern, tab.state, tab.level, tab.kind]), [["claude", "winner", "user", "template"], ["gpt", "open", "user", "template"]]);
  assert.equal(templateFileProblem(tabs[0]), null);
  assert.equal(templateFileProblem(tabs[1]), "missing");
  assert.equal(templateFileProblem({ exists: true, content: " \n" }), "empty");
  assert.equal(templateTabs([entry("claude")], undefined)[0].state, "open");
});

test("a suggested template file name is a single lowercase .md name the write route accepts", () => {
  assert.equal(suggestedTemplateFileName("Claude-Sonnet"), "claude-sonnet.md");
  assert.equal(suggestedTemplateFileName("anthropic/claude:4.5*"), "anthropic-claude-4.5.md");
  assert.equal(suggestedTemplateFileName("../.."), "template.md");
  assert.equal(suggestedTemplateFileName("  "), "template.md");
});
