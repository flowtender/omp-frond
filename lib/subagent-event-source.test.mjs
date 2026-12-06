import assert from "node:assert/strict";
import test from "node:test";

import { openSubagentEventSource } from "./subagent-event-source.ts";

const user = (text) => ({ role: "user", content: [{ type: "text", text }], timestamp: 1, attribution: "user" });
const assistant = (text, timestamp) => ({
  role: "assistant", content: [{ type: "text", text }], timestamp, provider: "p", model: "m", stopReason: "stop",
});
const toolResult = (toolCallId) => ({ role: "toolResult", toolCallId, toolName: "read", content: [], timestamp: 3 });
const copy = (message) => structuredClone(message);

/** A subagent session whose transcript read waits until `settle()`; `state` sets what that read sees. */
function fakeSession() {
  const state = { entries: [], context: [], streamMessage: null, runningTools: [] };
  let listener;
  let settle;
  const settled = new Promise((resolve) => { settle = resolve; });
  const session = {
    subscribe(next) {
      listener = next;
      return () => { listener = undefined; };
    },
    settleInFlightMessagePersistence: () => settled,
    sessionManager: { getEntries: () => state.entries, getSessionId: () => "sub-session" },
    buildTranscriptSessionContext: () => ({ messages: state.context }),
    agent: { state: { get streamMessage() { return state.streamMessage; } } },
    activeToolExecutionUpdates: () => state.runningTools,
    isStreaming: true,
    runStartedAt: 1,
  };
  return { session, state, settle, emit: (event) => listener?.(event), subscribed: () => Boolean(listener) };
}

function watched() {
  const watch = { end: undefined, stopped: false };
  watch.watchEnd = (end) => {
    watch.end = end;
    return () => { watch.stopped = true; };
  };
  return watch;
}

test("events that arrived before the transcript read are sent only when the read does not show them", async () => {
  const { session, state, settle, emit } = fakeSession();
  const opening = openSubagentEventSource(session, watched());
  const persisted = assistant("persisted", 2);
  emit({ type: "agent_start" });
  emit({ type: "message_end", message: user("task") });
  emit({ type: "message_start", message: persisted });
  emit({ type: "message_end", message: persisted });
  emit({ type: "tool_execution_start", toolCallId: "done", toolName: "read" });
  emit({ type: "tool_execution_start", toolCallId: "open", toolName: "read" });
  emit({ type: "tool_execution_update", toolCallId: "open", toolName: "read" });
  emit({ type: "message_end", message: assistant("unpersisted", 4) });
  // The read rebuilds messages as new objects; they match by persistence key and content.
  state.context = [copy(user("task")), copy(persisted), toolResult("done")];
  settle();

  const source = await opening;
  const sent = [];
  source.onEvent((event) => sent.push(event));
  assert.deepEqual(sent, [
    { type: "tool_execution_start", toolCallId: "open", toolName: "read" },
    { type: "message_end", message: assistant("unpersisted", 4) },
  ]);
});

test("a client joining mid-reply gets the reply so far and running tools before events that came after the read", async () => {
  const { session, state, settle, emit } = fakeSession();
  const opening = openSubagentEventSource(session, watched());
  const partial = assistant("so far", 5);
  emit({ type: "message_update", message: partial, assistantMessageEvent: { type: "text_delta", delta: "so far" } });
  state.entries = [{ type: "message", id: "e1", message: user("task") }];
  state.streamMessage = partial;
  state.runningTools = [{ type: "tool_execution_update", toolCallId: "bash", toolName: "bash", partialResult: "1" }];
  settle();

  const source = await opening;
  emit({ type: "tool_execution_end", toolCallId: "bash", toolName: "bash" });
  state.entries.push({ type: "message", id: "e2", message: partial });
  const sent = [];
  source.onEvent((event) => sent.push(event));
  emit({ type: "message_end", message: partial });

  assert.deepEqual(source.entries.map((entry) => entry.id), ["e1"]);
  assert.equal(source.sessionId, "sub-session");
  assert.equal(source.running, true);
  assert.deepEqual(sent.map((event) => event.type), ["message_update", "tool_execution_update", "tool_execution_end", "message_end"]);
  assert.deepEqual(sent[0], { type: "message_update", message: partial });
});

test("the source sends a shutdown and unsubscribes when the subagent's run ends", async () => {
  const { session, settle, emit, subscribed } = fakeSession();
  const watch = watched();
  const opening = openSubagentEventSource(session, watch);
  settle();
  const source = await opening;
  const sent = [];
  source.onEvent((event) => sent.push(event));
  watch.end();
  emit({ type: "message_end", message: assistant("late", 9) });

  assert.deepEqual(sent, [{ type: "session_shutdown" }]);
  assert.equal(source.isAlive(), false);
  assert.equal(subscribed(), false);
  assert.equal(watch.stopped, true);
});

test("a run that ends or a request that aborts before a listener attaches leaves nothing subscribed", async () => {
  for (const stop of ["end", "abort"]) {
    const { session, settle, subscribed } = fakeSession();
    const watch = watched();
    const controller = new AbortController();
    const opening = openSubagentEventSource(session, { watchEnd: watch.watchEnd, signal: controller.signal });
    if (stop === "end") watch.end();
    else controller.abort();
    settle();
    const source = await opening;
    assert.equal(source.isAlive(), false, stop);
    assert.equal(subscribed(), false, stop);
  }
});
