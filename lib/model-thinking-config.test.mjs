import assert from "node:assert/strict";
import test from "node:test";
import { createJiti } from "jiti";

const jiti = createJiti(import.meta.url, { tsconfigPaths: true });
const {
  discoveredThinking,
  editorToThinking,
  seedThinkingEditor,
  THINKING_EFFORT_LEVELS,
  THINKING_MODES,
  thinkingToEditor,
  toggleThinkingLevel,
} = await jiti.import("./model-thinking-config.ts");
const { THINKING_EFFORTS } = await jiti.import("@oh-my-pi/pi-catalog/effort");
const { getModelsConfigSchema } = await jiti.import("@oh-my-pi/pi-coding-agent/config/models-config-schema-bundle");

const configWith = (thinking) => ({
  providers: { relay: { baseUrl: "http://127.0.0.1:1/v1", api: "openai-completions", apiKey: "k", models: [{ id: "m", reasoning: true, thinking }] } },
});
const schemaProblems = (thinking) => {
  const checked = getModelsConfigSchema()(configWith(thinking));
  return Symbol.iterator in checked ? [...checked].map((error) => `${error.path.join(".")}: ${error.problem}`) : [];
};

test("the editor's levels and modes are the ones omp's catalog and schema know", () => {
  assert.deepEqual([...THINKING_EFFORT_LEVELS], [...THINKING_EFFORTS]);
  for (const mode of THINKING_MODES) assert.deepEqual(schemaProblems({ mode, efforts: ["low"] }), [], mode);
  // The schema names every mode it accepts when it rejects one.
  const [problem] = schemaProblems({ mode: "not-a-mode", efforts: ["low"] });
  assert.deepEqual([...problem.matchAll(/"([a-z-]+)"/g)].map((match) => match[1]).filter((word) => word !== "not-a-mode").sort(), [...THINKING_MODES].sort());
});

test("a saved block opens as editor state, legacy level ranges included", () => {
  assert.deepEqual(
    thinkingToEditor({ mode: "anthropic-adaptive", efforts: ["high", "low"], defaultLevel: "low", effortMap: { low: "lo", high: 3 }, requiresEffort: false }),
    { mode: "anthropic-adaptive", levels: ["low", "high"], wireValues: { low: "lo" }, defaultLevel: "low", requiresEffort: false },
  );
  assert.deepEqual(thinkingToEditor({ mode: "effort", minLevel: "low", maxLevel: "high" }).levels, ["low", "medium", "high"]);
  assert.deepEqual(thinkingToEditor({ mode: "effort", levels: ["max", "bogus", "minimal"] }).levels, ["minimal", "max"]);
  assert.deepEqual(thinkingToEditor({ mode: "mystery", efforts: ["low"] }).mode, "");
  assert.deepEqual(thinkingToEditor(undefined), { mode: "", levels: [], wireValues: {}, defaultLevel: "", requiresEffort: undefined });
});

test("an untouched block reads back as the same block", () => {
  const saved = { mode: "effort", efforts: ["low", "high"], defaultLevel: "high", effortMap: { low: "lo" }, supportsDisplay: true };
  assert.deepEqual(editorToThinking(thinkingToEditor(saved), saved), saved);
});

test("editing keeps the saved block's other keys and replaces legacy level ranges", () => {
  const saved = { mode: "effort", minLevel: "low", maxLevel: "high", supportsDisplay: true, futureKey: 1 };
  const edited = editorToThinking(toggleThinkingLevel(thinkingToEditor(saved), "xhigh", true), saved);
  assert.deepEqual(edited, { supportsDisplay: true, futureKey: 1, mode: "effort", efforts: ["low", "medium", "high", "xhigh"] });
  assert.deepEqual(schemaProblems(edited), []);
});

test("a block with no mode or no level is not written, so omp's default keeps applying", () => {
  const empty = thinkingToEditor(undefined);
  assert.equal(editorToThinking({ ...empty, levels: ["low"] }), undefined);
  assert.equal(editorToThinking({ ...empty, mode: "effort" }), undefined);
  assert.deepEqual(editorToThinking({ ...empty, mode: "effort", levels: ["low"] }), { mode: "effort", efforts: ["low"] });
});

test("turning a level off drops its custom string and default; blank strings are not written", () => {
  const state = { mode: "budget", levels: ["low", "medium", "high"], wireValues: { low: "lo", medium: "  ", high: "hi" }, defaultLevel: "high", requiresEffort: undefined };
  assert.deepEqual(editorToThinking(state), { mode: "budget", efforts: ["low", "medium", "high"], defaultLevel: "high", effortMap: { low: "lo", high: "hi" } });
  const withoutHigh = toggleThinkingLevel(state, "high", false);
  assert.deepEqual(withoutHigh.wireValues, { low: "lo", medium: "  " });
  assert.equal(withoutHigh.defaultLevel, "");
  assert.deepEqual(editorToThinking(withoutHigh), { mode: "budget", efforts: ["low", "medium"], effortMap: { low: "lo" } });
});

test("a custom block starts from the mode and levels omp's catalog resolves, and from nothing when it resolves none", () => {
  const seed = seedThinkingEditor({ mode: "anthropic-adaptive", efforts: ["low", "high"], defaultLevel: "high", effortMap: { low: "lo" } });
  assert.deepEqual(editorToThinking(seed), { mode: "anthropic-adaptive", efforts: ["low", "high"] });
  assert.equal(editorToThinking(seedThinkingEditor(null)), undefined);
});

test("a discovery row's advertised ladder becomes an effort-mode block of the levels omp knows", () => {
  assert.deepEqual(discoveredThinking(["max", "low", "none", 3, "high"]), { mode: "effort", efforts: ["low", "high", "max"] });
  assert.equal(discoveredThinking(["none", 3]), undefined);
  assert.equal(discoveredThinking([]), undefined);
});
