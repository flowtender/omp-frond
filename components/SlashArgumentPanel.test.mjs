import assert from "node:assert/strict";
import test from "node:test";
import { createJiti } from "jiti";

const jiti = createJiti(import.meta.url, {
  jsx: { runtime: "automatic" },
  tsconfigPaths: true,
});
const React = await jiti.import("react");
const { renderToStaticMarkup } = await jiti.import("react-dom/server");
const { SlashArgumentPanel } = await jiti.import("./SlashArgumentPanel.tsx");
const { I18nProvider } = await jiti.import("@/hooks/useI18n");

function render(help) {
  return renderToStaticMarkup(
    React.createElement(I18nProvider, null, React.createElement(SlashArgumentPanel, {
      help, activeIndex: 0, side: "above", maxHeight: 300, onPick() {}, onHover() {},
    })),
  );
}

const mcp = {
  name: "mcp",
  description: "Manage MCP servers",
  source: "builtin",
  input: { hint: "<subcommand>" },
  subcommands: [{ name: "add", description: "Add a server", usage: "<name>" }],
};

test("shows the command's hint and subcommands to pick from", () => {
  const html = render({ command: mcp, typed: "", candidates: mcp.subcommands });
  assert.match(html, /\/mcp/);
  assert.match(html, /&lt;subcommand&gt;/);
  assert.match(html, /Add a server/);
  assert.match(html, /Tab to complete/);
});

test("shows the chosen subcommand's usage in place of the command's hint", () => {
  const html = render({ command: mcp, typed: "add x", candidates: [], subcommand: mcp.subcommands[0] });
  assert.match(html, /\/mcp add/);
  assert.match(html, /&lt;name&gt;/);
  assert.doesNotMatch(html, /&lt;subcommand&gt;/);
  assert.doesNotMatch(html, /Tab to complete/);
});

test("says so when the command takes no arguments", () => {
  const html = render({ command: { name: "tools", description: "List tools", source: "builtin", allowArgs: false }, typed: "x", candidates: [] });
  assert.match(html, /Takes no arguments/);
});

test("does not claim a command takes no arguments when it does not say", () => {
  const html = render({ command: { name: "review", source: "prompt" }, typed: "x", candidates: [] });
  assert.doesNotMatch(html, /Takes no arguments/);
});

test("says a command is not implemented in frond, with the hint for a command that has one", () => {
  const exit = render({ command: { name: "exit", aliases: [], description: "Exit the application", source: "builtin", notImplemented: true }, typed: "now", candidates: [] });
  assert.match(exit, /Not implemented in frond/);
  assert.match(exit, /Close this browser tab instead/);
  assert.match(exit, /Exit the application/);

  const restart = render({ command: { name: "restart", source: "builtin", notImplemented: true }, typed: "", candidates: [] });
  assert.match(restart, /Use the &quot;Restart worker&quot; button in the new-session bar instead/);

  const debug = render({ command: { name: "debug", source: "builtin", notImplemented: true }, typed: "", candidates: [] });
  assert.match(debug, /Not implemented in frond/);
  assert.doesNotMatch(debug, /instead|Leave from/);
});
