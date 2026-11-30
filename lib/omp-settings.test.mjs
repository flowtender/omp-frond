import assert from "node:assert/strict";
import test from "node:test";
import { createJiti } from "jiti";

const jiti = createJiti(import.meta.url);
const { normalizeWritableValue } = await jiti.import("./omp-settings.ts");

test("a plain context file name is accepted", () => {
  assert.deepEqual(normalizeWritableValue("contextFiles.extra", ["AGENTS.local.md"]), ["AGENTS.local.md"]);
});

test("context file entries that are paths, built-ins or not a list are rejected", () => {
  assert.throws(() => normalizeWritableValue("contextFiles.extra", ["docs/NOTES.md"]), /file names, not paths/);
  assert.throws(() => normalizeWritableValue("contextFiles.extra", ["CLAUDE.md"]), /built-in/);
  assert.throws(() => normalizeWritableValue("contextFiles.extra", "AGENTS.local.md"), /list of file names/);
});
