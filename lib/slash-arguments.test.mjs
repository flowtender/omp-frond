import assert from "node:assert/strict";
import test from "node:test";
import { createJiti } from "jiti";

const jiti = createJiti(import.meta.url, { tsconfigPaths: true });
const { completeSlashSubcommand, isSubcommandSpelledOut, resolveSlashArgumentHelp } = await jiti.import("./slash-arguments.ts");

const mcp = {
  name: "mcp",
  source: "builtin",
  input: { hint: "<subcommand>" },
  subcommands: [
    { name: "add", description: "Add a server", usage: "<name>" },
    { name: "reload", description: "Reload servers" },
    { name: "remove", description: "Remove a server", usage: "<name>" },
  ],
};
const memory = {
  name: "memory",
  source: "builtin",
  subcommands: [{ name: "mm list" }, { name: "mm show" }, { name: "clear" }],
};
const commands = [
  mcp,
  memory,
  { name: "model", aliases: ["models"], source: "builtin", allowArgs: false },
  { name: "review", source: "prompt" },
];

test("has nothing to say until the command name is complete", () => {
  assert.equal(resolveSlashArgumentHelp("/mcp", commands), null);
  assert.equal(resolveSlashArgumentHelp("hello /mcp ", commands), null);
  assert.equal(resolveSlashArgumentHelp("/nope ", commands), null);
});

test("does not help across a line break", () => {
  assert.equal(resolveSlashArgumentHelp("/mcp add\nmore", commands), null);
});

test("offers every subcommand while nothing is typed after the name", () => {
  const help = resolveSlashArgumentHelp("/mcp ", commands);
  assert.equal(help.command, mcp);
  assert.equal(help.typed, "");
  assert.deepEqual(help.candidates.map((sub) => sub.name), ["add", "reload", "remove"]);
  assert.equal(help.subcommand, undefined);
});

test("narrows the candidates by the typed prefix, ignoring case", () => {
  assert.deepEqual(resolveSlashArgumentHelp("/mcp re", commands).candidates.map((sub) => sub.name), ["reload", "remove"]);
  assert.deepEqual(resolveSlashArgumentHelp("/MCP REL", commands).candidates.map((sub) => sub.name), ["reload"]);
  assert.deepEqual(resolveSlashArgumentHelp("/mcp zzz", commands).candidates, []);
});

test("reports the chosen subcommand once a space follows it, with no candidates left", () => {
  const help = resolveSlashArgumentHelp("/mcp add my-server", commands);
  assert.equal(help.subcommand.name, "add");
  assert.deepEqual(help.candidates, []);
  assert.equal(help.typed, "add my-server");
});

test("keeps a spelled-out subcommand as a candidate until a space follows it", () => {
  const help = resolveSlashArgumentHelp("/mcp add", commands);
  assert.equal(help.subcommand, undefined);
  assert.equal(isSubcommandSpelledOut(help, help.candidates[0]), true);
  assert.equal(isSubcommandSpelledOut(resolveSlashArgumentHelp("/mcp ad", commands), help.candidates[0]), false);
});

test("matches subcommand names that contain a space", () => {
  assert.deepEqual(resolveSlashArgumentHelp("/memory mm ", commands).candidates.map((sub) => sub.name), ["mm list", "mm show"]);
  assert.equal(resolveSlashArgumentHelp("/memory mm list x", commands).subcommand.name, "mm list");
});

test("finds a command by alias and keeps its argument flag", () => {
  const help = resolveSlashArgumentHelp("/models ", commands);
  assert.equal(help.command.name, "model");
  assert.equal(help.command.allowArgs, false);
});

test("a command with no subcommands still resolves, for its hint", () => {
  const help = resolveSlashArgumentHelp("/review src/", commands);
  assert.equal(help.command.name, "review");
  assert.deepEqual(help.candidates, []);
});

test("completing replaces what was typed after the name and leaves the caret after a space", () => {
  assert.equal(completeSlashSubcommand("/mcp re", { name: "reload" }), "/mcp reload ");
  assert.equal(completeSlashSubcommand("/mcp   ", { name: "add" }), "/mcp add ");
  assert.equal(completeSlashSubcommand("/MCP ", { name: "add" }), "/MCP add ");
});
