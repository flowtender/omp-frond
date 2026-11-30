import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import ts from "typescript";
import { createJiti } from "jiti";

// The composer runs browser-native slash commands (/fork, /goal) through the
// hook's own handleBuiltinSlashCommand and agent-event callbacks, taken from its
// source and run against stubbed state.

const { BROWSER_NATIVE_SLASH_COMMANDS } = await createJiti(import.meta.url).import("../lib/rpc-manager.ts");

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
const compiled = { handleBuiltinSlashCommand: compile("handleBuiltinSlashCommand"), handleAgentEvent: compile("handleAgentEvent") };

const goalStatus = (overrides = {}) => ({
  objective: "ship the release",
  status: "active",
  enabled: true,
  tokensUsed: 1200,
  timeUsedSeconds: 90,
  ...overrides,
});

function hook({ sessionId = "session-1", reply = async () => ({}) } = {}) {
  const calls = { commands: [], notices: [], output: [], goal: [], forks: 0 };
  const scope = {
    sessionIdRef: { current: sessionId },
    runtimeIdRef: { current: null },
    ensureNewSession: async () => null,
    addNotice: (notice) => calls.notices.push(notice),
    appendCommandOutput: (text) => calls.output.push(text),
    setGoalStatus: (status) => calls.goal.push(status),
    setIsCompacting: () => {},
    handleFork: async () => { calls.forks += 1; return { forked: true }; },
    sendAgentCommand: async (sid, command) => {
      calls.commands.push({ sid, ...command });
      return reply(command);
    },
  };
  return {
    calls,
    run: compiled.handleBuiltinSlashCommand(scope),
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
