import assert from "node:assert/strict";
import test from "node:test";
import { orderToolRuns, toolFinishedAt } from "./tool-finish-order.ts";

test("a tool finishes when its live timer ended, else at its recorded result time, else never", () => {
  assert.equal(toolFinishedAt(undefined), Infinity);
  assert.equal(toolFinishedAt({ liveTiming: { startedAt: 1 } }), Infinity);
  assert.equal(toolFinishedAt({ liveTiming: { startedAt: 1, endedAt: 7 }, timestamp: 99 }), 7);
  assert.equal(toolFinishedAt({ timestamp: 42 }), 42);
  assert.equal(toolFinishedAt({}), Infinity);
});

test("each run of tools is sorted on its own, ties and unfinished tools keep call order", () => {
  const items = [
    { tool: true, id: "a", at: 5 },
    { tool: true, id: "b", at: 2 },
    { tool: false, id: "text" },
    { tool: true, id: "c", at: Infinity },
    { tool: true, id: "d", at: 2 },
    { tool: true, id: "e", at: 2 },
    { tool: true, id: "f", at: 1 },
  ];
  const ordered = orderToolRuns(items, (item) => item.tool, (item) => item.at);
  assert.deepEqual(ordered.map((item) => item.id), ["b", "a", "text", "f", "d", "e", "c"]);
});
