import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { after } from "node:test";
import { createJiti } from "jiti";
import { refreshDirsFromEnv } from "@oh-my-pi/pi-utils";
import { parse as parseYaml } from "yaml";

const root = await mkdtemp(join(tmpdir(), "omp-frond-model-providers-route-"));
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
const providers = await jiti.import("./route.ts");
const order = await jiti.import("../model-roles/order/route.ts");
allowFileRoot(project);

after(async () => {
  if (previousAgentDir === undefined) delete process.env.PI_CODING_AGENT_DIR;
  else process.env.PI_CODING_AGENT_DIR = previousAgentDir;
  if (previousOffline === undefined) delete process.env.PI_OFFLINE;
  else process.env.PI_OFFLINE = previousOffline;
  refreshDirsFromEnv();
  await rm(root, { recursive: true, force: true });
});

const headers = { "Content-Type": "application/json", host: "localhost" };
const putProviders = (body) => providers.PUT(new Request("http://localhost/api/model-providers", { method: "PUT", headers, body: JSON.stringify(body) }));
const putOrder = (body) => order.PUT(new Request("http://localhost/api/model-roles/order", { method: "PUT", headers, body: JSON.stringify(body) }));
const globalConfig = async () => parseYaml(await readFile(join(agentDir, "config.yml"), "utf8")) ?? {};

test("switching providers off and on keeps the other ids and drops the key when none is left", async () => {
  await putProviders({ provider: "openai", disabled: true });
  const both = await (await putProviders({ provider: "anthropic", disabled: true })).json();
  assert.deepEqual(both.disabled, ["openai", "anthropic"]);
  assert.deepEqual((await globalConfig()).disabledProviders, ["openai", "anthropic"]);

  await putProviders({ provider: "openai", disabled: false });
  const none = await (await putProviders({ provider: "anthropic", disabled: false })).json();
  assert.deepEqual(none.disabled, []);
  assert.equal((await globalConfig()).disabledProviders, undefined);
});

test("the provider order is saved as given and cleared when empty", async () => {
  const saved = await (await putProviders({ order: ["anthropic", "openai"] })).json();
  assert.deepEqual(saved.order, ["anthropic", "openai"]);
  assert.deepEqual((await globalConfig()).modelProviderOrder, ["anthropic", "openai"]);

  await putProviders({ order: [] });
  assert.equal((await globalConfig()).modelProviderOrder, undefined);
});

test("a disabledProviders list with a path-scoped entry is left alone", async () => {
  const scoped = [{ path: project, providers: ["openai"] }];
  const { getOmpRuntime } = await jiti.import("../../../lib/omp-runtime.ts");
  const { setSetting } = await jiti.import("../../../lib/omp-settings.ts");
  const { settings } = await getOmpRuntime();
  setSetting(settings, "disabledProviders", scoped);
  await settings.flush();

  const response = await putProviders({ provider: "anthropic", disabled: true });
  assert.equal(response.status, 409);
  assert.deepEqual((await globalConfig()).disabledProviders, scoped);
});

test("moving a role reorders the cycle in the layer written and the role table follows it", async () => {
  const moved = await (await putOrder({ role: "default", delta: -1, scope: "global" })).json();
  assert.deepEqual(moved.roles.slice(0, 3).map((role) => role.role), ["default", "smol", "slow"]);
  assert.deepEqual((await globalConfig()).cycleOrder, ["default", "smol", "slow"]);

  const projectMoved = await (await putOrder({ cwd: project, role: "slow", delta: -1, scope: "project" })).json();
  assert.deepEqual(projectMoved.roles.slice(0, 3).map((role) => role.role), ["default", "slow", "smol"]);
  assert.deepEqual(parseYaml(await readFile(join(project, ".omp", "config.yml"), "utf8")).cycleOrder, ["default", "slow", "smol"]);
  assert.deepEqual((await globalConfig()).cycleOrder, ["default", "smol", "slow"], "the global cycle is untouched");
});

test("refuses a move past the end, a role outside the cycle, a bad delta and a project write without a cwd", async () => {
  for (const [body, status] of [
    [{ role: "default", delta: -1, scope: "global" }, 409],
    [{ role: "plan", delta: 1, scope: "global" }, 409],
    [{ role: "default", delta: 2, scope: "global" }, 400],
    [{ role: "default", delta: 1, scope: "project" }, 400],
    [{ delta: 1, scope: "global" }, 400],
  ]) {
    assert.equal((await putOrder(body)).status, status, JSON.stringify(body));
  }
});

test("refuses cross-origin and non-JSON writes", async () => {
  const crossOrigin = await providers.PUT(new Request("http://localhost/api/model-providers", {
    method: "PUT", headers: { ...headers, origin: "http://evil.example" }, body: JSON.stringify({ order: ["x"] }),
  }));
  assert.equal(crossOrigin.status, 403);
  const text = await providers.PUT(new Request("http://localhost/api/model-providers", { method: "PUT", headers: { "Content-Type": "text/plain", host: "localhost" }, body: "x" }));
  assert.equal(text.status, 415);
});
