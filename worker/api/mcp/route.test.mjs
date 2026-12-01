import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtemp, mkdir, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { allowFileRoot } from "../../../lib/allowed-roots.ts";
import { readFile as readSdkCachedFile } from "@oh-my-pi/pi-coding-agent/capability/fs";
import { withFileLock } from "@oh-my-pi/pi-utils/file-lock";

const root = await mkdtemp(join(tmpdir(), "frond-mcp-settings-"));
const agent = join(root, "agent");
process.env.PI_CODING_AGENT_DIR = agent;
await mkdir(agent);
const { GET, PUT, PATCH } = await import("./route.ts");
const { mcpOAuthCredentialIdsForServerUrl, removeManagedMcpOAuthCredential } = await import("@oh-my-pi/pi-coding-agent/mcp/oauth-credentials");
test.after(async () => { await rm(root, { recursive: true, force: true }); });

async function fixture(t) {
  const cwd = await mkdtemp(join(root, "project-"));
  await mkdir(join(cwd, ".omp"));
  await rm(join(agent, "mcp.json"), { force: true });
  allowFileRoot(cwd);
  t.after(() => rm(cwd, { recursive: true, force: true }));
  return { cwd, path: join(cwd, ".omp", "mcp.json") };
}
function request(cwd, method = "GET", body) {
  return new Request(`http://localhost/api/mcp?${new URLSearchParams({ cwd })}`, {
    method, ...(body && { headers: { "content-type": "application/json" }, body: JSON.stringify(body) }),
  });
}

test("inert projection and unchanged redactions round-trip without exposing secrets", async (t) => {
  const { cwd, path } = await fixture(t);
  const marker = join(cwd, "executed");
  const project = { mcpServers: {
    local: { command: "node", args: ["server.js", "--token", "literal-arg-secret"], env: { RUN: `!touch ${marker}`, NORMAL: "ordinary-value" }, extra: "hidden-extra" },
    remote: { type: "http", url: "https://user:password@example.invalid/mcp?token=url-secret", headers: { Authorization: "header-secret" }, oauth: { nested: ["oauth-secret"] } },
  } };
  await writeFile(path, JSON.stringify(project));
  await writeFile(join(agent, "mcp.json"), JSON.stringify({ disabledServers: ["local"], enabledServers: ["remote"] }));
  const result = await (await GET(request(cwd))).json();
  const text = JSON.stringify(result);
  assert.doesNotMatch(text, /literal-arg-secret|url-secret|password|header-secret|oauth-secret|ordinary-value|touch |hidden-extra/);
  assert.equal(result.project.servers[0].enabled, false);
  assert.equal(result.project.servers[1].enabled, true);
  assert.deepEqual(result.project.servers[0].config.args, ["server.js", "--token", "•••"]);
  assert.equal(await readFile(marker, "utf8").catch(() => null), null);
  const response = await PUT(request(cwd, "PUT", { scope: "project", servers: result.project.servers }));
  assert.equal(response.status, 200);
  const saved = await response.json();
  assert.equal(saved.scope.servers[0].enabled, false);
  assert.doesNotMatch(JSON.stringify(saved), /literal-arg-secret|url-secret|password|header-secret|oauth-secret/);
  assert.deepEqual(JSON.parse(await readFile(path, "utf8")).mcpServers, project.mcpServers);
  const changed = structuredClone(result.project.servers);
  changed[1].config.url += "&other=1";
  assert.equal((await PUT(request(cwd, "PUT", { scope: "project", servers: changed }))).status, 400);
});

test("alternate project sources stay visible without expanding host variables", async (t) => {
  const { cwd } = await fixture(t);
  const path = join(cwd, ".mcp.json");
  await writeFile(path, JSON.stringify({ mcpServers: {
    sidecar: { command: "${PATH}", args: ["${PATH}"], env: { SAFE: "${PATH}" } },
  } }));
  const { project } = await (await GET(request(cwd))).json();
  assert.equal(project.servers.length, 1);
  const [server] = project.servers;
  assert.equal(server.name, "sidecar");
  assert.equal(server.editable, false);
  assert.equal(server.source.path, path);
  assert.equal(server.config.command, "${PATH}");
  assert.deepEqual(server.config.args, ["${PATH}"]);
  assert.notEqual(server.config.env.SAFE, process.env.PATH);
});

test("malformed, excessive, nonregular and outside-linked files fail safely", async (t) => {
  const { cwd, path } = await fixture(t);
  await writeFile(path, '{"mcpServers": invalid-secret}');
  let result = await (await GET(request(cwd))).json();
  assert.match(result.project.error, /valid JSON/);
  assert.doesNotMatch(JSON.stringify(result), /invalid-secret/);
  await writeFile(path, JSON.stringify({ mcpServers: Object.fromEntries(Array.from({ length: 201 }, (_, i) => [String(i), {}])) }));
  result = await (await GET(request(cwd))).json();
  assert.match(result.project.error, /excessive/);
  await rm(path);
  const outside = join(root, "outside.json");
  await writeFile(outside, JSON.stringify({ mcpServers: { outsideSecret: { command: "node" } } }));
  await symlink(outside, path);
  result = await (await GET(request(cwd))).json();
  assert.match(result.project.error, /outside/);
  assert.doesNotMatch(JSON.stringify(result), /outsideSecret/);
  assert.equal((await PUT(request(cwd, "PUT", { scope: "project", servers: [] }))).status, 400);
  assert.equal((await PATCH(request(cwd, "PATCH", { scope: "project", name: "outsideSecret", enabled: false }))).status, 400);
  await rm(path);
  if (process.platform !== "win32") {
    execFileSync("mkfifo", [path]);
    result = await (await GET(request(cwd))).json();
    assert.match(result.project.error, /regular file/);
  }
});

test("user and project toggles preserve effective overrides", async (t) => {
  const { cwd, path } = await fixture(t);
  await writeFile(join(agent, "mcp.json"), JSON.stringify({ mcpServers: { user: { command: "node" } }, disabledServers: ["user"] }));
  await writeFile(path, JSON.stringify({ mcpServers: { project: { command: "node", enabled: false } } }));
  let result = await (await GET(request(cwd))).json();
  assert.equal(result.user.servers[0].enabled, false);
  assert.equal(result.project.servers[0].enabled, false);
  assert.equal((await PATCH(request(cwd, "PATCH", { scope: "user", name: "user", enabled: true }))).status, 200);
  assert.equal((await PATCH(request(cwd, "PATCH", { scope: "project", name: "project", enabled: true }))).status, 200);
  result = await (await GET(request(cwd))).json();
  assert.equal(result.user.servers[0].enabled, true);
  assert.equal(result.project.servers[0].enabled, true);
});

test("names with spaces and omp's own optional keys save, and malformed values do not", async (t) => {
  const { cwd, path } = await fixture(t);
  const config = { command: "node", requestIdFormat: "string", instructions: false };
  const save = (servers) => PUT(request(cwd, "PUT", { scope: "project", servers }));
  assert.equal((await save([{ name: "MaaS Slack", config }])).status, 200);
  assert.deepEqual(JSON.parse(await readFile(path, "utf8")).mcpServers, { "MaaS Slack": config });
  assert.deepEqual((await (await GET(request(cwd))).json()).project.servers[0].config, config);
  assert.equal((await PATCH(request(cwd, "PATCH", { scope: "project", name: "MaaS Slack", enabled: false }))).status, 200);
  assert.equal((await save([{ name: "a", config: { ...config, requestIdFormat: "uuid" } }])).status, 400);
  assert.equal((await save([{ name: "a", config: { ...config, instructions: "yes" } }])).status, 400);
  assert.equal((await save([{ name: "two  spaces", config }])).status, 400);
});

test("a save beyond the read limits is refused and leaves the previous file intact and readable", async (t) => {
  const { cwd, path } = await fixture(t);
  const save = (servers) => PUT(request(cwd, "PUT", { scope: "project", servers }));
  const named = (count) => Array.from({ length: count }, (_, index) => ({ name: `s${index}`, config: { command: "node" } }));
  assert.equal((await save(named(1))).status, 200);
  const before = await readFile(path, "utf8");

  const tooMany = await save(named(201));
  assert.equal(tooMany.status, 400);
  assert.match((await tooMany.json()).error, /at most 200/);
  const tooBig = await save([{ name: "big", config: { command: "node", args: ["x".repeat(1024 * 1024)] } }]);
  assert.equal(tooBig.status, 400);
  assert.match((await tooBig.json()).error, /exceed/);

  assert.equal(await readFile(path, "utf8"), before);
  assert.equal((await (await GET(request(cwd))).json()).project.error, undefined);
  assert.equal((await save(named(200))).status, 200);
  assert.equal((await (await GET(request(cwd))).json()).project.error, undefined);
});

test("inherited object property names are not manifest entries or config fields", async (t) => {
  const { cwd, path } = await fixture(t);
  const save = (servers) => PUT(request(cwd, "PUT", { scope: "project", servers }));
  for (const field of ["toString", "constructor", "hasOwnProperty"]) {
    const response = await save([{ name: "inherited", config: { command: "node", [field]: true } }]);
    assert.equal(response.status, 400, field);
    assert.match((await response.json()).error, new RegExp(`unknown property ${field}`));
  }
  assert.equal((await save([{ name: "constructor", config: { command: "node" } }])).status, 200);
  assert.deepEqual(JSON.parse(await readFile(path, "utf8")).mcpServers, { constructor: { command: "node" } });

  await writeFile(path, JSON.stringify({ mcpServers: { real: { command: "node" } } }));
  const before = await readFile(path, "utf8");
  for (const name of ["toString", "constructor", "valueOf"]) {
    await PATCH(request(cwd, "PATCH", { scope: "project", name, enabled: false }));
    assert.equal(await readFile(path, "utf8"), before, `toggling the inherited name ${name} must not write an entry`);
  }
});

test("a save is visible through the SDK's cached config reads", async (t) => {
  const { cwd, path } = await fixture(t);
  await writeFile(path, JSON.stringify({ mcpServers: { before: { command: "node" } } }));
  assert.match(await readSdkCachedFile(path), /before/);
  const response = await PUT(request(cwd, "PUT", { scope: "project", servers: [{ name: "after", config: { command: "node" } }] }));
  assert.equal(response.status, 200);
  assert.match(await readSdkCachedFile(path), /after/);
});

test("a save waits for another writer that holds the SDK's config lock", async (t) => {
  const { cwd, path } = await fixture(t);
  let saved;
  await withFileLock(path, async () => {
    saved = PUT(request(cwd, "PUT", { scope: "project", servers: [{ name: "late", config: { command: "node" } }] }));
    await new Promise((resolve) => setTimeout(resolve, 250));
    assert.equal(await readFile(path, "utf8").catch(() => null), null);
  });
  assert.equal((await saved).status, 200);
  assert.match(await readFile(path, "utf8"), /late/);
});

test("a server is listed as signed in only while a credential is stored for its URL", async (t) => {
  const { cwd, path } = await fixture(t);
  const { getOmpRuntime } = await import("../../../lib/omp-runtime.ts");
  const { authStorage } = await getOmpRuntime();
  const url = "https://signed-in.example.invalid/mcp";
  await writeFile(path, JSON.stringify({ mcpServers: { linked: { type: "http", url }, other: { type: "http", url: "https://other.example.invalid/mcp" }, local: { command: "node" } } }));
  const signedIn = async () => Object.fromEntries((await (await GET(request(cwd))).json()).project.servers.map((server) => [server.name, server.signedIn]));
  assert.deepEqual(await signedIn(), { linked: false, other: false, local: undefined });
  const [id] = mcpOAuthCredentialIdsForServerUrl(url);
  await authStorage.credentials.set(id, { type: "oauth", access: "token-must-not-leak", refresh: "refresh-must-not-leak", expires: Date.now() + 3_600_000 });
  t.after(() => removeManagedMcpOAuthCredential(authStorage, id));
  assert.deepEqual(await signedIn(), { linked: true, other: false, local: undefined });
  assert.doesNotMatch(JSON.stringify(await (await GET(request(cwd))).json()), /must-not-leak/);
});

test("a server stops being listed as signed in once its sign-in is removed", async (t) => {
  const { DELETE } = await import("./oauth/route.ts");
  const { cwd } = await fixture(t);
  const path = join(agent, "mcp.json");
  t.after(() => rm(path, { force: true }));
  const { getOmpRuntime } = await import("../../../lib/omp-runtime.ts");
  const { authStorage } = await getOmpRuntime();
  const url = "https://sign-out.example.invalid/mcp";
  await writeFile(path, JSON.stringify({ mcpServers: { linked: { type: "http", url } } }));
  const [id] = mcpOAuthCredentialIdsForServerUrl(url);
  await authStorage.credentials.set(id, { type: "oauth", access: "a", refresh: "r", expires: Date.now() + 3_600_000 });
  const listed = async () => (await (await GET(request(cwd))).json()).user.servers[0].signedIn;
  assert.equal(await listed(), true);
  const params = new URLSearchParams({ name: "linked", scope: "user" });
  const response = await DELETE(new Request(`http://localhost/api/mcp/oauth?${params}`, { method: "DELETE", headers: { host: "localhost" } }));
  assert.deepEqual(await response.json(), { cleared: true });
  assert.equal(await listed(), false);
});

test("servers from files this panel does not edit are listed read-only, redacted, never run, and toggle through the override lists", async (t) => {
  const { cwd } = await fixture(t);
  const marker = join(cwd, "executed");
  const external = join(agent, ".mcp.json");
  t.after(() => Promise.all([rm(external, { force: true }), rm(join(agent, "mcp.json"), { force: true })]));
  await writeFile(external, JSON.stringify({ mcpServers: {
    shared: { command: "node", args: ["srv.js"], env: { RUN: `!touch ${marker}`, TOKEN: "env-secret" } },
    remote: { type: "http", url: "https://x.example.invalid/mcp", headers: { Authorization: "header-secret" }, oauth: { clientSecret: "oauth-secret" } },
  } }));
  const listed = async () => (await (await GET(request(cwd))).json()).user.servers;
  const servers = await listed();
  assert.deepEqual(servers.map((server) => [server.name, server.editable, server.source.path]), [["shared", false, external], ["remote", false, external]]);
  assert.doesNotMatch(JSON.stringify(servers), /env-secret|header-secret|oauth-secret|touch /);
  assert.equal(await readFile(marker, "utf8").catch(() => null), null);

  const toggle = (enabled) => PATCH(request(cwd, "PATCH", { scope: "user", name: "shared", enabled }));
  assert.equal((await toggle(false)).status, 200);
  assert.equal((await listed()).find((server) => server.name === "shared").enabled, false);
  assert.deepEqual(JSON.parse(await readFile(join(agent, "mcp.json"), "utf8")).disabledServers, ["shared"]);
  assert.equal((await toggle(true)).status, 200);
  assert.equal((await listed()).find((server) => server.name === "shared").enabled, true);
});

test("a server the panel edits keeps its row when another file lists the same name", async (t) => {
  const { cwd } = await fixture(t);
  const external = join(agent, ".mcp.json");
  t.after(() => Promise.all([rm(external, { force: true }), rm(join(agent, "mcp.json"), { force: true })]));
  await writeFile(join(agent, "mcp.json"), JSON.stringify({ mcpServers: { dup: { command: "node" } } }));
  await writeFile(external, JSON.stringify({ mcpServers: { dup: { command: "bun" } } }));
  const { user } = await (await GET(request(cwd))).json();
  assert.deepEqual(user.servers.map((server) => [server.name, server.editable]), [["dup", true]]);
});

test("another tool's project file is an inert preview until the project is trusted, then is listed from discovery", async (t) => {
  const { getProjectTrustStatus, setProjectTrustDecision } = await import("../../../lib/project-trust.ts");
  const { randomUUID } = await import("node:crypto");
  const { cwd } = await fixture(t);
  await writeFile(join(cwd, ".mcp.json"), JSON.stringify({ mcpServers: { sidecar: { command: "${PATH}" } } }));
  const untrusted = (await (await GET(request(cwd))).json()).project;
  assert.equal(untrusted.untrusted, true);
  assert.equal(untrusted.servers[0].config.command, "${PATH}");
  const { projectRoot } = await getProjectTrustStatus(cwd, agent);
  await setProjectTrustDecision(cwd, agent, projectRoot, "always-trust", randomUUID());
  const trusted = (await (await GET(request(cwd))).json()).project;
  assert.equal(trusted.untrusted, undefined);
  assert.deepEqual(trusted.servers.map((server) => [server.name, server.editable]), [["sidecar", false]]);
  await setProjectTrustDecision(cwd, agent, projectRoot, "always-distrust", randomUUID());
});
