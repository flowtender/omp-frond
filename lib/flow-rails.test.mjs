import assert from "node:assert/strict";
import test from "node:test";
import { buildChatTranscript } from "./chat-transcript.ts";
import { endsAtComposer, flowEdges, itemUnits } from "./flow-rails.ts";

const noticeVisibility = { cache_miss: false, model_usage: false, model_change: false, thinking_level_change: false, service_tier_change: false };
const user = (text) => ({ role: "user", content: text, timestamp: 1 });
const reply = (text, stopReason = "stop") => ({ role: "assistant", content: [{ type: "text", text }], provider: "p", model: "m", stopReason, timestamp: 2 });
const toolTurn = (id) => ({
  role: "assistant", provider: "p", model: "m", stopReason: "toolUse", timestamp: 2,
  content: [{ type: "toolCall", toolCallId: id, toolName: "read", input: {} }],
});
const result = (id) => ({ role: "toolResult", toolCallId: id, content: [{ type: "text", text: "ok" }] });
const edgesOf = (messages, liveIndex) => {
  const { rows } = buildChatTranscript(messages, {}, noticeVisibility, liveIndex);
  return { rows, edges: flowEdges(rows, messages, liveIndex) };
};
const kinds = (rows) => rows.map((row) => row.kind);

test("a model row ends in an arrow only when a card follows it directly", () => {
  const { rows, edges } = edgesOf([user("go"), reply("done")]);
  assert.deepEqual(kinds(rows), ["user", "model", "assistant", "user-handoff"]);
  assert.equal(edges.arrow.get(rows[1]), true);
  assert.equal(edges.arrow.get(rows[3]), false, "the wire after the last reply runs on to the composer instead");
});

test("a fold takes the rail the element before it leaves on and the one the element after it arrives on", () => {
  const messages = [user("go"), toolTurn("a"), result("a"), toolTurn("b"), result("b"), reply("done")];
  const { rows, edges } = edgesOf(messages);
  const fold = rows.find((row) => row.kind === "fold");
  assert.deepEqual(edges.folds.get(fold), {
    from: "right", to: "left", arrow: true, openTo: "right", openArrow: false, closeFrom: "left",
  });
});

test("a tool handoff leaves on the right and the model row after its results takes the wire in there", () => {
  const messages = [user("go"), toolTurn("a"), result("a"), reply("done")];
  const [call, input, model] = [
    { kind: "assistant", index: 1, part: { kind: "call", start: 0, end: 1 } },
    { kind: "result", index: 2 },
    { kind: "model", index: 3 },
  ];
  assert.deepEqual(itemUnits(call, messages[1]), [{ enter: "left", exit: "right", block: false }]);
  assert.deepEqual(itemUnits(input, messages[2]), [{ enter: "right", exit: "right", block: true }]);
  assert.deepEqual(itemUnits(model, messages[3]), [{ enter: "right", exit: "left", block: false }]);
});

test("a result whose call is loaded and a custom input draw no card and no rail", () => {
  assert.deepEqual(itemUnits({ kind: "result", index: 0, call: { index: 0, blockIndex: 0 } }, undefined), []);
  assert.deepEqual(itemUnits({ kind: "input", index: 0 }, { role: "custom" }), []);
});

test("the live request's wire runs into the item after its model row", () => {
  const messages = [user("go"), reply("typing", "stop")];
  const { rows, edges } = edgesOf(messages, 1);
  const model = rows.findIndex((row) => row.kind === "model" && row.index === 1);
  assert.deepEqual([...edges.incoming], [rows[model + 1]]);
  assert.equal(flowEdges(rows, messages).incoming.size, 0);
});

test("the transcript ends at the composer only after a finished reply", () => {
  assert.equal(endsAtComposer(edgesOf([user("go"), reply("done")]).rows), true);
  assert.equal(endsAtComposer(edgesOf([user("go"), toolTurn("a"), result("a")]).rows), false);
  assert.equal(endsAtComposer([]), false);
});
