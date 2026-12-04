import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import ts from "typescript";
import { parseCompactSlashCommand } from "../lib/compact-modes.ts";
import { bareMcpOpensSettings, isMcpReconnectCommand, isMcpSettingsCommand } from "../lib/mcp-command.ts";
import { findRefusedSlashCommand, slashRefusalMessage } from "../lib/slash-dispositions.ts";

// A bare /mcp opens Settings › MCP when pi's built-in MCP extension owns it, or
// when the session has no /mcp at all (lib/mcp-command.ts). These tests
// run the hook's own callbacks, taken from its source, against stubbed state.

const read = async (path) => (await readFile(new URL(path, import.meta.url), "utf8")).replace(/\r\n/g, "\n");
const hookSource = await read("./useAgentSession.ts");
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

const CALLBACKS = ["replaceSlashCommands", "requestSlashCommands", "slashCommandsForMcp", "refuseNotImplementedSlashCommand", "handleBuiltinSlashCommand"];
const compiled = Object.fromEntries(CALLBACKS.map((name) => [
  name,
  // The callbacks read hook state as free variables; `with` resolves them from the scope.
  new Function("scope", `with (scope) { return ${callbackSource(name)}; }`),
]));

const builtinMcp = { name: "mcp", source: "extension", sourceInfo: { path: "builtin:mcp", source: "builtin", scope: "temporary", origin: "top-level" } };
const otherMcp = { name: "mcp", source: "extension", sourceInfo: { path: "/home/me/.pi/agent/extensions/mcp-adapter.ts", source: "local", scope: "user", origin: "top-level" } };
const deploy = { name: "deploy", source: "extension", sourceInfo: { path: "/project/.pi/extensions/deploy.ts", source: "local", scope: "project", origin: "top-level" } };

function deferred() {
  let resolve;
  const promise = new Promise((done) => { resolve = done; });
  return { promise, resolve };
}

function hook({
  commands = [], pending = null, getCommands = async () => ({ commands: [] }), openSettings = true,
  keepCache = false, reply = { handled: true, output: ["MCP servers reconnected."] },
} = {}) {
  const calls = { notices: [], opened: [], requests: [], lists: [], errors: [], loading: [], asked: [], output: [], loaded: [] };
  const scope = {
    sessionIdRef: { current: "session-1" },
    // The fork's sendAgentCommand carries the runtime binding alongside the session id.
    runtimeIdRef: { current: null },
    ensureNewSession: async () => "session-1",
    addNotice: (notice) => calls.notices.push(notice),
    onOpenSettings: openSettings ? (section) => calls.opened.push(section) : undefined,
    bareMcpOpensSettings,
    isMcpReconnectCommand,
    isMcpSettingsCommand,
    findRefusedSlashCommand,
    parseCompactSlashCommand,
    slashRefusalMessage,
    translate: (key) => key,
    appendCommandOutput: (text) => calls.output.push(text),
    loadSession: async () => { calls.loaded.push("session"); },
    loadTools: async () => { calls.loaded.push("tools"); },
    loadSlashCommands: async () => { calls.loaded.push("commands"); },
    loadModels: async () => { calls.loaded.push("models"); },
    // The cache-loss question is answered by the user: `keepCache` is the answer "no".
    sendAskingCacheLoss: async (sid, command, onResult) => {
      calls.asked.push(command);
      if (keepCache) return false;
      onResult?.(reply);
      return true;
    },
    slashCommandsRef: { current: commands },
    slashCommandsLoadRef: { current: pending },
    slashCommandsGenerationRef: { current: 0 },
    setSlashCommands: (list) => calls.lists.push(list),
    setSlashCommandsLoading: (loading) => calls.loading.push(loading),
    sendAgentCommand: async (sid, command) => {
      calls.requests.push(command.type);
      return getCommands();
    },
    setIsCompacting: () => {},
    console: { error: (...args) => calls.errors.push(args) },
  };
  for (const name of CALLBACKS) scope[name] = compiled[name](scope);
  return { run: scope.handleBuiltinSlashCommand, scope, calls };
}

test("a bare /mcp the built-in owns opens Settings › MCP with no notice and no request", async () => {
  const { run, calls } = hook({ commands: [deploy, builtinMcp] });
  assert.deepEqual(await run("/mcp"), { handled: true, action: "openSettings" });
  assert.deepEqual(calls.opened, ["mcp"]);
  // complete() says nothing for a command that opens a panel.
  assert.deepEqual(calls.notices, []);
  assert.deepEqual(calls.requests, []);
});

test("omp's native /mcp opens Settings without running the server command", async () => {
  const { run, calls } = hook({ commands: [{ name: "mcp", source: "builtin" }] });
  assert.deepEqual(await run("/mcp"), { handled: true, action: "openSettings" });
  assert.deepEqual(calls.opened, ["mcp"]);
  assert.deepEqual(calls.requests, []);
});

test("another extension's /mcp is sent as before", async () => {
  const { run, calls } = hook({ commands: [deploy, otherMcp] });
  assert.deepEqual(await run("/mcp"), { handled: false });
  assert.deepEqual(calls.opened, []);
  assert.deepEqual(calls.notices, []);
});

test("with several extensions' mcp:1 / mcp:2, a bare /mcp opens Settings and /mcp:1 is sent", async () => {
  // pi runs neither for a bare /mcp (it looks commands up by exact name), so sending it would
  // hand the model the text "/mcp"; Settings › MCP says which extensions took the name.
  const commands = [{ ...otherMcp, name: "mcp:1" }, { ...otherMcp, name: "mcp:2" }];
  const bare = hook({ commands });
  assert.deepEqual(await bare.run("/mcp"), { handled: true, action: "openSettings" });
  assert.deepEqual(bare.calls.opened, ["mcp"]);
  const numbered = hook({ commands });
  assert.deepEqual(await numbered.run("/mcp:1"), { handled: false });
  assert.deepEqual(numbered.calls.opened, []);
});

test("an /mcp subcommand omp's text mode owns is sent, without asking whose /mcp it is", async () => {
  for (const message of ["/mcp login docs", "/mcp logout", "/mcp   login", "/mcp list"]) {
    const { run, calls } = hook({ commands: [] });
    assert.deepEqual(await run(message), { handled: false }, message);
    assert.deepEqual(calls.opened, []);
    assert.deepEqual(calls.requests, []);
  }
});

test("/mcp reauth, unauth and reconnect open Settings › MCP and say so, without a request", async () => {
  for (const message of ["/mcp reauth docs", "/mcp unauth docs", "/mcp reconnect docs", "/mcp RECONNECT"]) {
    const { run, calls } = hook({ commands: [builtinMcp] });
    assert.deepEqual(await run(message), { handled: true, action: "openSettings" }, message);
    assert.deepEqual(calls.opened, ["mcp"], message);
    assert.deepEqual(calls.notices.map((notice) => notice.type), ["warning"], message);
    assert.deepEqual(calls.requests, [], message);
    assert.deepEqual(calls.asked, [], message);
  }
});

test("another extension's /mcp reauth is sent as before", async () => {
  const { run, calls } = hook({ commands: [otherMcp] });
  assert.deepEqual(await run("/mcp reauth docs"), { handled: false });
  assert.deepEqual(calls.opened, []);
  assert.deepEqual(calls.notices, []);
});

test("a command list still loading is awaited, not guessed", async () => {
  // The palette asks for the list as "/mcp" is typed; Enter often comes first.
  const load = deferred();
  const { run, calls } = hook({ commands: [], pending: load.promise });
  let settled = false;
  const result = run("/mcp").then((value) => { settled = true; return value; });
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(settled, false);
  assert.deepEqual(calls.opened, []);
  load.resolve([builtinMcp]);
  assert.deepEqual(await result, { handled: true, action: "openSettings" });
  assert.deepEqual(calls.opened, ["mcp"]);
  assert.deepEqual(calls.requests, [], "the request under way is reused");

  const other = deferred();
  const second = hook({ commands: [], pending: other.promise });
  const sent = second.run("/mcp");
  other.resolve([otherMcp]);
  assert.deepEqual(await sent, { handled: false });

  // A request under way wins over an older list, which a reload may have outdated.
  const fresh = deferred();
  const third = hook({ commands: [otherMcp], pending: fresh.promise });
  const opened = third.run("/mcp");
  fresh.resolve([builtinMcp]);
  assert.deepEqual(await opened, { handled: true, action: "openSettings" });
});

test("with no list yet, /mcp asks for one and keeps it", async () => {
  const { run, scope, calls } = hook({ getCommands: async () => ({ commands: [builtinMcp] }) });
  assert.deepEqual(await run("/mcp"), { handled: true, action: "openSettings" });
  assert.deepEqual(calls.requests, ["get_commands"]);
  // The ref mirrors the state the palette renders.
  assert.deepEqual(scope.slashCommandsRef.current, [builtinMcp]);
  assert.deepEqual(calls.lists, [[builtinMcp]]);
  assert.equal(scope.slashCommandsLoadRef.current, null);

  const noCommands = hook({ getCommands: async () => ({ commands: [] }) });
  assert.deepEqual(await noCommands.run("/mcp"), { handled: true, action: "openSettings" });
  assert.deepEqual(noCommands.calls.requests, ["get_commands"]);
});

test("a list that cannot be read sends /mcp as before", async () => {
  const failing = hook({ getCommands: async () => { throw new Error("HTTP 500"); } });
  assert.deepEqual(await failing.run("/mcp"), { handled: false });
  assert.deepEqual(failing.calls.opened, []);
  assert.deepEqual(failing.calls.notices, []);
  assert.equal(failing.calls.errors.length, 1);

  // A failed refresh falls back to the list already loaded.
  const refresh = deferred();
  const known = hook({ commands: [builtinMcp], pending: refresh.promise });
  const result = known.run("/mcp");
  refresh.resolve(null);
  assert.deepEqual(await result, { handled: true, action: "openSettings" });
});

test("an older request answering after a newer one does not overwrite it", async () => {
  const answers = [deferred(), deferred()];
  const { scope, calls } = hook();
  let next = 0;
  scope.sendAgentCommand = async () => answers[next++].promise;
  const older = scope.requestSlashCommands();
  const newer = scope.requestSlashCommands();
  await new Promise((resolve) => setImmediate(resolve));
  answers[1].resolve({ commands: [builtinMcp] });
  await newer;
  assert.deepEqual(scope.slashCommandsRef.current, [builtinMcp]);
  answers[0].resolve({ commands: [otherMcp] });
  await older;
  assert.deepEqual(scope.slashCommandsRef.current, [builtinMcp]);
  assert.deepEqual(calls.lists, [[builtinMcp]]);
  assert.equal(scope.slashCommandsLoadRef.current, null);
});

test("without a way to open Settings, /mcp is sent", async () => {
  const { run, calls } = hook({ commands: [builtinMcp], openSettings: false });
  assert.deepEqual(await run("/mcp"), { handled: false });
  assert.deepEqual(calls.requests, []);
});

test("the built-in's reconnecting subcommands run on the worker and print its output", async () => {
  for (const message of ["/mcp add docs -- node server.js", "/mcp remove docs", "/mcp rm docs", "/mcp enable docs", "/mcp disable docs", "/mcp reload", "/mcp RELOAD"]) {
    for (const commands of [[builtinMcp], [{ name: "mcp", source: "builtin" }], []]) {
      const { run, calls } = hook({ commands });
      assert.deepEqual(await run(message), { handled: true }, message);
      assert.deepEqual(calls.asked, [{ type: "execute_slash_command", message }], message);
      assert.deepEqual(calls.output, ["MCP servers reconnected."]);
      assert.deepEqual(calls.notices, []);
    }
  }
});

test("a reconnecting subcommand of another extension's /mcp is sent as before", async () => {
  const { run, calls } = hook({ commands: [otherMcp] });
  assert.deepEqual(await run("/mcp add docs -- node server.js"), { handled: false });
  assert.deepEqual(calls.asked, []);
});

test("keeping the warm cache runs nothing and prints nothing", async () => {
  const { run, calls } = hook({ commands: [builtinMcp], keepCache: true });
  assert.deepEqual(await run("/mcp reload"), { handled: true });
  assert.equal(calls.asked.length, 1);
  assert.deepEqual(calls.output, []);
  assert.deepEqual(calls.notices, []);
});

test("a command the worker does not handle falls back to being sent", async () => {
  const { run } = hook({ commands: [builtinMcp], reply: { handled: false } });
  assert.deepEqual(await run("/mcp add docs"), { handled: false });
});

test("/reload asks about the warm cache before it reloads anything, and reloads nothing when the cache is kept", async () => {
  const confirmed = hook();
  assert.deepEqual(await confirmed.run("/reload"), { handled: true, message: "Reloaded session resources" });
  assert.deepEqual(confirmed.calls.asked, [{ type: "reload" }]);
  assert.deepEqual(confirmed.calls.loaded.sort(), ["commands", "models", "session", "tools"]);

  const kept = hook({ keepCache: true });
  assert.deepEqual(await kept.run("/reload"), { handled: true });
  assert.equal(kept.calls.asked.length, 1);
  assert.deepEqual(kept.calls.loaded, []);
  assert.deepEqual(kept.calls.notices, []);
});

test("/reload-plugins runs on the worker after the cache question, and prints nothing when the cache is kept", async () => {
  const ran = hook({ reply: { handled: true, output: ["Reloaded plugin skills and slash commands."] } });
  assert.deepEqual(await ran.run("/reload-plugins"), { handled: true });
  assert.deepEqual(ran.calls.asked, [{ type: "execute_slash_command", message: "/reload-plugins" }]);
  assert.deepEqual(ran.calls.output, ["Reloaded plugin skills and slash commands."]);

  const kept = hook({ keepCache: true });
  assert.deepEqual(await kept.run("/reload-plugins"), { handled: true });
  assert.deepEqual(kept.calls.output, []);
  assert.deepEqual(kept.calls.notices, []);
});
