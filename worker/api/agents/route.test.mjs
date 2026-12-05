import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { after } from "node:test";
import { createJiti } from "jiti";
import { refreshDirsFromEnv } from "@oh-my-pi/pi-utils";
import { parse as parseYaml } from "yaml";

const root = await mkdtemp(join(tmpdir(), "omp-frond-agents-route-"));
const agentDir = join(root, "agent");
const project = join(root, "project");
const previousAgentDir = process.env.PI_CODING_AGENT_DIR;
const previousOffline = process.env.PI_OFFLINE;
process.env.PI_CODING_AGENT_DIR = agentDir;
process.env.PI_OFFLINE = "1";
refreshDirsFromEnv();

const agentFile = (name) => `---\nname: ${name}\ndescription: The ${name} test agent.\n---\n\nYou are ${name}.\n`;
await mkdir(join(agentDir, "agents"), { recursive: true });
await mkdir(join(project, ".omp", "agents"), { recursive: true });
await writeFile(join(agentDir, "agents", "alpha.md"), agentFile("alpha"));
await writeFile(join(agentDir, "agents", "beta.md"), agentFile("beta"));
await writeFile(join(project, ".omp", "agents", "gamma.md"), agentFile("gamma"));
await writeFile(join(agentDir, "models.json"), JSON.stringify({
  providers: {
    acme: {
      baseUrl: "https://example.invalid/v1",
      apiKey: "sk-test",
      api: "openai-completions",
      models: [{ id: "big", name: "Big", contextWindow: 400000, maxTokens: 8000 }, { id: "small", name: "Small", contextWindow: 100000, maxTokens: 8000 }],
    },
  },
}));

// Both layers start with entries for both agents, and with settings the panel never touches.
const GLOBAL_CONFIG = `task:
  maxConcurrency: 3
  disabledAgents:
    - beta
  agentModelOverrides:
    alpha: acme/small
    beta: acme/big:high
  agentPrewalk:
    beta: "on"
  agentSoftRequestBudget:
    beta: 40
  agentAccountPools:
    beta:
      openai-codex:
        - account:beta
`;
const PROJECT_CONFIG = `task:
  agentModelOverrides:
    beta: acme/project-beta
  agentSoftRequestBudget:
    alpha: 10
`;
await writeFile(join(agentDir, "config.yml"), GLOBAL_CONFIG);
await writeFile(join(project, ".omp", "config.yml"), PROJECT_CONFIG);

const jiti = createJiti(import.meta.url, { alias: { "@": process.cwd() }, interopDefault: true, moduleCache: false });
const { allowFileRoot } = await jiti.import("../../../lib/file-access.ts");
const { getOmpRuntime } = await jiti.import("../../../lib/omp-runtime.ts");
const route = await jiti.import("./route.ts");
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
const put = (body) => route.PUT(new Request("http://localhost/api/agents", { method: "PUT", headers, body: JSON.stringify({ cwd: project, ...body }) }));
const readRaw = (dir) => readFile(join(dir, "config.yml"), "utf8");
const readGlobal = async () => parseYaml(await readRaw(agentDir)).task;
const readProject = async () => parseYaml(await readRaw(join(project, ".omp"))).task;

async function load(scope = "global") {
  const response = await route.GET(new Request(`http://localhost/api/agents?${new URLSearchParams({ cwd: project, scope })}`, { headers }));
  assert.equal(response.status, 200);
  return response.json();
}
async function agent(name, scope = "global") {
  return (await load(scope)).agents.find((entry) => entry.name === name);
}
async function save(body) {
  const response = await put(body);
  assert.equal(response.status, 200, JSON.stringify(await response.clone().json()));
  return (await response.json()).agents;
}
async function refused(body) {
  const response = await put(body);
  assert.equal(response.status, 400);
  return (await response.json()).error;
}

test("every agent omp discovers is listed with its source and the settings of the layer shown", async () => {
  const { agents, models, serviceTiers, requestBudgetDefault } = await load();
  const sources = Object.fromEntries(agents.map((entry) => [entry.name, entry.source]));
  assert.equal(sources.alpha, "user");
  assert.equal(sources.beta, "user");
  assert.equal(sources.gamma, "project");
  assert.ok(Object.values(sources).includes("bundled"));
  assert.deepEqual(agents.map((entry) => entry.source).filter((source, index, all) => all.indexOf(source) === index), ["project", "user", "bundled"]);
  assert.deepEqual(models.map((model) => model.selector).filter((selector) => selector.startsWith("acme/")).sort(), ["acme/big", "acme/small"]);
  assert.ok(serviceTiers.some((tier) => tier.value === "priority"));
  assert.equal(typeof requestBudgetDefault, "number");

  const alpha = await agent("alpha");
  assert.deepEqual(alpha.values, { model: { text: "acme/small", layer: "global" } });
  assert.equal(alpha.disabled, false);
  const beta = await agent("beta");
  assert.deepEqual(beta.values, {
    model: { text: "acme/big:high", layer: "global" },
    prewalk: { text: "on", layer: "global" },
    requestBudget: { text: "40", layer: "global" },
  });
  assert.deepEqual(beta.accountPools, { "openai-codex": { keys: ["account:beta"], layer: "global" } });
  assert.equal(beta.disabled, true);
});

test("a project shows its own entries over the global ones, entry by entry", async () => {
  const alpha = await agent("alpha", "project");
  assert.deepEqual(alpha.values, { model: { text: "acme/small", layer: "global" }, requestBudget: { text: "10", layer: "project" } });
  const beta = await agent("beta", "project");
  assert.deepEqual(beta.values, {
    model: { text: "acme/project-beta", layer: "project" },
    prewalk: { text: "on", layer: "global" },
    requestBudget: { text: "40", layer: "global" },
  });
  assert.equal(beta.disabledLayer, "global");
});

test("editing one agent globally leaves the other agents' entries, the other settings and the project's file as they are", async () => {
  const projectBefore = await readRaw(join(project, ".omp"));

  await save({ scope: "global", agent: "alpha", property: "prewalk", value: "off" });
  await save({ scope: "global", agent: "alpha", property: "model", value: "acme/big" });
  await save({ scope: "global", agent: "alpha", property: "requestBudget", value: "25" });
  await save({ scope: "global", agent: "alpha", property: "serviceTier", value: "priority" });
  await save({ scope: "global", agent: "alpha", property: "advisor", value: "on" });
  await save({ scope: "global", agent: "alpha", property: "prewalkAuto", value: "acme/small" });

  const task = await readGlobal();
  assert.deepEqual(task.agentModelOverrides, { alpha: "acme/big", beta: "acme/big:high" });
  assert.deepEqual(task.agentPrewalk, { beta: "on", alpha: "off" });
  assert.deepEqual(task.agentSoftRequestBudget, { beta: 40, alpha: 25 });
  assert.deepEqual(task.agentServiceTierOverrides, { alpha: "priority" });
  assert.deepEqual(task.agentAdvisor, { alpha: "on" });
  assert.deepEqual(task.agentPrewalkAuto, { alpha: "acme/small" });
  assert.deepEqual(task.agentAccountPools, { beta: { "openai-codex": ["account:beta"] } });
  assert.deepEqual(task.disabledAgents, ["beta"]);
  assert.equal(task.maxConcurrency, 3);
  assert.equal(await readRaw(join(project, ".omp")), projectBefore);

  // An empty value removes that agent's entry only; the map keeps the other agent.
  await save({ scope: "global", agent: "alpha", property: "model", value: "" });
  await save({ scope: "global", agent: "alpha", property: "requestBudget", value: "  " });
  const after = await readGlobal();
  assert.deepEqual(after.agentModelOverrides, { beta: "acme/big:high" });
  assert.deepEqual(after.agentSoftRequestBudget, { beta: 40 });
  assert.equal(await readRaw(join(project, ".omp")), projectBefore);
});

test("compaction limits are stored in omp's notation and a model list stays the text typed", async () => {
  await save({ scope: "global", agent: "alpha", property: "compactionLimit", value: "90k" });
  assert.deepEqual((await readGlobal()).agentCompactionThresholdOverrides, { alpha: 90000 });
  assert.equal((await agent("alpha")).values.compactionLimit.text, "90k");
  await save({ scope: "global", agent: "alpha", property: "compactionLimit", value: "80%" });
  assert.deepEqual((await readGlobal()).agentCompactionThresholdOverrides, { alpha: "80%" });
  await save({ scope: "global", agent: "alpha", property: "compactionLimit", value: "" });
  assert.equal((await readGlobal()).agentCompactionThresholdOverrides, undefined);

  await save({ scope: "global", agent: "alpha", property: "model", value: "smol, acme/big:low" });
  assert.equal((await agent("alpha")).values.model.text, "smol, acme/big:low");
  await save({ scope: "global", agent: "alpha", property: "model", value: "" });
});

test("a project writes only the agent's own key of its config and leaves the global file and the other agent alone", async () => {
  const globalBefore = await readRaw(agentDir);

  await save({ scope: "project", agent: "alpha", property: "model", value: "acme/project-alpha" });
  await save({ scope: "project", agent: "gamma", property: "advisor", value: "off" });
  await save({ scope: "project", agent: "alpha", property: "compactionLimit", value: "50%" });

  const task = await readProject();
  assert.deepEqual(task.agentModelOverrides, { beta: "acme/project-beta", alpha: "acme/project-alpha" });
  assert.deepEqual(task.agentSoftRequestBudget, { alpha: 10 });
  assert.deepEqual(task.agentAdvisor, { gamma: "off" });
  assert.deepEqual(task.agentCompactionThresholdOverrides, { alpha: "50%" });
  assert.equal(await readRaw(agentDir), globalBefore);

  assert.deepEqual((await agent("alpha", "project")).values.model, { text: "acme/project-alpha", layer: "project" });
  assert.deepEqual((await agent("alpha", "global")).values.model, undefined);

  // Emptying a project entry removes it, and the map it leaves empty; the global value applies again.
  await save({ scope: "project", agent: "beta", property: "model", value: "" });
  await save({ scope: "project", agent: "alpha", property: "compactionLimit", value: "" });
  await save({ scope: "project", agent: "gamma", property: "advisor", value: "" });
  const cleared = await readProject();
  assert.deepEqual(cleared.agentModelOverrides, { alpha: "acme/project-alpha" });
  assert.equal(cleared.agentAdvisor, undefined);
  assert.equal(cleared.agentCompactionThresholdOverrides, undefined);
  assert.deepEqual(cleared.agentSoftRequestBudget, { alpha: 10 });
  assert.deepEqual((await agent("beta", "project")).values.model, { text: "acme/big:high", layer: "global" });
  assert.equal(await readRaw(agentDir), globalBefore);
});

test("enabling and disabling adds or removes only that agent's name, and only globally", async () => {
  await save({ scope: "global", agent: "alpha", property: "enabled", value: false });
  assert.deepEqual((await readGlobal()).disabledAgents, ["beta", "alpha"]);
  assert.equal((await agent("alpha")).disabled, true);
  assert.equal((await agent("beta")).disabled, true);

  await save({ scope: "global", agent: "alpha", property: "enabled", value: true });
  assert.deepEqual((await readGlobal()).disabledAgents, ["beta"]);

  const globalBefore = await readRaw(agentDir);
  const projectBefore = await readRaw(join(project, ".omp"));
  assert.match(await refused({ scope: "project", agent: "alpha", property: "enabled", value: false }), /saved globally/);
  assert.match(await refused({ scope: "global", agent: "alpha", property: "enabled", value: "no" }), /true or false/);
  assert.equal(await readRaw(agentDir), globalBefore);
  assert.equal(await readRaw(join(project, ".omp")), projectBefore);
});

test("an account pool lists the stored OAuth accounts and is written per agent and provider", async () => {
  const { authStorage } = await getOmpRuntime();
  const login = (accountId) => ({ type: "oauth", access: `access-${accountId}`, refresh: `refresh-${accountId}`, expires: Date.now() + 3_600_000, email: "pool@example.com", accountId, orgId: `org-${accountId}` });
  await authStorage.credentials.set("openai-codex", [login("one"), login("two")]);
  try {
    const { accounts } = await load();
    const stored = accounts.filter((account) => account.provider === "openai-codex").map((account) => account.identityKey);
    assert.equal(stored.length, 2);
    assert.notEqual(stored[0], stored[1]);

    await save({ scope: "global", agent: "alpha", property: "accountPool", value: { provider: "openai-codex", keys: [stored[0]] } });
    await save({ scope: "global", agent: "alpha", property: "accountPool", value: { provider: "anthropic", keys: ["email:a@b.c"] } });
    assert.deepEqual((await readGlobal()).agentAccountPools, {
      beta: { "openai-codex": ["account:beta"] },
      alpha: { "openai-codex": [stored[0]], anthropic: ["email:a@b.c"] },
    });

    // No keys lifts that provider's restriction; the agent's other providers and other agents stay.
    await save({ scope: "global", agent: "alpha", property: "accountPool", value: { provider: "openai-codex", keys: [] } });
    assert.deepEqual((await readGlobal()).agentAccountPools.alpha, { anthropic: ["email:a@b.c"] });

    const globalBefore = await readRaw(agentDir);
    await save({ scope: "project", agent: "alpha", property: "accountPool", value: { provider: "openai-codex", keys: [stored[1]] } });
    assert.deepEqual((await readProject()).agentAccountPools, { alpha: { "openai-codex": [stored[1]] } });
    assert.equal(await readRaw(agentDir), globalBefore);
    const shown = (await agent("alpha", "project")).accountPools;
    assert.deepEqual(shown, { "openai-codex": { keys: [stored[1]], layer: "project" }, anthropic: { keys: ["email:a@b.c"], layer: "global" } });

    await save({ scope: "project", agent: "alpha", property: "accountPool", value: { provider: "openai-codex", keys: [] } });
    assert.equal((await readProject()).agentAccountPools, undefined);

    await save({ scope: "global", agent: "alpha", property: "accountPool", value: { provider: "anthropic", keys: [] } });
    assert.deepEqual((await readGlobal()).agentAccountPools, { beta: { "openai-codex": ["account:beta"] } });
  } finally {
    await authStorage.credentials.remove("openai-codex");
  }
});

test("the SDK's validation message reaches the client and nothing is written", async () => {
  const globalBefore = await readRaw(agentDir);
  const projectBefore = await readRaw(join(project, ".omp"));
  const cases = [
    [{ property: "requestBudget", value: "lots" }, /Invalid task\.agentSoftRequestBudget\.alpha: expected a non-negative integer request count/],
    [{ property: "requestBudget", value: "-3" }, /Invalid task\.agentSoftRequestBudget\.alpha/],
    [{ property: "serviceTier", value: "turbo" }, /Invalid service tier for task\.agentServiceTierOverrides\.alpha: turbo\. Expected one of: inherit, none/],
    [{ property: "compactionLimit", value: "f400k" }, /Invalid task\.agentCompactionThresholdOverrides\.alpha: expected a positive integer token count/],
    [{ property: "compactionLimit", value: "150%" }, /Invalid task\.agentCompactionThresholdOverrides\.alpha/],
    [{ property: "compactionLimit", value: "lots" }, /Invalid task\.agentCompactionThresholdOverrides\.alpha/],
    [{ property: "accountPool", value: { provider: "openai-codex", keys: [" padded "] } }, /Invalid task\.agentAccountPools\.alpha\.openai-codex: expected a list of OAuth identity keys/],
  ];
  for (const [change, message] of cases) {
    for (const scope of ["global", "project"]) {
      const error = await refused({ scope, agent: "alpha", ...change });
      assert.match(error, message, JSON.stringify([change, scope]));
    }
  }
  assert.equal(await readRaw(agentDir), globalBefore);
  assert.equal(await readRaw(join(project, ".omp")), projectBefore);
});

test("an unknown agent or property, and a project outside the allowed roots, are refused", async () => {
  assert.equal(await refused({ scope: "global", agent: "nobody", property: "model", value: "x" }), "Unknown agent");
  assert.equal(await refused({ scope: "global", agent: "alpha", property: "colour", value: "x" }), "Unknown property");
  assert.match(await refused({ scope: "global", agent: "alpha", property: "model", value: 3 }), /value must be text/);

  const outside = await mkdtemp(join(tmpdir(), "omp-frond-agents-outside-"));
  try {
    const read = await route.GET(new Request(`http://localhost/api/agents?${new URLSearchParams({ cwd: outside, scope: "project" })}`, { headers }));
    assert.equal(read.status, 403);
    const written = await route.PUT(new Request("http://localhost/api/agents", { method: "PUT", headers, body: JSON.stringify({ cwd: outside, scope: "project", agent: "alpha", property: "model", value: "x" }) }));
    assert.equal(written.status, 403);
    await assert.rejects(readFile(join(outside, ".omp", "config.yml"), "utf8"), { code: "ENOENT" });
  } finally {
    await rm(outside, { recursive: true, force: true });
  }
});
