import assert from "node:assert/strict";
import test from "node:test";
import { BUILTIN_SLASH_COMMANDS_INTERNAL } from "@oh-my-pi/pi-coding-agent/slash-commands/builtin-registry";

async function loadSubject() {
  try {
    const { createJiti } = await import("jiti");
    return createJiti(import.meta.url).import("./rpc-manager.ts");
  } catch {
    return import("./rpc-manager.ts");
  }
}

const { getAvailableSlashCommands, BROWSER_NATIVE_SLASH_COMMANDS, FROND_ONLY_SLASH_COMMANDS } = await loadSubject();

function makeSession(promptTemplates = []) {
  return {
    extensionRunner: undefined,
    customCommands: [],
    mcpPromptCommands: [],
    skills: [],
    skillsSettings: { enableSkillCommands: false },
    setSlashCommands() {},
    sessionManager: { getCwd: () => process.cwd() },
    promptTemplates,
  };
}

test("advertises browser-native fork and compact with canonical metadata", async () => {
  const commands = await getAvailableSlashCommands(makeSession());
  const byName = new Map(commands.map((command) => [command.name, command]));

  assert.equal(byName.get("fork")?.source, "builtin");
  assert.equal(byName.get("fork")?.description, "Create a new fork from a previous message");
  // omp's pane/window/tab placements open a terminal multiplexer; the browser
  // fork has nowhere to put them, so they are not advertised.
  assert.equal(byName.get("fork")?.subcommands, undefined);
  // /handoff is `/compact handoff` in the browser, so the palette lists one entry for it.
  assert.equal(byName.has("handoff"), false);
  assert.equal(new Set(byName.keys()).size, commands.length);
});

test("advertises shared SDK builtins, and the TUI-only ones marked as not implemented", async () => {
  const commands = await getAvailableSlashCommands(makeSession());
  const byName = new Map(commands.map((command) => [command.name, command]));

  // Shared text/ACP builtins come through the SDK discovery pipeline.
  assert.equal(byName.get("compact")?.source, "builtin");
  assert.equal(byName.get("compact")?.description, "Compact the conversation");
  assert.equal(byName.get("compact")?.notImplemented, undefined);

  // TUI-only commands without a shared handler are listed so they can say they are not implemented.
  for (const name of ["plan", "git", "exit", "debug"]) {
    assert.equal(byName.get(name)?.source, "builtin", name);
    assert.equal(byName.get(name)?.notImplemented, true, name);
    assert.ok(byName.get(name)?.description, `/${name} keeps omp's description`);
    assert.equal(byName.get(name)?.subcommands, undefined, `/${name} offers no subcommands for a command it refuses`);
    assert.equal(byName.get(name)?.availableWhileStreaming, undefined, name);
  }
  assert.deepEqual(byName.get("quit")?.aliases, ["q"]);
  // Commands the browser runs itself are not marked, even though omp's TUI alone implements /goal, /copy and the panel commands.
  for (const name of ["goal", "copy", "fork", "session", "model", "reload", "settings", "setup", "tree", "new", "delete", "queue"]) {
    assert.equal(byName.get(name)?.notImplemented, undefined, name);
  }
});

test("every TUI-only builtin is marked, and nothing else is", async () => {
  const commands = await getAvailableSlashCommands(makeSession());
  const marked = commands.filter((command) => command.notImplemented).map((command) => command.name).sort();
  const expected = BUILTIN_SLASH_COMMANDS_INTERNAL
    .filter((spec) => !spec.handle && !BROWSER_NATIVE_SLASH_COMMANDS.includes(spec.name))
    .map((spec) => spec.name)
    .sort();

  assert.deepEqual(marked, expected);
});

test("a discovered command keeps the name of a TUI-only builtin and its alias", async () => {
  const commands = await getAvailableSlashCommands(makeSession([
    { name: "plan", description: "Review the plan", source: "/tmp/plan.md" },
    { name: "q", description: "Quick question", source: "/tmp/q.md" },
  ]));

  assert.equal(commands.find((command) => command.name === "plan")?.source, "prompt");
  assert.equal(commands.filter((command) => command.name === "plan").length, 1);
  assert.equal(commands.find((command) => command.name === "q")?.source, "prompt");
  assert.equal(commands.find((command) => command.name === "quit")?.aliases, undefined);
});

test("every advertised SDK builtin has an executable browser path", async () => {
  const commands = await getAvailableSlashCommands(makeSession());
  const browserNative = new Set(BROWSER_NATIVE_SLASH_COMMANDS);
  const frondOnly = new Set(FROND_ONLY_SLASH_COMMANDS.map((command) => command.name));
  const canonicalByName = new Map(BUILTIN_SLASH_COMMANDS_INTERNAL.map((command) => [command.name, command]));

  for (const command of commands.filter((entry) => entry.source === "builtin" && !entry.notImplemented && !frondOnly.has(entry.name))) {
    const canonical = canonicalByName.get(command.name);
    assert.ok(canonical, `/${command.name} must come from the canonical SDK registry`);
    assert.equal(
      Boolean(canonical.handle) || browserNative.has(command.name),
      true,
      `/${command.name} is advertised without a shared or browser-native handler`,
    );
  }

  const supersededByCompact = { handoff: true };
  for (const command of BUILTIN_SLASH_COMMANDS_INTERNAL.filter((entry) => entry.handle && !supersededByCompact[entry.name])) {
    assert.equal(
      commands.some((entry) => entry.source === "builtin" && entry.name === command.name),
      true,
      `shared SDK command /${command.name} must remain available`,
    );
  }
});

test("advertises goal mode with its subcommands", async () => {
  const commands = await getAvailableSlashCommands(makeSession());
  const goal = commands.find((command) => command.name === "goal");

  // omp implements /goal as a TUI-only handler, so it never reaches ACP
  // discovery; omp-frond drives the same GoalRuntime and advertises it here.
  assert.equal(goal?.source, "builtin");
  assert.deepEqual(
    goal?.subcommands?.map((sub) => sub.name),
    ["set", "show", "pause", "resume", "drop", "budget"],
  );
  assert.equal(goal?.input?.hint, "[objective]");
});

test("retains prompt templates alongside the SDK command registry", async () => {
  const commands = await getAvailableSlashCommands(makeSession([
    { name: "review", description: "Review the current change", source: "/tmp/review.md" },
  ]));

  assert.deepEqual(
    commands.find((command) => command.name === "review"),
    {
      name: "review",
      description: "Review the current change",
      source: "prompt",
      path: "/tmp/review.md",
    },
  );
});

test("the browser's own commands replace omp's palette entry and keep the browser's behavior", async () => {
  const commands = await getAvailableSlashCommands(makeSession());
  const byName = new Map(commands.map((command) => [command.name, command]));

  // /session is omp's own entry: its info, delete and pin subcommands reach the palette, with the argument hint.
  assert.deepEqual(byName.get("session")?.subcommands?.map((sub) => sub.name), ["info", "delete", "pin"]);
  assert.equal(byName.get("session")?.input?.hint, "[info|delete|pin [account]]");
  assert.equal(byName.get("session")?.allowArgs, true);
  assert.equal(byName.get("copy")?.description, "Copy the last assistant message");
  // omp's /rename replaces the browser's former /name.
  assert.equal(byName.has("name"), false);
  assert.equal(byName.get("rename")?.input?.hint, "[title]");
  // /model and its alias /models are omp's own entry; the composer opens its model widget for them.
  assert.equal(byName.get("model")?.allowArgs, false);
  assert.deepEqual(byName.get("model")?.aliases, ["models"]);
  assert.equal(byName.has("models"), false);
  assert.equal(byName.get("reload")?.source, "builtin");
});

test("passes omp's argument metadata through for shared builtins", async () => {
  const commands = await getAvailableSlashCommands(makeSession());
  const byName = new Map(commands.map((command) => [command.name, command]));

  assert.equal(byName.get("compact")?.allowArgs, true);
  assert.deepEqual(
    byName.get("compact")?.subcommands?.map((sub) => sub.name),
    ["soft", "remote", "snapcompact", "handoff"],
  );
  assert.equal(byName.get("compact")?.input?.hint, "[soft|remote|snapcompact|handoff] [focus]");
  assert.equal(byName.get("tools")?.allowArgs, false);
});

test("marks the builtins that run while a response streams", async () => {
  const commands = await getAvailableSlashCommands(makeSession());
  const streaming = commands.filter((command) => command.availableWhileStreaming).map((command) => command.name).sort();

  assert.deepEqual(streaming, ["agents", "copy", "delete", "extensions", "login", "logout", "model", "new", "queue", "session", "settings", "setup", "tree"]);
});
