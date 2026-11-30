import assert from "node:assert/strict";
import test from "node:test";

import { MAX_SUBAGENT_HISTORY, mergeSubagentSnapshots } from "./subagent-snapshots.ts";

const agent = (id, status, extra = {}) => ({ id, index: 0, agent: id, agentSource: "bundled", status, lastUpdate: 0, ...extra });
const ids = (list) => list.map((subagent) => subagent.id);

test("running subagents come first by index, then finished ones, newest update first", () => {
  const merged = mergeSubagentSnapshots(
    [agent("old", "completed", { lastUpdate: 1 }), agent("late", "running", { index: 2 })],
    [agent("new", "failed", { lastUpdate: 9 }), agent("early", "pending", { index: 1 })],
  );
  assert.deepEqual(ids(merged), ["early", "late", "new", "old"]);
});

test("an incoming snapshot replaces the one with the same id", () => {
  const merged = mergeSubagentSnapshots([agent("a", "running")], [agent("a", "completed", { lastUpdate: 5 })]);
  assert.deepEqual(merged.map((subagent) => [subagent.id, subagent.status]), [["a", "completed"]]);
});

test("a refresh that omits a finished subagent keeps it", () => {
  const merged = mergeSubagentSnapshots([agent("done", "completed")], []);
  assert.deepEqual(ids(merged), ["done"]);
});

test("history is capped by dropping the oldest finished subagents, never a running one", () => {
  const finished = Array.from({ length: MAX_SUBAGENT_HISTORY }, (_, index) => agent(`f${index}`, "completed", { lastUpdate: index + 1 }));
  const merged = mergeSubagentSnapshots(finished, [agent("live", "running")]);
  assert.equal(merged.length, MAX_SUBAGENT_HISTORY);
  assert.equal(merged[0].id, "live");
  assert.equal(merged.some((subagent) => subagent.id === "f0"), false);
});
