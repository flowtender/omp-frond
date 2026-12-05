import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import { CompactionCancelledError } from "@oh-my-pi/pi-agent-core/compaction";
async function loadSubject() {
  try {
    const { createJiti } = await import("jiti");
    return createJiti(import.meta.url).import("./rpc-manager.ts");
  } catch {
    return import("./rpc-manager.ts");
  }
}

const { AgentSessionWrapper, resolveForkEntryId } = await loadSubject();

function makeEventBus() {
  return { on: () => () => {} };
}

function makeInner(overrides = {}) {
  return Object.assign({
    sessionId: "old-session",
    sessionFile: "/tmp/omp-frond-old-session.jsonl",
    isStreaming: false,
    isCompacting: false,
    isBashRunning: false,
    autoCompactionEnabled: true,
    autoRetryEnabled: true,
    configuredThinkingLevel: () => undefined,
    model: undefined,
    agent: { state: {} },
    extensionRunner: undefined,
    queuedMessageCount: 0,
    getContextUsage: () => undefined,
    getQueuedMessages: () => ({ steering: [], followUp: [] }),
    abort: async () => {},
    abortBash: () => {},
    dispose: async () => {},
    compact: async () => {},
    abortCompaction: () => {},
  }, overrides);
}

test("RPC session startup reuses the shared omp runtime instead of a per-session one", async () => {
  const source = await readFile(new URL("./rpc-manager.ts", import.meta.url), "utf8");
  const startupSource = source.slice(source.indexOf("export async function startRpcSession"));

  assert.match(startupSource, /getOmpRuntime\(\)/);
  assert.match(startupSource, /getSettingsForCwd\(sessionCwd\)/);
  assert.match(startupSource, /modelRegistry,/);
});

test("RPC session startup gates untrusted project code before creating the session", async () => {
  const source = await readFile(new URL("./rpc-manager.ts", import.meta.url), "utf8");
  const startupSource = source.slice(source.indexOf("export async function startRpcSession"));
  const gateIndex = startupSource.indexOf("getChatProjectPolicy(sessionCwd");
  const createIndex = startupSource.indexOf("createAgentSession(");
  assert.ok(gateIndex >= 0 && createIndex > gateIndex);
  assert.match(startupSource, /grantAuthority\(\)/);
  assert.match(startupSource, /disableExtensionDiscovery: true/);
  assert.match(startupSource, /mode: "explicit-only"/);
  assert.match(startupSource, /preloadedExtensionPaths: extensionPaths\.filter\(userOwned\)/);
  assert.match(startupSource, /preloadedCustomToolPaths: customToolPaths\.filter\(/);
});

test("RPC session startup applies APPEND_SYSTEM.md to the session options", async () => {
  const source = await readFile(new URL("./rpc-manager.ts", import.meta.url), "utf8");
  const startupSource = source.slice(source.indexOf("export async function startRpcSession"));
  const resolveIndex = startupSource.indexOf("resolveSessionSystemPrompts(sessionCwd)");
  const applyIndex = startupSource.indexOf("applyResolvedSystemPromptInputs(");
  const createIndex = startupSource.indexOf("createAgentSession(sessionOptions)");

  assert.ok(resolveIndex >= 0);
  assert.ok(applyIndex > resolveIndex);
  assert.ok(createIndex > applyIndex);
  assert.match(
    startupSource,
    /applyResolvedSystemPromptInputs\(sessionOptions, undefined, systemPrompts\.appendPrompt\)/,
  );
});

test("RPC session startup resolves and passes the SDK-native enabled model scope", async () => {
  const source = await readFile(new URL("./rpc-manager.ts", import.meta.url), "utf8");
  const startupSource = source.slice(source.indexOf("export async function startRpcSession"));
  const resolveIndex = startupSource.indexOf("resolveVisibleModels(");
  const createIndex = startupSource.indexOf("createAgentSession(");

  assert.ok(resolveIndex >= 0);
  assert.ok(createIndex > resolveIndex);
  assert.match(startupSource, /selectInitialModelScope\(/);
  assert.match(startupSource, /scopedModels: initial\.scopedModels/);
  assert.match(startupSource, /model: initial\.model/);
  assert.match(startupSource, /thinkingLevel: initial\.thinkingLevel/);
});

test("RPC session startup treats only sessions with messages as continuing", async () => {
  const source = await readFile(new URL("./rpc-manager.ts", import.meta.url), "utf8");
  const startupSource = source.slice(source.indexOf("export async function startRpcSession"));

  assert.match(
    startupSource,
    /const hasExistingMessages = sessionManager\.buildSessionContext\(\)\.messages\.length > 0/,
  );
  assert.match(startupSource, /const initial = hasExistingMessages/);
  assert.doesNotMatch(startupSource, /const initial = sessionFile/);
  assert.doesNotMatch(startupSource, /const hasExistingMessages = sessionManager\.getBranch\(\)/);
});

test("RPC wrapper avoids per-chunk idle and running-state maintenance", async () => {
  const source = await readFile(new URL("./rpc-manager.ts", import.meta.url), "utf8");
  const startSource = source.slice(
    source.indexOf("  start(): void"),
    source.indexOf("  beginExtensionBinding"),
  );

  assert.match(startSource, /IDLE_RESET_EVENT_TYPES\.has\(event\.type\)/);
  assert.match(startSource, /RUNNING_STATE_EVENT_TYPES\.has\(event\.type\)/);
  assert.doesNotMatch(startSource, /subscribe\(\(event: AgentEvent\) => \{\s*this\.resetIdleTimer\(\)/);
});

test("RPC session startup persists explicit preferences without replaying setters", async () => {
  const source = await readFile(new URL("./rpc-manager.ts", import.meta.url), "utf8");
  const startupSource = source.slice(source.indexOf("export async function startRpcSession"));

  assert.match(startupSource, /persistExplicitStartupPreferences\(\s*runtime\.settings/);
  assert.match(startupSource, /modelDefaultChanged\) invalidateModelsCache\(\)/);
});

test("RPC state retains completed subagent snapshots for history", async () => {
  const source = await readFile(new URL("./rpc-manager.ts", import.meta.url), "utf8");
  const stateSource = source.slice(
    source.indexOf('case "get_state"'),
    source.indexOf('case "get_subagent_messages"'),
  );

  assert.match(source, /private readonly subagentHistory = new Map<string, SubagentSnapshot>\(\)/);
  assert.match(source, /private getSubagentSnapshots\(\)/);
  assert.match(stateSource, /subagents: this\.getSubagentSnapshots\(\)/);
  assert.match(source, /this\.subagentHistory\.clear\(\)/);
  assert.match(source, /this\.subagents\.getSubagents\(\)\.length > 0/);
});


test("latest-session fork resolution is atomic and preserves explicit tree targets", () => {
  const branch = [
    { id: "user-old", type: "message", message: { role: "user" } },
    { id: "assistant", type: "message", message: { role: "assistant" } },
    { id: "custom", type: "custom" },
    { id: "user-latest", type: "message", message: { role: "user" } },
  ];

  assert.equal(resolveForkEntryId(branch), "user-latest");
  assert.equal(resolveForkEntryId(branch, "explicit-entry"), "explicit-entry");
  assert.equal(resolveForkEntryId([{ id: "assistant", type: "message", message: { role: "assistant" } }]), undefined);
});

test("navigate_tree asks the SDK to refuse a busy session", async () => {
  const calls = [];
  const inner = makeInner({
    navigateTree: async (targetId, options) => {
      calls.push({ targetId, options });
      return { cancelled: false };
    },
  });
  const wrapper = new AgentSessionWrapper(inner, makeEventBus());

  assert.deepEqual(await wrapper.send({ type: "navigate_tree", targetId: "entry-1" }), { cancelled: false });
  assert.deepEqual(calls, [{ targetId: "entry-1", options: { requireIdle: true } }]);
  wrapper.destroy();
});

test("RPC handoff reports distinct running state and rejects concurrent mutations", async () => {
  let finishHandoff;
  const inner = makeInner({
    compact: () => new Promise((_resolve, reject) => {
      finishHandoff = () => reject(new CompactionCancelledError());
    }),
    abortCompaction: () => finishHandoff(),
  });
  const wrapper = new AgentSessionWrapper(inner, makeEventBus());
  const handoff = wrapper.send({ type: "compact", mode: "handoff", customInstructions: "focus" });
  await Promise.resolve();

  const state = await wrapper.send({ type: "get_state" });
  assert.equal(state.isHandoffRunning, true);
  assert.equal(state.isCompacting, false);
  await assert.rejects(
    wrapper.send({ type: "fork" }),
    /Cannot modify the session while a handoff is in progress/,
  );
  await assert.rejects(
    wrapper.send({ type: "compact", mode: "handoff" }),
    /Cannot modify the session while a handoff is in progress/,
  );

  await wrapper.send({ type: "abort_compaction" });
  assert.deepEqual(await handoff, { cancelled: true });
  assert.equal((await wrapper.send({ type: "get_state" })).isHandoffRunning, false);
  assert.equal(wrapper.isAlive(), true);
  wrapper.destroy();
});

test("RPC handoff compacts in place and keeps the session serving", async () => {
  let receivedInstructions;
  let receivedOptions;
  const inner = makeInner({
    compact: async (instructions, options) => {
      receivedInstructions = instructions;
      receivedOptions = options;
      return { summary: "handoff context" };
    },
  });
  const wrapper = new AgentSessionWrapper(inner, makeEventBus());

  assert.deepEqual(
    await wrapper.send({ type: "compact", mode: "handoff", customInstructions: "focus exactly here" }),
    { cancelled: false },
  );

  assert.equal(receivedInstructions, "focus exactly here");
  assert.deepEqual(receivedOptions, { mode: "handoff" });
  assert.equal(inner.sessionId, "old-session");
  assert.equal(inner.sessionFile, "/tmp/omp-frond-old-session.jsonl");
  assert.equal(wrapper.isAlive(), true);
  wrapper.destroy();
});

test("RPC handoff surfaces compaction failures and clears busy state", async () => {
  const inner = makeInner({
    compact: async () => { throw new Error("summary provider failed"); },
  });
  const wrapper = new AgentSessionWrapper(inner, makeEventBus());
  await assert.rejects(wrapper.send({ type: "compact", mode: "handoff" }), /summary provider failed/);
  assert.equal((await wrapper.send({ type: "get_state" })).isHandoffRunning, false);
  assert.equal(wrapper.isAlive(), true);
  wrapper.destroy();
});

test("RPC compact forwards the chosen mode and focus, and none without one", async () => {
  const calls = [];
  const inner = makeInner({
    compact: async (instructions, options) => {
      calls.push({ instructions, options });
      return { tokensBefore: 10, estimatedTokensAfter: 4 };
    },
  });
  const wrapper = new AgentSessionWrapper(inner, makeEventBus());

  await wrapper.send({ type: "compact" });
  await wrapper.send({ type: "compact", mode: "soft", customInstructions: "the parser" });
  await wrapper.send({ type: "compact", mode: "snapcompact" });
  assert.deepEqual(calls, [
    { instructions: undefined, options: undefined },
    { instructions: "the parser", options: { mode: "soft" } },
    { instructions: undefined, options: { mode: "snapcompact" } },
  ]);
  await assert.rejects(wrapper.send({ type: "compact", mode: "shake" }), /Unknown compact mode: shake/);
  assert.equal(calls.length, 3);
  wrapper.destroy();
});

test("RPC tools keep bash-mounted MCP commands enabled without declaring them at the top level", async (t) => {
  const descriptions = {
    bash: "Run commands",
    mcp__fixture__record: "Record a note",
    read: "Read files",
  };
  const inner = makeInner({
    getAllToolNames: () => Object.keys(descriptions),
    getToolByName: (name) => ({ name, description: descriptions[name] }),
    getActiveToolNames: () => ["bash"],
    getEnabledToolNames: () => ["bash", "mcp__fixture__record"],
  });
  const wrapper = new AgentSessionWrapper(inner, makeEventBus());
  t.after(() => wrapper.destroy());

  assert.deepEqual(await wrapper.send({ type: "get_tools" }), [
    { name: "bash", description: descriptions.bash, active: true },
    {
      name: "mcp__fixture__record",
      description: descriptions.mcp__fixture__record,
      active: true,
      declarationHidden: true,
    },
    { name: "read", description: descriptions.read, active: false },
  ]);
});

test("reload_mcp reconnects the session's MCP servers and names the ones that failed", async () => {
  let reloads = 0;
  const wrapper = new AgentSessionWrapper(makeInner({
    reloadMCPServers: async () => {
      reloads += 1;
      return { errors: new Map([["broken", "spawn failed"]]) };
    },
  }), makeEventBus());
  assert.deepEqual(await wrapper.send({ type: "reload_mcp" }), { success: true, errors: ["broken: spawn failed"] });
  assert.equal(reloads, 1);
  wrapper.destroy();
});

test("reload_mcp is refused while a response is streaming", async () => {
  let reloads = 0;
  const wrapper = new AgentSessionWrapper(makeInner({
    isStreaming: true,
    reloadMCPServers: async () => { reloads += 1; },
  }), makeEventBus());
  await assert.rejects(wrapper.send({ type: "reload_mcp" }), /Wait for the current response to finish before reconnecting MCP servers/);
  assert.equal(reloads, 0);
  wrapper.destroy();
});

test("refresh_system_prompt re-reads settings and the append and title files before rebuilding, and is refused while a response is streaming", async (t) => {
  const cwd = await mkdtemp(join(tmpdir(), "omp-frond-refresh-"));
  t.after(() => rm(cwd, { recursive: true, force: true }));
  await mkdir(join(cwd, ".omp"));
  await writeFile(join(cwd, ".omp", "APPEND_SYSTEM.md"), "appended");
  await writeFile(join(cwd, ".omp", "TITLE_SYSTEM.md"), "titled");
  const calls = [];
  const systemPromptInputs = { appendSystemPrompt: "stale" };
  const refreshBaseSystemPrompt = async () => { calls.push(`refresh:${systemPromptInputs.appendSystemPrompt}`); };
  const reloading = () => makeInner({
    sessionManager: { getCwd: () => cwd },
    settings: { reloadFromDisk: async () => { calls.push("settings"); } },
    setTitleSystemPrompt: (prompt) => { calls.push(`title:${prompt}`); },
    refreshBaseSystemPrompt,
  });
  const idle = new AgentSessionWrapper(reloading(), { eventBus: makeEventBus(), systemPromptInputs });
  assert.deepEqual(await idle.send({ type: "refresh_system_prompt" }), { success: true });
  assert.deepEqual(calls, ["settings", "title:titled", "refresh:appended"]);
  idle.destroy();
  const busy = new AgentSessionWrapper(Object.assign(reloading(), { isStreaming: true }), { eventBus: makeEventBus(), systemPromptInputs });
  await assert.rejects(busy.send({ type: "refresh_system_prompt" }), /Wait for the current response to finish before applying the system prompt/);
  assert.equal(calls.length, 3);
  busy.destroy();
});

test("a typed /mcp command reconnects the session after it succeeds, and not after it fails", async () => {
  let reloads = 0;
  const wrapper = new AgentSessionWrapper(makeInner({
    sessionManager: { getCwd: () => "/tmp" },
    settings: { overlayLayers: () => ({ global: {} }) },
    reloadMCPServers: async () => {
      reloads += 1;
      return { errors: new Map() };
    },
  }), makeEventBus());
  const succeeded = await wrapper.send({ type: "execute_slash_command", message: "/mcp reload" });
  assert.equal(reloads, 1);
  assert.equal(succeeded.output.at(-1), "MCP servers reconnected.");
  const failed = await wrapper.send({ type: "execute_slash_command", message: "/mcp bogus" });
  assert.equal(reloads, 1);
  assert.equal(failed.handled, true);
  const listed = await wrapper.send({ type: "execute_slash_command", message: "/mcp help" });
  assert.equal(reloads, 1);
  assert.equal(listed.handled, true);
  wrapper.destroy();
});

/** A session whose prompt cache was touched a minute ago, so a reconnect would discard it. */
function makeWarmMcpWrapper(overrides = {}) {
  const state = { reloads: 0 };
  const wrapper = new AgentSessionWrapper(makeInner({
    sessionManager: { getCwd: () => "/tmp" },
    settings: { overlayLayers: () => ({ global: {} }) },
    getPromptCacheStatus: (nowMs = Date.now()) => ({ state: "warm", inferred: false, tier: "short", touchedAt: nowMs - 60_000, ttlMs: 300_000 }),
    reloadMCPServers: async () => {
      state.reloads += 1;
      return { errors: new Map() };
    },
    ...overrides,
  }), makeEventBus());
  return { wrapper, state };
}

test("a typed reconnecting /mcp command is held back while the prompt cache is warm, and runs once confirmed", async () => {
  const { wrapper, state } = makeWarmMcpWrapper();
  for (const message of ["/mcp reload", "/mcp disable docs", "/mcp rm docs"]) {
    await assert.rejects(wrapper.send({ type: "execute_slash_command", message }), (error) => error.name === "PromptCacheLossError", message);
  }
  assert.equal(state.reloads, 0);
  const confirmed = await wrapper.send({ type: "execute_slash_command", message: "/mcp reload", confirmCacheLoss: true });
  assert.equal(state.reloads, 1);
  assert.equal(confirmed.output.at(-1), "MCP servers reconnected.");
  wrapper.destroy();
});

test("typed /mcp commands that do not reconnect never ask about the prompt cache", async () => {
  const { wrapper, state } = makeWarmMcpWrapper();
  for (const message of ["/mcp help", "/mcp bogus"]) {
    assert.equal((await wrapper.send({ type: "execute_slash_command", message })).handled, true, message);
  }
  assert.equal(state.reloads, 0);
  wrapper.destroy();
});

test("a typed reconnecting /mcp command during a response skips the question and says it will not reconnect", async () => {
  const { wrapper, state } = makeWarmMcpWrapper({ isStreaming: true });
  const result = await wrapper.send({ type: "execute_slash_command", message: "/mcp reload" });
  assert.equal(state.reloads, 0);
  assert.match(result.output.at(-1), /reconnect only while no response is running/);
  wrapper.destroy();
});

test("a typed /reload-plugins is held back while the prompt cache is warm, then refreshes skills and commands and reconnects MCP once confirmed", async () => {
  let sessionReloads = 0;
  let refreshes = 0;
  const { wrapper, state } = makeWarmMcpWrapper({
    reload: async () => { sessionReloads += 1; },
    refreshSkillsAndCommands: async () => { refreshes += 1; },
  });
  await assert.rejects(wrapper.send({ type: "execute_slash_command", message: "/reload-plugins" }), (error) => error.name === "PromptCacheLossError");
  assert.equal(refreshes, 0);
  assert.equal(state.reloads, 0);
  const confirmed = await wrapper.send({ type: "execute_slash_command", message: "/reload-plugins", confirmCacheLoss: true });
  assert.equal(confirmed.handled, true);
  assert.equal(refreshes, 1);
  assert.equal(state.reloads, 1, "MCP servers reconnect");
  assert.equal(sessionReloads, 0, "omp's /reload-plugins does not re-read the session file");
  wrapper.destroy();
});

/** A session whose slash-command discovery finds nothing but the builtins and these prompt templates. */
function makeDiscoveringInner(promptTemplates = [], overrides = {}) {
  const calls = { prompt: [], steer: [], followUp: [] };
  const inner = makeInner({
    customCommands: [],
    mcpPromptCommands: [],
    skills: [],
    skillsSettings: { enableSkillCommands: false },
    setSlashCommands() {},
    sessionManager: { getCwd: () => "/tmp" },
    settings: { overlayLayers: () => ({ global: {} }) },
    promptTemplates,
    prompt: async (text) => { calls.prompt.push(text); },
    steer: async (text) => { calls.steer.push(text); },
    followUp: async (text) => { calls.followUp.push(text); },
    ...overrides,
  });
  return { inner, calls };
}

test("text naming a builtin only omp's TUI implements is refused, never prompted, steered or queued", async () => {
  const { inner, calls } = makeDiscoveringInner();
  const wrapper = new AgentSessionWrapper(inner, makeEventBus());
  for (const message of ["/exit", "/q now", "/plan add a feature"]) {
    for (const type of ["prompt", "steer", "follow_up", "execute_slash_command"]) {
      await assert.rejects(wrapper.send({ type, message }), /^Error: \/(exit|q|plan) is not implemented in frond$/, `${type} ${message}`);
    }
  }
  assert.deepEqual(calls, { prompt: [], steer: [], followUp: [] });
  wrapper.destroy();
});

test("a discovered command that shares a TUI-only builtin's name still runs", async () => {
  const { inner, calls } = makeDiscoveringInner([{ name: "plan", description: "Review the plan", source: "/tmp/plan.md" }]);
  const wrapper = new AgentSessionWrapper(inner, makeEventBus());

  assert.equal((await wrapper.send({ type: "execute_slash_command", message: "/plan" })).handled, false);
  await wrapper.send({ type: "steer", message: "/plan" });
  assert.deepEqual(calls.steer, ["/plan"]);
  wrapper.destroy();
});
