import assert from "node:assert/strict";
import test from "node:test";
import { createJiti } from "jiti";

const jiti = createJiti(import.meta.url, { moduleCache: false });
const { rowExpansionState, rowHeightKey } = await jiti.import("./row-expansion.ts");
const { clearExpandedToolCalls, setToolCallExpanded } = await jiti.import("./tool-call-expansion.ts");

const calls = [{ toolCallId: "a", toolName: "read" }, { toolCallId: "b", toolName: "grep" }];

test("a row's expansion state follows the reader's choice for each of its calls and falls back to the tool's mode", () => {
  clearExpandedToolCalls();
  const untouched = rowExpansionState(calls);
  setToolCallExpanded("a", true);
  const opened = rowExpansionState(calls);
  setToolCallExpanded("a", false);
  const closed = rowExpansionState(calls);
  assert.notEqual(opened, untouched);
  assert.notEqual(closed, opened);
  assert.equal(rowExpansionState([calls[1]]), untouched.slice(0, -2) + untouched.at(-1), "a call's choice does not change another call's letter");
  clearExpandedToolCalls();
  assert.equal(rowExpansionState(calls), untouched);
});

test("a height is stored under the row's identity and then its expansion state", () => {
  assert.notEqual(rowHeightKey("row", "cE"), rowHeightKey("row", "cC"));
  assert.notEqual(rowHeightKey("row", "cE"), rowHeightKey("other", "cE"));
});
