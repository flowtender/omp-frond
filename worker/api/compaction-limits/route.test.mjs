import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { after } from "node:test";
import { createJiti } from "jiti";
import { refreshDirsFromEnv } from "@oh-my-pi/pi-utils";
import { parse as parseYaml } from "yaml";

const root = await mkdtemp(join(tmpdir(), "omp-frond-compaction-limits-"));
const agentDir = join(root, "agent");
const project = join(root, "project");
const previousAgentDir = process.env.PI_CODING_AGENT_DIR;
const previousOffline = process.env.PI_OFFLINE;
process.env.PI_CODING_AGENT_DIR = agentDir;
process.env.PI_OFFLINE = "1";
refreshDirsFromEnv();
await mkdir(agentDir, { recursive: true });
await mkdir(project);
await writeFile(join(agentDir, "models.json"), JSON.stringify({
  providers: {
    acme: {
      baseUrl: "https://example.invalid/v1",
      apiKey: "sk-test",
      api: "openai-completions",
      models: [{ id: "big", name: "Big", contextWindow: 400000, maxTokens: 8000 }],
    },
  },
}));

const jiti = createJiti(import.meta.url, { alias: { "@": process.cwd() }, interopDefault: true, moduleCache: false });
const { allowFileRoot } = await jiti.import("../../../lib/file-access.ts");
const limitsRoute = await jiti.import("./route.ts");
const rolesRoute = await jiti.import("../model-roles/route.ts");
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
const put = (body) => limitsRoute.PUT(new Request("http://localhost/api/compaction-limits", { method: "PUT", headers, body: JSON.stringify(body) }));
const list = async (scope = "global") => {
  const query = new URLSearchParams({ scope, ...(scope === "project" ? { cwd: project } : {}) });
  const response = await limitsRoute.GET(new Request(`http://localhost/api/compaction-limits?${query}`, { headers }));
  assert.equal(response.status, 200);
  return (await response.json()).limits;
};
const globalLimits = async () => parseYaml(await readFile(join(agentDir, "config.yml"), "utf8"))?.compaction?.modelThresholds;
const projectLimits = async () => parseYaml(await readFile(join(project, ".omp", "config.yml"), "utf8"))?.compaction?.modelThresholds;

/** What the Model roles panel's `default` role card shows for the model it runs. */
async function roleCard(cwd) {
  const response = await rolesRoute.GET(new Request(`http://localhost/api/model-roles${cwd ? `?cwd=${encodeURIComponent(cwd)}` : ""}`, { headers }));
  assert.equal(response.status, 200);
  const role = (await response.json()).roles.find((entry) => entry.role === "default");
  return role.facts.compaction;
}

test("a saved limit changes what the role card shows, and an exact model beats a prefix", async () => {
  const assigned = await rolesRoute.PUT(new Request("http://localhost/api/model-roles", { method: "PUT", headers, body: JSON.stringify({ role: "default", selector: "acme/big", scope: "global" }) }));
  assert.equal(assigned.status, 200);
  const baseline = await roleCard();
  assert.notEqual(baseline.source, "acme/big");

  const saved = await put({ scope: "global", key: "acme/big", input: "50%" });
  assert.equal(saved.status, 200);
  assert.deepEqual((await saved.json()).limits, [{ key: "acme/big", entry: "50%", text: "50%", layer: "global" }]);
  assert.equal((await globalLimits())["acme/big"], "50%");
  assert.deepEqual(await roleCard().then(({ tokens, source }) => ({ tokens, source })), { tokens: 200000, source: "acme/big" });

  assert.equal((await put({ scope: "global", key: "acme/*", input: "10%" })).status, 200);
  assert.equal((await roleCard()).source, "acme/big");
  assert.deepEqual((await list()).map(({ key, text }) => [key, text]), [["acme/*", "10%"], ["acme/big", "50%"]]);

  // Removing the exact entry lets the prefix apply; the prefix entry was never touched.
  assert.equal((await put({ scope: "global", key: "acme/big", input: "" })).status, 200);
  assert.deepEqual(await roleCard().then(({ tokens, source }) => ({ tokens, source })), { tokens: 40000, source: "acme/*" });
  assert.deepEqual(await globalLimits(), { "acme/*": "10%" });
});

test("a token count in omp's notation is stored as the entry omp validates", async () => {
  for (const [input, entry, text] of [["90k", 90000, "90k"], ["f400k", "f400000", "f400k"], ["1m", 1000000, "1m"], ["123456", 123456, "123456"]]) {
    const saved = await put({ scope: "global", key: "acme/big", input });
    assert.equal(saved.status, 200, input);
    assert.deepEqual((await saved.json()).limits.find(({ key }) => key === "acme/big"), { key: "acme/big", entry, text, layer: "global" });
  }
  assert.equal((await put({ scope: "global", key: "acme/big", input: "" })).status, 200);
});

test("the SDK's validation message reaches the client and nothing is written", async () => {
  const before = await globalLimits();
  const cases = [
    [{ key: "nonsense", input: "50%" }, /Invalid compaction\.modelThresholds key "nonsense": expected `provider\/model-id`/],
    [{ key: "acme/*/x", input: "50%" }, /`\*` is only allowed as the last character/],
    [{ key: "acme/big", input: "lots" }, /Invalid compaction\.modelThresholds\.acme\/big: expected a positive integer token count/],
    [{ key: "acme/big", input: "0%" }, /Invalid compaction\.modelThresholds\.acme\/big/],
    [{ key: "acme/big", input: "150%" }, /Invalid compaction\.modelThresholds\.acme\/big/],
  ];
  for (const [body, message] of cases) {
    for (const scope of [{ scope: "global" }, { scope: "project", cwd: project }]) {
      const response = await put({ ...body, ...scope });
      assert.equal(response.status, 400, JSON.stringify([body, scope]));
      assert.match((await response.json()).error, message);
    }
  }
  assert.deepEqual(await globalLimits(), before);
  await assert.rejects(readFile(join(project, ".omp", "config.yml"), "utf8"), { code: "ENOENT" });
});

test("a project writes its own entry, leaves the global ones alone, and the role card follows the scope", async () => {
  assert.equal((await put({ scope: "global", key: "acme/big", input: "50%" })).status, 200);
  assert.equal((await put({ scope: "project", cwd: project, key: "acme/big", input: "30%" })).status, 200);
  assert.deepEqual(await projectLimits(), { "acme/big": "30%" });
  assert.deepEqual(await globalLimits(), { "acme/*": "10%", "acme/big": "50%" });

  assert.deepEqual(await list("project"), [
    { key: "acme/*", entry: "10%", text: "10%", layer: "global" },
    { key: "acme/big", entry: "30%", text: "30%", layer: "project" },
  ]);
  assert.deepEqual((await list("global")).map(({ key, text, layer }) => [key, text, layer]), [["acme/*", "10%", "global"], ["acme/big", "50%", "global"]]);
  assert.equal((await roleCard(project)).tokens, 120000);
  assert.equal((await roleCard()).tokens, 200000);

  // Emptying the project's entry removes it and the mapping it leaves empty; the global entry applies again.
  assert.equal((await put({ scope: "project", cwd: project, key: "acme/big", input: "" })).status, 200);
  assert.equal(await projectLimits(), undefined);
  assert.equal((await roleCard(project)).tokens, 200000);
});

test("a project scope needs an allowed project", async () => {
  const outside = await mkdtemp(join(tmpdir(), "omp-frond-compaction-limits-outside-"));
  try {
    assert.equal((await put({ scope: "project", key: "acme/big", input: "50%" })).status, 400);
    assert.equal((await put({ scope: "global", cwd: outside, key: "acme/big", input: "50%" })).status, 403);
    const read = await limitsRoute.GET(new Request(`http://localhost/api/compaction-limits?scope=project&cwd=${encodeURIComponent(outside)}`, { headers }));
    assert.equal(read.status, 403);
  } finally {
    await rm(outside, { recursive: true, force: true });
  }
});
