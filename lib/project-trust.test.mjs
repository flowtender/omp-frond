import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdir, mkdtemp, readFile, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { promisify } from "node:util";
import test from "node:test";
import { bindProjectOpening, getChatProjectPolicy, getProjectTrustStatus, setProjectTrustDecision } from "./project-trust.ts";

const exec = promisify(execFile);

async function createProjectFixture(t) {
  const root = await realpath(await mkdtemp(join(tmpdir(), "omp-frond-project-trust-")));
  t.after(() => rm(root, { recursive: true, force: true }));
  const cwd = join(root, "project");
  const agentDir = join(root, "agent");
  await mkdir(cwd);
  await mkdir(agentDir);
  return { root, cwd, agentDir };
}

async function addTool(cwd) {
  const dir = join(cwd, ".omp", "tools");
  await mkdir(dir, { recursive: true });
  await writeFile(join(dir, "review.ts"), "throw new Error('The inventory must not import this');\n");
}

test("empty or metadata-only directories do not need trust", async (t) => {
  const { cwd, agentDir } = await createProjectFixture(t);
  const tools = join(cwd, ".omp", "tools");
  await mkdir(tools, { recursive: true });
  await mkdir(join(cwd, ".omp", "extensions"));
  await writeFile(join(tools, "README.md"), "metadata only");
  await writeFile(join(tools, "types.d.ts"), "export {};\n");
  await writeFile(join(cwd, ".mcp.json"), JSON.stringify({ mcpServers: {} }));
  const assessment = await getProjectTrustStatus(cwd, agentDir);
  assert.equal(assessment.requiresTrust, false);
  assert.deepEqual(assessment.resources, []);
  assert.deepEqual(await getChatProjectPolicy(cwd, agentDir, undefined), {
    requiresTrust: false, decided: true, trusted: true, projectRoot: cwd,
  });
  await setProjectTrustDecision(cwd, agentDir, cwd, "always-distrust", randomUUID());
  assert.equal((await getChatProjectPolicy(cwd, agentDir, undefined)).trusted, false);
});

test("the inventory lists executable sources without running them", async (t) => {
  const { cwd, agentDir } = await createProjectFixture(t);
  await addTool(cwd);
  await mkdir(join(cwd, ".omp", "extensions", "package"), { recursive: true });
  await mkdir(join(cwd, ".omp", "hooks", "pre"), { recursive: true });
  await writeFile(join(cwd, ".omp", "extensions", "package", "index.ts"), "throw new Error('do not import');");
  await writeFile(join(cwd, ".omp", "hooks", "pre", "read.sh"), "exit 1");
  await writeFile(join(cwd, ".mcp.json"), JSON.stringify({ mcpServers: { probe: { command: "false" } } }));
  const { resources, requiresTrust, trusted } = await getProjectTrustStatus(cwd, agentDir);
  assert.equal(requiresTrust, true);
  assert.equal(trusted, false);
  assert.deepEqual(resources.map(({ kind, path }) => [kind, path.replaceAll("\\", "/")]), [
    ["mcp", ".mcp.json"], ["extension", ".omp/extensions/package/index.ts"],
    ["hook", ".omp/hooks/pre/read.sh"], ["tool", ".omp/tools/review.ts"],
  ]);
});

test("one opening never grants another opening or a different chat", async (t) => {
  const { cwd, agentDir } = await createProjectFixture(t);
  await addTool(cwd);
  const openingId = randomUUID();
  assert.equal((await getChatProjectPolicy(cwd, agentDir, openingId, "saved")).decided, false);
  assert.equal((await setProjectTrustDecision(cwd, agentDir, cwd, "trust-chat", openingId, "saved")).trusted, true);
  assert.equal((await getChatProjectPolicy(cwd, agentDir, openingId, "saved")).trusted, true);
  assert.equal((await getChatProjectPolicy(cwd, agentDir, openingId, "other")).trusted, false);
  assert.equal((await getChatProjectPolicy(cwd, agentDir, randomUUID(), "saved")).decided, false);
  assert.equal((await getProjectTrustStatus(cwd, agentDir)).decision, null);
});

test("an explicit distrust for a new chat follows that chat after its ID is assigned", async (t) => {
  const { cwd, agentDir } = await createProjectFixture(t);
  await addTool(cwd);
  const openingId = randomUUID();
  await setProjectTrustDecision(cwd, agentDir, cwd, "distrust-chat", openingId);
  assert.equal((await getChatProjectPolicy(cwd, agentDir, openingId)).decided, true);
  bindProjectOpening(openingId, "saved");
  assert.deepEqual(await getChatProjectPolicy(cwd, agentDir, openingId, "saved"), {
    requiresTrust: true, decided: true, trusted: false, projectRoot: cwd,
  });
  assert.equal((await getChatProjectPolicy(cwd, agentDir, openingId)).decided, false);
});

test("root decisions are inherited by subdirectories and linked worktrees, not separate folders", async (t) => {
  const { cwd, root, agentDir } = await createProjectFixture(t);
  await exec("git", ["init", "-q", cwd]);
  await exec("git", ["-C", cwd, "-c", "user.name=Fixture", "-c", "user.email=test@example.invalid", "commit", "-qm", "fixture", "--allow-empty"]);
  const linked = join(root, "linked");
  await exec("git", ["-C", cwd, "worktree", "add", "--detach", linked]);
  const sub = join(cwd, "sub");
  const linkedSub = join(linked, "sub");
  await mkdir(sub);
  await mkdir(linkedSub);
  await addTool(cwd);
  await addTool(linked);

  await setProjectTrustDecision(linkedSub, agentDir, cwd, "always-trust", randomUUID());
  const { decision, inherited, decisionPath, resources } = await getProjectTrustStatus(sub, agentDir);
  assert.deepEqual({ decision, inherited, decisionPath }, { decision: true, inherited: true, decisionPath: cwd });
  assert.equal(resources[0]?.kind, "tool");
  assert.equal((await getChatProjectPolicy(linkedSub, agentDir, undefined, "saved")).trusted, true);
  await setProjectTrustDecision(sub, agentDir, cwd, "always-distrust", randomUUID());
  assert.equal((await getChatProjectPolicy(linkedSub, agentDir, undefined, "saved")).trusted, false);
  assert.equal((await getProjectTrustStatus(root, agentDir)).decision, null);
  const recorded = JSON.parse(await readFile(join(agentDir, "omp-frond-project-decisions.json"), "utf8"));
  assert.deepEqual(Object.values(recorded), [false]);
});

test("legacy project allow-lists do not silently authorize a wider scope", async (t) => {
  const { cwd, agentDir } = await createProjectFixture(t);
  await addTool(cwd);
  await writeFile(join(agentDir, "omp-frond-trusted-projects.json"), JSON.stringify({ [cwd]: true }));
  const policy = await getChatProjectPolicy(cwd, agentDir, undefined, "saved");
  assert.equal(policy.decided, false);
  assert.equal(policy.trusted, false);
});

async function writeTemplateSettings(cwd, templates, file = "settings.json") {
  await mkdir(join(cwd, ".omp"), { recursive: true });
  const body = file === "settings.json"
    ? JSON.stringify({ systemPromptTemplates: templates })
    : Object.entries(templates).map(([pattern, path]) => `systemPromptTemplates:\n  ${pattern}: ${JSON.stringify(path)}\n`).join("");
  await writeFile(join(cwd, ".omp", file), body);
}

test("a prompt template path outside the checkout and agent folder requires trust", async (t) => {
  const { root, cwd, agentDir } = await createProjectFixture(t);
  const outside = join(root, "outside.md");
  await writeFile(outside, "outside text\n");
  await writeTemplateSettings(cwd, { claude: outside });
  const json = await getProjectTrustStatus(cwd, agentDir);
  assert.equal(json.requiresTrust, true);
  assert.deepEqual(json.resources, [{ kind: "template", path: join(".omp", "settings.json") }]);
  await writeTemplateSettings(cwd, { claude: outside }, "config.yml");
  await rm(join(cwd, ".omp", "settings.json"));
  const yaml = await getProjectTrustStatus(cwd, agentDir);
  assert.deepEqual(yaml.resources, [{ kind: "template", path: join(".omp", "config.yml") }]);
});

test("prompt templates inside the checkout or the agent folder do not require trust", async (t) => {
  const { cwd, agentDir } = await createProjectFixture(t);
  const inProject = join(cwd, "prompts", "claude.md");
  const inAgent = join(agentDir, "templates", "gpt.md");
  await mkdir(join(cwd, "prompts"));
  await mkdir(join(agentDir, "templates"));
  await writeFile(inProject, "project text\n");
  await writeFile(inAgent, "agent text\n");
  await writeTemplateSettings(cwd, { claude: inProject, gpt: inAgent });
  const assessment = await getProjectTrustStatus(cwd, agentDir);
  assert.equal(assessment.requiresTrust, false);
  assert.deepEqual(assessment.resources, []);
});

test("a prompt template path that escapes by link or `..`, is missing, or is not a string counts as outside", async (t) => {
  const { root, cwd, agentDir } = await createProjectFixture(t);
  const outside = join(root, "outside.md");
  await writeFile(outside, "outside text\n");
  await writeFile(join(cwd, "inside.md"), "inside text\n");
  await symlink(outside, join(cwd, "linked.md"));
  for (const path of [join(cwd, "linked.md"), `${cwd}/../project/inside.md`, join(cwd, "missing.md"), 7]) {
    await writeTemplateSettings(cwd, { claude: path });
    const assessment = await getProjectTrustStatus(cwd, agentDir);
    assert.equal(assessment.requiresTrust, true, String(path));
  }
});

const POLICY = { provider: "anthropic", account: { email: "work@example.com" } };

test("a project that only sets auth.accountPolicies requires trust, in either settings file and either key form", async (t) => {
  const { cwd, agentDir } = await createProjectFixture(t);
  await mkdir(join(cwd, ".omp"), { recursive: true });
  const forms = [
    ["config.yml", "auth:\n  accountPolicies:\n    - provider: anthropic\n      account:\n        email: work@example.com\n"],
    ["config.yml", "auth.accountPolicies:\n  - provider: anthropic\n    account:\n      email: work@example.com\n"],
    ["settings.json", JSON.stringify({ auth: { accountPolicies: [POLICY] } })],
    ["settings.json", JSON.stringify({ "auth.accountPolicies": [POLICY] })],
  ];
  for (const [file, body] of forms) {
    await writeFile(join(cwd, ".omp", file), body);
    const assessment = await getProjectTrustStatus(cwd, agentDir);
    assert.equal(assessment.requiresTrust, true, body);
    assert.equal(assessment.trusted, false, body);
    assert.deepEqual(assessment.resources, [{ kind: "accountPolicies", path: join(".omp", file) }], body);
    await rm(join(cwd, ".omp", file));
  }
  const { projectRoot } = await getProjectTrustStatus(cwd, agentDir);
  await writeFile(join(cwd, ".omp", "config.yml"), "auth:\n  accountPolicies:\n    - provider: anthropic\n      account:\n        email: work@example.com\n");
  await setProjectTrustDecision(cwd, agentDir, projectRoot, "always-trust", randomUUID());
  assert.equal((await getProjectTrustStatus(cwd, agentDir)).trusted, true);
});

test("an empty or malformed auth.accountPolicies, and other auth settings, do not require trust", async (t) => {
  const { cwd, agentDir } = await createProjectFixture(t);
  await mkdir(join(cwd, ".omp"), { recursive: true });
  for (const settings of [{ auth: { accountPolicies: [] } }, { auth: { accountPolicies: "work" } }, { auth: { accountPolicies: { provider: "anthropic" } } }, { auth: { encrypt: true } }, { accountPolicies: [POLICY] }]) {
    await writeFile(join(cwd, ".omp", "settings.json"), JSON.stringify(settings));
    const assessment = await getProjectTrustStatus(cwd, agentDir);
    assert.equal(assessment.requiresTrust, false, JSON.stringify(settings));
  }
});

test("a project that only sets task.agentAccountPools requires trust, in either settings file and either key form; an empty or malformed map does not", async (t) => {
  const { cwd, agentDir } = await createProjectFixture(t);
  await mkdir(join(cwd, ".omp"), { recursive: true });
  const pools = { reviewer: { anthropic: ["email:work@example.com"] } };
  const forms = [
    ["config.yml", "task:\n  agentAccountPools:\n    reviewer:\n      anthropic:\n        - email:work@example.com\n"],
    ["config.yml", "task.agentAccountPools:\n  reviewer:\n    anthropic:\n      - email:work@example.com\n"],
    ["settings.json", JSON.stringify({ task: { agentAccountPools: pools } })],
    ["settings.json", JSON.stringify({ "task.agentAccountPools": pools })],
  ];
  for (const [file, body] of forms) {
    await writeFile(join(cwd, ".omp", file), body);
    const assessment = await getProjectTrustStatus(cwd, agentDir);
    assert.equal(assessment.requiresTrust, true, body);
    assert.deepEqual(assessment.resources, [{ kind: "accountPolicies", path: join(".omp", file) }], body);
    await rm(join(cwd, ".omp", file));
  }
  for (const settings of [{ task: { agentAccountPools: {} } }, { task: { agentAccountPools: [] } }, { task: { agentAccountPools: "reviewer" } }, { task: { disabledAgents: ["reviewer"] } }, { agentAccountPools: pools }]) {
    await writeFile(join(cwd, ".omp", "settings.json"), JSON.stringify(settings));
    assert.equal((await getProjectTrustStatus(cwd, agentDir)).requiresTrust, false, JSON.stringify(settings));
  }
});

test("a project's lsp and dap config files require trust in each place and shape omp reads; an empty file, a `.claude` copy and an ancestor's file do not", async (t) => {
  const { cwd, agentDir } = await createProjectFixture(t);
  await mkdir(join(cwd, ".omp"), { recursive: true });
  await mkdir(join(cwd, ".claude"), { recursive: true });
  const forms = [
    ["lsp", "lsp.json", JSON.stringify({ servers: { mine: { command: "x" } } })],
    ["lsp", ".lsp.json", JSON.stringify({ mine: { command: "x" } })],
    ["lsp", join(".omp", "lsp.yml"), "servers:\n  mine:\n    command: x\n"],
    ["lsp", join(".omp", ".lsp.yaml"), "typescript-language-server:\n  args: [--stdio]\n"],
    ["dap", "dap.json", JSON.stringify({ adapters: { mine: { command: "x" } } })],
    ["dap", join(".omp", "dap.yaml"), "mine:\n  command: x\n"],
  ];
  for (const [kind, file, body] of forms) {
    await writeFile(join(cwd, file), body);
    const assessment = await getProjectTrustStatus(cwd, agentDir);
    assert.equal(assessment.requiresTrust, true, file);
    assert.deepEqual(assessment.resources, [{ kind, path: file }], file);
    await rm(join(cwd, file));
  }
  for (const [file, body] of [
    ["lsp.json", JSON.stringify({ idleTimeoutMs: 1000 })],
    ["lsp.json", JSON.stringify({ servers: {} })],
    ["dap.json", JSON.stringify({ adapters: {} })],
    [join(".claude", "lsp.json"), JSON.stringify({ servers: { mine: { command: "x" } } })],
  ]) {
    await writeFile(join(cwd, file), body);
    assert.equal((await getProjectTrustStatus(cwd, agentDir)).requiresTrust, false, `${file} ${body}`);
    await rm(join(cwd, file));
  }
  const nested = join(cwd, "sub");
  await mkdir(nested);
  await writeFile(join(cwd, "lsp.json"), JSON.stringify({ servers: { mine: { command: "x" } } }));
  assert.equal((await getProjectTrustStatus(nested, agentDir)).requiresTrust, false);
});

async function writeProjectFile(cwd, path, body) {
  const file = join(cwd, path);
  await mkdir(dirname(file), { recursive: true });
  await writeFile(file, JSON.stringify(body));
  return file;
}

test("a project-scope plugin install or override requires trust, as an extension resource", async (t) => {
  const { cwd, agentDir } = await createProjectFixture(t);
  const install = { version: 1, plugins: { "review@market": [{ scope: "project", installPath: "/cache/review", version: "1.0.0" }] } };
  const cases = [
    [join(".omp", "plugins", "installed_plugins.json"), ".omp/plugins/installed_plugins.json", install],
    [join(".omp", "plugins", "node_modules"), ".omp/plugins/node_modules/review/package.json", { name: "review", omp: {} }],
    [join(".omp", "plugins", "node_modules"), ".omp/plugins/node_modules/@scope/review/package.json", { name: "@scope/review", omp: {} }],
    [join(".omp", "plugin-overrides.json"), ".omp/plugin-overrides.json", { disabled: ["review"] }],
    [join(".omp", "plugin-overrides.json"), ".omp/plugin-overrides.json", { features: { review: ["extra"] } }],
    [join(".omp", "plugin-overrides.json"), ".omp/plugin-overrides.json", { settings: { review: { mode: "strict" } } }],
  ];
  for (const [listed, file, body] of cases) {
    await writeProjectFile(cwd, file, body);
    const assessment = await getProjectTrustStatus(cwd, agentDir);
    assert.equal(assessment.requiresTrust, true, file);
    assert.equal(assessment.trusted, false, file);
    assert.deepEqual(assessment.resources, [{ kind: "extension", path: listed }], file);
    await rm(join(cwd, ".omp"), { recursive: true });
  }
});

test("settings keys the SDK never reads, and plugin state that holds nothing, do not require trust", async (t) => {
  const { cwd, agentDir } = await createProjectFixture(t);
  const legacy = { packages: ["npm:review"], enabledPlugins: { "review@market": true } };
  const empty = [
    [".omp/settings.json", legacy],
    [".pi/settings.json", legacy],
    [".claude/settings.json", legacy],
    [".omp/plugins/installed_plugins.json", { version: 1, plugins: {} }],
    [".omp/plugin-overrides.json", { disabled: [], features: {}, settings: {} }],
    [".omp/plugin-overrides.json", { unrelated: ["review"] }],
  ];
  for (const [file, body] of empty) {
    await writeProjectFile(cwd, file, body);
    const assessment = await getProjectTrustStatus(cwd, agentDir);
    assert.equal(assessment.requiresTrust, false, file);
    assert.deepEqual(assessment.resources, [], file);
    await rm(join(cwd, ".omp"), { recursive: true, force: true });
    await rm(join(cwd, ".pi"), { recursive: true, force: true });
    await rm(join(cwd, ".claude"), { recursive: true, force: true });
  }
  const modules = join(cwd, ".omp", "plugins", "node_modules");
  await mkdir(join(modules, ".bin"), { recursive: true });
  assert.equal((await getProjectTrustStatus(cwd, agentDir)).requiresTrust, false);
  await writeProjectFile(cwd, ".omp/settings.json", { ...legacy, extensions: ["./review.ts"] });
  assert.deepEqual((await getProjectTrustStatus(cwd, agentDir)).resources, [{ kind: "extension", path: join(".omp", "settings.json") }]);
});
