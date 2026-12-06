import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import ts from "typescript";
import { isBlockingExtensionUiRequest } from "../lib/browser-notifications.ts";
import { closeCustomView, pushCustomView, retainCustomViews } from "../lib/custom-view-stack.ts";
import { compactCommand, parseCompactSlashCommand } from "../lib/compact-modes.ts";
import { slashSettingsSection } from "../lib/settings-navigation.ts";
import { mergeSubagentSnapshots } from "../lib/subagent-snapshots.ts";
import { normalizeToolCalls } from "../lib/normalize.ts";
import { isNestedToolExecutionEvent } from "../lib/tool-execution-events.ts";
import { applyToolExecutionEvent, withoutLiveToolResult } from "../lib/live-tool-results.ts";
import { streamReducer } from "../lib/streaming-message.ts";
import { toClientAgentEvent } from "../lib/agent-event-wire.ts";
import { userMessageKey } from "../lib/prompt-recovery.ts";
import { AgentCommandError, isPromptRejectedError } from "../lib/agent-client.ts";
import { TRANSCRIPT_NOTICES_KEY, withTranscriptNotices } from "../lib/transcript-notices.ts";

const source = await readFile(new URL("./useAgentSession.ts", import.meta.url), "utf8");
const ast = ts.createSourceFile("useAgentSession.ts", source, ts.ScriptTarget.Latest, true);
const callbacks = new Map();
const declarations = new Map();
function collect(node) {
  if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name)
    && node.initializer && ts.isCallExpression(node.initializer)
    && node.initializer.expression.getText(ast) === "useCallback") {
    callbacks.set(node.name.text, node.initializer.arguments[0].getText(ast));
  }
  if ((ts.isFunctionDeclaration(node) || ts.isClassDeclaration(node)) && node.name) {
    declarations.set(node.name.text, node.getText(ast));
  }
  ts.forEachChild(node, collect);
}
collect(ast);

const callbackNames = [
  "closeEvents", "followSessionIdentity", "followRuntimeState", "cancelEventStreamGrace",
  "handleExtensionUiRequest", "handleAgentEvent", "connectEvents", "resolveCommandSession", "ensureEventsConnected", "applyContextUsage", "refreshContextUsage",
  "settleUiStage", "notifyPromptStage", "finishPromptWithoutStream", "reconcileAgentState",
  "loadSettledPrompt", "waitForPromptSettlement", "handleSend", "executeBash",
  "handleFork", "runHandoff", "handleBuiltinSlashCommand", "setAutoFollow", "scrollToBottom", "resumeAutoFollow",
];
const helperNames = ["EventStreamConnectionError"];
for (const name of callbackNames) assert.ok(callbacks.has(name), `Missing callback: ${name}`);
for (const name of helperNames) assert.ok(declarations.has(name), `Missing declaration: ${name}`);
// Compile the real callbacks together so their cross-callback calls, ordering and
// ownership guards stay production code. Only browser/network/React effects are doubles.
const { outputText } = ts.transpileModule([
  ...helperNames.map((name) => declarations.get(name)),
  ...callbackNames.map((name) => `const ${name} = ${callbacks.get(name)};`),
  `const loadTranscript = ${callbacks.get("loadSession")};`,
  `return { loadTranscript, ${[...callbackNames, ...helperNames].join(", ")} };`,
].join("\n"), { compilerOptions: { target: ts.ScriptTarget.ES2022 } });

const response = (data) => ({ ok: true, json: async () => data });
const tick = () => new Promise((resolve) => setImmediate(resolve));
function track(promise) {
  const result = { status: "pending" };
  result.promise = promise.then(
    (value) => Object.assign(result, { status: "fulfilled", value }),
    (error) => Object.assign(result, { status: "rejected", error }),
  );
  return result;
}

function harness({ sessionId = "a", runtimeId = "runtime:r1", overrides = {} } = {}) {
  const sources = [];
  const effects = [];
  const requests = [];
  const replies = [];
  const timers = new Map();
  const state = { stream: { isStreaming: false, streamingMessage: null }, ExtensionDialog: null, QueuedExtensionDialogs: 0, ExtensionCustomUis: [], ExtensionStatuses: [], ExtensionWidgets: [], Subagents: [], Messages: [], ActiveToolResults: new Map() };
  let nextTimer = 0;
  class FakeEventSource {
    static CONNECTING = 0;
    static OPEN = 1;
    static CLOSED = 2;
    readyState = FakeEventSource.CONNECTING;
    closeCount = 0;
    constructor(url) { this.url = url; sources.push(this); }
    open() { this.readyState = FakeEventSource.OPEN; }
    frame(event) { this.onmessage?.({ data: JSON.stringify(event) }); }
    close() { this.closeCount += 1; this.readyState = FakeEventSource.CLOSED; }
  }
  const bindings = {
    EventSource: FakeEventSource,
    isBlockingExtensionUiRequest,
    closeCustomView,
    retainCustomViews,
    pushCustomView,
    normalizeToolCalls,
    isNestedToolExecutionEvent,
    applyToolExecutionEvent,
    withoutLiveToolResult,
    onToolEnd: () => {},
    TRANSCRIPT_NOTICES_KEY,
    withTranscriptNotices,
    userMessageKey,
    isPromptRejectedError,
    refuseNotImplementedSlashCommand: () => null,
    executeBashRef: { current: null },
    PROMPT_SETTLE_INITIAL_DELAY_MS: 800,
    PROMPT_SETTLE_POLL_MS: 600,
    PROMPT_SETTLE_MAX_MS: 20_000,
    WORKER_UNAVAILABLE_MESSAGE: "worker unavailable",
    WORKER_UNAVAILABLE_CODE: "worker_unavailable",
    delay: (ms) => new Promise((resolve) => bindings.setTimeout(resolve, ms)),
    mountedRef: { current: true },
    sessionIdRef: { current: sessionId },
    runtimeIdRef: { current: runtimeId },
    identityDraftKeyRef: { current: sessionId },
    contextRequestRef: { current: 0 },
    contextUsageRequestIdRef: { current: 0 },
    promptRunIdRef: { current: 1 },
    modelSwitchPendingRef: { current: false },
    eventSourceRef: { current: null },
    eventSourceSessionIdRef: { current: null },
    eventSourceRuntimeIdRef: { current: null },
    eventConnectionAttemptRef: { current: null },
    messageEndSeqRef: { current: null },
    eventStreamGraceGenerationRef: { current: 0 },
    eventStreamGraceActiveRef: { current: false },
    eventStreamGraceTimerRef: { current: null },
    handleAgentEventRef: { current: null },
    agentRunningRef: { current: false },
    toolBatchRef: { current: new Map() },
    sdkAgentActiveRef: { current: false },
    rpcPromptPendingRef: { current: false },
    notifiedPromptRunIdRef: { current: -1 },
    optimisticUserMessageRef: { current: null },
    stopFirstPromptRef: { current: null },
    landedPromptRunIdRef: { current: null },
    pendingRecoveryRef: { current: null },
    recoveryReadRef: { current: null },
    entryIdsRef: { current: [] },
    messagesRef: { current: [] },
    restoreSubmission: (text, images, key) => effects.push(["restore", text, images, key]),
    composerDraftKey: sessionId,
    normalizeQueuedMessages: (queue) => queue ?? { steering: [], followUp: [] },
    mergeSubagentSnapshots,
    compactCommand,
    parseCompactSlashCommand,
    slashSettingsSection,
    isCompacting: false,
    ensureNewSession: async () => null,
    promoteNewSession: () => effects.push(["promote"]),
    completionScrollAllowedRef: { current: true },
    stickToTailRef: { current: false },
    userScrollIntentUntilRef: { current: 5 },
    scrollContainerRef: { current: { scrollHeight: 900, scrollTo: (target) => effects.push(["scrollTo", target]) } },
    tailFollower: { follow: () => effects.push(["tailFollow"]), cancel: () => effects.push(["tailCancel"]) },
    loadSession: async () => {},
    historyRequestRef: { current: 0 },
    composerEventRevisionRef: { current: 0 },
    applyComposer: () => {},
    session: { id: sessionId },
    isNew: false,
    ensuringNewSessionRef: { current: null },
    addNotice: (notice) => effects.push(["notice", notice]),
    editEntryId: null,
    bashRunningRef: { current: false },
    chatScrollMode: "follow",
    setAutoFollowRef: { current: () => {} },
    pendingScrollToUserRef: { current: false },
    sendAgentCommand: async (id, command, runtime) => effects.push(["command", runtime.current ?? id, command]),
    scheduleEventStreamClose: (id) => effects.push(["grace", id]),
    onAgentEnd: (end) => effects.push(["completion", end]),
    EVENT_STREAM_CONNECT_TIMEOUT_MS: 5_000,
    sessionHookMountedRef: { current: true },
    contextUsageAppliedIdRef: { current: 0 },
    opts: {},
    onSessionForked: (...args) => effects.push(["identity", ...args]),
    rememberSessionContinuation: (...args) => effects.push(["remember", ...args]),
    clearSessionContinuation: (...args) => effects.push(["clear", ...args]),
    onAttentionNeeded: (request) => effects.push(["attention", request]),
    setTimeout: (fn, delay) => { const id = ++nextTimer; timers.set(id, { fn, delay }); return id; },
    clearTimeout: (id) => timers.delete(id),
    // The fork polls the lightweight status URL (?systemPrompt=0); assertions track the path.
    agentStatusUrl: (id) => `/api/agent/${encodeURIComponent(id)}?systemPrompt=0`,
    fetch: async (url) => {
      requests.push(String(url).split("?")[0]);
      return replies.length ? replies.shift() : response({
        running: true,
        state: { sessionId: bindings.sessionIdRef.current, runtimeId: bindings.runtimeIdRef.current },
      });
    },
    dispatch: (action) => {
      effects.push(["dispatch", action]);
      state.stream = streamReducer(state.stream, action);
    },
    ...overrides,
  };
  for (const name of ["AgentRunning", "AgentPhase", "ExtensionDialog", "QueuedExtensionDialogs", "ExtensionCustomUis",
    "ExtensionStatuses", "ExtensionWidgets", "CurrentModelOverride", "ContextUsage",
    "RetryInfo", "IsCompacting", "QueuedMessages", "Subagents", "GoalStatus", "SystemPrompt",
    "Loading", "Data", "ActiveLeafId", "Messages", "EntryIds", "Error", "PromptAnchorActive", "ActiveToolResults",
    "BashRunning", "PendingBash", "PromptCache", "ForkingEntryId", "CompactError", "CompactResult", "AutoFollowPaused"]) {
    bindings[`set${name}`] = (value) => {
      state[name] = typeof value === "function" ? value(state[name]) : value;
      effects.push([name, state[name]]);
    };
  }
  const api = new Function(...Object.keys(bindings), outputText)(...Object.values(bindings));
  bindings.handleAgentEventRef.current = api.handleAgentEvent;
  bindings.executeBashRef.current = api.executeBash;
  return {
    ...api, bindings, sources, effects, requests, replies, timers, state,
    runTimers(delay) {
      const selected = [...timers].filter(([, timer]) => timer.delay === delay);
      assert.ok(selected.length, `No timer scheduled for ${delay}ms`);
      for (const [id, timer] of selected) { timers.delete(id); timer.fn(); }
    },
  };
}

async function openRuntime(h, sessionId = "a", runtimeId = "runtime:r1") {
  const pending = track(h.connectEvents(sessionId));
  const stream = h.sources.at(-1);
  stream.open();
  stream.frame({ type: "connected", sessionId, runtimeId });
  await tick();
  assert.equal(pending.status, "fulfilled");
  assert.equal(pending.value.status, "connected");
  assert.equal(h.bindings.eventSourceRef.current, stream);
  return stream;
}

function assertOutputAndDialog(h, stream) {
  const message = { role: "assistant", content: [{ type: "text", text: "Replacement runtime is streaming" }] };
  const request = { type: "extension_ui_request", method: "confirm", id: "approval:r2", title: "Continue?", message: "Approve this step" };
  stream.frame({ type: "agent_start" });
  stream.frame({ type: "message_update", message });
  stream.frame(request);
  assert.equal(h.state.stream.isStreaming, true);
  assert.deepEqual(h.state.stream.streamingMessage, message);
  assert.deepEqual(h.state.ExtensionDialog, request);
  assert.deepEqual(h.effects.filter(([kind]) => kind === "attention"), [["attention", request]]);
}

test("a live write retains partial arguments for the transcript but a finished write does not", async () => {
  const h = harness();
  const stream = await openRuntime(h);
  const rawInput = '{"path":"note.txt","content":"still growing';
  const message = { role: "assistant", content: [
    { type: "toolCall", id: "write-1", name: "write", arguments: { path: "note.txt" }, rawInput },
  ] };
  stream.frame({ type: "agent_start" });
  stream.frame({ type: "message_update", message });
  assert.equal(h.state.stream.streamingMessage.content[0].rawInput, rawInput);

  const finished = { path: "note.txt", content: "finished" };
  stream.frame({ type: "message_end", message: {
    ...message, content: [{ ...message.content[0], arguments: finished }],
  } });
  assert.deepEqual(h.state.Messages.at(-1).content[0], {
    type: "toolCall", toolCallId: "write-1", toolName: "write", input: finished,
  });
});

test("a reply grows from block events applied to the message the stream started", async () => {
  const h = harness();
  const stream = await openRuntime(h);
  stream.frame({ type: "agent_start" });
  stream.frame({ type: "message_start", message: { role: "assistant", content: [] } });
  for (const assistantMessageEvent of [
    { type: "text_start", contentIndex: 0 },
    { type: "text_delta", contentIndex: 0, delta: "Hel" },
    { type: "text_delta", contentIndex: 0, delta: "lo" },
  ]) stream.frame({ type: "message_update", assistantMessageEvent });

  assert.deepEqual(h.state.stream.streamingMessage.content, [{ type: "text", text: "Hello" }]);

  // A client that joins mid-reply, or reconnects, gets the reply so far as one snapshot.
  stream.frame({ type: "message_update", message: { role: "assistant", content: [{ type: "text", text: "Hello wor" }] } });
  stream.frame({ type: "message_update", assistantMessageEvent: { type: "text_delta", contentIndex: 0, delta: "ld" } });
  assert.deepEqual(h.state.stream.streamingMessage.content, [{ type: "text", text: "Hello world" }]);
});

for (const running of [false, true]) {
  test(`after restart, the next send uses the ${running ? "existing" : "new"} runtime without a reload`, async () => {
    const h = harness();
    const old = await openRuntime(h);
    h.replies.push(response({ running: false }), response(running
      ? { running: true, state: { sessionId: "a", runtimeId: "runtime:r2" } }
      : { running: false }));

    const sending = h.handleSend("after restart");
    await tick();
    assert.equal(old.readyState, 2);
    const replacement = h.sources[1];
    assert.equal(replacement.url, running ? "/api/agent/runtime%3Ar2/events" : "/api/agent/a/events");
    replacement.open();
    await tick();
    assert.equal(h.effects.some(([kind]) => kind === "command"), false);
    replacement.frame({ type: "connected", sessionId: "a", runtimeId: "runtime:r2" });
    await sending;

    assert.deepEqual(h.effects.filter(([kind]) => kind === "command"), [
      ["command", "runtime:r2", { type: "prompt", message: "after restart" }],
    ]);
    assert.deepEqual(h.requests.slice(1, 3), ["/api/agent/runtime%3Ar1", "/api/sessions/a/state"]);
  });
}

test("an expired runtime does not connect to a saved session the server cannot verify", async () => {
  const h = harness();
  h.replies.push(response({ running: false }), { ok: false, status: 404 });
  await assert.rejects(h.ensureEventsConnected("a"), /Runtime identity expired/);
  assert.equal(h.sources.length, 0);
});

for (const initialId of ["a", "b"]) {
  test(`expired OPEN ${initialId}→b stream reconnects through b before a prompt and delivers R2 output and UI`, async () => {
    const h = harness({ sessionId: initialId });
    const old = await openRuntime(h, initialId);
    h.replies.push(response({ running: false, state: { sessionId: "b" } }));
    let promptStarted = false;
    const sending = track(h.ensureEventsConnected(initialId).then(() => { promptStarted = true; }));
    await tick();
    assert.equal(old.readyState, 2, "expiry must close the old source even if it was OPEN");
    assert.equal(h.sources.length, 2, "expiry must reconnect instead of reusing old OPEN source");
    assert.equal(h.sources[1].url, "/api/agent/b/events");
    assert.equal(promptStarted, false);
    assert.equal(sending.status, "pending");
    const replacement = h.sources[1];
    replacement.open();
    await tick();
    assert.equal(promptStarted, false, "transport OPEN must not bypass the connected handshake");
    replacement.frame({ type: "connected", sessionId: "b", runtimeId: "runtime:r2" });
    await tick();
    assert.equal(sending.status, "fulfilled");
    assert.equal(promptStarted, true);
    assert.equal(h.bindings.runtimeIdRef.current, "runtime:r2");
    assert.equal(h.bindings.eventSourceRef.current, replacement);
    // The initial connected frame and the reconnected one each read usage too;
    // the expiry discovery itself must be exactly one read of the old runtime.
    assert.deepEqual(h.requests, ["/api/agent/runtime%3Ar1", "/api/agent/runtime%3Ar1", "/api/agent/runtime%3Ar2"]);
    assertOutputAndDialog(h, replacement);
  });
}

for (const initialId of ["a", "b"]) {
  test(`expiry ${initialId}→b settles an old pending handshake immediately`, async () => {
    const h = harness({ sessionId: initialId });
    const oldAttempt = track(h.connectEvents(initialId));
    const old = h.sources[0];
    h.followSessionIdentity("b", null);
    await tick();
    assert.equal(oldAttempt.status, "fulfilled", "cancellation must not wait for the five-second timeout");
    assert.equal(oldAttempt.value.status, "closed");
    assert.equal(old.readyState, 2);
    assert.equal(h.timers.size, 0, "cancelled attempt must clear its timeout");
    const ensuring = track(h.ensureEventsConnected("b"));
    assert.equal(h.sources.at(-1).url, "/api/agent/b/events");
    const replacement = h.sources.at(-1);
    replacement.open();
    replacement.frame({ type: "connected", sessionId: "b", runtimeId: "runtime:r2" });
    await tick();
    assert.equal(ensuring.status, "fulfilled");
    assert.equal(h.bindings.runtimeIdRef.current, "runtime:r2");
  });
}

for (const phase of ["pending", "open"]) {
  test(`same-runtime A→B relocation preserves the ${phase} source`, async () => {
    const h = harness();
    const connection = track(h.connectEvents("a"));
    const original = h.sources[0];
    if (phase === "open") {
      original.open();
      original.frame({ type: "connected", sessionId: "a", runtimeId: "runtime:r1" });
      await tick();
    }
    h.followSessionIdentity("b", "runtime:r1");
    assert.equal(h.bindings.eventSourceRef.current, original);
    assert.equal(original.closeCount, 0);
    const ensuring = track(h.ensureEventsConnected("b"));
    await tick();
    assert.equal(h.sources.length, 1);
    if (phase === "pending") {
      assert.equal(ensuring.status, "pending");
      original.open();
      original.frame({ type: "connected", sessionId: "b", runtimeId: "runtime:r1" });
      await tick();
    }
    assert.equal(connection.status, "fulfilled");
    assert.equal(ensuring.status, "fulfilled");
    assert.equal(h.bindings.sessionIdRef.current, "b");
    assert.equal(h.bindings.runtimeIdRef.current, "runtime:r1");
    assert.equal(original.closeCount, 0);
  });
}

for (const phase of ["pending", "open"]) {
  test(`direct R1→R2 replacement invalidates the ${phase} R1 source`, async () => {
    const h = harness({ sessionId: "b" });
    const connection = track(h.connectEvents("b"));
    const old = h.sources[0];
    if (phase === "open") {
      old.open();
      old.frame({ type: "connected", sessionId: "b", runtimeId: "runtime:r1" });
      await tick();
    }
    h.followSessionIdentity("b", "runtime:r2");
    await tick();
    assert.equal(old.readyState, 2);
    assert.equal(h.bindings.eventSourceRef.current, null);
    if (phase === "pending") {
      assert.equal(connection.status, "fulfilled");
      assert.equal(connection.value.status, "closed");
    }
    const ensuring = track(h.ensureEventsConnected("b"));
    await tick();
    const replacement = h.sources.at(-1);
    assert.equal(replacement.url, "/api/agent/runtime%3Ar2/events");
    replacement.open();
    replacement.frame({ type: "connected", sessionId: "b", runtimeId: "runtime:r2" });
    await tick();
    assert.equal(ensuring.status, "fulfilled");
  });
}

test("queued messages from a superseded source cannot change identity, stream output or dialogs", async () => {
  const h = harness();
  const old = await openRuntime(h);
  h.followSessionIdentity("b", "runtime:r2");
  const current = await openRuntime(h, "b", "runtime:r2");
  assertOutputAndDialog(h, current);
  const before = structuredClone(h.state);
  h.effects.length = 0;
  // Keep invoking the detached callback, as a queued browser delivery can do.
  old.frame({ type: "connected", sessionId: "a", runtimeId: "runtime:r1" });
  old.frame({ type: "session_changed", sessionId: "stale", runtimeId: "runtime:r1" });
  old.frame({ type: "agent_start" });
  old.frame({ type: "message_update", message: { role: "assistant", content: [{ type: "text", text: "stale" }] } });
  old.frame({ type: "extension_ui_request", method: "confirm", id: "stale", title: "Stale?" });
  assert.deepEqual(h.effects, []);
  assert.deepEqual(h.state, before);
  assert.equal(h.bindings.sessionIdRef.current, "b");
  assert.equal(h.bindings.runtimeIdRef.current, "runtime:r2");
  assert.equal(h.bindings.eventSourceRef.current, current);
});

test("a fresh canonical null→R2 handshake retains its own source", async () => {
  const h = harness({ sessionId: "b", runtimeId: null });
  const ensuring = track(h.ensureEventsConnected("b"));
  const current = h.sources[0];
  assert.equal(current.url, "/api/agent/b/events");
  current.open();
  current.frame({ type: "connected", sessionId: "b", runtimeId: "runtime:r2" });
  await tick();
  assert.equal(ensuring.status, "fulfilled");
  assert.equal(h.bindings.runtimeIdRef.current, "runtime:r2");
  assert.equal(h.bindings.eventSourceRef.current, current);
  assert.equal(h.bindings.eventSourceRuntimeIdRef.current, "runtime:r2");
  assert.equal(current.closeCount, 0);
});

for (const existingAttempt of [false, true]) {
  test(`${existingAttempt ? "pending reused" : "new"} OPEN stream times out without connected and never admits a prompt`, async () => {
    const h = harness({ sessionId: "b", runtimeId: null });
    if (existingAttempt) h.connectEvents("b");
    const ensuring = track(h.ensureEventsConnected("b"));
    await tick();
    const current = h.sources[0];
    current.open();
    h.runTimers(5_000);
    await tick();
    assert.notEqual(ensuring.status, "fulfilled", "OPEN without a connected frame cannot permit prompting");
    // A reused failed attempt may be retried once; that replacement must also
    // complete its own handshake rather than inheriting OPEN from the old one.
    if (ensuring.status === "pending") {
      assert.equal(h.sources.length, 2);
      h.sources[1].open();
      h.runTimers(5_000);
      await tick();
    }
    assert.equal(ensuring.status, "rejected");
    assert.equal(ensuring.error.name, "EventStreamConnectionError");
    assert.equal(ensuring.error.status, "timeout");
    assert.equal(h.bindings.eventSourceRef.current, null);
    assert.ok(h.sources.every((stream) => stream.readyState === 2));
  });
}

test("closeEvents immediately settles a pending attempt and clears all stream ownership", async () => {
  const h = harness();
  const pending = track(h.connectEvents("a"));
  h.closeEvents();
  await tick();
  assert.equal(pending.status, "fulfilled");
  assert.equal(pending.value.status, "closed");
  assert.equal(h.bindings.eventSourceRef.current, null);
  assert.equal(h.bindings.eventSourceSessionIdRef.current, null);
  assert.equal(h.bindings.eventSourceRuntimeIdRef.current, null);
  assert.equal(h.bindings.eventConnectionAttemptRef.current, null);
  assert.equal(h.timers.size, 0);
});

test("frames delivered after unmount are ignored even before source cleanup", async () => {
  const h = harness();
  const current = await openRuntime(h);
  h.effects.length = 0;
  h.bindings.mountedRef.current = false;
  current.frame({ type: "agent_start" });
  current.frame({ type: "message_update", message: { role: "assistant", content: [{ type: "text", text: "late" }] } });
  current.frame({ type: "extension_ui_request", method: "confirm", id: "late", title: "Late?" });
  assert.deepEqual(h.effects, []);
  assert.equal(h.state.stream.isStreaming, false);
  assert.equal(h.state.ExtensionDialog, null);
});

test("unmount cancels a pending ensure and cannot accept a queued connected frame", async () => {
  const h = harness({ sessionId: "b", runtimeId: null });
  const ensuring = track(h.ensureEventsConnected("b"));
  const current = h.sources[0];
  h.bindings.mountedRef.current = false;
  h.closeEvents();
  h.effects.length = 0;
  current.frame({ type: "connected", sessionId: "b", runtimeId: "runtime:r2" });
  await tick();
  assert.equal(ensuring.status, "rejected");
  assert.match(ensuring.error.message, /no longer active/);
  assert.equal(h.bindings.runtimeIdRef.current, null);
  assert.deepEqual(h.effects, []);
  assert.equal(h.timers.size, 0);
});

test("an ensure already awaiting R1 moves promptly to B after that handshake is cancelled", async () => {
  const h = harness();
  const oldAttempt = track(h.connectEvents("a"));
  const ensuring = track(h.ensureEventsConnected("a"));
  await tick();
  assert.equal(ensuring.status, "pending");
  assert.equal(h.sources.length, 1);
  h.followSessionIdentity("b", null);
  await tick();
  assert.equal(oldAttempt.status, "fulfilled");
  assert.equal(oldAttempt.value.status, "closed");
  assert.equal(h.sources.length, 2, "the awaiting ensure must continue without the old timeout");
  const current = h.sources[1];
  assert.equal(current.url, "/api/agent/b/events");
  assert.equal(ensuring.status, "pending");
  current.open();
  current.frame({ type: "connected", sessionId: "b", runtimeId: "runtime:r2" });
  await tick();
  assert.equal(ensuring.status, "fulfilled");
  assert.equal(h.bindings.runtimeIdRef.current, "runtime:r2");
  assert.equal(h.timers.size, 0);
});

test("an OPEN fire-and-forget source that timed out cannot satisfy a later ensure", async () => {
  const h = harness({ sessionId: "b", runtimeId: null });
  const attempt = track(h.connectEvents("b"));
  const old = h.sources[0];
  old.open();
  h.runTimers(5_000);
  await tick();
  assert.equal(attempt.status, "fulfilled");
  assert.equal(attempt.value.status, "timeout");
  const ensuring = track(h.ensureEventsConnected("b"));
  await tick();
  assert.equal(ensuring.status, "pending", "a timeout is not a completed connected handshake");
  assert.equal(h.sources.length, 2);
  assert.equal(old.readyState, 2);
  const current = h.sources[1];
  current.open();
  current.frame({ type: "connected", sessionId: "b", runtimeId: "runtime:r2" });
  await tick();
  assert.equal(ensuring.status, "fulfilled");
  assert.equal(h.bindings.runtimeIdRef.current, "runtime:r2");
});

for (const connectedAgain of [false, true]) {
  test(`recoverable error followed by OPEN ${connectedAgain ? "and connected reuses" : "alone cannot reuse"} the source`, async () => {
    const h = harness({ sessionId: "b" });
    const original = await openRuntime(h, "b");
    original.readyState = 0;
    original.onerror();
    original.open();
    if (connectedAgain) original.frame({ type: "connected", sessionId: "b", runtimeId: "runtime:r1" });
    const ensuring = track(h.ensureEventsConnected("b"));
    await tick();
    if (connectedAgain) {
      assert.equal(ensuring.status, "fulfilled");
      assert.equal(h.sources.length, 1);
      assert.equal(original.closeCount, 0);
    } else {
      assert.equal(ensuring.status, "pending", "a reconnect must establish a fresh connected handshake");
      assert.equal(h.sources.length, 2);
      assert.equal(original.readyState, 2);
      const current = h.sources[1];
      current.open();
      current.frame({ type: "connected", sessionId: "b", runtimeId: "runtime:r1" });
      await tick();
      assert.equal(ensuring.status, "fulfilled");
    }
  });
}

for (const transportOpen of [false, true]) {
  test(`state polling adopts its own ${transportOpen ? "OPEN" : "CONNECTING"} canonical stream and still waits for connected`, async () => {
    const h = harness({ sessionId: "b", runtimeId: null });
    let promptStarted = false;
    const sending = track(h.ensureEventsConnected("b").then(() => { promptStarted = true; }));
    const current = h.sources[0];
    if (transportOpen) current.open();
    const contextUsage = { percent: 20, contextWindow: 1000, tokens: 200 };
    h.replies.push(response({ running: true, state: { sessionId: "b", runtimeId: "runtime:r2", contextUsage } }));
    await h.refreshContextUsage("b");
    await tick();
    assert.equal(current.closeCount, 0, "the state poll must not cancel its own canonical connection");
    assert.equal(h.bindings.eventSourceRef.current, current);
    assert.equal(h.bindings.eventSourceRuntimeIdRef.current, "runtime:r2");
    assert.equal(h.bindings.runtimeIdRef.current, "runtime:r2");
    assert.deepEqual(h.state.ContextUsage, contextUsage, "the actual refresh callback must apply the state");
    assert.equal(sending.status, "pending");
    assert.equal(promptStarted, false);

    // A second poll is now addressed by R2. It must neither replace the source
    // nor count runtime discovery as a completed SSE handshake.
    h.replies.push(response({ running: true, state: { sessionId: "b", runtimeId: "runtime:r2", contextUsage } }));
    await h.refreshContextUsage("b");
    await tick();
    assert.deepEqual(h.requests, ["/api/agent/b", "/api/agent/runtime%3Ar2"]);
    assert.equal(h.sources.length, 1);
    assert.equal(current.closeCount, 0);
    assert.equal(sending.status, "pending");
    assert.equal(promptStarted, false);

    current.open();
    current.frame({ type: "connected", sessionId: "b", runtimeId: "runtime:r2" });
    await tick();
    assert.equal(sending.status, "fulfilled");
    assert.equal(promptStarted, true);
    assert.equal(h.bindings.eventSourceRef.current, current);
    assert.equal(h.sources.length, 1);
    assert.equal(h.timers.size, 0);
    assertOutputAndDialog(h, current);
  });
}

for (const [label, sourceId, selectedId, incomingId] of [
  ["a different source label", "a", "b", "b"],
  ["a newly selected session", "b", "c", "c"],
  ["a different incoming transcript", "b", "b", "c"],
]) {
  test(`state discovery cannot adopt a pending canonical source for ${label}`, async () => {
    const h = harness({ sessionId: "b", runtimeId: null });
    const connection = track(h.connectEvents(sourceId));
    const current = h.sources[0];
    h.bindings.sessionIdRef.current = selectedId;
    h.replies.push(response({ running: true, state: { sessionId: incomingId, runtimeId: "runtime:r2" } }));
    await h.refreshContextUsage(selectedId);
    await tick();
    assert.equal(connection.status, "fulfilled");
    assert.equal(connection.value.status, "closed");
    assert.equal(current.readyState, 2);
    assert.equal(h.bindings.eventSourceRef.current, null);
    assert.equal(h.bindings.runtimeIdRef.current, "runtime:r2");
    assert.equal(h.bindings.sessionIdRef.current, incomingId);
    assert.equal(h.timers.size, 0);
  });
}

for (const handshakeComplete of [false, true]) {
  test(`state discovery still invalidates a ${handshakeComplete ? "connected" : "pending"} source already bound to R1`, async () => {
    const h = harness({ sessionId: "b" });
    const connection = track(h.connectEvents("b"));
    const current = h.sources[0];
    if (handshakeComplete) {
      current.open();
      current.frame({ type: "connected", sessionId: "b", runtimeId: "runtime:r1" });
      await tick();
    }
    h.replies.push(response({ running: true, state: { sessionId: "b", runtimeId: "runtime:r2" } }));
    await h.refreshContextUsage("b");
    await tick();
    // A completed handshake reads usage on connect; the discovery read follows.
    assert.deepEqual(h.requests, handshakeComplete ? ["/api/agent/runtime%3Ar1", "/api/agent/runtime%3Ar1"] : ["/api/agent/runtime%3Ar1"]);
    assert.equal(current.readyState, 2);
    assert.equal(h.bindings.eventSourceRef.current, null);
    assert.equal(h.bindings.runtimeIdRef.current, "runtime:r2");
    assert.equal(connection.status, "fulfilled");
    assert.equal(connection.value.status, handshakeComplete ? "connected" : "closed");
  });
}

test("state discovery cannot adopt an unbound source whose pending handshake already timed out", async () => {
  const h = harness({ sessionId: "b", runtimeId: null });
  const connection = track(h.connectEvents("b"));
  const current = h.sources[0];
  current.open();
  h.runTimers(5_000);
  await tick();
  assert.equal(connection.value.status, "timeout");
  h.replies.push(response({ running: true, state: { sessionId: "b", runtimeId: "runtime:r2" } }));
  await h.refreshContextUsage("b");
  await tick();
  assert.equal(current.readyState, 2);
  assert.equal(h.bindings.eventSourceRef.current, null);
  assert.equal(h.bindings.runtimeIdRef.current, "runtime:r2");
});

test("a conflicting first handshake after R2 adoption cannot roll back identity or admit a prompt", async () => {
  const h = harness({ sessionId: "b", runtimeId: null });
  let promptStarted = false;
  const sending = track(h.ensureEventsConnected("b").then(() => { promptStarted = true; }));
  const current = h.sources[0];
  h.replies.push(response({ running: true, state: { sessionId: "b", runtimeId: "runtime:r2" } }));
  await h.refreshContextUsage("b");
  await tick();
  assert.equal(h.bindings.eventSourceRef.current, current, "R2 discovery must preserve the pending source");
  assert.equal(sending.status, "pending");
  h.effects.length = 0;
  current.open();
  current.frame({ type: "connected", sessionId: "b", runtimeId: "runtime:r1" });
  await tick();
  assert.equal(h.bindings.runtimeIdRef.current, "runtime:r2");
  assert.equal(current.readyState, 2);
  assert.notEqual(sending.status, "fulfilled");
  assert.equal(promptStarted, false);
  assert.deepEqual(h.effects, [], "a conflicting handshake must not reach the identity callback");
});

test("a source initially bound to R2 also rejects a conflicting first R1 handshake", async () => {
  const h = harness({ sessionId: "b", runtimeId: "runtime:r2" });
  let promptStarted = false;
  const sending = track(h.ensureEventsConnected("b").then(() => { promptStarted = true; }));
  await tick();
  const current = h.sources[0];
  assert.equal(current.url, "/api/agent/runtime%3Ar2/events");
  h.effects.length = 0;
  current.open();
  current.frame({ type: "connected", sessionId: "b", runtimeId: "runtime:r1" });
  await tick();
  assert.equal(h.bindings.runtimeIdRef.current, "runtime:r2");
  assert.equal(current.readyState, 2);
  assert.notEqual(sending.status, "fulfilled");
  assert.equal(promptStarted, false);
  assert.deepEqual(h.effects, []);
});

test("an adopted source still rejects its conflicting first frame after its promise timed out", async () => {
  const h = harness({ sessionId: "b", runtimeId: null });
  const connection = track(h.connectEvents("b"));
  const current = h.sources[0];
  current.open();
  h.replies.push(response({ running: true, state: { sessionId: "b", runtimeId: "runtime:r2" } }));
  await h.refreshContextUsage("b");
  await tick();
  assert.equal(h.bindings.eventSourceRef.current, current);
  h.runTimers(5_000);
  await tick();
  assert.equal(connection.value.status, "timeout");
  assert.equal(current.closeCount, 0);
  h.effects.length = 0;
  current.frame({ type: "connected", sessionId: "b", runtimeId: "runtime:r1" });
  await tick();
  assert.equal(h.bindings.runtimeIdRef.current, "runtime:r2");
  assert.equal(current.readyState, 2);
  assert.equal(h.bindings.eventSourceRef.current, null);
  assert.deepEqual(h.effects, []);

  const ensuring = track(h.ensureEventsConnected("b"));
  await tick();
  assert.equal(ensuring.status, "pending");
  const replacement = h.sources[1];
  assert.equal(replacement.url, "/api/agent/runtime%3Ar2/events");
  replacement.open();
  replacement.frame({ type: "connected", sessionId: "b", runtimeId: "runtime:r2" });
  await tick();
  assert.equal(ensuring.status, "fulfilled");
});

test("a canonical source can discover R3 on a later reconnect after accepting its first R2 handshake", async () => {
  const h = harness({ sessionId: "b", runtimeId: null });
  const connection = track(h.connectEvents("b"));
  const current = h.sources[0];
  h.replies.push(response({ running: true, state: { sessionId: "b", runtimeId: "runtime:r2" } }));
  await h.refreshContextUsage("b");
  await tick();
  assert.equal(h.bindings.eventSourceRef.current, current);
  current.open();
  current.frame({ type: "connected", sessionId: "b", runtimeId: "runtime:r2" });
  await tick();
  assert.equal(connection.value.status, "connected");
  current.readyState = 0;
  current.onerror();
  current.open();
  current.frame({ type: "connected", sessionId: "b", runtimeId: "runtime:r3" });
  await tick();
  assert.equal(h.bindings.runtimeIdRef.current, "runtime:r3");
  assert.equal(h.bindings.eventSourceRuntimeIdRef.current, "runtime:r3");
  assert.equal(h.bindings.eventSourceRef.current, current);
  assert.equal(current.closeCount, 0);
  const ensuring = track(h.ensureEventsConnected("b"));
  await tick();
  assert.equal(ensuring.status, "fulfilled");
  assert.equal(h.sources.length, 1);
});

test("the first prompt after cold connect renders once when history beats its SSE event", async () => {
  const h = harness({ runtimeId: null });
  const first = h.handleSend("repeat me");
  assert.equal(h.state.Messages.length, 1, "the pending send is visible before the handshake");
  const stream = h.sources[0];
  stream.open();
  stream.frame({ type: "connected", sessionId: "a", runtimeId: "runtime:r1" });
  await first;

  const saved = { role: "user", content: [{ type: "text", text: "repeat me" }], timestamp: 100 };
  h.replies.push(response({
    sessionId: "a", runtimeId: "runtime:r1", leafId: "first",
    context: { messages: [saved], entryIds: ["first"] },
  }));
  await h.loadTranscript("a");
  stream.frame({ type: "message_end", message: saved });
  assert.deepEqual(h.state.Messages, [saved]);

  stream.frame({ type: "agent_end", isTerminal: true });
  stream.frame({ type: "prompt_done" });
  await h.handleSend("repeat me");
  const repeated = { ...saved, timestamp: 200 };
  stream.frame({ type: "message_end", message: repeated });
  assert.deepEqual(h.state.Messages, [saved, repeated], "a second submission of the same text is a second bubble");
  assert.deepEqual(h.effects.filter(([kind]) => kind === "command"), [
    ["command", "runtime:r1", { type: "prompt", message: "repeat me" }],
    ["command", "runtime:r1", { type: "prompt", message: "repeat me" }],
  ]);
});

test("terminal SDK completion returns to send immediately and idle reconciliation cannot notify twice", async () => {
  const h = harness();
  h.bindings.rpcPromptPendingRef.current = true;
  h.handleAgentEvent({ type: "agent_start" });
  h.handleAgentEvent(toClientAgentEvent({ type: "agent_end", isTerminal: true, messages: [] }));
  h.handleAgentEvent({ type: "prompt_done" });
  assert.equal(h.state.AgentRunning, false, "the composer must return to send without a poll");
  assert.equal(h.bindings.sdkAgentActiveRef.current, false);
  assert.equal(h.effects.filter(([kind]) => kind === "completion").length, 1);
  h.replies.push(response({ running: false, state: { isStreaming: false, isPromptRunning: false } }));
  await h.reconcileAgentState("a");
  await h.finishPromptWithoutStream("a");
  h.handleAgentEvent({ type: "prompt_done" });
  assert.equal(h.effects.filter(([kind]) => kind === "completion").length, 1);
});

test("a newer continuation remains busy when the original prompt completes", () => {
  const h = harness();
  h.bindings.rpcPromptPendingRef.current = true;
  h.handleAgentEvent({ type: "agent_start" });
  h.handleAgentEvent(toClientAgentEvent({ type: "agent_end", isTerminal: true, messages: [] }));
  h.handleAgentEvent({ type: "agent_start" });
  h.handleAgentEvent({ type: "prompt_done" });
  assert.equal(h.state.AgentRunning, true);
  h.handleAgentEvent(toClientAgentEvent({ type: "agent_end", isTerminal: true, messages: [] }));
  assert.equal(h.state.AgentRunning, false);
  assert.equal(h.effects.filter(([kind]) => kind === "completion").length, 2);
});

test("non-terminal SDK ends do not settle or notify an extension run", () => {
  const h = harness();
  h.handleAgentEvent({ type: "agent_start" });
  h.handleAgentEvent(toClientAgentEvent({ type: "agent_end", isTerminal: false, messages: [] }));
  assert.equal(h.state.AgentRunning, true);
  assert.equal(h.effects.filter(([kind]) => kind === "completion").length, 0);
  h.handleAgentEvent({ type: "agent_start" });
  h.handleAgentEvent(toClientAgentEvent({ type: "agent_end", isTerminal: true, messages: [] }));
  assert.equal(h.state.AgentRunning, false);
  assert.equal(h.effects.filter(([kind]) => kind === "completion").length, 1);
});

test("a stopped prompt returns to send without announcing a successful completion", () => {
  const h = harness();
  h.bindings.rpcPromptPendingRef.current = true;
  h.handleAgentEvent({ type: "agent_start" });
  h.handleAgentEvent(toClientAgentEvent({ type: "agent_end", isTerminal: true, aborted: true, messages: [] }));
  h.handleAgentEvent({ type: "prompt_done", aborted: true });
  assert.equal(h.state.AgentRunning, false);
  assert.deepEqual(h.effects.filter(([kind]) => kind === "completion"), [
    ["completion", { aborted: true, sessionId: "a" }],
  ]);
});

test("connected reconciles a device that was away: answered asks leave, open runs show running", () => {
  const h = harness();
  const ask = { type: "extension_ui_request", method: "confirm", title: "Continue?", message: "Approve this step" };
  h.handleAgentEvent({ ...ask, id: "ask-1" });
  assert.equal(h.state.ExtensionDialog?.id, "ask-1");
  // The other device answered ask-1 while this one was disconnected; the server
  // now holds only ask-2, and replays it right after this event.
  h.handleAgentEvent({
    type: "connected", sessionId: "a", runtimeId: "runtime:r1", isStreaming: true, pendingExtensionUiIds: ["ask-2"],
  });
  assert.equal(h.state.ExtensionDialog, null, "an ask answered elsewhere must leave this screen");
  assert.equal(h.state.AgentRunning, true, "a run in progress must show as running on connect");
  h.handleAgentEvent({ ...ask, id: "ask-2" });
  assert.equal(h.state.ExtensionDialog?.id, "ask-2");
});

test("several open custom views stay reachable: a repaint keeps its place and a close removes only its own", () => {
  const h = harness();
  const view = (id, ...lines) => ({ type: "extension_ui_request", method: "custom", id, lines });
  h.handleAgentEvent(view("main", "main v1"));
  h.handleAgentEvent(view("overlay", "overlay"));
  h.handleAgentEvent(view("main", "main v2"));
  assert.deepEqual(h.state.ExtensionCustomUis.map((request) => [request.id, request.lines[0]]), [
    ["main", "main v2"],
    ["overlay", "overlay"],
  ]);

  h.handleAgentEvent({ ...view("main"), lines: [], closed: true });
  assert.deepEqual(h.state.ExtensionCustomUis.map((request) => request.id), ["overlay"]);

  // The server no longer holds the overlay after a reconnect.
  h.handleAgentEvent({ type: "connected", sessionId: "a", runtimeId: "runtime:r1", pendingExtensionUiIds: [] });
  assert.deepEqual(h.state.ExtensionCustomUis, []);
});

test("the next model turn waits through delivered input and clears when its reply ends", async () => {
  const h = harness();
  const stream = await openRuntime(h);
  stream.frame({ type: "agent_start" });
  const reply = { role: "assistant", provider: "test", model: "test", content: [] };
  stream.frame({ type: "message_start", message: reply });
  stream.frame({ type: "message_end", message: reply });
  assert.equal(h.state.AgentPhase, null);
  stream.frame({ type: "turn_start" });
  stream.frame({ type: "message_start", message: { role: "user" } });
  stream.frame({ type: "message_end", message: { role: "user", content: "steer here" } });
  assert.deepEqual(h.state.AgentPhase, { kind: "waiting_model" });
  assert.equal(h.state.stream.streamingMessage, null);
  stream.frame({ type: "message_start", message: reply });
  assert.equal(h.state.AgentPhase, null);
  assert.deepEqual(h.state.stream.streamingMessage, reply);
});

test("a tool queued behind a finished one keeps the batch out of waiting for the model", async () => {
  const h = harness();
  const stream = await openRuntime(h);
  stream.frame({ type: "agent_start" });
  const call = (id, name) => ({ type: "toolCall", id, name, arguments: {} });
  stream.frame({ type: "message_end", message: { role: "assistant", provider: "test", model: "test", stopReason: "toolUse", content: [call("r", "read"), call("e", "edit")] } });
  stream.frame({ type: "tool_execution_start", toolCallId: "r", toolName: "read" });
  stream.frame({ type: "tool_execution_end", toolCallId: "r", toolName: "read", result: { content: [] } });
  assert.deepEqual(h.state.AgentPhase, { kind: "queued_tools", tools: [{ id: "e", name: "edit" }] });
  stream.frame({ type: "tool_execution_start", toolCallId: "e", toolName: "edit" });
  stream.frame({ type: "tool_execution_end", toolCallId: "e", toolName: "edit", result: { content: [] } });
  assert.deepEqual(h.state.AgentPhase, { kind: "waiting_model" });
});

test("a reply's live cache-miss marker comes beside it and stays on the appended message", async () => {
  const h = harness();
  const stream = await openRuntime(h);
  stream.frame({ type: "agent_start" });
  const reply = { role: "assistant", provider: "test", model: "test", content: [{ type: "text", text: "done" }] };
  const miss = { kind: "cache_miss", reprocessedTokens: 41_300 };
  stream.frame({ type: "message_end", message: reply, transcriptNotices: [miss] });
  stream.frame({ type: "message_end", message: { ...reply, content: [{ type: "text", text: "warm" }] } });
  assert.deepEqual(h.state.Messages.map((message) => message.transcriptNotices), [[miss], undefined]);
});


test("an unrelated agent start does not confirm an uncertain prompt", () => {
  const h = harness();
  const pending = {
    runId: 1, sid: "a", text: "lost response", draftKey: "a",
    bubble: { role: "user", content: "lost response" }, lastEntryId: null, previousCount: 0,
  };
  h.bindings.pendingRecoveryRef.current = pending;
  h.handleAgentEvent({ type: "agent_start" });
  assert.equal(h.bindings.pendingRecoveryRef.current, pending);
  assert.equal(h.bindings.landedPromptRunIdRef.current, null);
});
for (const delivered of [false, true]) {
  test(`an unconfirmed prompt is ${delivered ? "recognized in the transcript" : "returned without resending"}`, async () => {
    const h = harness();
    const bubble = { role: "user", content: "lost response", timestamp: 1 };
    h.bindings.pendingRecoveryRef.current = {
      runId: 1, sid: "a", text: "lost response", draftKey: "a", bubble,
      lastEntryId: "before", previousCount: 0,
    };
    h.bindings.recoveryReadRef.current = {
      requestId: 1,
      data: { context: {
        entryIds: delivered ? ["before", "after"] : ["before"],
        messages: delivered ? [{ role: "assistant", content: [] }, { role: "user", content: "lost response" }] : [{ role: "assistant", content: [] }],
      } },
    };
    await h.finishPromptWithoutStream("a", 1);
    const restored = h.effects.filter(([kind]) => kind === "restore");
    assert.equal(restored.length, delivered ? 0 : 1);
    if (!delivered) {
      assert.deepEqual(restored[0], ["restore", "lost response", undefined, "a"]);
      assert.ok(h.effects.some(([kind, notice]) => kind === "notice" && notice.type === "warning"));
    }
    assert.equal(h.effects.some(([kind]) => kind === "command"), false);
  });
}

for (const completion of ["idle poll after deadline", "prompt_done during polling"]) {
  test(`a delivered prompt stays out of the draft: ${completion}`, async () => {
    let now = 0;
    const text = "lost response";
    const saved = { role: "user", content: text, timestamp: 1 };
    const h = harness({ runtimeId: null, overrides: {
      Date: { now: () => now },
      sendAgentCommand: async () => { throw new TypeError("connection lost"); },
      loadSession: (...args) => h.loadTranscript(...args),
    } });
    const sending = h.handleSend(text);
    const stream = h.sources[0];
    stream.open();
    stream.frame({ type: "connected", sessionId: "a", runtimeId: "runtime:r1" });
    await sending;
    h.replies.push(response({ running: true, state: { isPromptRunning: true } }));
    h.runTimers(800);
    await tick();

    let releaseHistory;
    const history = new Promise((resolve) => { releaseHistory = resolve; });
    if (completion === "prompt_done during polling") {
      h.replies.push(history);
      stream.frame({ type: "prompt_done" });
    } else {
      now += 21_000;
    }
    h.runTimers(600);
    await tick();
    assert.deepEqual(h.state.Messages.map((message) => message.content), [text]);
    assert.equal(h.effects.some(([kind]) => kind === "restore"), false);

    if (completion === "idle poll after deadline") {
      h.replies.push(response({ running: false }), history);
    }
    const settled = completion === "idle poll after deadline" ? h.reconcileAgentState("a") : null;
    releaseHistory(response({ sessionId: "a", leafId: "sent", context: { messages: [saved], entryIds: ["sent"] } }));
    await settled;
    await tick();
    assert.deepEqual(h.state.Messages, [saved]);
    assert.equal(h.bindings.pendingRecoveryRef.current, null);
    assert.equal(h.effects.some(([kind]) => kind === "restore"), false);
  });
}

for (const text of ["!pwd", "!!pwd", "/example"]) {
  test(`a confirmed rejection returns ${text} to the originating draft`, async () => {
    const h = harness({ runtimeId: null, overrides: {
      sendAgentCommand: async () => { throw new AgentCommandError("command refused", 409, "prompt_rejected", false); },
    } });
    const sending = h.handleSend(text);
    if (text.startsWith("/")) {
      h.sources[0].open();
      h.sources[0].frame({ type: "connected", sessionId: "a", runtimeId: "runtime:r1" });
    }
    await sending;
    assert.deepEqual(h.effects.filter(([kind]) => kind === "restore"), [["restore", text, undefined, "a"]]);
    assert.deepEqual(h.state.Messages, []);
  });
}

const noConsole = { error() {} };
const noticesOf = (h) => h.effects.filter(([kind]) => kind === "notice").map(([, notice]) => notice);

test("/fork forks from the latest entry, hands the new session to the shell and reports it", async () => {
  const commands = [];
  const h = harness({ overrides: { console: noConsole, sendAgentCommand: async (_id, command) => { commands.push(command); return { newSessionId: "b" }; } } });
  const result = await h.handleBuiltinSlashCommand("/fork");
  assert.deepEqual(commands, [{ type: "fork" }]);
  assert.deepEqual(h.effects.filter(([kind]) => kind === "identity"), [["identity", "b"]]);
  assert.deepEqual(result, { handled: true, message: "Forked a new session" });
  assert.deepEqual(noticesOf(h), [{ type: "success", message: "Forked a new session" }]);
  assert.equal(h.state.ForkingEntryId, null);
});

test("a fork from a transcript entry marks that entry while it runs and sends its id", async () => {
  const commands = [];
  let markedWhileRunning;
  const h = harness({ overrides: { console: noConsole, sendAgentCommand: async (_id, command) => {
    commands.push(command);
    markedWhileRunning = h.state.ForkingEntryId;
    return { newSessionId: "b" };
  } } });
  assert.deepEqual(await h.handleFork("entry-7"), { forked: true });
  assert.deepEqual(commands, [{ type: "fork", entryId: "entry-7" }]);
  assert.equal(markedWhileRunning, "entry-7");
  assert.equal(h.state.ForkingEntryId, null);
});

test("a fork that is cancelled, fails, or has nowhere to start reports why and never navigates", async () => {
  const cancelled = harness({ overrides: { console: noConsole, sendAgentCommand: async () => ({ cancelled: true }) } });
  assert.deepEqual(await cancelled.handleBuiltinSlashCommand("/fork"), { handled: true, error: "Fork was cancelled" });

  const failing = harness({ overrides: { console: noConsole, sendAgentCommand: async () => { throw new Error("worker down"); } } });
  assert.deepEqual(await failing.handleBuiltinSlashCommand("/fork"), { handled: true, error: "worker down" });
  assert.equal(failing.state.ForkingEntryId, null, "a failed fork must not leave the entry marked");

  const commands = [];
  const noSession = harness({ sessionId: null, overrides: { sendAgentCommand: async (_id, command) => { commands.push(command); } } });
  assert.deepEqual(await noSession.handleBuiltinSlashCommand("/fork"), { handled: true, error: "No active session to fork" });

  const busy = harness({ overrides: { sendAgentCommand: async (_id, command) => { commands.push(command); } } });
  busy.bindings.bashRunningRef.current = true;
  assert.deepEqual(await busy.handleFork(), { forked: false, error: "Cannot fork while a shell command is running" });

  assert.deepEqual(commands, []);
  for (const h of [cancelled, failing, noSession, busy]) assert.deepEqual(h.effects.filter(([kind]) => kind === "identity"), []);
});

test("/compact handoff keeps the composer busy while the command runs, forwards the focus and reloads the transcript in place", async () => {
  const commands = [];
  const loads = [];
  let busyDuringCommand;
  const h = harness({ overrides: {
    sendAgentCommand: async (_id, command) => {
      commands.push(command);
      busyDuringCommand = [h.state.AgentRunning, h.bindings.agentRunningRef.current];
      return {};
    },
    loadSession: async (...args) => { loads.push(args); return true; },
  } });
  await openRuntime(h);
  const result = await h.handleBuiltinSlashCommand("/compact handoff auth refactor");
  assert.deepEqual(commands, [{ type: "compact", mode: "handoff", customInstructions: "auth refactor" }]);
  assert.deepEqual(busyDuringCommand, [true, true]);
  assert.deepEqual(loads, [["a", true]]);
  assert.deepEqual(result, { handled: true, message: "Context handed off and compacted in place" });
  assert.equal(h.state.AgentRunning, false);
  assert.equal(h.bindings.agentRunningRef.current, false);
  assert.equal(h.state.AgentPhase, null);
  assert.equal(h.effects.some(([kind]) => kind === "promote"), true);
  assert.deepEqual(h.effects.filter(([kind]) => kind === "grace"), [["grace", "a"]]);
});

test("/handoff and /compact:handoff run the handoff controls; /handoff keeps a mode word as focus", async () => {
  for (const [text, customInstructions] of [
    ["/handoff", undefined],
    ["/handoff soft keep the plan", "soft keep the plan"],
    ["/handoff:keep the plan", "keep the plan"],
    ["/compact:handoff keep the plan", "keep the plan"],
  ]) {
    const commands = [];
    const h = harness({ overrides: { sendAgentCommand: async (_id, command) => { commands.push(command); return {}; } } });
    await openRuntime(h);
    const result = await h.handleBuiltinSlashCommand(text);
    assert.deepEqual(commands, [{ type: "compact", mode: "handoff", ...(customInstructions ? { customInstructions } : {}) }], text);
    assert.deepEqual(result, { handled: true, message: "Context handed off and compacted in place" }, text);
  }
});

test("/compact snapcompact with focus is refused with omp's usage error before any session or command is touched", async () => {
  const commands = [];
  let created = 0;
  const h = harness({ overrides: {
    sendAgentCommand: async (_id, command) => { commands.push(command); return {}; },
    ensureNewSession: async () => { created += 1; return "b"; },
  } });
  await openRuntime(h);
  const error = "/compact snapcompact does not take focus instructions (it archives history without an LLM summary).";
  assert.deepEqual(await h.handleBuiltinSlashCommand("/compact snapcompact only the auth work"), { handled: true, error });
  assert.deepEqual(await h.handleBuiltinSlashCommand("/compact:snapcompact only the auth work"), { handled: true, error });
  assert.deepEqual(commands, []);
  assert.equal(created, 0);
  assert.equal(h.state.IsCompacting, undefined);
  assert.deepEqual(h.effects.filter(([kind]) => kind === "notice").map(([, notice]) => notice), [{ type: "error", message: error }, { type: "error", message: error }]);
});

test("a handoff is refused while the session is busy, and a cancelled or failed one releases the composer without reloading", async () => {
  const commands = [];
  const loads = [];
  const overrides = { sendAgentCommand: async (_id, command) => { commands.push(command); return { cancelled: true }; }, loadSession: async (...args) => { loads.push(args); return true; } };

  const busy = harness({ overrides });
  busy.bindings.agentRunningRef.current = true;
  assert.deepEqual(await busy.runHandoff("a"), { error: "Cannot hand off while the session is busy" });
  assert.deepEqual(commands, []);

  const cancelled = harness({ overrides });
  await openRuntime(cancelled);
  assert.deepEqual(await cancelled.runHandoff("a"), { error: "Handoff cancelled" });
  assert.equal(cancelled.state.AgentRunning, false);

  const failing = harness({ overrides: { ...overrides, sendAgentCommand: async () => { throw new Error("model unavailable"); } } });
  await openRuntime(failing);
  assert.deepEqual(await failing.handleBuiltinSlashCommand("/compact handoff"), { handled: true, error: "model unavailable" });
  assert.equal(failing.state.AgentRunning, false);
  assert.equal(failing.bindings.agentRunningRef.current, false);
  assert.deepEqual(loads, []);
});

test("a run that is only a handoff still counts as busy when the state is reconciled, and an idle one settles", async () => {
  const handoff = harness();
  handoff.bindings.agentRunningRef.current = true;
  handoff.replies.push(response({ running: true, state: { sessionId: "a", runtimeId: "runtime:r1", isHandoffRunning: true } }));
  await handoff.reconcileAgentState("a");
  assert.equal(handoff.bindings.agentRunningRef.current, true);
  assert.equal(handoff.effects.filter(([kind]) => kind === "completion").length, 0);

  const idle = harness();
  idle.bindings.agentRunningRef.current = true;
  idle.replies.push(response({ running: true, state: { sessionId: "a", runtimeId: "runtime:r1" } }));
  await idle.reconcileAgentState("a");
  assert.equal(idle.bindings.agentRunningRef.current, false);
});

test("a finished subagent stays in the history when a later state refresh no longer lists it", async () => {
  const h = harness();
  const lifecycle = (payload) => h.handleAgentEvent({ type: "subagent_lifecycle", payload });
  lifecycle({ id: "s1", index: 0, agent: "explore", status: "started" });
  h.handleAgentEvent({ type: "subagent_progress", payload: { progress: { id: "s1", index: 0, agent: "explore", status: "running" } } });
  lifecycle({ id: "s1", status: "completed" });
  const finished = h.state.Subagents.find((subagent) => subagent.id === "s1");
  assert.equal(finished.status, "completed");
  assert.equal(finished.agent, "explore", "a terminal frame without a name keeps the one it started with");
  assert.equal(finished.progress.status, "completed");

  h.bindings.agentRunningRef.current = true;
  h.replies.push(response({ running: true, state: { sessionId: "a", runtimeId: "runtime:r1", isStreaming: true, subagents: [] } }));
  await h.reconcileAgentState("a");
  assert.deepEqual(h.state.Subagents.map((subagent) => [subagent.id, subagent.status]), [["s1", "completed"]]);
});

test("pausing follow keeps the flag and the ref in step, and resuming scrolls smoothly to the bottom", () => {
  const h = harness();
  h.setAutoFollow(false);
  assert.equal(h.bindings.completionScrollAllowedRef.current, false);
  assert.equal(h.state.AutoFollowPaused, true);

  h.resumeAutoFollow();
  assert.equal(h.bindings.completionScrollAllowedRef.current, true);
  assert.equal(h.state.AutoFollowPaused, false);
  assert.equal(h.bindings.userScrollIntentUntilRef.current, 0, "the resume's own scroll must not read as the user scrolling away");
  assert.deepEqual(h.effects.filter(([kind]) => kind === "scrollTo"), [["scrollTo", { top: 900, behavior: "smooth" }]]);
});

test("only blocking extension requests ask the shell for attention", () => {
  const h = harness();
  h.handleAgentEvent({ type: "extension_ui_request", id: "n", method: "notify", message: "fyi" });
  h.handleAgentEvent({ type: "extension_ui_request", id: "w", method: "setStatus", statusKey: "k", statusText: "x" });
  assert.deepEqual(h.effects.filter(([kind]) => kind === "attention"), []);
  const confirm = { type: "extension_ui_request", id: "c", method: "confirm", title: "Run?", message: "Details" };
  h.handleAgentEvent(confirm);
  assert.deepEqual(h.effects.filter(([kind]) => kind === "attention"), [["attention", confirm]]);
});

test("the count of queued blocking dialogs follows the server's events and every connected frame", () => {
  const h = harness();
  assert.equal(h.state.QueuedExtensionDialogs, 0);
  h.handleAgentEvent({ type: "extension_ui_queue", queued: 2 });
  assert.equal(h.state.QueuedExtensionDialogs, 2);
  h.handleAgentEvent({ type: "extension_ui_queue", queued: 1 });
  assert.equal(h.state.QueuedExtensionDialogs, 1);
  h.handleAgentEvent({ type: "extension_ui_queue", queued: 0 });
  assert.equal(h.state.QueuedExtensionDialogs, 0);

  // A reconnect starts from what the server holds now, in either direction.
  h.handleAgentEvent({ type: "connected", sessionId: "a", runtimeId: "runtime:r1", pendingExtensionUiIds: [], queuedExtensionUiCount: 3 });
  assert.equal(h.state.QueuedExtensionDialogs, 3);
  h.handleAgentEvent({ type: "connected", sessionId: "a", runtimeId: "runtime:r1", pendingExtensionUiIds: [], queuedExtensionUiCount: 0 });
  assert.equal(h.state.QueuedExtensionDialogs, 0);

  // A malformed count never leaves a hint on screen.
  h.handleAgentEvent({ type: "extension_ui_queue", queued: 2 });
  h.handleAgentEvent({ type: "extension_ui_queue" });
  assert.equal(h.state.QueuedExtensionDialogs, 0);
});

test("a session_changed frame leaves the queued dialog count alone", () => {
  const h = harness();
  h.handleAgentEvent({ type: "extension_ui_queue", queued: 2 });
  h.handleAgentEvent({ type: "session_changed", sessionId: "a", runtimeId: "runtime:r1" });
  assert.equal(h.state.QueuedExtensionDialogs, 2);
});

test("a reconnect re-reads the session only when a message ended while no stream reached the tab", () => {
  const loads = [];
  const h = harness({ overrides: { loadSession: async (id) => { loads.push(id); } } });
  const connect = (messageEndSeq, runtimeId = "runtime:r1") => h.handleAgentEvent({ type: "connected", sessionId: "a", runtimeId, messageEndSeq });

  connect(3);
  assert.deepEqual(loads, [], "the first frame of a runtime only sets the count");

  // Messages the stream delivered keep the count in step, also once the run no longer shows them.
  h.bindings.agentRunningRef.current = true;
  h.handleAgentEvent({ type: "message_end", message: { role: "assistant", content: [] }, messageEndSeq: 4 });
  h.bindings.agentRunningRef.current = false;
  h.handleAgentEvent({ type: "message_end", message: { role: "assistant", content: [] }, messageEndSeq: 5 });
  connect(5);
  assert.deepEqual(loads, [], "a reconnect with nothing missed keeps the transcript");

  connect(8);
  assert.deepEqual(loads, ["a"], "messages 6 to 8 never reached the tab");
  connect(8);
  assert.deepEqual(loads, ["a"], "the count the reload covered is not read twice");

  connect(1, "runtime:r2");
  assert.deepEqual(loads, ["a"], "another runtime starts its own count");
});
