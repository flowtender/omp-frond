import assert from "node:assert/strict";
import { join } from "node:path";
import test from "node:test";
import { createJiti } from "jiti";

const jiti = createJiti(import.meta.url, { alias: { "@": join(import.meta.dirname, "..") } });
const { EMPTY_TOOL_ICON_INDEX, globMatches, lookupToolIcon } = await jiti.import("./tool-icon-index.ts");

test("a pattern's star matches any run, and everything else matches literally", () => {
  assert.equal(globMatches("mcp__docs_*", "mcp__docs_search"), true);
  assert.equal(globMatches("mcp__docs_*", "mcp__other_search"), false);
  assert.equal(globMatches("a.b", "axb"), false, "a dot is not a wildcard");
  assert.equal(globMatches("deploy", "deploy-all"), false, "the whole name has to match");
  assert.equal(globMatches("**/plugin/*", "/home/x/plugin/tool.ts"), true);
});

test("an exact name beats an MCP server, which beats a pattern", () => {
  const exact = { url: "/exact.svg" };
  const server = { url: "/server.svg" };
  const glob = { url: "/glob.svg" };
  const index = {
    exact: { deploy: exact },
    mcpServers: { docs: server },
    globs: [{ pattern: "*", icon: glob }],
  };
  assert.equal(lookupToolIcon(index, "deploy", "docs"), exact);
  assert.equal(lookupToolIcon(index, "mcp__docs_search", "docs"), server);
  assert.equal(lookupToolIcon(index, "anything"), glob);
});

test("a tool named like an Object.prototype member has no icon", () => {
  assert.equal(lookupToolIcon(EMPTY_TOOL_ICON_INDEX, "constructor", "toString"), undefined);
  assert.equal(lookupToolIcon(EMPTY_TOOL_ICON_INDEX, "__proto__"), undefined);
});
