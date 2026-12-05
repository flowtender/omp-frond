import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { after } from "node:test";
import { createJiti } from "jiti";
import { refreshDirsFromEnv } from "@oh-my-pi/pi-utils";
import { parse as parseYaml } from "yaml";

const root = await mkdtemp(join(tmpdir(), "omp-frond-settings-catalogue-"));
const agentDir = join(root, "agent");
const project = join(root, "project");
const previousAgentDir = process.env.PI_CODING_AGENT_DIR;
const previousOffline = process.env.PI_OFFLINE;
process.env.PI_CODING_AGENT_DIR = agentDir;
process.env.PI_OFFLINE = "1";
refreshDirsFromEnv();
await mkdir(agentDir, { recursive: true });
await mkdir(project);

const jiti = createJiti(import.meta.url, { alias: { "@": process.cwd() }, interopDefault: true, moduleCache: false });
const { allowFileRoot } = await jiti.import("../../../lib/file-access.ts");
const { DELETE, GET, PATCH } = await jiti.import("./route.ts");
allowFileRoot(project);

after(async () => {
  delete process.env.HINDSIGHT_REQUEST_TIMEOUT_MS;
  if (previousAgentDir === undefined) delete process.env.PI_CODING_AGENT_DIR;
  else process.env.PI_CODING_AGENT_DIR = previousAgentDir;
  if (previousOffline === undefined) delete process.env.PI_OFFLINE;
  else process.env.PI_OFFLINE = previousOffline;
  refreshDirsFromEnv();
  await rm(root, { recursive: true, force: true });
});

const headers = { "Content-Type": "application/json", host: "localhost" };
const patch = (body) => PATCH(new Request("http://localhost/api/settings", { method: "PATCH", headers, body: JSON.stringify(body) }));
const remove = (query) => DELETE(new Request(`http://localhost/api/settings?${query}`, { method: "DELETE", headers }));
async function field(path, query = "") {
  const response = await GET(new Request(`http://localhost/api/settings${query}`, { headers }));
  assert.equal(response.status, 200);
  return (await response.json()).fields.find((item) => item.path === path);
}
const readGlobalConfig = async () => parseYaml(await readFile(join(agentDir, "config.yml"), "utf8")) ?? {};

test("the SDK's own validation error reaches the client, globally and for a project", async () => {
  for (const scope of [{}, { project }]) {
    const response = await patch({ path: "session.warnCost", value: -5, ...scope });
    assert.equal(response.status, 400);
    assert.match((await response.json()).error, /positive USD amount/);
  }
  assert.equal((await field("session.warnCost")).configured, false);
});

test("a setting that defaults to unset is saved, then cleared back to unset", async () => {
  assert.equal((await field("session.maxCost")).value, null);
  const saved = await patch({ path: "session.maxCost", value: 12.5 });
  assert.equal(saved.status, 200);
  assert.equal((await readGlobalConfig()).session.maxCost, 12.5);
  assert.deepEqual(await field("session.maxCost").then(({ value, configured }) => ({ value, configured })), { value: 12.5, configured: true });

  const cleared = await remove("path=session.maxCost");
  assert.equal(cleared.status, 200);
  assert.equal((await readGlobalConfig()).session?.maxCost, undefined);
  assert.deepEqual(await field("session.maxCost").then(({ value, configured }) => ({ value, configured })), { value: null, configured: false });
});

test("a global-only setting is refused at project scope and nothing is written there", async () => {
  const response = await patch({ path: "shellPath", value: "/bin/sh", project });
  assert.equal(response.status, 400);
  assert.match((await response.json()).error, /globally/);
  await assert.rejects(readFile(join(project, ".omp", "config.yml"), "utf8"), { code: "ENOENT" });
  assert.equal((await field("shellPath", `?project=${encodeURIComponent(project)}`)).globalOnly, true);
});

test("a project value for a setting that allows one is written to the project and removed again", async () => {
  assert.equal((await patch({ path: "retry.baseDelayMs", value: 900, project })).status, 200);
  assert.equal(parseYaml(await readFile(join(project, ".omp", "config.yml"), "utf8")).retry.baseDelayMs, 900);
  const query = `?project=${encodeURIComponent(project)}`;
  assert.equal((await field("retry.baseDelayMs", query)).projectOverride, true);

  assert.equal((await remove(`project=${encodeURIComponent(project)}&path=retry.baseDelayMs`)).status, 200);
  assert.equal((await field("retry.baseDelayMs", query)).projectOverride, false);
});

test("a credential is saved globally and never returned", async () => {
  const saved = await patch({ path: "searxng.token", value: "s3cret-token" });
  assert.equal(saved.status, 200);
  assert.doesNotMatch(JSON.stringify(await saved.json()), /s3cret-token/);
  assert.equal((await readGlobalConfig()).searxng.token, "s3cret-token");

  const shown = await field("searxng.token");
  assert.equal(shown.type, "secret");
  assert.equal(shown.value, null);
  assert.equal(shown.configured, true);
  assert.doesNotMatch(JSON.stringify(shown), /s3cret-token/);

  assert.equal((await remove("path=searxng.token")).status, 200);
  assert.equal((await field("searxng.token")).configured, false);
});

test("a value an environment variable fixes is reported with its source and cannot be written", async () => {
  process.env.HINDSIGHT_REQUEST_TIMEOUT_MS = "4321";
  const shown = await field("hindsight.requestTimeoutMs");
  assert.equal(shown.envSource, "HINDSIGHT_REQUEST_TIMEOUT_MS");
  assert.equal(shown.readOnly, true);
  assert.equal(shown.value, 4321);

  const refused = await patch({ path: "hindsight.requestTimeoutMs", value: 99 });
  assert.equal(refused.status, 400);
  assert.match((await refused.json()).error, /HINDSIGHT_REQUEST_TIMEOUT_MS/);
  assert.equal((await readGlobalConfig()).hindsight?.requestTimeoutMs, undefined);

  delete process.env.HINDSIGHT_REQUEST_TIMEOUT_MS;
  const unset = await field("hindsight.requestTimeoutMs");
  assert.equal(unset.envSource, undefined);
  assert.equal(unset.value, 30000);
});

test("settings with a host default say so, and an unknown or unplaced setting is refused", async () => {
  assert.equal((await field("async.maxJobs")).hostDefault, true);
  assert.equal((await patch({ path: "setupVersion", value: 3 })).status, 400);
  assert.equal((await patch({ path: "compaction.modelThresholds", value: { "acme/big": "50%" } })).status, 400);
  assert.equal((await remove("path=no.such.setting")).status, 400);
});

test("every catalogue setting is listed with a field type, and Advanced lists its groups", async () => {
  const { catalogueIds } = await jiti.import("../../../lib/settings-catalogue.ts");
  const body = await (await GET(new Request("http://localhost/api/settings", { headers }))).json();
  const listed = new Map(body.fields.map((item) => [item.path, item]));
  for (const id of catalogueIds()) assert.ok(listed.get(id)?.type, `${id} has a field`);
  const advanced = body.tabs.find((tab) => tab.id === "advanced");
  assert.deepEqual(advanced.groups, [...new Set(body.fields.filter((item) => item.tab === "advanced").map((item) => item.group))]);
});
