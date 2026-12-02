import assert from "node:assert/strict";
import test from "node:test";
import { createJiti } from "jiti";

const jiti = createJiti(import.meta.url, { alias: { "@": process.cwd() } });
const { PROMPT_VARIABLE_SETTINGS, RUNTIME_PROMPT_VARIABLES, settingPathsOf } = await jiti.import("./prompt-variables.ts");
const { parsePromptBlocks } = await jiti.import("./prompt-blocks.ts");
const { readBundledPrompts } = await jiti.import("./bundled-prompts.ts");
const { findSetting, hasUi } = await jiti.import("./omp-settings.ts");

test("every variable omp's bundled prompt reads is either backed by a setting or known to come from the session", async () => {
  const { base } = await readBundledPrompts();
  const parsed = parsePromptBlocks(base ?? "");
  assert.ok(parsed.ok);
  const read = new Set(parsed.blocks.flatMap((block) => block.variables));
  const known = new Set([...Object.keys(PROMPT_VARIABLE_SETTINGS), ...RUNTIME_PROMPT_VARIABLES]);
  assert.deepEqual([...read].filter((variable) => !known.has(variable)), []);
});

test("every setting a variable maps to exists and has an entry on the settings page", () => {
  for (const [variable, path] of Object.entries(PROMPT_VARIABLE_SETTINGS)) {
    assert.ok(findSetting(path), `${variable} -> ${path}`);
    assert.ok(hasUi(path), `${variable} -> ${path}`);
  }
});

test("a block's settings are listed once each, in the order its variables first appear", () => {
  assert.deepEqual(settingPathsOf(["tools", "intentField", "renderSvg", "intentTracing", "taskBatch"]), ["tools.intentTracing", "tui.renderSvg", "task.batch"]);
});
