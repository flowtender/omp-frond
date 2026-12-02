import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { after } from "node:test";
import { createJiti } from "jiti";

const jiti = createJiti(import.meta.url, { alias: { "@": join(import.meta.dirname, "..") } });
const { buildToolIconIndex, readStoredToolIcon, toolIconTools } = await jiti.import("./tool-icons-service.ts");

const root = mkdtempSync(join(tmpdir(), "frond-tool-icons-"));
after(() => rmSync(root, { recursive: true, force: true }));

const svg = (label) => `<svg xmlns="http://www.w3.org/2000/svg"><title>${label}</title></svg>`;
const agentDir = join(root, "agent");
const project = join(root, "project");
const userIcons = join(agentDir, "tool-icons");
const projectIcons = join(project, ".omp", "tool-icons");
for (const dir of [userIcons, projectIcons]) mkdirSync(dir, { recursive: true });

function served(ref) {
  assert.ok(ref, "an icon was found");
  return readStoredToolIcon(ref.url.replace("/api/tool-icons/", ""));
}

test("a file named for a tool is that tool's icon, and the project's beats the user's", async () => {
  writeFileSync(join(userIcons, "deploy.svg"), svg("user deploy"));
  writeFileSync(join(userIcons, "lint.svg"), svg("user lint"));
  writeFileSync(join(projectIcons, "deploy.svg"), svg("project deploy"));
  const index = await buildToolIconIndex({ agentDir, cwd: project, includeProject: true });
  assert.match(served(index.exact.deploy), /project deploy/);
  assert.match(served(index.exact.lint), /user lint/);
});

test("an untrusted project's icon folder is not read", async () => {
  const index = await buildToolIconIndex({ agentDir, cwd: project, includeProject: false });
  assert.match(served(index.exact.deploy), /user deploy/);
});

test("an icon's URL is the hash of its bytes, and only stored hashes are served", async () => {
  const index = await buildToolIconIndex({ agentDir, includeProject: false });
  assert.match(index.exact.lint.url, /^\/api\/tool-icons\/[0-9a-f]{64}\.svg$/);
  assert.equal(readStoredToolIcon("0".repeat(64) + ".svg"), undefined);
  assert.equal(readStoredToolIcon("../../etc/passwd"), undefined);
});

test("map entries match by tool pattern, MCP server and source path", async () => {
  writeFileSync(join(projectIcons, "docs.svg"), svg("docs"));
  writeFileSync(join(projectIcons, "plugin.svg"), svg("plugin"));
  writeFileSync(join(projectIcons, "tool-icons.json"), JSON.stringify({
    icons: [
      { tool: "docs_*", icon: "docs.svg", color: "success" },
      { mcp: "gitnexus", icon: "docs.svg", color: "not-a-token" },
      { source: "**/acme-plugin/**", icon: "plugin.svg" },
      { tool: "ambiguous", mcp: "both", icon: "docs.svg" },
    ],
  }));
  const tools = [
    { name: "from_plugin", sourcePath: "/opt/acme-plugin/tools/from_plugin.ts" },
    { name: "mcp__x__y", mcpServerName: "gitnexus" },
    { name: "docs_search" },
  ];
  const index = await buildToolIconIndex({ agentDir, cwd: project, includeProject: true, tools });
  assert.deepEqual(index.globs.map((entry) => [entry.pattern, entry.icon.color]), [["docs_*", "success"]]);
  assert.equal(index.mcpServers.gitnexus.color, undefined, "a colour outside the theme tokens is dropped");
  assert.match(served(index.exact.from_plugin), /plugin/);
  assert.match(served(index.exact.mcp__x__y), /docs/);
  assert.match(served(index.exact.docs_search), /docs/);
  assert.equal(index.exact.ambiguous, undefined, "an entry with two conditions is ignored");
});

test("a map entry cannot name a file outside its folder, a link out of it, or a non-SVG", async () => {
  writeFileSync(join(root, "outside.svg"), svg("outside"));
  symlinkSync(join(root, "outside.svg"), join(projectIcons, "linked.svg"));
  writeFileSync(join(projectIcons, "notsvg.svg"), "plain text");
  writeFileSync(join(projectIcons, "tool-icons.json"), JSON.stringify({
    icons: [
      { tool: "up", icon: "../../../outside.svg" },
      { tool: "linked", icon: "linked.svg" },
      { tool: "plain", icon: "notsvg.svg" },
    ],
  }));
  const index = await buildToolIconIndex({ agentDir, cwd: project, includeProject: true });
  assert.equal(index.exact.up, undefined);
  assert.equal(index.exact.linked, undefined);
  assert.equal(index.exact.plain, undefined);
});

test("a live tool takes its own icon, then the file beside it, then the folders", async () => {
  writeFileSync(join(projectIcons, "tool-icons.json"), "{}");
  const toolDir = join(root, "tools");
  mkdirSync(toolDir);
  writeFileSync(join(toolDir, "beside.svg"), svg("beside file"));
  writeFileSync(join(toolDir, "relative.svg"), svg("relative path"));
  const tools = [
    { name: "deploy", sourcePath: join(toolDir, "beside.ts"), icon: () => svg("callback") },
    { name: "beside_only", sourcePath: join(toolDir, "beside.ts") },
    { name: "lint", sourcePath: join(toolDir, "other.ts") },
    { name: "by_path", icon: async () => ({ icon: "relative.svg", color: "warning" }), sourcePath: join(toolDir, "t.ts") },
    { name: "static", icon: svg("static markup") },
    { name: "broken", icon: () => { throw new Error("boom"); } },
    { name: "not_svg", icon: "<p>hello</p>" },
  ];
  const index = await buildToolIconIndex({ agentDir, cwd: project, includeProject: true, tools });
  assert.match(served(index.exact.deploy), /callback/);
  assert.match(served(index.exact.beside_only), /beside file/);
  assert.match(served(index.exact.lint), /user lint/, "a tool with nothing of its own gets the folder icon");
  assert.match(served(index.exact.by_path), /relative path/);
  assert.equal(index.exact.by_path.color, "warning");
  assert.match(served(index.exact.static), /static markup/);
  assert.equal(index.exact.broken, undefined, "a throwing callback leaves the built-in icon");
  assert.equal(index.exact.not_svg, undefined);
});

test("toolIconTools reads each live tool's source file, MCP server and icon member", () => {
  const objects = {
    mine: { name: "mine", icon: "<svg/>" },
    builtin: { name: "read" },
  };
  const tools = toolIconTools({
    getAllToolInfos: () => [
      { name: "mine", sourceInfo: { path: join(root, "tools", "mine.ts") } },
      { name: "read", sourceInfo: { path: "<builtin:read>" }, mcpServerName: undefined },
      { name: "mcp__s__t", sourceInfo: { path: "<mcp:mcp__s__t>" }, mcpServerName: "s" },
    ],
    getToolByName: (name) => objects[name === "read" ? "builtin" : name],
  });
  assert.deepEqual(tools, [
    { name: "mine", sourcePath: join(root, "tools", "mine.ts"), icon: "<svg/>" },
    { name: "read", icon: undefined },
    { name: "mcp__s__t", mcpServerName: "s" },
  ]);
});
