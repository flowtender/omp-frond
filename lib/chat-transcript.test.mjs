import assert from "node:assert/strict";
import test from "node:test";
import { buildChatTranscript } from "./chat-transcript.ts";
import { displayOptionsFor, isHiddenAssistantBlock } from "./message-display.ts";

const noticeVisibility = { cache_miss: false, model_usage: false, model_change: false, thinking_level_change: false, service_tier_change: false };
const assistant = (content) => ({ role: "assistant", content, provider: "p", model: "m", timestamp: 2 });
const messages = [
  { role: "user", content: "hi", timestamp: 1 },
  assistant([{ type: "thinking", thinking: "hmm" }, { type: "text", text: "answer" }]),
];

test("the streaming model request stays a row when its reply text arrives", () => {
  const folded = buildChatTranscript(messages, {}, noticeVisibility);
  assert.equal(folded.rows.some((row) => row.kind === "model" && row.index === 1), false);

  const live = buildChatTranscript(messages, {}, noticeVisibility, 1);
  assert.equal(live.rows.some((row) => row.kind === "model" && row.index === 1), true);
  assert.equal(live.foldedRequests.has(1), false);
});

test("hiding thinking blocks leaves no row for a thinking-only reply and the row's own filter agrees", () => {
  const thinkingOnly = [messages[0], assistant([{ type: "thinking", thinking: "hmm" }])];
  const rowsFor = (hideThinkingBlock) => buildChatTranscript(thinkingOnly, displayOptionsFor(hideThinkingBlock), noticeVisibility)
    .rows.flatMap((row) => row.kind === "fold" ? row.items : [row]).filter((row) => row.kind === "assistant");
  const rendered = (hideThinkingBlock, streaming) => thinkingOnly[1].content
    .filter((block) => !isHiddenAssistantBlock(block, displayOptionsFor(hideThinkingBlock, streaming)));

  assert.deepEqual(rowsFor(true), []);
  assert.deepEqual(rendered(true, false), []);
  assert.deepEqual(rendered(true, true), []);
  assert.equal(rowsFor(false).length, 1);
  assert.equal(rendered(false, false).length, 1);
});

test("the render options carry the setting, and the streaming flag only when given", () => {
  assert.deepEqual(displayOptionsFor(true), { hideThinking: true });
  assert.deepEqual(displayOptionsFor(false, true), { isStreaming: true, hideThinking: false });
  assert.equal(isHiddenAssistantBlock({ type: "thinking", thinking: "" }, displayOptionsFor(false, true)), false, "an empty block still shows while it streams");
});

test("displayed async results and compactions have dedicated row kinds; other custom messages are events", () => {
  const custom = (customType, display) => ({ role: "custom", customType, content: "payload", display });
  const { rows } = buildChatTranscript([
    custom("async-result", true),
    custom("compaction", true),
    custom("workflow-result", true),
    custom("async-result", false),
    custom("workflow-result", false),
  ], {}, noticeVisibility);
  assert.deepEqual(rows, [
    { kind: "input", index: 0 },
    { kind: "compaction", index: 1 },
    { kind: "event", index: 2 },
  ]);
});

const call = (id, toolName, input) => ({ type: "toolCall", toolCallId: id, toolName, input });
const result = (id, isError = false) => ({ role: "toolResult", toolCallId: id, toolName: "write", content: [{ type: "text", text: "ok" }], isError, timestamp: 3 });
const kinds = (rows) => rows.map((row) => row.kind === "assistant" ? `assistant:${row.part.kind}` : row.kind);

test("a write to out:// is a reply between folds, and its result is not drawn", () => {
  const { rows } = buildChatTranscript([
    { role: "user", content: "go", timestamp: 1 },
    assistant([call("a", "bash", { command: "ls" })]),
    result("a"),
    assistant([call("r", "write", { path: "out://", content: "halfway there" })]),
    result("r"),
    assistant([call("b", "bash", { command: "pwd" })]),
    result("b"),
    assistant([{ type: "text", text: "done" }]),
  ], {}, noticeVisibility);
  assert.deepEqual(kinds(rows), ["user", "fold", "assistant:chat", "fold", "assistant:chat"]);
  assert.equal(rows.flatMap((row) => row.kind === "fold" ? row.items : [row]).some((row) => row.kind === "result" && row.index === 4), false);
});

test("a failed out:// write and a write to a file stay tool calls", () => {
  const { rows } = buildChatTranscript([
    { role: "user", content: "go", timestamp: 1 },
    assistant([call("r", "write", { path: "out://", content: "hi" }), call("f", "write", { path: "notes.md", content: "hi" })]),
    result("r", true),
    result("f"),
  ], {}, noticeVisibility);
  assert.deepEqual(kinds(rows), ["user", "model", "assistant:call", "result", "result"]);
});

test("a streaming out:// write is a reply as soon as its path arrives", () => {
  const streaming = (rawInput) => buildChatTranscript([
    { role: "user", content: "go", timestamp: 1 },
    assistant([{ type: "toolCall", toolCallId: "r", toolName: "write", input: {}, rawInput }]),
  ], {}, noticeVisibility, 1).rows;
  assert.deepEqual(kinds(streaming('{"path":"out://","content":"hal')), ["user", "model", "assistant:chat"]);
  assert.deepEqual(kinds(streaming('{"path":"ou')), ["user", "model", "assistant:call"]);
});
