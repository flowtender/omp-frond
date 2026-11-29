import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { after } from "node:test";
import { createJiti } from "jiti";
import { refreshDirsFromEnv } from "@oh-my-pi/pi-utils";
import { parse as parseYaml } from "yaml";

const root = await mkdtemp(join(tmpdir(), "omp-frond-model-roles-route-"));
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
const { PUT } = await jiti.import("./route.ts");
allowFileRoot(project);

after(async () => {
  if (previousAgentDir === undefined) delete process.env.PI_CODING_AGENT_DIR;
  else process.env.PI_CODING_AGENT_DIR = previousAgentDir;
  if (previousOffline === undefined) delete process.env.PI_OFFLINE;
  else process.env.PI_OFFLINE = previousOffline;
  refreshDirsFromEnv();
  await rm(root, { recursive: true, force: true });
});

function put(body, headers = { "Content-Type": "application/json", host: "localhost" }) {
  return PUT(new Request("http://localhost/api/model-roles", { method: "PUT", headers, body: JSON.stringify(body) }));
}

async function assign(body) {
  const response = await put(body);
  assert.equal(response.status, 200, JSON.stringify(await response.clone().json()));
  const { roles } = await response.json();
  return roles.find((entry) => entry.role === body.role);
}

const readGlobalRoles = async () => parseYaml(await readFile(join(agentDir, "config.yml"), "utf8"))?.modelRoles ?? {};
const readProjectRoles = async () => parseYaml(await readFile(join(project, ".omp", "config.yml"), "utf8"))?.modelRoles ?? {};

test("a global write reaches config.yml and reads back as the role's selector", async () => {
  const role = await assign({ role: "smol", selector: "acme/small:low", scope: "global" });

  assert.equal(role.selector, "acme/small:low");
  assert.deepEqual(role.layers, { global: "acme/small:low" });
  assert.equal((await readGlobalRoles()).smol, "acme/small:low");
});

test("a project override stays the effective selector after a global write, and each layer keeps its own value", async () => {
  await assign({ cwd: project, role: "plan", selector: "acme/project-plan", scope: "project" });
  const role = await assign({ cwd: project, role: "plan", selector: "acme/global-plan", scope: "global" });

  assert.equal(role.selector, "acme/project-plan");
  assert.deepEqual(role.layers, { global: "acme/global-plan", project: "acme/project-plan" });
  assert.equal((await readProjectRoles()).plan, "acme/project-plan");
  assert.equal((await readGlobalRoles()).plan, "acme/global-plan");
});

test("a null selector clears only the layer written, and the layer below takes over", async () => {
  const role = await assign({ cwd: project, role: "plan", selector: null, scope: "project" });

  assert.equal(role.selector, "acme/global-plan");
  assert.deepEqual(role.layers, { global: "acme/global-plan" });
  assert.equal((await readProjectRoles()).plan ?? null, null, "the SDK may leave a null tombstone for a cleared role");
});

test("refuses a project write without a cwd, a missing role, and a cwd outside the allowed roots", async () => {
  const outside = await mkdtemp(join(tmpdir(), "omp-frond-model-roles-outside-"));
  try {
    for (const [body, status] of [
      [{ role: "smol", selector: "acme/x", scope: "project" }, 400],
      [{ role: "  ", selector: "acme/x", scope: "global" }, 400],
      [{ cwd: outside, role: "smol", selector: "acme/x", scope: "global" }, 403],
    ]) {
      assert.equal((await put(body)).status, status, JSON.stringify(body));
    }
    assert.equal((await readGlobalRoles()).smol, "acme/small:low", "a refused write leaves the role as it was");
  } finally {
    await rm(outside, { recursive: true, force: true });
  }
});

test("refuses cross-origin requests and bodies that are not JSON", async () => {
  const crossOrigin = await put({ role: "smol", selector: "acme/x", scope: "global" }, {
    "Content-Type": "application/json",
    host: "localhost",
    Origin: "https://evil.example",
  });
  assert.equal(crossOrigin.status, 403);

  const plain = await put({ role: "smol", selector: "acme/x", scope: "global" }, { "Content-Type": "text/plain", host: "localhost" });
  assert.equal(plain.status, 415);
  assert.equal((await readGlobalRoles()).smol, "acme/small:low");
});
