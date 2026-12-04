import assert from "node:assert/strict";
import test from "node:test";
import { findInMessages, mergeFindHits, stepFindPosition } from "./transcript-find.ts";

const text = (value) => ({ type: "text", text: value });
const call = (id, input) => ({ type: "toolCall", toolCallId: id, toolName: "edit", input });

const messages = [
  { role: "user", content: "please rename Widget" },
  { role: "assistant", content: [{ type: "thinking", thinking: "the widget lives in ui.ts" }, text("Renaming it."), call("c1", { path: "ui.ts", diff: "-class Widget\n+class Gadget" })] },
  { role: "toolResult", toolCallId: "c1", content: [text("ok")], details: { diff: "-class Widget\n+class Gadget" } },
  { role: "assistant", content: [text("Done: the WIDGET is now a Gadget.")] },
];
const entryIds = ["u", "a1", "r1", "a2"];

const keys = ({ hits }) => hits.map((hit) => `${hit.entryId}:${hit.blockIndex}`);

test("a plain search finds only what the reader sees in messages, in order", () => {
  assert.deepEqual(keys(findInMessages(messages, entryIds, "widget", { deep: false })), ["u:0", "a2:0"]);
});

test("a deep search adds thinking, tool calls and results, each result at the call that made it", () => {
  assert.deepEqual(keys(findInMessages(messages, entryIds, "widget", { deep: true })), ["u:0", "a1:0", "a1:2", "a2:0"]);
  assert.deepEqual(keys(findInMessages(messages, entryIds, "gadget", { deep: true })), ["a1:2", "a2:0"]);
});

test("each hit counts every occurrence in its block, a call's together with its result's", () => {
  const counts = ({ hits }) => hits.map((hit) => `${hit.entryId}:${hit.blockIndex}=${hit.count}`);
  assert.deepEqual(counts(findInMessages(messages, entryIds, "widget", { deep: true })), ["u:0=1", "a1:0=1", "a1:2=2", "a2:0=1"]);
  const repeated = [{ role: "user", content: "aaa a" }];
  assert.deepEqual(counts(findInMessages(repeated, ["r"], "a", { deep: false })), ["r:0=4"]);
  assert.deepEqual(counts(findInMessages(repeated, ["r"], "aa", { deep: false })), ["r:0=1"]);
});

test("stepping visits every occurrence in order and wraps at both ends", () => {
  const hits = [{ entryId: "a", blockIndex: 0, count: 2 }, { entryId: "b", blockIndex: 0, count: 1 }];
  const walk = (delta) => {
    const visited = [];
    let at = null;
    for (let i = 0; i < 4; i++) {
      at = stepFindPosition(hits, at, delta);
      visited.push(`${at.index}.${at.occurrence}`);
    }
    return visited;
  };
  assert.deepEqual(walk(1), ["0.0", "0.1", "1.0", "0.0"]);
  assert.deepEqual(walk(-1), ["1.0", "0.1", "0.0", "1.0"]);
  assert.equal(stepFindPosition([], null, 1), null);
});

test("a deep search skips thinking the display setting hides and reports thinking it only holds as a preview", () => {
  assert.deepEqual(keys(findInMessages(messages, entryIds, "lives in", { deep: true, hideThinking: true })), []);
  const deferred = [{ role: "assistant", content: [{ type: "thinking", thinking: "preview", deferred: true }] }];
  assert.deepEqual(findInMessages(deferred, ["d"], "preview", { deep: true }), { hits: [], missingThinking: true });
});

test("the query is literal text, and a message without an id cannot be a hit", () => {
  const literal = [{ role: "user", content: "a (b+)+ c" }, { role: "user", content: "a (b+)+ again" }];
  assert.deepEqual(keys(findInMessages(literal, ["x", undefined], "(b+)+", { deep: false })), ["x:0"]);
  assert.deepEqual(findInMessages(literal, ["x", "y"], "   ", { deep: false }).hits, []);
});

test("the server's hits lead and newer local hits follow them", () => {
  const remote = [{ entryId: "old", blockIndex: 0 }, { entryId: "a2", blockIndex: 0 }];
  const local = [{ entryId: "a2", blockIndex: 0 }, { entryId: "new", blockIndex: 1 }];
  assert.deepEqual(mergeFindHits(local, remote).map((hit) => hit.entryId), ["old", "a2", "new"]);
  assert.equal(mergeFindHits(local, undefined), local);
});
