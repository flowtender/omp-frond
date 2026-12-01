import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import ts from "typescript";
import { createJiti } from "jiti";

const jiti = createJiti(import.meta.url, { alias: { "@": process.cwd() } });
const { createAgentEventStream } = await jiti.import("@/lib/agent-event-stream.ts");

// Run the route with isolated session dependencies, without starting an SDK runtime.
const source = await readFile(new URL("./route.ts", import.meta.url), "utf8");
const ast = ts.createSourceFile("route.ts", source, ts.ScriptTarget.Latest, true);
const body = ast.statements.filter((node) => !ts.isImportDeclaration(node))
  .map((node) => node.getText(ast).replace(/^export /, "")).join("\n");
const { outputText } = ts.transpileModule(body, {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None },
});

const decoder = new TextDecoder();

function harness({ cold = false, running = false, pendingExtensionUiIds = [], queuedExtensionUiCount = 0, messageEndSeq = 0 } = {}) {
  const state = { subscriptions: 0, unsubscriptions: 0, listener: null };
  const session = {
    sessionId: "session-a",
    runtimeId: "runtime:a",
    isAlive: () => true,
    isRunning: () => running,
    pendingExtensionUiIds: () => [...pendingExtensionUiIds],
    queuedExtensionUiCount: () => queuedExtensionUiCount,
    messageEndSeq: () => messageEndSeq,
    onEvent(listener) {
      state.subscriptions += 1;
      state.listener = listener;
      return () => { state.unsubscriptions += 1; };
    },
  };
  let finishStartup;
  const startup = new Promise((resolve) => { finishStartup = () => resolve({ session }); });
  const dependencies = {
    createAgentEventStream,
    getRpcSession: () => cold ? undefined : session,
    resolveSessionPath: async () => "session.jsonl",
    startRpcSession: () => cold ? startup : Promise.resolve({ session }),
    RpcProjectTrustError: class extends Error {},
    isApiRequestAllowed: () => true,
    readLiveComposer: () => ({ source: "live" }),
  };
  const GET = new Function(...Object.keys(dependencies), `${outputText}\nreturn GET;`)(...Object.values(dependencies));
  const controller = new AbortController();
  const response = GET(new Request("http://localhost/api/agent/session-a/events?openingId=test-opening", {
    signal: controller.signal,
  }), { params: Promise.resolve({ id: "session-a" }) });
  return { state, controller, response, finishStartup };
}

async function readData(reader) {
  const text = decoder.decode((await reader.read()).value);
  assert.match(text, /^data: /);
  return JSON.parse(text.slice("data: ".length));
}

/** The first chunk only opens the transport; the state frame follows it. */
async function readConnected(reader) {
  assert.equal(decoder.decode((await reader.read()).value), ":\n\n");
  return readData(reader);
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

test("a client disconnecting during session startup never acquires a subscription", async () => {
  const h = harness({ cold: true });
  // Let the handler reach the shared startup promise before disconnecting.
  await new Promise((resolve) => setImmediate(resolve));
  h.controller.abort();
  h.finishStartup();
  const response = await h.response;
  assert.equal(await response.text(), "");
  assert.equal(h.state.subscriptions, 0);
});

for (const disconnect of ["abort", "cancel"]) {
  test(`${disconnect} releases a live stream exactly once and ignores queued events`, async () => {
    const h = harness();
    const response = await h.response;
    const reader = response.body.getReader();
    assert.equal((await readConnected(reader)).runtimeId, "runtime:a");
    if (disconnect === "abort") h.controller.abort();
    else await reader.cancel();
    assert.equal(h.state.unsubscriptions, 1);
    h.controller.abort();
    await reader.cancel();
    h.state.listener({ type: "message_update", message: { role: "assistant", content: [] } });
    assert.equal(h.state.unsubscriptions, 1);
    assert.deepEqual(await reader.read(), { value: undefined, done: true });
  });
}

test("connected tells a joining client the run state and the requests still open", async () => {
  const h = harness({ running: true, pendingExtensionUiIds: ["ask-1"], queuedExtensionUiCount: 2, messageEndSeq: 7 });
  const reader = (await h.response).body.getReader();
  assert.deepEqual(await readConnected(reader), {
    type: "connected",
    sessionId: "session-a",
    runtimeId: "runtime:a",
    isStreaming: true,
    pendingExtensionUiIds: ["ask-1"],
    queuedExtensionUiCount: 2,
    messageEndSeq: 7,
    composer: { source: "live" },
  });
  h.controller.abort();
});

test("connected reports an idle session with no open requests", async () => {
  const h = harness();
  const reader = (await h.response).body.getReader();
  const connected = await readConnected(reader);
  assert.equal(connected.isStreaming, false);
  assert.deepEqual(connected.pendingExtensionUiIds, []);
  assert.equal(connected.queuedExtensionUiCount, 0);
  assert.equal(connected.messageEndSeq, 0);
  h.controller.abort();
});

test("sends a turn start without waiting for an assistant message", async () => {
  const h = harness({ running: true });
  const reader = (await h.response).body.getReader();
  try {
    await readConnected(reader);
    h.state.listener({ type: "turn_start" });
    h.state.listener({ type: "message_start", message: { role: "assistant", content: [] } });
    assert.deepEqual(await readData(reader), { type: "turn_start" });
  } finally {
    await reader.cancel();
  }
});

test("a non-terminal agent_end keeps its flags so the browser does not settle the run", async () => {
  const h = harness({ running: true });
  const reader = (await h.response).body.getReader();
  try {
    await readConnected(reader);
    h.state.listener({ type: "agent_end", messages: [], isTerminal: false, yielded: true });
    assert.deepEqual(await readData(reader), { type: "agent_end", isTerminal: false });
    h.state.listener({ type: "agent_end", messages: [], isTerminal: true, aborted: true });
    assert.deepEqual(await readData(reader), { type: "agent_end", isTerminal: true, aborted: true });
  } finally {
    await reader.cancel();
  }
});
