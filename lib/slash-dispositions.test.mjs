import assert from "node:assert/strict";
import test from "node:test";
import { createJiti } from "jiti";
import { BUILTIN_SLASH_COMMANDS_INTERNAL } from "@oh-my-pi/pi-coding-agent/slash-commands/builtin-registry";

const jiti = createJiti(import.meta.url);
const { SLASH_DISPOSITIONS, findRefusedSlashCommand, slashRefusalMessage, unsupportedSlashHint } = await jiti.import("./slash-dispositions.ts");
const { BROWSER_NATIVE_SLASH_COMMANDS } = await jiti.import("./rpc-manager.ts");

const registryByName = new Map(BUILTIN_SLASH_COMMANDS_INTERNAL.map((spec) => [spec.name, spec]));
const namesOfKind = (kind) => Object.entries(SLASH_DISPOSITIONS).filter(([, entry]) => entry.kind === kind).map(([name]) => name).sort();

test("every omp builtin has a disposition, so an SDK upgrade cannot add a command silently", () => {
  const missing = BUILTIN_SLASH_COMMANDS_INTERNAL.filter((spec) => !Object.hasOwn(SLASH_DISPOSITIONS, spec.name)).map((spec) => spec.name);
  assert.deepEqual(missing, [], "add these omp builtins to SLASH_DISPOSITIONS in lib/slash-dispositions.ts");
  const stale = Object.keys(SLASH_DISPOSITIONS).filter((name) => !registryByName.has(name));
  assert.deepEqual(stale, [], "omp no longer has these builtins");
});

test("each disposition's aliases are the registry's", () => {
  for (const spec of BUILTIN_SLASH_COMMANDS_INTERNAL) {
    assert.deepEqual(SLASH_DISPOSITIONS[spec.name].aliases ?? [], spec.aliases ?? [], `/${spec.name} aliases`);
  }
});

test("a disposition's kind matches what omp's registry can run", () => {
  for (const [name, entry] of Object.entries(SLASH_DISPOSITIONS)) {
    const spec = registryByName.get(name);
    if (entry.kind === "omp") assert.ok(spec.handle, `/${name} is marked omp-handled but has no text-mode handler`);
    if (entry.kind === "unsupported") assert.equal(spec.handle, undefined, `/${name} has a text-mode handler, so omp can run it`);
    if (entry.kind === "frond") assert.ok(entry.note.trim(), `/${name} is mapped without saying how it differs from omp`);
  }
});

test("the frond-mapped commands are the browser-native ones, /handoff, which runs as /compact handoff, and /session, whose bare form opens the stats panel", () => {
  assert.deepEqual(namesOfKind("frond"), [...BROWSER_NATIVE_SLASH_COMMANDS, "handoff", "session"].sort());
});

test("refuses an unsupported builtin typed alone, with arguments, or by alias", () => {
  assert.deepEqual(findRefusedSlashCommand("/plan", []), { name: "plan", hint: undefined });
  assert.deepEqual(findRefusedSlashCommand("/plan add a thing\nsecond line", []), { name: "plan", hint: undefined });
  assert.deepEqual(findRefusedSlashCommand("  /q", []), { name: "q", hint: "closeTab" });
  assert.deepEqual(findRefusedSlashCommand("/subagents", []), { name: "subagents", hint: undefined });
});

test("does not refuse commands omp or frond runs, other text, or names omp would not match", () => {
  for (const text of ["/compact", "/goal set x", "/fork", "/session", "/model", "/models", "/settings", "/providers", "/status", "/new", "/unknown", "/Exit", "/skill:review", "/exit:now", "exit", "say /exit", "/"]) {
    assert.equal(findRefusedSlashCommand(text, []), null, text);
  }
});

test("a discovered command of the same name keeps the name, but a builtin entry does not", () => {
  const extension = { name: "plan", source: "extension" };
  assert.equal(findRefusedSlashCommand("/plan", [extension]), null);
  assert.equal(findRefusedSlashCommand("/plan", [{ name: "plan", source: "builtin", notImplemented: true }]).name, "plan");
  assert.equal(findRefusedSlashCommand("/exit", [extension]).name, "exit");
  assert.equal(findRefusedSlashCommand("/q", [{ name: "q", source: "file" }]), null);
});

test("the refusal names the typed command and appends the hint the command has", () => {
  const t = (key, params = {}) => `${key}${JSON.stringify(params)}`;
  assert.equal(slashRefusalMessage({ name: "debug" }, t), 'slash.notImplemented{"name":"debug"}');
  assert.equal(
    slashRefusalMessage({ name: "q", hint: "closeTab" }, t),
    'slash.notImplementedWithHint{"name":"q","hint":"slash.hint.closeTab{}"}',
  );
  // The restart hint names the button as the UI labels it.
  assert.match(slashRefusalMessage({ name: "restart", hint: "restartWorker" }, t), /slash\.hint\.restartWorker\{\\"label\\":\\"worker\.restart\{\}\\"\}/);
});

test("only the commands with a UI to point at carry a hint", () => {
  const hints = Object.fromEntries(namesOfKind("unsupported").map((name) => [name, unsupportedSlashHint(name)]).filter(([, hint]) => hint));
  assert.deepEqual(hints, { exit: "closeTab", quit: "closeTab", restart: "restartWorker", collab: "collab", join: "join", leave: "leave" });
  assert.equal(unsupportedSlashHint("q"), "closeTab");
});
