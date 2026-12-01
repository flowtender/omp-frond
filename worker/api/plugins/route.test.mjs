import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { after } from "node:test";
import { createJiti } from "jiti";
import { refreshDirsFromEnv } from "@oh-my-pi/pi-utils";
import { parse as parseYaml } from "yaml";

const root = await mkdtemp(join(tmpdir(), "pi-web-plugin-route-"));
const agentDir = join(root, "agent");
const cwd = join(root, "project");
const previousAgentDir = process.env.PI_CODING_AGENT_DIR;
process.env.PI_CODING_AGENT_DIR = agentDir;
refreshDirsFromEnv();
await mkdir(join(agentDir, "extensions"), { recursive: true });
await mkdir(cwd);
await writeFile(join(agentDir, "extensions", "rtk.ts"), "export default () => {};\n");
// omp's active config, present before the first request: toggles must add to it, not replace it.
await writeFile(join(agentDir, "config.yml"), "defaultThinkingLevel: low\ndisabledExtensions:\n  - skill:unrelated\n");

const jiti = createJiti(import.meta.url, { alias: { "@": process.cwd() } });
const { allowFileRoot } = await jiti.import("../../../lib/file-access.ts");
const { GET, POST } = await jiti.import("./route.ts");
const { GET: getSource } = await jiti.import("./source/route.ts");
allowFileRoot(cwd);

after(async () => {
  if (previousAgentDir === undefined) delete process.env.PI_CODING_AGENT_DIR;
  else process.env.PI_CODING_AGENT_DIR = previousAgentDir;
  refreshDirsFromEnv();
  await rm(root, { recursive: true, force: true });
});

test("lists auto-discovered top-level extensions", async () => {
  const response = await GET(new Request(`http://localhost/api/plugins?cwd=${encodeURIComponent(cwd)}`));
  const body = await response.json();

  assert.equal(response.status, 200);
  assert.deepEqual(body.packages, []);
  const [rtk] = body.standaloneExtensions;
  assert.equal(body.standaloneExtensions.length, 1);
  assert.equal(rtk.name, "rtk");
  assert.equal(rtk.relativePath, "extensions/rtk.ts");
  assert.equal(rtk.scope, "global");
  assert.equal(rtk.enabled, true);
  assert.deepEqual(rtk.files, [{ path: join(agentDir, "extensions", "rtk.ts"), relativePath: "rtk.ts" }]);
  assert.equal(body.totals.extensions, 1);
});

test("reports the package description from package.json", async () => {
  const packageDir = join(root, "pkg-with-description");
  await mkdir(join(packageDir, "extensions"), { recursive: true });
  await writeFile(join(packageDir, "package.json"), JSON.stringify({
    name: "pkg-with-description",
    version: "1.2.3",
    description: "Adds descriptions to the Plugins panel.",
  }));
  await writeFile(join(packageDir, "extensions", "index.ts"), "export default () => {};\n");
  await writeFile(join(agentDir, "settings.json"), JSON.stringify({ packages: [packageDir] }));

  const response = await GET(new Request(`http://localhost/api/plugins?cwd=${encodeURIComponent(cwd)}`));
  const body = await response.json();

  assert.equal(response.status, 200);
  const installed = body.packages.find((pkg) => pkg.source === packageDir);
  assert.ok(installed, "configured package is listed");
  assert.equal(installed.description, "Adds descriptions to the Plugins panel.");
});

async function makePackage(name) {
  const packageDir = join(root, name);
  await mkdir(join(packageDir, "extensions"), { recursive: true });
  await writeFile(join(packageDir, "package.json"), JSON.stringify({ name, version: "1.0.0" }));
  await writeFile(join(packageDir, "extensions", "index.ts"), "export default () => {};\n");
  return packageDir;
}

const off = { extensions: [], skills: [], prompts: [], themes: [] };
const settingsPath = join(agentDir, "settings.json");

async function readPackages() {
  return JSON.parse(await readFile(settingsPath, "utf8")).packages;
}

function postPlugins(body, projectCwd = cwd) {
  return POST(new Request("http://localhost/api/plugins", {
    method: "POST",
    headers: { host: "localhost", "content-type": "application/json" },
    body: JSON.stringify({ cwd: projectCwd, ...body }),
  }));
}

test("bulk disable writes every listed package and reports each one", async () => {
  const [alpha, beta, gamma] = await Promise.all(["bulk-alpha", "bulk-beta", "bulk-gamma"].map(makePackage));
  await writeFile(settingsPath, JSON.stringify({
    packages: [alpha, { source: beta, ...off }, gamma],
  }));

  const response = await postPlugins({
    action: "disable",
    packages: [
      { source: alpha, scope: "global" },
      { source: beta, scope: "global" },
      { source: "npm:removed-since-load", scope: "global" },
    ],
  });
  const body = await response.json();

  assert.equal(response.status, 200);
  assert.deepEqual(body.results, [
    { source: alpha, scope: "global" },
    { source: beta, scope: "global" },
    { source: "npm:removed-since-load", scope: "global", error: "Package is not configured" },
  ]);
  // gamma was not listed, so the bulk write leaves it alone.
  assert.deepEqual(await readPackages(), [{ source: alpha, ...off }, { source: beta, ...off }, gamma]);
  const disabled = Object.fromEntries(body.packages.map((pkg) => [pkg.source, pkg.disabled]));
  assert.deepEqual(disabled, { [alpha]: true, [beta]: true, [gamma]: false });
});

test("bulk enable restores disabled packages and keeps a filtered one's filters", async () => {
  const [alpha, beta] = await Promise.all(["bulk-alpha", "bulk-beta"].map(makePackage));
  const filtered = { source: beta, extensions: ["extensions/index.ts"] };
  await writeFile(settingsPath, JSON.stringify({ packages: [{ source: alpha, ...off }, filtered] }));

  const response = await postPlugins({
    action: "enable",
    packages: [{ source: alpha, scope: "global" }, { source: beta, scope: "global" }],
  });
  const body = await response.json();

  assert.equal(response.status, 200);
  assert.deepEqual(body.results.map((result) => result.error), [undefined, undefined]);
  assert.deepEqual(await readPackages(), [alpha, filtered]);
});

test("bulk toggles refuse an untrusted project's packages without stopping global ones", async () => {
  const alpha = await makePackage("bulk-alpha");
  const untrusted = join(root, "untrusted-project");
  await mkdir(join(untrusted, ".pi"), { recursive: true });
  const projectSettings = JSON.stringify({ packages: ["npm:project-only"] });
  await writeFile(join(untrusted, ".pi", "settings.json"), projectSettings);
  allowFileRoot(untrusted);
  await writeFile(settingsPath, JSON.stringify({ packages: [alpha] }));

  const response = await postPlugins({
    action: "disable",
    packages: [{ source: alpha, scope: "global" }, { source: "npm:project-only", scope: "project" }],
  }, untrusted);
  const body = await response.json();

  assert.equal(response.status, 200);
  assert.equal(body.results[0].error, undefined);
  assert.match(body.results[1].error, /must be trusted/);
  assert.deepEqual(await readPackages(), [{ source: alpha, ...off }]);
  assert.equal(await readFile(join(untrusted, ".pi", "settings.json"), "utf8"), projectSettings);
});

test("bulk toggles report a settings file the SDK could not load instead of success", async () => {
  const alpha = await makePackage("bulk-alpha");
  await writeFile(settingsPath, `{ "packages": ["${alpha}"]`);

  const response = await postPlugins({ action: "disable", packages: [{ source: alpha, scope: "global" }] });
  const body = await response.json();

  assert.equal(response.status, 200);
  assert.ok(body.results[0].error.startsWith(settingsPath), body.results[0].error);
  assert.equal(await readFile(settingsPath, "utf8"), `{ "packages": ["${alpha}"]`);
  await writeFile(settingsPath, JSON.stringify({ packages: [] }));
});

test("bulk toggles reject malformed package lists and other actions", async () => {
  const notAList = await postPlugins({ action: "disable", packages: "npm:x" });
  assert.equal(notAList.status, 400);
  const missingSource = await postPlugins({ action: "disable", packages: [{ scope: "global" }] });
  assert.equal(missingSource.status, 400);
  const remove = await postPlugins({ action: "remove", packages: [{ source: "npm:x", scope: "global" }] });
  assert.equal(remove.status, 400);
});

test("bulk disable preserves resource filters and disables autoload-only packages", async () => {
  const [alpha, beta] = await Promise.all(["bulk-alpha", "bulk-beta"].map(makePackage));
  const autoloadOnly = { source: alpha, autoload: false };
  const filtered = { source: beta, extensions: ["extensions/index.ts"] };
  await writeFile(settingsPath, JSON.stringify({ packages: [autoloadOnly, filtered] }));

  const response = await postPlugins({
    action: "disable",
    packages: [{ source: alpha, scope: "global" }, { source: beta, scope: "global" }],
  });
  const body = await response.json();

  assert.equal(response.status, 200);
  assert.equal(body.results[0].error, undefined);
  assert.match(body.results[1].error, /resource filters/);
  // Disabling would have emptied its lists, and enabling cannot restore them.
  assert.deepEqual(await readPackages(), [{ ...autoloadOnly, ...off }, filtered]);
});

test("enabling keeps an entry's own settings such as autoload", async () => {
  const [alpha, beta] = await Promise.all(["bulk-alpha", "bulk-beta"].map(makePackage));
  await writeFile(settingsPath, JSON.stringify({
    packages: [{ source: alpha, autoload: false, ...off }, { source: beta, autoload: false, ...off }],
  }));

  const single = await postPlugins({ action: "enable", source: alpha, scope: "global" });
  assert.equal(single.status, 200);
  const bulk = await postPlugins({ action: "enable", packages: [{ source: beta, scope: "global" }] });
  assert.equal(bulk.status, 200);

  assert.deepEqual(await readPackages(), [{ source: alpha, autoload: false }, { source: beta, autoload: false }]);
});

const globalConfigPath = join(agentDir, "config.yml");
const projectConfigPath = join(cwd, ".omp", "config.yml");

async function readYaml(path) {
  return parseYaml(await readFile(path, "utf8"));
}

async function rtkState(body) {
  return body.standaloneExtensions.find((extension) => extension.name === "rtk");
}

test("a standalone extension switch edits the global config.yml and keeps its other entries", async () => {
  const disabled = await postPlugins({ action: "disable", extension: "rtk", scope: "global" });
  const disabledBody = await disabled.json();
  assert.equal(disabled.status, 200);
  assert.equal((await rtkState(disabledBody)).enabled, false);
  assert.deepEqual(disabledBody.extensionSettings, { layer: "global", path: globalConfigPath });
  assert.deepEqual(await readYaml(globalConfigPath), {
    defaultThinkingLevel: "low",
    disabledExtensions: ["skill:unrelated", "extension-module:rtk"],
  });

  const enabled = await postPlugins({ action: "enable", extension: "rtk", scope: "global" });
  assert.equal((await rtkState(await enabled.json())).enabled, true);
  assert.deepEqual((await readYaml(globalConfigPath)).disabledExtensions, ["skill:unrelated"]);

  const unknown = await postPlugins({ action: "disable", extension: "nope", scope: "global" });
  assert.equal(unknown.status, 404);
});

test("a project edits its own list only after an override copied from the inherited one, and Use Global removes it", async () => {
  await postPlugins({ action: "disable", extension: "rtk", scope: "global" });

  const created = await postPlugins({ action: "override-extensions" });
  const createdBody = await created.json();
  assert.equal(created.status, 200);
  assert.deepEqual(createdBody.extensionSettings, { layer: "project", path: projectConfigPath });
  assert.deepEqual((await readYaml(projectConfigPath)).disabledExtensions, ["skill:unrelated", "extension-module:rtk"]);
  assert.equal((await postPlugins({ action: "override-extensions" })).status, 409);

  const enabled = await postPlugins({ action: "enable", extension: "rtk", scope: "global" });
  assert.equal((await rtkState(await enabled.json())).enabled, true);
  assert.deepEqual((await readYaml(projectConfigPath)).disabledExtensions, ["skill:unrelated"]);
  assert.deepEqual((await readYaml(globalConfigPath)).disabledExtensions, ["skill:unrelated", "extension-module:rtk"]);

  const restored = await postPlugins({ action: "use-global-extensions" });
  const restoredBody = await restored.json();
  assert.equal(restored.status, 200);
  assert.equal(restoredBody.extensionSettings.layer, "global");
  assert.equal((await rtkState(restoredBody)).enabled, false);
  assert.equal("disabledExtensions" in ((await readYaml(projectConfigPath)) ?? {}), false);

  await postPlugins({ action: "enable", extension: "rtk", scope: "global" });
});

test("an explicit empty project list overrides the global one instead of inheriting it", async () => {
  const project = join(root, "empty-list-project");
  await mkdir(join(project, ".omp"), { recursive: true });
  await writeFile(join(project, ".omp", "config.yml"), "disabledExtensions: []\n");
  allowFileRoot(project);
  await postPlugins({ action: "disable", extension: "rtk", scope: "global" });

  const listing = await (await GET(new Request(`http://localhost/api/plugins?cwd=${encodeURIComponent(project)}`))).json();

  assert.equal(listing.extensionSettings.layer, "project");
  assert.equal((await rtkState(listing)).enabled, true);
  await postPlugins({ action: "enable", extension: "rtk", scope: "global" });
});

test("an untrusted project cannot be given a list of its own", async () => {
  const untrusted = join(root, "untrusted-override-project");
  await mkdir(join(untrusted, ".pi"), { recursive: true });
  await writeFile(join(untrusted, ".pi", "settings.json"), "{}");
  allowFileRoot(untrusted);

  const response = await postPlugins({ action: "override-extensions" }, untrusted);

  assert.equal(response.status, 403);
  await assert.rejects(readFile(join(untrusted, ".omp", "config.yml"), "utf8"), { code: "ENOENT" });
});

test("the source route serves only files of a listed extension", async () => {
  const folder = join(agentDir, "extensions", "multi");
  await mkdir(folder, { recursive: true });
  await writeFile(join(folder, "index.ts"), "/** Multi-file demo. */\nexport default (pi) => { pi.on(\"agent_end\", () => {}); };\n");
  await writeFile(join(folder, "package.json"), JSON.stringify({ omp: { extensions: ["index.ts"] } }));
  await writeFile(join(folder, "helper.ts"), "export const helper = 1;\n");
  await writeFile(join(root, "secret.txt"), "not an extension file");
  const ask = (extensionPath, file) => getSource(new Request(
    `http://localhost/api/plugins/source?cwd=${encodeURIComponent(cwd)}&scope=global&path=${encodeURIComponent(extensionPath)}&file=${encodeURIComponent(file)}`,
  ));

  const listing = await (await GET(new Request(`http://localhost/api/plugins?cwd=${encodeURIComponent(cwd)}`))).json();
  const multi = listing.standaloneExtensions.find((extension) => extension.name === "multi");
  assert.deepEqual(multi.files.map((file) => file.relativePath), ["index.ts", "helper.ts", "package.json"]);
  assert.equal(multi.description, "Multi-file demo.");
  assert.deepEqual(multi.registrations.hooks, ["agent_end"]);

  const helper = await ask(multi.path, "helper.ts");
  assert.equal(helper.status, 200);
  assert.equal((await helper.json()).text, "export const helper = 1;\n");
  assert.equal((await ask(multi.path, "../../secret.txt")).status, 404);
  assert.equal((await ask(multi.path, "missing.ts")).status, 404);
  assert.equal((await ask(join(root, "secret.txt"), "index.ts")).status, 404);
  assert.equal((await ask("multi", "index.ts")).status, 404);
});

test("the source route tells apart two extensions with the same name", async () => {
  const folder = join(agentDir, "extensions", "twin");
  await mkdir(folder, { recursive: true });
  await writeFile(join(agentDir, "extensions", "twin.ts"), "export const which = \"file\";\n");
  await writeFile(join(folder, "index.ts"), "export const which = \"folder\";\n");

  const listing = await (await GET(new Request(`http://localhost/api/plugins?cwd=${encodeURIComponent(cwd)}`))).json();
  const twins = listing.standaloneExtensions.filter((extension) => extension.name === "twin");
  assert.equal(twins.length, 2);
  const texts = [];
  for (const twin of twins) {
    const response = await getSource(new Request(
      `http://localhost/api/plugins/source?cwd=${encodeURIComponent(cwd)}&scope=global&path=${encodeURIComponent(twin.path)}&file=${encodeURIComponent(twin.files[0].relativePath)}`,
    ));
    texts.push((await response.json()).text);
  }
  assert.deepEqual(texts.sort(), ["export const which = \"file\";\n", "export const which = \"folder\";\n"]);
});
