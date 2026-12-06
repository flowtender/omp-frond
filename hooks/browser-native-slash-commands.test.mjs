import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import ts from "typescript";
import { createJiti } from "jiti";

// The composer runs browser-native slash commands (/fork, /goal) through the
// hook's own handleBuiltinSlashCommand and agent-event callbacks, taken from its
// source and run against stubbed state.

const jiti = createJiti(import.meta.url);
const { BROWSER_NATIVE_SLASH_COMMANDS } = await jiti.import("../lib/rpc-manager.ts");
const { SLASH_DISPOSITIONS, findRefusedSlashCommand, slashRefusalMessage } = await jiti.import("../lib/slash-dispositions.ts");
const { parseCompactSlashCommand } = await jiti.import("../lib/compact-modes.ts");
const { sessionSlashAction } = await jiti.import("../lib/session-slash-command.ts");
const { slashSettingsSection } = await jiti.import("../lib/settings-navigation.ts");

const hookSource = (await readFile(new URL("./useAgentSession.ts", import.meta.url), "utf8")).replace(/\r\n/g, "\n");
const hookFile = ts.createSourceFile("useAgentSession.ts", hookSource, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);

/** The function a `const <name> = useCallback(fn, deps)` declaration wraps, as JavaScript. */
function callbackSource(name) {
  let found;
  const visit = (node) => {
    if (found) return;
    if (
      ts.isVariableDeclaration(node)
      && node.name.getText(hookFile) === name
      && node.initializer
      && ts.isCallExpression(node.initializer)
      && node.initializer.expression.getText(hookFile) === "useCallback"
    ) {
      found = node.initializer.arguments[0];
      return;
    }
    ts.forEachChild(node, visit);
  };
  visit(hookFile);
  assert.ok(found, `useCallback ${name} not found`);
  return ts.transpileModule(`(${found.getText(hookFile)})`, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext },
  }).outputText.trim().replace(/;$/, "");
}

// The callbacks read hook state as free variables; `with` resolves them from the scope.
const compile = (name) => new Function("scope", `with (scope) { return ${callbackSource(name)}; }`);
const compiled = {
  handleBuiltinSlashCommand: compile("handleBuiltinSlashCommand"),
  handleAgentEvent: compile("handleAgentEvent"),
  refuseNotImplementedSlashCommand: compile("refuseNotImplementedSlashCommand"),
  handleSend: compile("handleSend"),
  sendStreamingPrompt: compile("sendStreamingPrompt"),
};

const goalStatus = (overrides = {}) => ({
  objective: "ship the release",
  status: "active",
  enabled: true,
  tokensUsed: 1200,
  timeUsedSeconds: 90,
  ...overrides,
});

function hook({ sessionId = "session-1", reply = async () => ({}), slashCommands = [], widgetOpens = true, running = false, confirmDelete = () => true, hasBranches = true, hasProject = true } = {}) {
  const calls = { commands: [], notices: [], output: [], goal: [], forks: 0, restored: [], widgetOpened: 0, statsPanelOpened: 0, deleteAsked: [], settings: [], branchNavigator: 0, newChats: 0 };
  const scope = {
    sessionIdRef: { current: sessionId },
    runtimeIdRef: { current: null },
    agentRunningRef: { current: running },
    mountedRef: { current: true },
    slashCommandsRef: { current: slashCommands },
    opts: { chatInputRef: { current: { openModelWidget: () => { calls.widgetOpened += 1; return widgetOpens; } } } },
    onSessionStatsPanelOpen: () => { calls.statsPanelOpened += 1; },
    onOpenSettings: (section) => calls.settings.push(section),
    onOpenBranchNavigator: () => { calls.branchNavigator += 1; return hasBranches; },
    onStartNewChat: () => { calls.newChats += 1; return hasProject; },
    slashSettingsSection,
    onConfirmSessionDelete: (id, proceed) => {
      calls.deleteAsked.push({ id, proceed });
      return confirmDelete(id);
    },
    composerDraftKey: "draft-1",
    findRefusedSlashCommand,
    parseCompactSlashCommand,
    sessionSlashAction,
    slashRefusalMessage,
    translate: (key, params = {}) => `${key}${Object.keys(params).length ? JSON.stringify(params) : ""}`,
    ensureNewSession: async () => null,
    addNotice: (notice) => calls.notices.push(notice),
    appendCommandOutput: (text) => calls.output.push(text),
    setGoalStatus: (status) => calls.goal.push(status),
    setIsCompacting: () => {},
    handleFork: async () => { calls.forks += 1; return { forked: true }; },
    restoreSubmission: (text, images, draftKey) => calls.restored.push({ text, draftKey }),
    sendAgentCommand: async (sid, command) => {
      calls.commands.push({ sid, ...command });
      return reply(command);
    },
  };
  scope.refuseNotImplementedSlashCommand = compiled.refuseNotImplementedSlashCommand(scope);
  return {
    calls,
    scope,
    run: compiled.handleBuiltinSlashCommand(scope),
    send: compiled.handleSend(scope),
    sendStreaming: compiled.sendStreamingPrompt(scope),
    onEvent: compiled.handleAgentEvent(scope),
  };
}

test("every command the palette marks browser-native is run by the composer, never forwarded to the model", async () => {
  assert.ok(BROWSER_NATIVE_SLASH_COMMANDS.length > 0);
  for (const name of BROWSER_NATIVE_SLASH_COMMANDS) {
    const h = hook({ reply: async () => ({ message: "done" }) });
    const result = await h.run(`/${name}`);
    assert.equal(result.handled, true, `/${name} must be handled in the browser`);
    assert.equal(
      h.calls.commands.some((command) => command.type === "execute_slash_command"),
      false,
      `/${name} is advertised as browser-native but falls through to the generic command path`,
    );
  }
});

const unsupportedCommands = Object.entries(SLASH_DISPOSITIONS)
  .flatMap(([name, entry]) => (entry.kind === "unsupported" ? [name, ...(entry.aliases ?? [])] : []));

test("a command only omp's TUI implements is refused with a notice and never reaches the session or the model", async () => {
  assert.ok(unsupportedCommands.length > 30);
  for (const name of unsupportedCommands) {
    const h = hook();
    const result = await h.run(`/${name} some arguments`);
    assert.equal(result.handled, true, `/${name} must be handled, or the composer sends it to the model as a prompt`);
    assert.equal(result.error, h.calls.notices[0].message, `/${name}`);
    assert.equal(result.prompt, undefined, name);
    assert.deepEqual(h.calls.notices.map((notice) => notice.type), ["error"], name);
    assert.match(h.calls.notices[0].message, new RegExp(`^slash\\.notImplemented(WithHint)?\\{"name":"${name}"`), name);
    assert.deepEqual(h.calls.commands, [], `/${name} must not round-trip to the session`);
  }
});

test("a refused command needs no session, so a new chat's first message does not create one", async () => {
  const h = hook({ sessionId: null });
  assert.equal((await h.run("/exit")).handled, true);
  assert.deepEqual(h.calls.commands, []);
});

test("an extension command that shares a TUI-only builtin's name is not refused", async () => {
  const h = hook({ slashCommands: [{ name: "plan", source: "extension" }], reply: async () => ({ handled: false }) });
  const result = await h.run("/plan");

  assert.deepEqual(result, { handled: false });
  assert.deepEqual(h.calls.notices, []);
  assert.equal(h.calls.commands.length, 1);
});

test("a refused command sent with an image or queued during a run is restored to the composer instead of sent", async () => {
  const h = hook();
  await h.send("/exit", [{ data: "x", mimeType: "image/png" }]);
  await h.sendStreaming("/loop 3 go", "steer");
  await h.sendStreaming("/q", "followUp", undefined, true);

  assert.deepEqual(h.calls.restored.map((entry) => entry.text), ["/exit", "/loop 3 go", "/q"]);
  assert.deepEqual(h.calls.commands, []);
  assert.equal(h.calls.notices.length, 3);
});

test("bare /model and /models open the composer's model widget instead of a settings page or the session", async () => {
  const h = hook();
  assert.deepEqual(await h.run("/model"), { handled: true, action: "openModelWidget" });
  assert.deepEqual(await h.run("/models"), { handled: true, action: "openModelWidget" });

  assert.equal(h.calls.widgetOpened, 2);
  assert.deepEqual(h.calls.commands, []);
  assert.deepEqual(h.calls.notices, []);
});

test("the commands omp answers with a TUI screen open the settings section that does the same job, with or without arguments", async () => {
  const h = hook({ sessionId: null });
  for (const text of ["/settings", "/setup", "/providers", "/login anthropic", "/logout", "/extensions", "/status", "/agents"]) {
    assert.deepEqual(await h.run(text), { handled: true, action: "openSettings" }, text);
  }
  assert.deepEqual(h.calls.settings, ["ui", "models", "roles", "models", "models", "plugins", "plugins", "agents"]);
  assert.deepEqual(h.calls.commands, []);
  assert.deepEqual(h.calls.notices, []);
});

test("/tree opens the branch navigator, and says so when the chat has no branches", async () => {
  assert.deepEqual(await hook().run("/tree"), { handled: true, action: "openBranchNavigator" });
  const flat = hook({ hasBranches: false });
  assert.equal((await flat.run("/tree")).error, "This chat has no branches to navigate");
  assert.deepEqual(flat.calls.commands, []);
});

test("/new starts a new chat without a request, and says so when no project is open", async () => {
  const h = hook();
  assert.deepEqual(await h.run("/new"), { handled: true, action: "startNewChat" });
  assert.equal(h.calls.newChats, 1);
  assert.equal((await hook({ hasProject: false }).run("/new")).error, "Open a project to start a new chat");
  assert.deepEqual(h.calls.commands, []);
});

test("/queue sends its message at once when idle, queues it as a follow-up during a run, and needs a message", async () => {
  assert.deepEqual(await hook().run("/queue check the logs"), { handled: true, prompt: "check the logs" });
  assert.deepEqual(await hook({ running: true }).run("/queue check the logs"), { handled: true, followUp: "check the logs" });
  const bare = hook();
  assert.equal((await bare.run("/queue")).error, "Usage: /queue <message>");
  assert.deepEqual(bare.calls.commands, []);
});

test("/delete is /session delete: the sidebar row asks first, then omp's handler runs", async () => {
  const h = hook();
  assert.deepEqual(await h.run("/delete"), { handled: true, action: "confirmSessionDelete" });
  assert.deepEqual(h.calls.commands, []);
  h.calls.deleteAsked[0].proceed();
  assert.deepEqual(h.calls.commands.map((command) => command.message), ["/session delete"]);
});

test("/model with the widget locked says so, and sends nothing", async () => {
  const h = hook({ widgetOpens: false });
  const result = await h.run("/models");

  assert.deepEqual(result, { handled: true, error: "slash.modelWidgetLocked" });
  assert.deepEqual(h.calls.notices, [{ type: "error", message: "slash.modelWidgetLocked" }]);
  assert.deepEqual(h.calls.commands, []);
});

test("/model and /models with a selector go to omp's text handler like any built-in", async () => {
  const h = hook({ reply: async () => ({ handled: true, output: ["Model set to anthropic/claude-sonnet-4-5."] }) });
  await h.run("/model sonnet");
  await h.run("/models sonnet");

  assert.equal(h.calls.widgetOpened, 0);
  assert.deepEqual(h.calls.commands.map((command) => [command.type, command.message]), [
    ["execute_slash_command", "/model sonnet"],
    ["execute_slash_command", "/models sonnet"],
  ]);
});

test("/name is gone: omp's /rename does its job, and /name goes on as an unknown command", async () => {
  const h = hook({ reply: async () => ({ handled: false }) });

  assert.deepEqual(await h.run("/name Fresh title"), { handled: false });
  assert.deepEqual(h.calls.commands.map((command) => [command.type, command.message]), [["execute_slash_command", "/name Fresh title"]]);
});

test("/rename, with or without a title, goes to omp's text handler", async () => {
  const h = hook({ reply: async () => ({ handled: true, output: [] }) });
  await h.run("/rename New title");
  await h.run("/rename");

  assert.deepEqual(h.calls.commands.map((command) => [command.type, command.message]), [
    ["execute_slash_command", "/rename New title"],
    ["execute_slash_command", "/rename"],
  ]);
});

test("bare /session and /session info open the stats panel without a request", async () => {
  const h = hook();
  for (const text of ["/session", "/session info", "/session  INFO "]) {
    assert.deepEqual(await h.run(text), { handled: true, action: "openSessionStats" }, text);
  }

  assert.equal(h.calls.statsPanelOpened, 3);
  assert.deepEqual(h.calls.commands, []);
});

test("/session pin goes to omp's text handler and its answer joins the transcript", async () => {
  const h = hook({ reply: async () => ({ handled: true, output: ["OAuth accounts for Anthropic:\n1. me@example.com (active)"] }) });
  const result = await h.run("/session pin 1");

  assert.deepEqual(result, { handled: true });
  assert.deepEqual(h.calls.commands.map((command) => [command.type, command.message]), [["execute_slash_command", "/session pin 1"]]);
  assert.deepEqual(h.calls.output, ["OAuth accounts for Anthropic:\n1. me@example.com (active)"]);
  assert.equal(h.calls.statsPanelOpened, 0);
});

test("/session delete asks on the sidebar row first and runs omp's handler only after the answer, then reports omp's text", async () => {
  const output = "Session deleted: /sessions/old.jsonl. New session: s2 (/sessions/new.jsonl).";
  const h = hook({ reply: async () => {
    h.scope.sessionIdRef.current = "session-2";
    return { handled: true, output: [output] };
  } });
  const result = await h.run("/session delete");

  assert.deepEqual(result, { handled: true, action: "confirmSessionDelete" });
  assert.deepEqual(h.calls.deleteAsked.map((ask) => ask.id), ["session-1"]);
  assert.deepEqual(h.calls.commands, []);

  h.calls.deleteAsked[0].proceed();
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(h.calls.commands.map((command) => [command.sid, command.type, command.message]), [["session-1", "execute_slash_command", "/session delete"]]);
  assert.deepEqual(h.calls.notices, [{ type: "success", message: output }]);
});

test("/session delete that omp refuses reports omp's refusal as an error, because the session did not change", async () => {
  const h = hook({ reply: async () => ({ handled: true, output: ["Cannot delete the session while streaming."] }) });
  await h.run("/session delete");
  h.calls.deleteAsked[0].proceed();
  await new Promise((resolve) => setImmediate(resolve));

  assert.deepEqual(h.calls.notices, [{ type: "error", message: "Cannot delete the session while streaming." }]);
});

test("/session delete while a reply streams is refused before any question or request", async () => {
  const h = hook({ running: true });
  const result = await h.run("/session delete");

  assert.deepEqual(result, { handled: true, error: 'slash.notWhileStreaming{"name":"session delete"}' });
  assert.deepEqual(h.calls.deleteAsked, []);
  assert.deepEqual(h.calls.commands, []);
});

test("/session delete in a chat with no saved row is an error, and it never creates a session to delete", async () => {
  const unsaved = hook({ sessionId: null });
  const noRow = hook({ confirmDelete: () => false });

  for (const h of [unsaved, noRow]) {
    assert.deepEqual(await h.run("/session delete"), { handled: true, error: "No session file to delete (in-memory session)." });
    assert.deepEqual(h.calls.commands, []);
  }
  assert.deepEqual(unsaved.calls.deleteAsked, []);
});

test("/compact and /handoff typed while a reply streams are refused with a notice and kept in the composer, never queued", async () => {
  const h = hook();
  await h.sendStreaming("/compact soft tighten it", "steer");
  await h.sendStreaming("/handoff auth refactor", "followUp", undefined, true);
  await h.sendStreaming("/compact snapcompact focus", "steer");

  assert.deepEqual(h.calls.restored.map((entry) => entry.text), ["/compact soft tighten it", "/handoff auth refactor", "/compact snapcompact focus"]);
  assert.deepEqual(h.calls.commands, []);
  assert.deepEqual(h.calls.notices.map((notice) => [notice.type, notice.message]), [
    ["error", 'slash.notWhileStreaming{"name":"compact"}'],
    ["error", 'slash.notWhileStreaming{"name":"handoff"}'],
    ["error", 'slash.notWhileStreaming{"name":"compact"}'],
  ]);
});

test("/goal sends its arguments to the session and shows the status it answers with", async () => {
  const status = goalStatus();
  const h = hook({ reply: async () => ({ message: "Goal mode enabled.", prompt: "ship the release", status }) });

  const result = await h.run("/goal ship the release");

  assert.deepEqual(h.calls.commands, [{ sid: "session-1", type: "goal", args: "ship the release" }]);
  assert.deepEqual(h.calls.goal, [status]);
  assert.deepEqual(result, { handled: true, prompt: "ship the release" });
  assert.deepEqual(h.calls.notices, [{ type: "success", message: "Goal mode enabled." }]);
});

test("/goal show prints a multi-line report into the transcript instead of a toast", async () => {
  const report = "Goal: ship the release\nStatus: active";
  const h = hook({ reply: async () => ({ message: report, status: goalStatus() }) });

  const result = await h.run("/goal show");

  assert.deepEqual(result, { handled: true });
  assert.deepEqual(h.calls.output, [report]);
  assert.deepEqual(h.calls.notices, []);
});

test("/goal with a single-line answer and no prompt reports it as a completed command", async () => {
  const status = goalStatus({ enabled: false, status: "paused" });
  const h = hook({ reply: async () => ({ message: "Goal mode paused.", status }) });

  const result = await h.run("/goal pause");

  assert.deepEqual(result, { handled: true, message: "Goal mode paused." });
  assert.deepEqual(h.calls.goal, [status]);
  assert.deepEqual(h.calls.notices, [{ type: "success", message: "Goal mode paused." }]);
});

test("a /goal the session refuses is reported as an error beside the status it still holds", async () => {
  const status = goalStatus();
  const h = hook({ reply: async () => ({ error: "Goal mode is already active.", status }) });

  const result = await h.run("/goal ship another thing");

  assert.deepEqual(result, { handled: true, error: "Goal mode is already active." });
  assert.deepEqual(h.calls.goal, [status]);
  assert.deepEqual(h.calls.notices, [{ type: "error", message: "Goal mode is already active." }]);
});

test("/goal with no session is an error and sends nothing", async () => {
  const h = hook({ sessionId: null });

  const result = await h.run("/goal ship the release");

  assert.deepEqual(result, { handled: true, error: "No active session" });
  assert.deepEqual(h.calls.commands, []);
});

test("a goal_status event from the session replaces the shown goal, and null clears it", () => {
  const h = hook();
  const status = goalStatus({ tokenBudget: 50_000 });

  h.onEvent({ type: "goal_status", status });
  h.onEvent({ type: "goal_status", status: null });
  h.onEvent({ type: "goal_status" });

  assert.deepEqual(h.calls.goal, [status, null, null]);
});
