import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import ts from "typescript";
import { getStreamingPartialJson, setStreamingPartialJson } from "@oh-my-pi/pi-ai/utils/block-symbols";

// Run the route with isolated session and timer dependencies, without starting an SDK runtime.
const source = await readFile(new URL("./route.ts", import.meta.url), "utf8");
const ast = ts.createSourceFile("route.ts", source, ts.ScriptTarget.Latest, true);
const body = ast.statements.filter((node) => !ts.isImportDeclaration(node))
  .map((node) => node.getText(ast).replace(/^export /, "")).join("\n");
const { outputText } = ts.transpileModule(body, {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None },
});

function harness({ cold = false, running = false, pendingExtensionUiIds = [], queuedExtensionUiCount = 0 } = {}) {
  const timers = new Map();
  const state = { subscriptions: 0, unsubscriptions: 0, listener: null };
  const session = {
    sessionId: "session-a",
    runtimeId: "runtime:a",
    isAlive: () => true,
    isRunning: () => running,
    pendingExtensionUiIds: () => [...pendingExtensionUiIds],
    queuedExtensionUiCount: () => queuedExtensionUiCount,
    onEvent(listener) {
      state.subscriptions += 1;
      state.listener = listener;
      return () => { state.unsubscriptions += 1; };
    },
  };
  let finishStartup;
  const startup = new Promise((resolve) => { finishStartup = () => resolve({ session }); });
  const dependencies = {
    getRpcSession: () => cold ? undefined : session,
    resolveSessionPath: async () => "session.jsonl",
    startRpcSession: () => cold ? startup : Promise.resolve({ session }),
    isApiRequestAllowed: () => true,
    readLiveComposer: () => ({ source: "live" }),
    getStreamingPartialJson,
    setInterval: (callback) => { const id = Symbol(); timers.set(id, callback); return id; },
    clearInterval: (id) => timers.delete(id),
  };
  const GET = new Function(...Object.keys(dependencies), `${outputText}\nreturn GET;`)(...Object.values(dependencies));
  const controller = new AbortController();
  const response = GET(new Request("http://localhost/api/agent/session-a/events?openingId=test-opening", {
    signal: controller.signal,
  }), { params: Promise.resolve({ id: "session-a" }) });
  return { state, timers, controller, response, finishStartup };
}

test("SSE without an opening never starts a session", async () => {
  const GET = new Function("isApiRequestAllowed", "getRpcSession", `${outputText}\nreturn GET;`)(
    () => true, () => undefined,
  );
  const response = await GET(new Request("http://localhost/api/agent/session-a/events"), {
    params: Promise.resolve({ id: "session-a" }),
  });
  assert.equal(response.status, 428);
});

test("a client disconnecting during session startup never acquires a subscription or heartbeat", async () => {
  const h = harness({ cold: true });
  // Let the handler reach the shared startup promise before disconnecting.
  await new Promise((resolve) => setImmediate(resolve));
  h.controller.abort();
  h.finishStartup();
  const response = await h.response;
  assert.equal(await response.text(), "");
  assert.equal(h.state.subscriptions, 0);
  assert.equal(h.timers.size, 0);
});

for (const disconnect of ["abort", "cancel"]) {
  test(`${disconnect} releases a live stream exactly once and ignores queued events`, async () => {
    const h = harness();
    const response = await h.response;
    const reader = response.body.getReader();
    const connected = new TextDecoder().decode((await reader.read()).value);
    assert.match(connected, /"type":"connected"/);
    assert.match(connected, /"runtimeId":"runtime:a"/);
    assert.equal(h.timers.size, 1);
    if (disconnect === "abort") h.controller.abort();
    else await reader.cancel();
    assert.equal(h.state.unsubscriptions, 1);
    assert.equal(h.timers.size, 0);
    h.controller.abort();
    await reader.cancel();
    h.state.listener({ type: "message_update", message: { content: "late" } });
    assert.equal(h.state.unsubscriptions, 1);
    assert.deepEqual(await reader.read(), { value: undefined, done: true });
  });
}

test("connected tells a joining client the run state and the requests still open", async () => {
  const h = harness({ running: true, pendingExtensionUiIds: ["ask-1"], queuedExtensionUiCount: 2 });
  const reader = (await h.response).body.getReader();
  const text = new TextDecoder().decode((await reader.read()).value);
  assert.deepEqual(JSON.parse(text.slice("data: ".length)), {
    type: "connected",
    sessionId: "session-a",
    runtimeId: "runtime:a",
    isStreaming: true,
    pendingExtensionUiIds: ["ask-1"],
    queuedExtensionUiCount: 2,
    composer: { source: "live" },
  });
  h.controller.abort();
});

test("connected reports an idle session with no open requests", async () => {
  const h = harness();
  const reader = (await h.response).body.getReader();
  const text = new TextDecoder().decode((await reader.read()).value);
  const connected = JSON.parse(text.slice("data: ".length));
  assert.equal(connected.isStreaming, false);
  assert.deepEqual(connected.pendingExtensionUiIds, []);
  assert.equal(connected.queuedExtensionUiCount, 0);
  h.controller.abort();
});

test("sends a turn start without waiting for an assistant message", async () => {
  const h = harness({ running: true });
  const reader = (await h.response).body.getReader();
  try {
    await reader.read();
    h.state.listener({ type: "turn_start" });
    h.state.listener({ type: "message_start", message: { role: "assistant", content: [] } });
    const frame = new TextDecoder().decode((await reader.read()).value);
    assert.equal(frame, 'data: {"type":"turn_start"}\n\n');
  } finally {
    await reader.cancel();
  }
});

test("the browser receives the SDK's live argument buffer, not the duplicate delta event", async () => {
  const h = harness({ running: true });
  const reader = (await h.response).body.getReader();
  try {
    await reader.read();
    const block = { type: "toolCall", id: "write-1", name: "write", arguments: { path: "note.txt" } };
    const rawInput = '{"path":"note.txt","content":"still growing';
    setStreamingPartialJson(block, rawInput);
    const message = { role: "assistant", content: [block] };
    h.state.listener({ type: "message_update", message, assistantMessageEvent: { type: "toolcall_delta", partial: message } });
    const frame = JSON.parse(new TextDecoder().decode((await reader.read()).value).slice("data: ".length));
    assert.equal(frame.message.content[0].rawInput, rawInput);
    assert.equal(Object.hasOwn(frame, "assistantMessageEvent"), false);
    assert.equal(Object.hasOwn(block, "rawInput"), false);
  } finally {
    await reader.cancel();
  }
});
