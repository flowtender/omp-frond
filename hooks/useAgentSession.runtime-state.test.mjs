import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import ts from "typescript";

const source = await readFile(new URL("./useAgentSession.ts", import.meta.url), "utf8");
const ast = ts.createSourceFile("useAgentSession.ts", source, ts.ScriptTarget.Latest, true);
const callbacks = new Map();
function collect(node) {
  if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name)
    && node.initializer && ts.isCallExpression(node.initializer)
    && node.initializer.expression.getText(ast) === "useCallback") {
    callbacks.set(node.name.text, node.initializer.arguments[0].getText(ast));
  }
  ts.forEachChild(node, collect);
}
collect(ast);

// Execute the production callbacks, stripping only TypeScript syntax. Network,
// React setters and browser storage are doubles; no copy of the guard logic.
function callback(name, bindings) {
  assert.ok(callbacks.has(name), `Missing callback: ${name}`);
  const { outputText } = ts.transpileModule(`const callback = ${callbacks.get(name)};`, {
    compilerOptions: { target: ts.ScriptTarget.ES2022 },
  });
  return new Function(...Object.keys(bindings), `${outputText}\nreturn callback;`)(...Object.values(bindings));
}

const response = (data) => ({ ok: true, json: async () => data });
const live = (runtimeId = "runtime:r2") => ({ sessionId: "b", runtimeId, isStreaming: true });
const deferred = () => {
  let resolve;
  const promise = new Promise((done) => { resolve = done; });
  return { promise, resolve };
};

function harness() {
  const effects = [];
  const continuation = { current: { sessionId: "b", runtimeId: "runtime:r1" } };
  const bindings = {
    mountedRef: { current: true },
    sessionIdRef: { current: "b" },
    runtimeIdRef: { current: "runtime:r1" },
    identityDraftKeyRef: { current: "b" },
    contextRequestRef: { current: 0 },
    eventSourceRef: { current: null },
    eventSourceSessionIdRef: { current: "b" },
    eventSourceRuntimeIdRef: { current: "runtime:r1" },
    closeEvents: () => {},
    historyRequestRef: { current: 0 },
    recoveryReadRef: { current: null },
    landedPromptRunIdRef: { current: null },
    pendingRecoveryRef: { current: null },
    composerEventRevisionRef: { current: 0 },
    applyComposer: (snapshot) => effects.push(["composer", snapshot]),
    isNew: false,
    refreshContextUsage: () => {},
    contextUsageRequestIdRef: { current: 0 },
    promptRunIdRef: { current: 1 },
    bashRecoveryIdRef: { current: 0 },
    agentRunningRef: { current: true },
    bashRunningRef: { current: true },
    modelSwitchPendingRef: { current: false },
    opts: {},
    onSessionForked: (...args) => effects.push(["identity", ...args]),
    rememberSessionContinuation: (sessionId, runtimeId) => { continuation.current = { sessionId, runtimeId }; },
    clearSessionContinuation: (_sessionId, runtimeId) => {
      if (continuation.current?.runtimeId === runtimeId) continuation.current = null;
      effects.push(["clear", runtimeId]);
    },
    normalizeQueuedMessages: (queue) => queue ?? { steering: [], followUp: [] },
    mergeSubagentSnapshots: (_current, incoming) => incoming,
    finishPromptWithoutStream: async (...args) => effects.push(["finish", ...args]),
    loadSession: async (...args) => effects.push(["history", ...args]),
    dispatch: (...args) => effects.push(["dispatch", ...args]),
    delay: async () => {},
    agentStatusUrl: (id) => `/api/agent/${encodeURIComponent(id)}?systemPrompt=0`,
    onAgentEnd: () => {},
    onToolEnd: () => {},
    PROMPT_SETTLE_INITIAL_DELAY_MS: 1,
    PROMPT_SETTLE_POLL_MS: 1,
    PROMPT_SETTLE_MAX_MS: 1000,
    BASH_STATE_RECONCILE_MS: 1,
  };
  for (const name of ["Loading", "Data", "ActiveLeafId", "Messages", "EntryIds", "Error",
    "ContextUsage", "PromptCache", "CurrentModelOverride", "SystemPrompt", "ThinkingLevel", "EffectiveThinkingLevel",
    "ExtensionStatuses", "ExtensionWidgets", "QueuedMessages", "Subagents", "BackgroundJobs", "TodoPhases", "IsCompacting",
    "AgentPhase", "RetryInfo", "GoalStatus", "BashRunning", "PendingBash", "ActiveToolResults"]) {
    bindings[`set${name}`] = (...args) => effects.push([name, ...args]);
  }
  bindings.followSessionIdentity = callback("followSessionIdentity", bindings);
  bindings.followRuntimeState = callback("followRuntimeState", bindings);
  return { bindings, effects, continuation };
}

function installNewRuntime(h) {
  assert.equal(h.bindings.followRuntimeState(live(), "b", "runtime:r1"), false);
  h.effects.length = 0;
}

function assertNewRuntime(h) {
  assert.equal(h.bindings.runtimeIdRef.current, "runtime:r2");
  assert.deepEqual(h.continuation.current, { sessionId: "b", runtimeId: "runtime:r2" });
  assert.equal(h.effects.some(([kind]) => kind === "clear" || kind === "identity"), false);
}

for (const [label, state] of [
  ["tombstone", { sessionId: "b" }],
  ["old live identity", { sessionId: "b", runtimeId: "runtime:r1" }],
  ["missing state", undefined],
]) {
  test(`rejects a superseded runtime's ${label}`, () => {
    const h = harness();
    installNewRuntime(h);
    assert.equal(h.bindings.followRuntimeState(state, "b", "runtime:r1"), true);
    assertNewRuntime(h);
  });
}

test("accepts owned expiry, reopening and same-runtime relocation", () => {
  const h = harness();
  assert.equal(h.bindings.followRuntimeState({ sessionId: "c", runtimeId: "runtime:r1" }, "b", "runtime:r1"), false);
  assert.equal(h.bindings.sessionIdRef.current, "c");
  assert.equal(h.bindings.followRuntimeState({ sessionId: "c" }, "c", "runtime:r1"), false);
  assert.equal(h.bindings.runtimeIdRef.current, null);
  assert.equal(h.continuation.current, null);
  assert.equal(h.bindings.followRuntimeState({ sessionId: "c", runtimeId: "runtime:r2" }, "c", null), false);
  assert.deepEqual(h.continuation.current, { sessionId: "c", runtimeId: "runtime:r2" });
});

test("ignores responses after unmount or another session selection", () => {
  for (const change of [(b) => { b.mountedRef.current = false; }, (b) => { b.sessionIdRef.current = "other"; }]) {
    const h = harness();
    change(h.bindings);
    assert.equal(h.bindings.followRuntimeState(live(), "b", "runtime:r1"), true);
    assert.equal(h.bindings.runtimeIdRef.current, "runtime:r1");
    assert.deepEqual(h.effects, []);
  }
});

test("mount history loading drops the entire stale state response", async () => {
  const h = harness();
  const pending = deferred();
  const requested = deferred();
  h.bindings.fetch = async (url) => {
    if (url.startsWith("/api/sessions/")) return response({
      sessionId: "b", runtimeId: "runtime:r1", leafId: null,
      context: { messages: [], entryIds: [], thinkingLevel: "off" },
    });
    assert.equal(url, "/api/agent/runtime%3Ar1");
    requested.resolve();
    return pending.promise;
  };
  const loading = callback("loadSession", h.bindings)("b", false, true);
  await requested.promise;
  installNewRuntime(h);
  pending.resolve(response({ running: false, state: { sessionId: "b" } }));
  assert.equal(await loading, null);
  assertNewRuntime(h);
  assert.deepEqual(h.effects.filter(([name]) => name !== "Loading"), []);
});

test("a delayed transcript cannot replace a composer snapshot from a newly connected runtime", async () => {
  const h = harness();
  const pending = deferred();
  h.bindings.fetch = () => pending.promise;
  const loading = callback("loadSession", h.bindings)("b");
  const composer = { source: "live", model: { provider: "test", modelId: "live-model" } };
  callback("handleAgentEvent", h.bindings)({
    type: "connected", sessionId: "b", runtimeId: "runtime:r1", composer,
  });
  pending.resolve(response({
    sessionId: "b", leafId: null,
    context: { source: "restored", messages: [], entryIds: [], model: { provider: "test", modelId: "saved-model" } },
  }));
  await loading;
  assert.deepEqual(h.effects.filter(([kind]) => kind === "composer"), [["composer", composer]]);
  assert.equal(h.effects.some(([kind]) => kind === "Data"), true);
});

for (const name of ["reconcileAgentState", "refreshContextUsage", "handleAgentEvent"]) {
  test(`${name} ignores a delayed old-runtime state body`, async () => {
    const h = harness();
    const pending = deferred();
    const requested = deferred();
    h.bindings.fetch = async (url) => {
      assert.equal(url, "/api/agent/runtime%3Ar1?systemPrompt=0");
      requested.resolve();
      // Hold json(), not just fetch(), to cover ownership across body parsing.
      return { ok: true, json: () => pending.promise };
    };
    const fn = callback(name, h.bindings);
    const result = fn(name === "handleAgentEvent" ? { type: "agent_end", isTerminal: false } : "b");
    await requested.promise;
    installNewRuntime(h);
    pending.resolve({ running: false, state: { sessionId: "b", contextUsage: { percent: 99 } } });
    await result;
    await new Promise((resolve) => setImmediate(resolve));
    assertNewRuntime(h);
    assert.deepEqual(h.effects, []);
  });
}

test("a superseded preflight keeps the new runtime for the event handshake", async () => {
  const h = harness();
  const pending = deferred();
  h.bindings.fetch = async () => pending.promise;
  h.bindings.EventSource = { OPEN: 1 };
  h.bindings.eventSourceRef = { current: null };
  h.bindings.eventConnectionAttemptRef = { current: null };
  h.bindings.connectEvents = async (sid) => {
    h.effects.push(["connect", sid, h.bindings.runtimeIdRef.current]);
    const source = { readyState: 1 };
    h.bindings.eventSourceRef.current = source;
    return { source, status: "connected" };
  };
  h.bindings.resolveCommandSession = callback("resolveCommandSession", h.bindings);
  const connecting = callback("ensureEventsConnected", h.bindings)("b");
  installNewRuntime(h);
  pending.resolve(response({ running: false, state: { sessionId: "b" } }));
  await connecting;
  assertNewRuntime(h);
  assert.deepEqual(h.effects, [["connect", "b", "runtime:r2"]]);
});

test("grace cleanup retries the current runtime instead of closing from a stale idle response", async () => {
  const h = harness();
  const timers = [];
  const requests = [];
  const pending = deferred();
  Object.assign(h.bindings, {
    cancelEventStreamGrace: () => {},
    eventStreamGraceActiveRef: { current: false },
    eventStreamGraceGenerationRef: { current: 1 },
    eventStreamGraceTimerRef: { current: null },
    sdkAgentActiveRef: { current: false },
    rpcPromptPendingRef: { current: false },
    setAgentRunning: () => {},
    closeEvents: () => h.effects.push(["close"]),
    setTimeout: (fn) => { timers.push(fn); return timers.length; },
    EVENT_STREAM_IDLE_GRACE_MS: 30_000,
    CONTEXT_USAGE_REFRESH_MS: 1,
    fetch: async (url) => {
      requests.push(url);
      return requests.length === 1 ? pending.promise : response({ running: true, state: live() });
    },
  });
  callback("scheduleEventStreamClose", h.bindings)("b");
  timers.shift()();
  installNewRuntime(h);
  pending.resolve(response({ running: false, state: { sessionId: "b" } }));
  await new Promise((resolve) => setImmediate(resolve));
  assertNewRuntime(h);
  assert.deepEqual(h.effects, []);
  assert.equal(timers.length, 1, "must not abandon the grace check after ignoring a response");
  timers.shift()();
  await new Promise((resolve) => setImmediate(resolve));
  assertNewRuntime(h);
  assert.deepEqual(requests, ["/api/agent/runtime%3Ar1?systemPrompt=0", "/api/agent/runtime%3Ar2?systemPrompt=0"]);
  assert.equal(h.effects.some(([kind]) => kind === "close"), false);
  assert.equal(h.bindings.sdkAgentActiveRef.current, true);
  assert.equal(timers.length, 0);
});

// After a run ends the stream stays open for a grace period, then asks the server whether
// anything still needs it. A handoff runs with no model stream and no prompt, so only its own flag keeps the stream.
function graceHarness(reply) {
  const h = harness();
  const timers = [];
  const requests = [];
  Object.assign(h.bindings, {
    agentRunningRef: { current: false },
    eventStreamGraceActiveRef: { current: false },
    eventStreamGraceGenerationRef: { current: 0 },
    eventStreamGraceTimerRef: { current: null },
    sdkAgentActiveRef: { current: false },
    rpcPromptPendingRef: { current: false },
    setAgentRunning: (running) => h.effects.push(["running", running]),
    closeEvents: () => h.effects.push(["close"]),
    setTimeout: (fn, delay) => { timers.push({ fn, delay }); return timers.length; },
    clearTimeout: () => {},
    EVENT_STREAM_IDLE_GRACE_MS: 30_000,
    CONTEXT_USAGE_REFRESH_MS: 5_000,
    fetch: async (url) => {
      requests.push(url);
      return typeof reply === "function" ? reply() : response(reply);
    },
  });
  h.bindings.cancelEventStreamGrace = callback("cancelEventStreamGrace", h.bindings);
  const schedule = callback("scheduleEventStreamClose", h.bindings);
  const settle = () => new Promise((resolve) => setImmediate(resolve));
  return { ...h, timers, requests, schedule, settle };
}

test("a handoff still running when the grace period ends keeps the stream and shows the run as busy", async () => {
  const g = graceHarness({ running: true, state: { sessionId: "b", runtimeId: "runtime:r1", isHandoffRunning: true } });
  g.schedule("b");
  assert.deepEqual(g.timers.map((timer) => timer.delay), [30_000]);
  assert.deepEqual(g.requests, [], "nothing is asked before the grace period ends");
  assert.equal(g.bindings.eventStreamGraceActiveRef.current, true);

  g.timers.shift().fn();
  await g.settle();

  assert.deepEqual(g.requests, ["/api/agent/runtime%3Ar1?systemPrompt=0"]);
  assert.equal(g.effects.some(([kind]) => kind === "close"), false);
  assert.equal(g.bindings.agentRunningRef.current, true);
  assert.deepEqual(g.effects.filter(([kind]) => kind === "running"), [["running", true]]);
  assert.deepEqual(g.effects.filter(([kind]) => kind === "AgentPhase"), [["AgentPhase", { kind: "running_command" }]]);
  assert.equal(g.bindings.sdkAgentActiveRef.current, false, "a handoff is not a model stream");
  assert.equal(g.bindings.rpcPromptPendingRef.current, false, "a handoff is not a prompt");
  assert.equal(g.bindings.eventStreamGraceActiveRef.current, false, "the run's own reconciliation takes over from the grace check");
  assert.equal(g.timers.length, 0);
});

test("an idle server at the end of the grace period closes the stream and leaves the run settled", async () => {
  const g = graceHarness({ running: true, state: { sessionId: "b", runtimeId: "runtime:r1" } });
  g.schedule("b");
  g.timers.shift().fn();
  await g.settle();

  assert.deepEqual(g.effects.filter(([kind]) => kind === "close"), [["close"]]);
  assert.equal(g.bindings.agentRunningRef.current, false);
  assert.equal(g.effects.some(([kind]) => kind === "running"), false);
  assert.equal(g.bindings.eventStreamGraceActiveRef.current, false);
  assert.equal(g.timers.length, 0);
});

test("cancelling the grace period before it ends sends no request, so a handoff started meanwhile is not preempted", async () => {
  const g = graceHarness({ running: true, state: { sessionId: "b", runtimeId: "runtime:r1" } });
  g.schedule("b");
  const stale = g.timers.shift();
  g.bindings.cancelEventStreamGrace();
  stale.fn();
  await g.settle();

  assert.deepEqual(g.requests, []);
  assert.equal(g.effects.some(([kind]) => kind === "close"), false);
  assert.equal(g.bindings.eventStreamGraceActiveRef.current, false);
});

test("a server that cannot be reached keeps the stream and checks again instead of closing", async () => {
  const g = graceHarness(() => ({ ok: false, status: 502 }));
  g.schedule("b");
  g.timers.shift().fn();
  await g.settle();

  assert.equal(g.effects.some(([kind]) => kind === "close"), false);
  assert.deepEqual(g.timers.map((timer) => timer.delay), [1]);
  assert.equal(g.bindings.eventStreamGraceActiveRef.current, true);
});

for (const name of ["waitForPromptSettlement", "waitForBashSettlement"]) {
  test(`${name} retries R2 before settling after a delayed R1 tombstone`, async () => {
    const h = harness();
    const pending = deferred();
    const requested = deferred();
    const requests = [];
    h.bindings.fetch = async (url) => {
      requests.push(url);
      if (requests.length === 1) { requested.resolve(); return pending.promise; }
      assertNewRuntime(h);
      assert.deepEqual(h.effects, []);
      return response({ running: true, state: { sessionId: "b", runtimeId: "runtime:r2" } });
    };
    const settling = callback(name, h.bindings)("b", 1);
    await requested.promise;
    installNewRuntime(h);
    pending.resolve(response({ running: false, state: { sessionId: "b" } }));
    await settling;
    assertNewRuntime(h);
    assert.deepEqual(requests, ["/api/agent/runtime%3Ar1?systemPrompt=0", "/api/agent/runtime%3Ar2?systemPrompt=0"]);
    assert.ok(h.effects.some(([kind]) => kind === (name === "waitForPromptSettlement" ? "finish" : "history")));
  });

  for (const superseded of ["unmounted", "new run"]) {
    test(`${name} drops an in-flight response when ${superseded}`, async () => {
      const h = harness();
      const pending = deferred();
      const requested = deferred();
      h.bindings.fetch = async () => { requested.resolve(); return pending.promise; };
      const settling = callback(name, h.bindings)("b", 1);
      await requested.promise;
      if (superseded === "unmounted") h.bindings.mountedRef.current = false;
      else if (name === "waitForPromptSettlement") h.bindings.promptRunIdRef.current += 1;
      else h.bindings.bashRecoveryIdRef.current += 1;
      pending.resolve(response({ running: false, state: { sessionId: "b" } }));
      await settling;
      assert.equal(h.bindings.runtimeIdRef.current, "runtime:r1");
      assert.deepEqual(h.effects, []);
    });
  }
}
