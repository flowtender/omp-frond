import assert from "node:assert/strict";
import test from "node:test";
import { createJiti } from "jiti";

const jiti = createJiti(import.meta.url);
const { createAgentEventStream, REPLY_DELTA_COALESCE_MS, TOOL_UPDATE_COALESCE_MS } = await jiti.import("./agent-event-stream.ts");
const { hasActiveSessionLivenessProvider } = await jiti.import("./session-liveness.ts");
const decoder = new TextDecoder();

/** The caller supplies the frame's session fields; this is the smallest useful one. */
const connectedFields = (session) => ({ isStreaming: session.isStreaming ?? false });

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });
  return { promise, resolve, reject };
}

async function readWithin(reader, timeoutMs = 1_000) {
  let timeout;
  try {
    return await Promise.race([
      reader.read(),
      new Promise((_, reject) => {
        timeout = setTimeout(() => reject(new Error("Timed out reading SSE chunk")), timeoutMs);
      }),
    ]);
  } finally {
    clearTimeout(timeout);
  }
}

function decodeData(chunk) {
  const text = decoder.decode(chunk.value);
  assert.match(text, /^data: /);
  return JSON.parse(text.slice("data: ".length));
}

test("opens the transport before a slow session is ready, then sends connected before the replay", async () => {
  const startup = deferred();
  const abortController = new AbortController();
  const stream = createAgentEventStream(
    new Request("http://localhost/events", { signal: abortController.signal }),
    "session-id",
    startup.promise,
    (session) => ({ ...connectedFields(session), pendingExtensionUiIds: ["dialog-b"] }),
  );
  const reader = stream.getReader();

  const transport = await readWithin(reader);
  assert.equal(decoder.decode(transport.value), ":\n\n");

  let listener;
  let subscribeCount = 0;
  let unsubscribeCount = 0;
  startup.resolve({
    isStreaming: true,
    onEvent(nextListener) {
      subscribeCount += 1;
      listener = nextListener;
      // What AgentSessionWrapper.onEvent() replays: open UI requests, then the reply in progress.
      nextListener({ type: "extension_ui_request", id: "dialog-b", method: "confirm", title: "Run?" });
      nextListener({ type: "message_update", message: { role: "assistant", content: [] } });
      return () => { unsubscribeCount += 1; };
    },
  });

  const connected = decodeData(await readWithin(reader));
  const replayedRequest = decodeData(await readWithin(reader));
  const replayedUpdate = decodeData(await readWithin(reader));
  assert.equal(subscribeCount, 1);
  assert.deepEqual(connected, { type: "connected", isStreaming: true, pendingExtensionUiIds: ["dialog-b"] });
  assert.equal(replayedRequest.id, "dialog-b");
  assert.equal(replayedUpdate.type, "message_update");
  assert.equal(hasActiveSessionLivenessProvider({ sessionId: "session-id" }), true);

  listener({ type: "message_update", message: { role: "assistant", content: [{ type: "text", text: "!" }] } });
  assert.equal(decodeData(await readWithin(reader)).message.content[0].text, "!");

  abortController.abort();
  assert.equal(unsubscribeCount, 1);
  assert.equal(hasActiveSessionLivenessProvider({ sessionId: "session-id" }), false);
  assert.equal((await readWithin(reader)).done, true);
});

test("each heartbeat renews the liveness lease so an open stream stays live past its TTL", async (t) => {
  let now = 1_000_000;
  t.mock.method(Date, "now", () => now);
  const realSetInterval = globalThis.setInterval;
  let heartbeat;
  t.mock.method(globalThis, "setInterval", (callback) => {
    heartbeat = callback;
    return realSetInterval(() => {}, 1_000_000);
  });
  const abortController = new AbortController();
  const stream = createAgentEventStream(
    new Request("http://localhost/events", { signal: abortController.signal }),
    "session-heartbeat",
    Promise.resolve({ isStreaming: false, onEvent: () => () => {} }),
    connectedFields,
  );
  const reader = stream.getReader();
  await readWithin(reader);
  await readWithin(reader);

  now += 60_000;
  heartbeat();
  now += 60_000;
  assert.equal(hasActiveSessionLivenessProvider({ sessionId: "session-heartbeat" }), true);

  abortController.abort();
  assert.equal(hasActiveSessionLivenessProvider({ sessionId: "session-heartbeat" }), false);
});

test("reports a startup failure in-band after opening the transport", async () => {
  const stream = createAgentEventStream(
    new Request("http://localhost/events"),
    "session-id",
    Promise.reject(new Error("broken config")),
    connectedFields,
  );
  const reader = stream.getReader();

  assert.equal(decoder.decode((await readWithin(reader)).value), ":\n\n");
  assert.deepEqual(decodeData(await readWithin(reader)), {
    type: "startup_error",
    errorMessage: "Failed to start agent: broken config",
  });
  assert.equal((await readWithin(reader)).done, true);
});

test("does not subscribe when the client cancels during startup", async () => {
  const startup = deferred();
  let subscribeCount = 0;
  const stream = createAgentEventStream(
    new Request("http://localhost/events"),
    "session-id",
    startup.promise,
    connectedFields,
  );
  const reader = stream.getReader();

  await readWithin(reader);
  await reader.cancel();
  startup.resolve({
    isStreaming: false,
    onEvent() {
      subscribeCount += 1;
      return () => {};
    },
  });
  await new Promise((resolve) => setImmediate(resolve));

  assert.equal(subscribeCount, 0);
  assert.equal(hasActiveSessionLivenessProvider({ sessionId: "session-id" }), false);
});

test("session_shutdown from a live wrapper closes the SSE stream", async () => {
  const abortController = new AbortController();
  let listener;
  const stream = createAgentEventStream(
    new Request("http://localhost/events", { signal: abortController.signal }),
    "session-id",
    Promise.resolve({
      isStreaming: false,
      isAlive: () => true,
      onEvent(nextListener) {
        listener = nextListener;
        return () => {};
      },
    }),
    connectedFields,
  );
  const reader = stream.getReader();
  await readWithin(reader);
  decodeData(await readWithin(reader));
  listener({ type: "session_shutdown" });
  assert.equal((await readWithin(reader)).done, true);
});

test("does not subscribe when the wrapper died before startup finished", async () => {
  let subscribeCount = 0;
  const stream = createAgentEventStream(
    new Request("http://localhost/events"),
    "session-id",
    Promise.resolve({
      isStreaming: false,
      isAlive: () => false,
      onEvent() {
        subscribeCount += 1;
        return () => {};
      },
    }),
    connectedFields,
  );
  const reader = stream.getReader();
  await readWithin(reader);
  assert.equal((await readWithin(reader)).done, true);
  assert.equal(subscribeCount, 0);
});

test("closes an already-aborted request and handles a later startup rejection", async () => {
  const abortController = new AbortController();
  abortController.abort();
  const stream = createAgentEventStream(
    new Request("http://localhost/events", { signal: abortController.signal }),
    "session-id",
    Promise.reject(new Error("startup failed after disconnect")),
    connectedFields,
  );

  assert.equal((await readWithin(stream.getReader())).done, true);
  await new Promise((resolve) => setImmediate(resolve));
});

async function connectedStream(sessionId) {
  const abortController = new AbortController();
  let listener;
  const stream = createAgentEventStream(
    new Request("http://localhost/events", { signal: abortController.signal }),
    sessionId,
    Promise.resolve({
      isStreaming: true,
      onEvent(nextListener) {
        listener = nextListener;
        return () => {};
      },
    }),
    connectedFields,
  );
  const reader = stream.getReader();
  assert.equal(decoder.decode((await readWithin(reader)).value), ":\n\n");
  assert.deepEqual(decodeData(await readWithin(reader)), { type: "connected", isStreaming: true });
  return { reader, listener, abortController };
}

const BIG_PAYLOAD = "x".repeat(30_000);

function toolUpdate(toolCallId = "call-1", partialResult = BIG_PAYLOAD) {
  return {
    type: "tool_execution_update",
    toolCallId,
    toolName: "bash",
    partialResult,
  };
}

/** Non-droppable, so it always survives and marks the end of the queued batch. */
function sentinelEvent() {
  return { type: "agent_end" };
}

/** Wait until the stream has flushed the tool updates it was coalescing. */
function afterCoalesceWindow() {
  return new Promise((resolve) => setTimeout(resolve, TOOL_UPDATE_COALESCE_MS * 2));
}

test("terminates the stream when an unread, non-rebuildable backlog exceeds the limit", async () => {
  const previousLimit = process.env.OMP_FROND_SSE_BACKLOG_LIMIT_BYTES;
  process.env.OMP_FROND_SSE_BACKLOG_LIMIT_BYTES = String(64 * 1024);
  try {
    const { reader, listener } = await connectedStream("backlog-session");

    // Stop reading here: starts and ends are never dropped, so they must hit the hard limit.
    const message = { role: "assistant", content: [{ type: "text", text: BIG_PAYLOAD }] };
    for (let index = 0; index < 8; index += 1) {
      listener({ type: "message_start", message });
    }

    let queuedChunks = 0;
    await assert.rejects(async () => {
      for (;;) {
        const next = await readWithin(reader);
        if (next.done) return;
        queuedChunks += 1;
        assert.ok(queuedChunks < 8, "stream kept queueing past the backlog limit");
      }
    }, /client backlog exceeded/);
    assert.equal(hasActiveSessionLivenessProvider({ sessionId: "backlog-session" }), false);
  } finally {
    if (previousLimit === undefined) delete process.env.OMP_FROND_SSE_BACKLOG_LIMIT_BYTES;
    else process.env.OMP_FROND_SSE_BACKLOG_LIMIT_BYTES = previousLimit;
  }
});

test("drops rebuildable deltas while the client is behind instead of disconnecting it", async () => {
  const previousLimit = process.env.OMP_FROND_SSE_BACKLOG_LIMIT_BYTES;
  process.env.OMP_FROND_SSE_BACKLOG_LIMIT_BYTES = String(8 * 1024 * 1024);
  try {
    const { reader, listener, abortController } = await connectedStream("behind-session");

    // Updates of different tool calls survive coalescing and are written in one flush.
    const emitted = 60;
    for (let index = 0; index < emitted; index += 1) listener(toolUpdate(`call-${index}`));
    await afterCoalesceWindow();
    listener(sentinelEvent());

    // Whatever was queued before the water mark is still delivered…
    let delivered = 0;
    let sawSentinel = false;
    while (!sawSentinel) {
      const next = await readWithin(reader);
      assert.equal(next.done, false);
      const event = decodeData(next);
      if (event.type === "agent_end") sawSentinel = true;
      else delivered += 1;
    }
    assert.ok(delivered > 0 && delivered < emitted, `expected drops, delivered ${delivered} of ${emitted}`);
    assert.equal(hasActiveSessionLivenessProvider({ sessionId: "behind-session" }), true);

    // …and the stream stays usable once the client catches up.
    listener(toolUpdate());
    const afterCatchUp = await readWithin(reader);
    assert.equal(afterCatchUp.done, false);
    assert.equal(decodeData(afterCatchUp).type, "tool_execution_update");
    abortController.abort();
  } finally {
    if (previousLimit === undefined) delete process.env.OMP_FROND_SSE_BACKLOG_LIMIT_BYTES;
    else process.env.OMP_FROND_SSE_BACKLOG_LIMIT_BYTES = previousLimit;
  }
});

test("delivers every reply delta to a client that is behind, since a dropped one cannot be rebuilt", async (t) => {
  const previousLimit = process.env.OMP_FROND_SSE_BACKLOG_LIMIT_BYTES;
  process.env.OMP_FROND_SSE_BACKLOG_LIMIT_BYTES = String(8 * 1024 * 1024);
  try {
    const { reader, listener, abortController } = await connectedStream("block-session");
    t.after(() => abortController.abort());
    // Each delta extends its own block, so none are joined and every one is sent.
    const delta = (index) => ({
      type: "message_update",
      message: { role: "assistant", content: [] },
      assistantMessageEvent: { type: "text_delta", contentIndex: index, delta: `${index}:${BIG_PAYLOAD}`, partial: { role: "assistant", content: [] } },
    });

    // 1.8 MB queued is past the high-water mark, where tool updates are dropped.
    for (let index = 0; index < 60; index += 1) listener(delta(index));
    listener(sentinelEvent());

    const texts = [];
    for (;;) {
      const event = decodeData(await readWithin(reader));
      if (event.type === "agent_end") break;
      texts.push(event.assistantMessageEvent.delta);
    }
    assert.deepEqual(texts.map((text) => Number.parseInt(text, 10)), Array.from({ length: 60 }, (_, index) => index));
  } finally {
    if (previousLimit === undefined) delete process.env.OMP_FROND_SSE_BACKLOG_LIMIT_BYTES;
    else process.env.OMP_FROND_SSE_BACKLOG_LIMIT_BYTES = previousLimit;
  }
});

test("reports every backlog overflow, unthrottled, with what tripped it", async (t) => {
  const previousLimit = process.env.OMP_FROND_SSE_BACKLOG_LIMIT_BYTES;
  process.env.OMP_FROND_SSE_BACKLOG_LIMIT_BYTES = String(64 * 1024);
  const logged = [];
  t.mock.method(console, "error", (message) => logged.push(message));
  try {
    for (const sessionId of ["overflow-a", "overflow-b"]) {
      const { reader, listener } = await connectedStream(sessionId);
      const delta = (contentIndex) => ({
        type: "message_update",
        assistantMessageEvent: { type: "text_delta", contentIndex, delta: BIG_PAYLOAD },
      });
      for (let index = 0; index < 8; index += 1) listener(delta(index));
      await assert.rejects(async () => {
        for (;;) if ((await readWithin(reader)).done) return;
      }, /client backlog exceeded/);
    }
    assert.equal(logged.length, 2);
    assert.match(logged[0], /STREAM OVERFLOW.*overflow-a.*on a message_update event/);
    assert.match(logged[1], /STREAM OVERFLOW.*overflow-b/);
  } finally {
    if (previousLimit === undefined) delete process.env.OMP_FROND_SSE_BACKLOG_LIMIT_BYTES;
    else process.env.OMP_FROND_SSE_BACKLOG_LIMIT_BYTES = previousLimit;
  }
});

const textDelta = (delta, contentIndex = 0) => ({
  type: "message_update",
  message: { role: "assistant", content: [] },
  assistantMessageEvent: { type: "text_delta", contentIndex, delta, partial: { role: "assistant", content: [] } },
});

test("joins the deltas of one block inside the window and sends them before the next event", async (t) => {
  const { reader, listener, abortController } = await connectedStream("join-session");
  t.after(() => abortController.abort());

  for (const piece of ["Hel", "lo", ", ", "world"]) listener(textDelta(piece));
  listener({ type: "message_update", assistantMessageEvent: { type: "text_end", contentIndex: 0, content: "Hello, world" } });
  listener(sentinelEvent());

  assert.deepEqual(decodeData(await readWithin(reader)), {
    type: "message_update",
    assistantMessageEvent: { type: "text_delta", contentIndex: 0, delta: "Hello, world" },
  });
  assert.equal(decodeData(await readWithin(reader)).assistantMessageEvent.type, "text_end");
  assert.equal(decodeData(await readWithin(reader)).type, "agent_end");
});

test("sends a held delta once the window passes, with no other event to flush it", async (t) => {
  const { reader, listener, abortController } = await connectedStream("window-session");
  t.after(() => abortController.abort());

  listener(textDelta("a"));
  listener(textDelta("b"));
  await new Promise((resolve) => setTimeout(resolve, REPLY_DELTA_COALESCE_MS * 3));

  assert.equal(decodeData(await readWithin(reader)).assistantMessageEvent.delta, "ab");
});

test("keeps deltas of different blocks apart and in order", async (t) => {
  const { reader, listener, abortController } = await connectedStream("blocks-session");
  t.after(() => abortController.abort());

  listener(textDelta("one", 0));
  listener(textDelta("two", 1));
  listener(textDelta("three", 1));
  listener(sentinelEvent());

  const sent = [];
  for (;;) {
    const event = decodeData(await readWithin(reader));
    if (event.type === "agent_end") break;
    sent.push([event.assistantMessageEvent.contentIndex, event.assistantMessageEvent.delta]);
  }
  assert.deepEqual(sent, [[0, "one"], [1, "twothree"]]);
});

test("delivers every update to a client that reads promptly", async () => {
  const { reader, listener, abortController } = await connectedStream("prompt-session");
  for (let index = 0; index < 5; index += 1) {
    listener(toolUpdate("call-1", `${index}:${BIG_PAYLOAD}`));
    const next = await readWithin(reader);
    assert.equal(next.done, false);
    const event = decodeData(next);
    assert.equal(event.type, "tool_execution_update");
    assert.equal(event.partialResult, `${index}:${BIG_PAYLOAD}`);
  }
  abortController.abort();
});

test("coalesces a burst of tool updates into the latest one per tool call", async (t) => {
  const { reader, listener, abortController } = await connectedStream("coalesce-session");
  t.after(() => abortController.abort());

  // A codemode script publishes a snapshot each time a nested call starts.
  for (let index = 0; index < 50; index += 1) {
    if (index % 10 === 0) {
      listener({
        type: "tool_execution_start",
        toolCallId: `call-codemode/${index + 1}`,
        toolName: "read",
        args: { path: `file-${index}` },
        parentToolCallId: "call-codemode",
      });
      // The nested call's own progress never reaches the client.
      listener({
        ...toolUpdate(`call-codemode/${index + 1}`, `nested ${index}`),
        toolName: "read",
        parentToolCallId: "call-codemode",
      });
    }
    listener({ ...toolUpdate("call-codemode", `snapshot ${index}`), toolName: "codemode" });
  }
  listener(toolUpdate("call-bash", "bash tail"));

  // Starts are never held back for the updates around them.
  const starts = [];
  for (let index = 0; index < 5; index += 1) starts.push(decodeData(await readWithin(reader)));
  assert.deepEqual(starts.map((event) => event.toolCallId), [
    "call-codemode/1",
    "call-codemode/11",
    "call-codemode/21",
    "call-codemode/31",
    "call-codemode/41",
  ]);
  assert.deepEqual(starts[0], {
    type: "tool_execution_start",
    toolCallId: "call-codemode/1",
    toolName: "read",
    parentToolCallId: "call-codemode",
  });

  const updates = [decodeData(await readWithin(reader)), decodeData(await readWithin(reader))];
  assert.deepEqual(
    updates.map((event) => [event.type, event.toolCallId, event.partialResult]),
    [
      ["tool_execution_update", "call-codemode", "snapshot 49"],
      ["tool_execution_update", "call-bash", "bash tail"],
    ],
  );

  await afterCoalesceWindow();
  listener(sentinelEvent());
  assert.deepEqual(decodeData(await readWithin(reader)), { type: "agent_end" });
});

test("never delivers a tool update after that tool call's end", async (t) => {
  const { reader, listener, abortController } = await connectedStream("end-session");
  t.after(() => abortController.abort());

  listener(toolUpdate("call-1", "partial"));
  listener(toolUpdate("call-2", "still running"));
  listener({
    type: "tool_execution_end",
    toolCallId: "call-1",
    toolName: "bash",
    result: { content: [{ type: "text", text: BIG_PAYLOAD }] },
    isError: false,
  });

  assert.deepEqual(decodeData(await readWithin(reader)), {
    type: "tool_execution_end",
    toolCallId: "call-1",
    toolName: "bash",
    isError: false,
  });
  // Only the ended call's pending update is discarded.
  const other = decodeData(await readWithin(reader));
  assert.equal(other.toolCallId, "call-2");
  assert.equal(other.partialResult, "still running");

  await afterCoalesceWindow();
  listener(sentinelEvent());
  assert.deepEqual(decodeData(await readWithin(reader)), { type: "agent_end" });
});

test("discards pending tool updates when the run ends", async (t) => {
  const { reader, listener, abortController } = await connectedStream("run-end-session");
  t.after(() => abortController.abort());

  listener(toolUpdate("call-1", "no end ever came"));
  listener(sentinelEvent());
  assert.deepEqual(decodeData(await readWithin(reader)), { type: "agent_end" });

  await afterCoalesceWindow();
  listener({ type: "agent_start" });
  assert.deepEqual(decodeData(await readWithin(reader)), { type: "agent_start" });
});

test("replays a running tool's start and latest update after connected", async () => {
  const abortController = new AbortController();
  const stream = createAgentEventStream(
    new Request("http://localhost/events", { signal: abortController.signal }),
    "replay-session",
    Promise.resolve({
      isStreaming: true,
      onEvent(listener) {
        // AgentSessionWrapper.onEvent() replays active tool calls synchronously.
        listener({ type: "tool_execution_start", toolCallId: "call-1", toolName: "bash", args: { command: "make" } });
        listener(toolUpdate("call-1", "latest output"));
        return () => {};
      },
    }),
    connectedFields,
  );
  const reader = stream.getReader();
  await readWithin(reader);

  assert.equal(decodeData(await readWithin(reader)).type, "connected");
  assert.deepEqual(decodeData(await readWithin(reader)), {
    type: "tool_execution_start",
    toolCallId: "call-1",
    toolName: "bash",
    args: { command: "make" },
  });
  assert.deepEqual(decodeData(await readWithin(reader)), toolUpdate("call-1", "latest output"));
  abortController.abort();
});

test("replayed and live messages omit signatures without changing the SDK's message", async (t) => {
  const abortController = new AbortController();
  t.after(() => abortController.abort());
  const snapshot = {
    role: "assistant",
    content: [
      { type: "thinking", thinking: "思考🙂", thinkingSignature: "opaque-provider-state" },
      { type: "text", text: "回答", textSignature: "message-id" },
    ],
  };
  const original = JSON.stringify(snapshot);
  let listener;
  let unsubscribed = false;
  const stream = createAgentEventStream(
    new Request("http://localhost/events", { signal: abortController.signal }),
    "signed-snapshot",
    Promise.resolve({
      isStreaming: true,
      onEvent(nextListener) {
        listener = nextListener;
        nextListener({ type: "message_start", message: snapshot });
        return () => { unsubscribed = true; };
      },
    }),
    connectedFields,
  );
  const reader = stream.getReader();
  await readWithin(reader);
  assert.equal(decodeData(await readWithin(reader)).type, "connected");
  const displayMessage = { role: "assistant", content: [
    { type: "thinking", thinking: "思考🙂" },
    { type: "text", text: "回答" },
  ] };
  assert.deepEqual(decodeData(await readWithin(reader)), { type: "message_start", message: displayMessage });
  listener({ type: "message_end", message: snapshot });
  assert.deepEqual(decodeData(await readWithin(reader)), { type: "message_end", message: displayMessage });
  assert.equal(JSON.stringify(snapshot), original);
  abortController.abort();
  assert.equal(unsubscribed, true);
  assert.equal((await readWithin(reader)).done, true);
});
