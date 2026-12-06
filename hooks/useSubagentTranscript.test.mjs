import assert from "node:assert/strict";
import test from "node:test";
import { Window } from "happy-dom";
import { createJiti } from "jiti";

const jiti = createJiti(import.meta.url, { jsx: { runtime: "automatic" }, tsconfigPaths: true });
const { act, createElement } = await jiti.import("react");
const { createRoot } = await jiti.import("react-dom/client");
const { useSubagentTranscript } = await jiti.import("./useSubagentTranscript.ts");

class FakeEventSource {
  static CLOSED = 2;
  static opened = [];
  readyState = 0;
  constructor(url) {
    this.url = url;
    FakeEventSource.opened.push(this);
  }
  close() { this.readyState = FakeEventSource.CLOSED; }
  send(data) { act(() => this.onmessage({ data: JSON.stringify(data) })); }
  /** The server answered with an error status: the browser gives up instead of reconnecting. */
  refuse() {
    this.readyState = FakeEventSource.CLOSED;
    this.onerror();
  }
}

const user = { role: "user", content: "task", timestamp: 1 };
const reply = { role: "assistant", content: [{ type: "text", text: "done" }], timestamp: 5, provider: "p", model: "m", stopReason: "stop" };
const call = { role: "assistant", content: [{ type: "toolCall", toolCallId: "t1", toolName: "bash", input: {} }], timestamp: 3, provider: "p", model: "m", stopReason: "toolUse" };
const result = { role: "toolResult", toolCallId: "t1", toolName: "bash", content: [{ type: "text", text: "ok" }], timestamp: 4 };
const entry = (id, message) => ({ type: "message", id, message });

/** Renders the hook in a fresh DOM; `read` answers each `get_subagent_messages` command. */
async function withSubagent({ active, read = [] }, run) {
  const window = new Window({ url: "http://localhost" });
  const reads = [];
  const globals = {
    window, document: window.document, navigator: window.navigator, IS_REACT_ACT_ENVIRONMENT: true, EventSource: FakeEventSource,
    fetch: async (url, init) => {
      reads.push({ url, command: JSON.parse(init.body) });
      return new Response(JSON.stringify({ success: true, data: { entries: read } }), { headers: { "Content-Type": "application/json" } });
    },
  };
  const previous = Object.keys(globals).map((key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)]);
  for (const [key, value] of Object.entries(globals)) Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
  FakeEventSource.opened = [];
  const root = createRoot(window.document.body.appendChild(window.document.createElement("div")));
  const view = { current: null };
  const Probe = () => {
    view.current = useSubagentTranscript({ sessionId: "parent", runtimeId: "runtime:1", subagentId: "Scout", active });
    return null;
  };
  try {
    await act(async () => root.render(createElement(Probe)));
    await run({ view, reads });
  } finally {
    act(() => root.unmount());
    window.happyDOM.abort();
    for (const [key, descriptor] of previous) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else delete globalThis[key];
    }
  }
}

test("a running subagent shows the connected transcript, then its reply in progress, live tools and ended messages", async () => {
  await withSubagent({ active: true }, async ({ view, reads }) => {
    const [stream] = FakeEventSource.opened;
    assert.equal(stream.url, "/api/agent/runtime%3A1/subagents/Scout/events");
    stream.send({ type: "connected", isStreaming: true, entries: [{ type: "session", id: "header" }, entry("e1", user)] });
    assert.deepEqual(view.current.messageKeys, ["e1"]);
    assert.equal(view.current.loading, false);

    stream.send({ type: "message_update", message: call });
    assert.equal(view.current.store.getState().streamingMessage.timestamp, 3);
    stream.send({ type: "message_end", message: call });
    assert.equal(view.current.store.getState().streamingMessage, null);

    stream.send({ type: "tool_execution_start", toolCallId: "t1", toolName: "bash" });
    assert.ok(view.current.toolResults.get("t1").liveTiming, "a running tool shows live");
    stream.send({ type: "message_end", message: result });
    assert.equal(view.current.toolResults.get("t1").liveTiming, undefined, "the committed result replaces the live one");

    assert.deepEqual(view.current.messages.map((message) => message.role), ["user", "assistant", "toolResult"]);
    assert.equal(reads.length, 0);
  });
});

test("a stream the server refuses falls back to one transcript read, keeping the render keys of messages already shown", async () => {
  await withSubagent({ active: true, read: [entry("e1", user), entry("e2", reply)] }, async ({ view, reads }) => {
    const [stream] = FakeEventSource.opened;
    stream.send({ type: "connected", isStreaming: true, entries: [entry("e1", user)] });
    stream.send({ type: "message_end", message: reply });
    const liveKey = view.current.messageKeys[1];
    assert.match(liveKey, /^live:/);

    await act(async () => stream.refuse());
    assert.deepEqual(reads.map((read) => read.command), [{ type: "get_subagent_messages", subagentId: "Scout" }]);
    assert.deepEqual(view.current.entryIds, ["e1", "e2"]);
    assert.deepEqual(view.current.messageKeys, ["e1", liveKey]);
    assert.equal(FakeEventSource.opened.length, 1);
  });
});

test("a finished subagent is read once and never opens a stream", async () => {
  await withSubagent({ active: false, read: [entry("e1", user), entry("e2", reply)] }, async ({ view, reads }) => {
    assert.equal(FakeEventSource.opened.length, 0);
    assert.equal(reads.length, 1);
    assert.deepEqual(view.current.entryIds, ["e1", "e2"]);
    assert.equal(view.current.loading, false);
  });
});
