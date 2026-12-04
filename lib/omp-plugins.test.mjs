import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test, { after, beforeEach } from "node:test";
import { createJiti } from "jiti";
import { getEnabledPlugins } from "@oh-my-pi/pi-coding-agent/extensibility/plugins";
import { getAgentDir, getPluginsDir } from "@oh-my-pi/pi-utils";
import { getInstalledPluginsRegistryPath } from "@oh-my-pi/pi-coding-agent/extensibility/plugins/marketplace";

const jiti = createJiti(import.meta.url, { alias: { "@": process.cwd() } });
const { readInstalledPlugins, clearPluginCaches } = await jiti.import("./omp-plugins.ts");

const root = await mkdtemp(join(tmpdir(), "frond-omp-plugins-"));
let projectCount = 0;

after(() => rm(root, { recursive: true, force: true }));

// Each test starts from an empty user plugins dir and registry.
beforeEach(async () => {
  await rm(getPluginsDir(), { recursive: true, force: true });
  await rm(getInstalledPluginsRegistryPath(), { force: true });
  await clearPluginCaches(root);
});

async function writeJson(path, value) {
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, JSON.stringify(value));
}

/** Writes an omp plugin package and records it in the root's package.json and lock. */
async function installNpmPlugin(pluginsRoot, name, { enabled = true } = {}) {
  await writeJson(join(pluginsRoot, "node_modules", name, "package.json"), { name, version: "1.0.0", omp: {} });
  const manifestPath = join(pluginsRoot, "package.json");
  const lockPath = join(pluginsRoot, "omp-plugins.lock.json");
  const manifest = await Bun.file(manifestPath).json().catch(() => ({ name: "omp-plugins", dependencies: {} }));
  const lock = await Bun.file(lockPath).json().catch(() => ({ plugins: {}, settings: {} }));
  manifest.dependencies[name] = "1.0.0";
  lock.plugins[name] = { version: "1.0.0", enabledFeatures: null, enabled };
  await writeJson(manifestPath, manifest);
  await writeJson(lockPath, lock);
}

function marketplaceEntry(scope, installPath, enabled) {
  const entry = { scope, installPath, version: "2.0.0", installedAt: "2026-01-01T00:00:00Z", lastUpdated: "2026-01-01T00:00:00Z" };
  return enabled === undefined ? entry : { ...entry, enabled };
}

async function writeRegistry(path, plugins) {
  await writeJson(path, { version: 2, plugins });
}

async function makeProject() {
  const project = join(root, `project-${projectCount++}`);
  await mkdir(join(project, ".omp"), { recursive: true });
  return project;
}

const byName = (plugins, name) => plugins.find((plugin) => plugin.name === name || plugin.id === name);

test("separates the lock's enable, the project override and the effective state", async () => {
  await installNpmPlugin(getPluginsDir(), "on-plugin");
  await installNpmPlugin(getPluginsDir(), "locked-off-plugin", { enabled: false });
  await installNpmPlugin(getPluginsDir(), "project-off-plugin");
  const project = await makeProject();
  await writeJson(join(project, ".omp", "plugin-overrides.json"), { disabled: ["project-off-plugin"] });

  const { plugins } = await readInstalledPlugins(project, { projectTrusted: true });

  assert.deepEqual(
    plugins.map(({ name, globalEnabled, projectDisabled, effective }) => ({ name, globalEnabled, projectDisabled, effective })),
    [
      { name: "on-plugin", globalEnabled: true, projectDisabled: false, effective: true },
      { name: "locked-off-plugin", globalEnabled: false, projectDisabled: false, effective: false },
      { name: "project-off-plugin", globalEnabled: true, projectDisabled: true, effective: false },
    ],
  );
});

test("an override does not hide a plugin the lock already disabled", async () => {
  await installNpmPlugin(getPluginsDir(), "both-off", { enabled: false });
  const project = await makeProject();
  await writeJson(join(project, ".omp", "plugin-overrides.json"), { disabled: ["both-off"] });

  const { plugins } = await readInstalledPlugins(project, { projectTrusted: true });

  const row = byName(plugins, "both-off");
  assert.equal(row.globalEnabled, false);
  assert.equal(row.projectDisabled, true);
});

test("reports user and project marketplace entries and which one shadows", async () => {
  const project = await makeProject();
  await writeRegistry(getInstalledPluginsRegistryPath(), {
    "shared@market": [marketplaceEntry("user", join(root, "cache", "shared-user"))],
    "user-only@market": [marketplaceEntry("user", join(root, "cache", "user-only"), false)],
  });
  await writeRegistry(join(project, ".omp", "plugins", "installed_plugins.json"), {
    "shared@market": [marketplaceEntry("project", join(root, "cache", "shared-project"))],
  });

  const { plugins } = await readInstalledPlugins(project, { projectTrusted: true });

  const marketplace = plugins.filter((plugin) => plugin.kind === "marketplace");
  assert.deepEqual(
    marketplace.map(({ id, scope, entryEnabled, shadowedBy, effective }) => ({ id, scope, entryEnabled, shadowedBy, effective })),
    [
      { id: "shared@market", scope: "project", entryEnabled: true, shadowedBy: undefined, effective: true },
      { id: "shared@market", scope: "user", entryEnabled: true, shadowedBy: "project", effective: false },
      { id: "user-only@market", scope: "user", entryEnabled: false, shadowedBy: undefined, effective: false },
    ],
  );
});

test("a disabled project entry does not shadow the user entry", async () => {
  const project = await makeProject();
  await writeRegistry(getInstalledPluginsRegistryPath(), {
    "shared@market": [marketplaceEntry("user", join(root, "cache", "shared-user"))],
  });
  await writeRegistry(join(project, ".omp", "plugins", "installed_plugins.json"), {
    "shared@market": [marketplaceEntry("project", join(root, "cache", "shared-project"), false)],
  });

  const { plugins } = await readInstalledPlugins(project, { projectTrusted: true });

  const user = plugins.find((plugin) => plugin.id === "shared@market" && plugin.scope === "user");
  assert.equal(user.shadowedBy, undefined);
  assert.equal(user.effective, true);
});

test("an untrusted project contributes no plugins, registry entries or overrides", async () => {
  await installNpmPlugin(getPluginsDir(), "user-plugin");
  await installNpmPlugin(getPluginsDir(), "overridden-plugin");
  await writeRegistry(getInstalledPluginsRegistryPath(), {
    "shared@market": [marketplaceEntry("user", join(root, "cache", "shared-user"))],
  });
  const project = await makeProject();
  const projectPlugins = join(project, ".omp", "plugins");
  await installNpmPlugin(projectPlugins, "project-plugin");
  await writeRegistry(join(projectPlugins, "installed_plugins.json"), {
    "shared@market": [marketplaceEntry("project", join(root, "cache", "shared-project"))],
    "project-only@market": [marketplaceEntry("project", join(root, "cache", "project-only"))],
  });
  await writeJson(join(project, ".omp", "plugin-overrides.json"), { disabled: ["overridden-plugin"] });

  const trusted = await readInstalledPlugins(project, { projectTrusted: true });
  assert.ok(trusted.plugins.some((plugin) => plugin.id === "project-only@market"));
  assert.equal(byName(trusted.plugins, "overridden-plugin").effective, false);

  const untrusted = await readInstalledPlugins(project, { projectTrusted: false });

  assert.deepEqual(
    untrusted.plugins.map(({ kind, name, id, scope, shadowedBy, projectDisabled, effective }) => ({ kind, name, id, scope, shadowedBy, projectDisabled, effective })),
    [
      { kind: "npm", name: "user-plugin", id: undefined, scope: undefined, shadowedBy: undefined, projectDisabled: false, effective: true },
      { kind: "npm", name: "overridden-plugin", id: undefined, scope: undefined, shadowedBy: undefined, projectDisabled: false, effective: true },
      { kind: "marketplace", name: undefined, id: "shared@market", scope: "user", shadowedBy: undefined, projectDisabled: undefined, effective: true },
    ],
  );
});

test("the agent directory as cwd keeps the SDK from loading a project's plugin root", async () => {
  await installNpmPlugin(getPluginsDir(), "dup-plugin");
  const project = await makeProject();
  await installNpmPlugin(join(project, ".omp", "plugins"), "dup-plugin");

  assert.deepEqual((await getEnabledPlugins(project)).map((plugin) => plugin.scope), ["project"]);
  assert.deepEqual((await getEnabledPlugins(getAgentDir())).map((plugin) => plugin.scope), ["user"]);
});

test("clearPluginCaches makes a later read see a changed lock", async () => {
  await installNpmPlugin(getPluginsDir(), "toggled");
  const project = await makeProject();
  assert.equal(byName((await readInstalledPlugins(project, { projectTrusted: true })).plugins, "toggled").effective, true);

  await installNpmPlugin(getPluginsDir(), "toggled", { enabled: false });
  await clearPluginCaches(project);

  assert.equal(byName((await readInstalledPlugins(project, { projectTrusted: true })).plugins, "toggled").effective, false);
});

test("ignores a legacy settings.json packages list", async () => {
  await writeJson(join(getAgentDir(), "settings.json"), { packages: ["npm:legacy-only"] });

  const { plugins } = await readInstalledPlugins(await makeProject(), { projectTrusted: true });

  assert.deepEqual(plugins, []);
});
