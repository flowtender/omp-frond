import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdir, mkdtemp, realpath, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { after, beforeEach } from "node:test";
import { createJiti } from "jiti";
import { getPluginsDir, refreshDirsFromEnv } from "@oh-my-pi/pi-utils";
import {
  getInstalledPluginsRegistryPath,
  getMarketplacesCacheDir,
  getMarketplacesRegistryPath,
} from "@oh-my-pi/pi-coding-agent/extensibility/plugins/marketplace";

const root = await realpath(await mkdtemp(join(tmpdir(), "pi-web-marketplace-plugins-route-")));
const agentDir = join(root, "agent");
const previousAgentDir = process.env.PI_CODING_AGENT_DIR;
process.env.PI_CODING_AGENT_DIR = agentDir;
refreshDirsFromEnv();

const jiti = createJiti(import.meta.url, { alias: { "@": process.cwd() } });
const { allowFileRoot } = await jiti.import("../../../../../lib/file-access.ts");
const { clearPluginCaches, createMarketplaceManager, readInstalledPlugins } = await jiti.import("../../../../../lib/omp-plugins.ts");
const { getProjectTrustStatus, setProjectTrustDecision } = await jiti.import("../../../../../lib/project-trust.ts");
const { resolveAgentDir } = await jiti.import("../../../../../bin/web-auth-store.js");
const { GET, POST } = await jiti.import("./route.ts");

const catalogDir = join(root, "catalog");
allowFileRoot(root);

after(async () => {
  if (previousAgentDir === undefined) delete process.env.PI_CODING_AGENT_DIR;
  else process.env.PI_CODING_AGENT_DIR = previousAgentDir;
  refreshDirsFromEnv();
  await rm(root, { recursive: true, force: true });
});

/** A local marketplace whose one plugin has a relative-path source. */
async function writeCatalog(version) {
  await mkdir(join(catalogDir, ".claude-plugin"), { recursive: true });
  await mkdir(join(catalogDir, "plugins", "alpha", "skills", "hello"), { recursive: true });
  await writeFile(join(catalogDir, "plugins", "alpha", "skills", "hello", "SKILL.md"), "---\nname: hello\ndescription: Says hello\n---\nHello.\n");
  await writeFile(
    join(catalogDir, ".claude-plugin", "marketplace.json"),
    JSON.stringify({
      name: "mkt",
      owner: { name: "Test" },
      plugins: [{ name: "alpha", source: "./plugins/alpha", description: "First plugin", version }],
    }),
  );
}

let projectCount = 0;
async function makeProject({ trusted }) {
  const project = join(root, `project-${projectCount++}`);
  if (trusted) {
    await mkdir(join(project, ".omp"), { recursive: true });
    const status = await getProjectTrustStatus(project, resolveAgentDir());
    await setProjectTrustDecision(project, resolveAgentDir(), status.projectRoot, "always-trust", randomUUID());
  } else {
    // A project that configures plugins without an explicit trust decision.
    await mkdir(join(project, ".pi"), { recursive: true });
    await writeFile(join(project, ".pi", "settings.json"), "{}");
  }
  return project;
}

const projectRegistryPath = (project) => join(project, ".omp", "plugins", "installed_plugins.json");

function post(cwd, body) {
  return POST(new Request("http://localhost/api/plugins/marketplaces/plugins", {
    method: "POST",
    headers: { host: "localhost", "content-type": "application/json" },
    body: JSON.stringify({ cwd, ...body }),
  }));
}

function browse(cwd, marketplace) {
  const query = new URLSearchParams({ cwd, ...(marketplace ? { marketplace } : {}) });
  return GET(new Request(`http://localhost/api/plugins/marketplaces/plugins?${query}`));
}

const installed = async (cwd, id) => (await readInstalledPlugins(cwd, { projectTrusted: true })).plugins
  .filter((plugin) => plugin.kind === "marketplace" && plugin.id === id);

beforeEach(async () => {
  await rm(getPluginsDir(), { recursive: true, force: true });
  await rm(getInstalledPluginsRegistryPath(), { force: true });
  await rm(getMarketplacesRegistryPath(), { force: true });
  await rm(getMarketplacesCacheDir(), { recursive: true, force: true });
  await rm(catalogDir, { recursive: true, force: true });
  await writeCatalog("1.0.0");
  await createMarketplaceManager().addMarketplace(catalogDir);
  await clearPluginCaches(root);
});

test("browses a marketplace's plugins", async () => {
  const project = await makeProject({ trusted: true });
  const response = await browse(project, "mkt");
  const body = await response.json();

  assert.equal(response.status, 200);
  assert.deepEqual(body.plugins.map(({ name, source, description, version }) => ({ name, source, description, version })), [
    { name: "alpha", source: "./plugins/alpha", description: "First plugin", version: "1.0.0" },
  ]);
  assert.deepEqual(body.versions, []);
  assert.deepEqual(body.updates, []);

  const unknown = await browse(project, "nope");
  assert.equal(unknown.status, 400);
  assert.equal((await unknown.json()).error, 'Marketplace "nope" not found');
});

test("installs into the user scope and the trusted project's scope", async () => {
  const project = await makeProject({ trusted: true });

  const preview = await post(project, { action: "preview-install", name: "alpha", marketplace: "mkt" });
  assert.equal(preview.status, 200);
  assert.deepEqual(await preview.json(), { valid: true });
  assert.deepEqual(await installed(project, "alpha@mkt"), []);

  const user = await post(project, { action: "install", name: "alpha", marketplace: "mkt" });
  assert.equal(user.status, 200);
  assert.deepEqual((await user.json()).plugins.map(({ id, scope, version }) => ({ id, scope, version })), [
    { id: "alpha@mkt", scope: "user", version: "1.0.0" },
  ]);

  const duplicate = await post(project, { action: "install", name: "alpha", marketplace: "mkt" });
  assert.equal(duplicate.status, 400);
  assert.match((await duplicate.json()).error, /already installed/);

  const inProject = await post(project, { action: "install", name: "alpha", marketplace: "mkt", scope: "project" });
  assert.equal(inProject.status, 200);
  const rows = await installed(project, "alpha@mkt");
  assert.deepEqual(rows.map(({ scope, effective, shadowedBy }) => ({ scope, effective, shadowedBy })).sort((a, b) => a.scope.localeCompare(b.scope)), [
    { scope: "project", effective: true, shadowedBy: undefined },
    { scope: "user", effective: false, shadowedBy: "project" },
  ]);
});

test("refuses a project-scope install for a project whose plugins are not trusted", async () => {
  const project = await makeProject({ trusted: false });

  const refused = await post(project, { action: "install", name: "alpha", marketplace: "mkt", scope: "project" });
  assert.equal(refused.status, 403);
  assert.equal((await refused.json()).error, "Project resources must be trusted before modifying project plugins");
  await assert.rejects(stat(projectRegistryPath(project)), { code: "ENOENT" });

  const user = await post(project, { action: "install", name: "alpha", marketplace: "mkt" });
  assert.equal(user.status, 200);
});

test("refuses a cwd outside the allowed roots and malformed requests", async () => {
  const outside = await mkdtemp(join(tmpdir(), "pi-web-marketplace-plugins-outside-"));
  try {
    assert.equal((await post(outside, { action: "install", name: "alpha", marketplace: "mkt" })).status, 403);
    assert.equal((await browse(outside)).status, 403);
  } finally {
    await rm(outside, { recursive: true, force: true });
  }
  const project = await makeProject({ trusted: true });
  assert.equal((await post(project, { action: "install", marketplace: "mkt" })).status, 400);
  assert.equal((await post(project, { action: "install", name: "alpha", marketplace: "mkt", scope: "global" })).status, 400);
  assert.equal((await post(project, { action: "explode" })).status, 400);
  assert.equal((await post(project, { action: "uninstall", id: "ghost@mkt" })).status, 400);
});

test("an upgrade keeps a disabled plugin disabled", async () => {
  const project = await makeProject({ trusted: true });
  await post(project, { action: "install", name: "alpha", marketplace: "mkt" });
  await createMarketplaceManager().setPluginEnabled("alpha@mkt", false, "user");

  await writeCatalog("1.1.0");
  await createMarketplaceManager().updateMarketplace("mkt");

  const listed = await (await browse(project, "mkt")).json();
  assert.deepEqual(listed.updates, [{ pluginId: "alpha@mkt", scope: "user", from: "1.0.0", to: "1.1.0" }]);
  assert.deepEqual(listed.versions.map(({ pluginId, from, to, declared }) => ({ pluginId, from, to, declared })), [
    { pluginId: "alpha@mkt", from: "1.0.0", to: "1.1.0", declared: true },
  ]);

  const preview = await post(project, { action: "preview-upgrade", id: "alpha@mkt" });
  assert.equal(preview.status, 200);
  assert.deepEqual((await preview.json()).upgrades, [{ scope: "user", from: "1.0.0", to: "1.1.0", change: "upgrade" }]);

  const upgraded = await post(project, { action: "upgrade", id: "alpha@mkt" });
  assert.equal(upgraded.status, 200);
  const [row] = (await upgraded.json()).plugins.filter((plugin) => plugin.id === "alpha@mkt");
  assert.equal(row.version, "1.1.0");
  assert.equal(row.entryEnabled, false);
  assert.equal((await (await browse(project, "mkt")).json()).updates.length, 0);
});

test("uninstalls a plugin from the scope it names", async () => {
  const project = await makeProject({ trusted: true });
  await post(project, { action: "install", name: "alpha", marketplace: "mkt" });
  await post(project, { action: "install", name: "alpha", marketplace: "mkt", scope: "project" });

  const ambiguous = await post(project, { action: "uninstall", id: "alpha@mkt" });
  assert.equal(ambiguous.status, 400);
  assert.match((await ambiguous.json()).error, /installed in both user and project scope/);

  const fromProject = await post(project, { action: "uninstall", id: "alpha@mkt", scope: "project" });
  assert.equal(fromProject.status, 200);
  assert.deepEqual((await installed(project, "alpha@mkt")).map((plugin) => plugin.scope), ["user"]);

  const fromUser = await post(project, { action: "uninstall", id: "alpha@mkt" });
  assert.equal(fromUser.status, 200);
  assert.deepEqual((await fromUser.json()).plugins, []);
});
