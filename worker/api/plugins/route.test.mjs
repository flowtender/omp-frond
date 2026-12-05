import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { spawnSync } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test, { after, beforeEach } from "node:test";
import { createJiti } from "jiti";
import { getPluginsDir, refreshDirsFromEnv } from "@oh-my-pi/pi-utils";
import { getInstalledPluginsRegistryPath } from "@oh-my-pi/pi-coding-agent/extensibility/plugins/marketplace";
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
const { clearPluginCaches } = await jiti.import("../../../lib/omp-plugins.ts");
const { getProjectTrustStatus, setProjectTrustDecision } = await jiti.import("../../../lib/project-trust.ts");
const { resolveAgentDir } = await jiti.import("../../../bin/web-auth-store.js");

after(async () => {
  if (previousAgentDir === undefined) delete process.env.PI_CODING_AGENT_DIR;
  else process.env.PI_CODING_AGENT_DIR = previousAgentDir;
  refreshDirsFromEnv();
  await rm(root, { recursive: true, force: true });
});

function getListing(projectCwd = cwd) {
  return GET(new Request(`http://localhost/api/plugins?cwd=${encodeURIComponent(projectCwd)}`));
}

function postPlugins(body, projectCwd = cwd) {
  return POST(new Request("http://localhost/api/plugins", {
    method: "POST",
    headers: { host: "localhost", "content-type": "application/json" },
    body: JSON.stringify({ cwd: projectCwd, ...body }),
  }));
}

async function writeJson(path, value) {
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, JSON.stringify(value));
}

/** Writes an omp plugin package and records it in the user plugins root's package.json and runtime lock. */
async function installNpmPlugin(name, { enabled = true } = {}) {
  const pluginsRoot = getPluginsDir();
  await writeJson(join(pluginsRoot, "node_modules", name, "package.json"), { name, version: "1.0.0", omp: {} });
  const manifestPath = join(pluginsRoot, "package.json");
  const lockPath = join(pluginsRoot, "omp-plugins.lock.json");
  const manifest = await readJson(manifestPath).catch(() => ({ name: "omp-plugins", dependencies: {} }));
  const lock = await readJson(lockPath).catch(() => ({ plugins: {}, settings: {} }));
  manifest.dependencies[name] = "1.0.0";
  lock.plugins[name] = { version: "1.0.0", enabledFeatures: null, enabled };
  await writeJson(manifestPath, manifest);
  await writeJson(lockPath, lock);
}

async function readJson(path) {
  return JSON.parse(await readFile(path, "utf8"));
}

const readLock = () => readJson(join(getPluginsDir(), "omp-plugins.lock.json"));

function marketplaceEntry(scope, enabled) {
  const entry = {
    scope,
    installPath: join(root, "cache", scope),
    version: "2.0.0",
    installedAt: "2026-01-01T00:00:00Z",
    lastUpdated: "2026-01-01T00:00:00Z",
  };
  return enabled === undefined ? entry : { ...entry, enabled };
}

const writeRegistry = (path, plugins) => writeJson(path, { version: 2, plugins });
const userRegistryPath = () => getInstalledPluginsRegistryPath();
const projectRegistryPath = (project) => join(project, ".omp", "plugins", "installed_plugins.json");

let projectCount = 0;
async function makeProject() {
  const project = join(root, `plugin-project-${projectCount++}`);
  await mkdir(join(project, ".omp"), { recursive: true });
  allowFileRoot(project);
  // The project's plugin registry and overrides need an explicit trust decision.
  const status = await getProjectTrustStatus(project, resolveAgentDir());
  await setProjectTrustDecision(project, resolveAgentDir(), status.projectRoot, "always-trust", randomUUID());
  return project;
}

const rowOf = (body, key, scope) => body.plugins.find((plugin) => (plugin.name ?? plugin.id) === key && (scope === undefined || plugin.scope === scope));

async function assertNoSettingsJson() {
  await assert.rejects(readFile(join(agentDir, "settings.json"), "utf8"), { code: "ENOENT" });
}

beforeEach(async () => {
  await rm(getPluginsDir(), { recursive: true, force: true });
  await rm(userRegistryPath(), { force: true });
  await clearPluginCaches(cwd);
});

test("lists auto-discovered top-level extensions", async () => {
  const response = await getListing();
  const body = await response.json();

  assert.equal(response.status, 200);
  assert.deepEqual(body.plugins, []);
  const [rtk] = body.standaloneExtensions;
  assert.equal(body.standaloneExtensions.length, 1);
  assert.equal(rtk.name, "rtk");
  assert.equal(rtk.relativePath, "extensions/rtk.ts");
  assert.equal(rtk.scope, "global");
  assert.equal(rtk.enabled, true);
  assert.deepEqual(rtk.files, [{ path: join(agentDir, "extensions", "rtk.ts"), relativePath: "rtk.ts" }]);
});

test("lists the SDK's npm and marketplace plugins and ignores a legacy settings.json packages list", async () => {
  await installNpmPlugin("listed-npm");
  await writeFile(join(agentDir, "settings.json"), JSON.stringify({ packages: ["npm:legacy-only"] }));
  const project = await makeProject();
  await writeRegistry(userRegistryPath(), { "listed@market": [marketplaceEntry("user")] });
  await writeRegistry(projectRegistryPath(project), { "project-only@market": [marketplaceEntry("project")] });

  const body = await (await getListing(project)).json();
  await rm(join(agentDir, "settings.json"));

  assert.deepEqual(
    body.plugins.map(({ kind, name, id, scope, effective }) => ({ kind, name, id, scope, effective })),
    [
      { kind: "npm", name: "listed-npm", id: undefined, scope: undefined, effective: true },
      { kind: "marketplace", name: undefined, id: "project-only@market", scope: "project", effective: true },
      { kind: "marketplace", name: undefined, id: "listed@market", scope: "user", effective: true },
    ],
  );
});

test("an npm plugin switches in the user lock, and the answer already reflects the change", async () => {
  await installNpmPlugin("npm-switch");
  await getListing();

  const disabled = await postPlugins({ action: "disable", source: "npm-switch", scope: "global" });
  const disabledBody = await disabled.json();
  assert.equal(disabled.status, 200);
  assert.equal((await readLock()).plugins["npm-switch"].enabled, false);
  assert.deepEqual(
    { globalEnabled: rowOf(disabledBody, "npm-switch").globalEnabled, effective: rowOf(disabledBody, "npm-switch").effective },
    { globalEnabled: false, effective: false },
  );

  const enabled = await postPlugins({ action: "enable", source: "npm-switch", scope: "global" });
  const enabledBody = await enabled.json();
  assert.equal(enabled.status, 200);
  assert.equal((await readLock()).plugins["npm-switch"].enabled, true);
  assert.equal(rowOf(enabledBody, "npm-switch").effective, true);
  await assertNoSettingsJson();
});

test("a marketplace plugin switches only in the registry of the requested scope", async () => {
  const project = await makeProject();
  await writeRegistry(userRegistryPath(), { "shared@market": [marketplaceEntry("user")] });
  await writeRegistry(projectRegistryPath(project), { "shared@market": [marketplaceEntry("project")] });
  const enabledIn = async (path) => (await readJson(path)).plugins["shared@market"][0].enabled;

  const user = await postPlugins({ action: "disable", source: "shared@market", scope: "global" }, project);
  const userBody = await user.json();
  assert.equal(user.status, 200);
  assert.equal(await enabledIn(userRegistryPath()), false);
  assert.equal(await enabledIn(projectRegistryPath(project)), undefined);
  assert.equal(rowOf(userBody, "shared@market", "user").entryEnabled, false);
  assert.equal(rowOf(userBody, "shared@market", "project").entryEnabled, true);

  const projectOff = await postPlugins({ action: "disable", source: "shared@market", scope: "project" }, project);
  assert.equal(projectOff.status, 200);
  assert.equal(await enabledIn(projectRegistryPath(project)), false);
  assert.equal(await enabledIn(userRegistryPath()), false);

  const projectOn = await postPlugins({ action: "enable", source: "shared@market", scope: "project" }, project);
  const projectOnBody = await projectOn.json();
  assert.equal(projectOn.status, 200);
  assert.equal(await enabledIn(projectRegistryPath(project)), true);
  assert.equal(rowOf(projectOnBody, "shared@market", "project").effective, true);
  await assertNoSettingsJson();
});

test("a project override of an npm plugin is shown and cannot be edited through the route", async () => {
  await installNpmPlugin("overridden");
  const project = await makeProject();
  const overridesPath = join(project, ".omp", "plugin-overrides.json");
  await writeJson(overridesPath, { disabled: ["overridden"] });
  const overrides = await readFile(overridesPath, "utf8");
  const lock = await readFile(join(getPluginsDir(), "omp-plugins.lock.json"), "utf8");

  const listed = rowOf(await (await getListing(project)).json(), "overridden");
  assert.deepEqual(
    { globalEnabled: listed.globalEnabled, projectDisabled: listed.projectDisabled, effective: listed.effective },
    { globalEnabled: true, projectDisabled: true, effective: false },
  );

  for (const action of ["enable", "disable"]) {
    const refused = await postPlugins({ action, source: "overridden", scope: "project" }, project);
    assert.equal(refused.status, 409);
  }
  assert.equal(await readFile(overridesPath, "utf8"), overrides);
  assert.equal(await readFile(join(getPluginsDir(), "omp-plugins.lock.json"), "utf8"), lock);

  const globalOff = await postPlugins({ action: "disable", source: "overridden", scope: "global" }, project);
  assert.equal(globalOff.status, 200);
  assert.equal((await readLock()).plugins.overridden.enabled, false);
  assert.equal(await readFile(overridesPath, "utf8"), overrides);
});

test("an unknown plugin is a 404 and changes nothing", async () => {
  const project = await makeProject();
  await installNpmPlugin("known-npm");
  await writeRegistry(userRegistryPath(), { "user-only@market": [marketplaceEntry("user")] });
  const registry = await readFile(userRegistryPath(), "utf8");
  const lock = await readFile(join(getPluginsDir(), "omp-plugins.lock.json"), "utf8");

  const refusals = [
    { source: "missing-npm", scope: "global" },
    { source: "missing-npm", scope: "project" },
    { source: "missing@market", scope: "global" },
    { source: "user-only@market", scope: "project" },
  ];
  for (const refusal of refusals) {
    const response = await postPlugins({ action: "disable", ...refusal }, project);
    assert.equal(response.status, 404, JSON.stringify(refusal));
  }
  assert.equal(await readFile(userRegistryPath(), "utf8"), registry);
  assert.equal(await readFile(join(getPluginsDir(), "omp-plugins.lock.json"), "utf8"), lock);
});

test("an untrusted project's plugins are not listed and cannot be switched, while user scope still works", async () => {
  const untrusted = join(root, "untrusted-plugins-project");
  await mkdir(join(untrusted, ".pi"), { recursive: true });
  await writeFile(join(untrusted, ".pi", "settings.json"), "{}");
  allowFileRoot(untrusted);
  await writeRegistry(userRegistryPath(), { "user-plugin@market": [marketplaceEntry("user")] });
  await writeRegistry(projectRegistryPath(untrusted), { "project-plugin@market": [marketplaceEntry("project")] });
  const projectRegistry = await readFile(projectRegistryPath(untrusted), "utf8");

  const listed = await (await getListing(untrusted)).json();
  assert.deepEqual(listed.plugins.map((plugin) => plugin.id), ["user-plugin@market"]);

  const refused = await postPlugins({ action: "disable", source: "project-plugin@market", scope: "project" }, untrusted);
  assert.equal(refused.status, 403);
  assert.equal(await readFile(projectRegistryPath(untrusted), "utf8"), projectRegistry);

  const userScope = await postPlugins({ action: "disable", source: "user-plugin@market", scope: "global" }, untrusted);
  assert.equal(userScope.status, 200);
  assert.equal((await readJson(userRegistryPath())).plugins["user-plugin@market"][0].enabled, false);
  assert.equal(await readFile(join(untrusted, ".pi", "settings.json"), "utf8"), "{}");
});

/**
 * A local npm registry: `bun install` (run by the SDK's `PluginManager`) resolves `publish`ed packages
 * from it, so install and upgrade run for real without the network.
 */
const registryPackages = new Map();
const registry = Bun.serve({
  port: 0,
  fetch(request) {
    const { pathname } = new URL(request.url);
    const name = decodeURIComponent(pathname.slice(1));
    const tarball = /^(.+)-(\d+\.\d+\.\d+)\.tgz$/.exec(name);
    if (tarball) {
      const body = registryPackages.get(tarball[1])?.get(tarball[2]);
      return body ? new Response(body) : new Response("not found", { status: 404 });
    }
    const versions = registryPackages.get(name);
    if (!versions) return new Response("not found", { status: 404 });
    const published = [...versions.keys()];
    return Response.json({
      name,
      "dist-tags": { latest: published.at(-1) },
      versions: Object.fromEntries(published.map((version) => [
        version,
        { name, version, dist: { tarball: `http://127.0.0.1:${registry.port}/${name}-${version}.tgz` } },
      ])),
    });
  },
});
// Keeps bun's package cache out of the real one.
Bun.env.BUN_INSTALL_CACHE_DIR = join(root, "bun-cache");
after(() => registry.stop(true));

/** Publishes `name@version` as an omp plugin with one optional feature, `extra`. */
async function publishPlugin(name, version) {
  const packageDir = join(root, "published", `${name}-${version}`);
  await writeJson(join(packageDir, "package", "package.json"), { name, version, omp: { features: { extra: { description: "x" } } } });
  const tarballPath = join(packageDir, "package.tgz");
  const packed = spawnSync("tar", ["czf", tarballPath, "-C", packageDir, "package"]);
  assert.equal(packed.status, 0, String(packed.stderr));
  if (!registryPackages.has(name)) registryPackages.set(name, new Map());
  registryPackages.get(name).set(version, await readFile(tarballPath));
}

/** Points the user plugins root's bun at the local registry; the root is recreated before every test. */
async function useLocalRegistry() {
  await mkdir(getPluginsDir(), { recursive: true });
  await writeFile(join(getPluginsDir(), "bunfig.toml"), `[install]\nregistry = "http://127.0.0.1:${registry.port}/"\n`);
}

test("an installed npm plugin appears in the answer and an uninstall drops it", async () => {
  await publishPlugin("route-install", "1.0.0");
  await useLocalRegistry();

  const installed = await postPlugins({ action: "install", source: "route-install" });
  const installedBody = await installed.json();
  assert.equal(installed.status, 200);
  assert.deepEqual(
    { kind: rowOf(installedBody, "route-install").kind, version: rowOf(installedBody, "route-install").version, effective: rowOf(installedBody, "route-install").effective },
    { kind: "npm", version: "1.0.0", effective: true },
  );
  assert.equal((await readLock()).plugins["route-install"].enabled, true);

  const uninstalled = await postPlugins({ action: "uninstall", source: "route-install" });
  const uninstalledBody = await uninstalled.json();
  assert.equal(uninstalled.status, 200);
  assert.equal(rowOf(uninstalledBody, "route-install"), undefined);
  assert.equal((await readLock()).plugins["route-install"], undefined);
});

test("an upgrade reports the versions and keeps a disabled plugin disabled with its features", async () => {
  await publishPlugin("route-upgrade", "1.0.0");
  await useLocalRegistry();
  assert.equal((await postPlugins({ action: "install", source: "route-upgrade[extra]" })).status, 200);
  assert.equal((await postPlugins({ action: "disable", source: "route-upgrade", scope: "global" })).status, 200);
  await publishPlugin("route-upgrade", "1.1.0");

  const upgraded = await postPlugins({ action: "upgrade", source: "route-upgrade" });
  const body = await upgraded.json();
  assert.equal(upgraded.status, 200);
  assert.deepEqual(body.upgrade, { from: "1.0.0", to: "1.1.0", changed: true });
  assert.deepEqual(
    { version: rowOf(body, "route-upgrade").version, globalEnabled: rowOf(body, "route-upgrade").globalEnabled, effective: rowOf(body, "route-upgrade").effective },
    { version: "1.1.0", globalEnabled: false, effective: false },
  );
  assert.deepEqual((await readLock()).plugins["route-upgrade"], { version: "1.1.0", enabledFeatures: ["extra"], enabled: false });

  const again = await (await postPlugins({ action: "upgrade", source: "route-upgrade" })).json();
  assert.deepEqual(again.upgrade, { from: "1.1.0", to: "1.1.0", changed: false });
});

test("install, uninstall and upgrade are refused for the project scope and change nothing", async () => {
  await publishPlugin("route-project", "1.0.0");
  await useLocalRegistry();
  await installNpmPlugin("route-kept");

  for (const action of ["install", "uninstall", "upgrade"]) {
    const response = await postPlugins({ action, source: action === "install" ? "route-project" : "route-kept", scope: "project" });
    assert.equal(response.status, 400, action);
    assert.match((await response.json()).error, /for the user only/);
  }

  const listing = await (await getListing()).json();
  assert.equal(rowOf(listing, "route-project"), undefined);
  assert.equal(rowOf(listing, "route-kept").version, "1.0.0");
});

test("an upgrade of a plugin omp cannot upgrade is a 400 with the SDK's reason", async () => {
  await installNpmPlugin("route-local");
  const manifestPath = join(getPluginsDir(), "package.json");
  const manifest = await readJson(manifestPath);
  manifest.dependencies["route-local"] = "file:../route-local";
  await writeJson(manifestPath, manifest);

  const local = await postPlugins({ action: "upgrade", source: "route-local" });
  assert.equal(local.status, 400);
  assert.match((await local.json()).error, /installed from a local path/);

  const unknown = await postPlugins({ action: "upgrade", source: "route-unknown" });
  assert.equal(unknown.status, 400);
  assert.match((await unknown.json()).error, /not installed/);

  assert.equal((await postPlugins({ action: "install" })).status, 400);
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
