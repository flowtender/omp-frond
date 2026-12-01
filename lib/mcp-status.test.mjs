import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { MCPManager } from "@oh-my-pi/pi-coding-agent/mcp";
import { AgentSessionWrapper } from "./rpc-manager.ts";
import { SECRET_MASK } from "./mcp-secrets.ts";
import { summarizeMcpError } from "./mcp-status.ts";

const fixture = fileURLToPath(new URL("./__fixtures__/mcp-env-server.mjs", import.meta.url));

function makeInner(overrides = {}) {
  return {
    sessionId: "mcp-status",
    isStreaming: false,
    isCompacting: false,
    isBashRunning: false,
    agent: { state: {} },
    queuedMessageCount: 0,
    getQueuedMessages: () => ({ steering: [], followUp: [] }),
    abort: async () => {},
    abortBash: () => {},
    dispose: async () => {},
    ...overrides,
  };
}

const KEY = "tok_live_1234567890abcdef";
const QUERY_SECRET = "sekret123456";

function makeFakeManager(restart) {
  return {
    listServers: () => [
      { name: "remote", transport: "http", status: "disconnected", tools: [], error: `POST https://x.example/mcp?api_key=${QUERY_SECRET} rejected ${KEY}` },
      { name: "local", transport: "stdio", status: "connected", tools: ["mcp__local_ping"] },
    ],
    getServerConfig: (name) => name === "remote"
      ? { url: `https://x.example/mcp?api_key=${QUERY_SECRET}`, headers: { "X-Api-Key": KEY } }
      : { command: "node", args: ["server.mjs"] },
    getBuiltinDrops: () => new Map([["node_repl", { reason: "eval already runs JavaScript" }]]),
    restartServer: restart ?? (async () => { throw new Error(`connect failed with ${KEY}`); }),
  };
}

test("an upstream 401 reads as a sign-in request without the challenge's addresses and scopes", () => {
  const challenge = 'Bearer realm="OAuth", resource_metadata="https://mcp.linear.app/.well-known/oauth-protected-resource/mcp/readonly", scope="read write"';
  const summary = summarizeMcpError(`HTTP 401: [WWW-Authenticate: ${challenge}]`);
  assert.match(summary, /^HTTP 401: the server asked for a sign-in\. Sign in under Settings › MCP/);
  assert.doesNotMatch(summary, /resource_metadata|linear\.app|read write/);
  const expired = summarizeMcpError(`HTTP 401: token expired [WWW-Authenticate: Bearer error="invalid_token", error_description="The access token expired"; Mcp-Auth-Server: https://auth.example]`);
  assert.match(expired, /\(invalid_token; The access token expired; token expired\)/);
});

test("other upstream failures keep their status and a bounded body; other text is untouched", () => {
  assert.equal(summarizeMcpError("HTTP 503: upstream down"), "HTTP 503: upstream down");
  assert.match(summarizeMcpError(`HTTP 500: ${"x".repeat(500)}`), /^HTTP 500: x{200}…$/);
  assert.match(summarizeMcpError("HTTP 403: nope"), /^HTTP 403: the server refused this account's access \(nope\)\.$/);
  assert.equal(summarizeMcpError("connect ECONNREFUSED 127.0.0.1:1"), "connect ECONNREFUSED 127.0.0.1:1");
});

test("get_mcp_status lists servers and masks credentials their errors quote", async () => {
  const wrapper = new AgentSessionWrapper(makeInner(), { mcpManager: makeFakeManager() });
  const status = await wrapper.send({ type: "get_mcp_status" });
  assert.equal(status.available, true);
  assert.deepEqual(status.dropped, [{ name: "node_repl", reason: "eval already runs JavaScript" }]);
  const remote = status.servers.find((server) => server.name === "remote");
  assert.equal(remote.error, `POST https://x.example/mcp?api_key=${SECRET_MASK} rejected ${SECRET_MASK}`);
  assert.equal(JSON.stringify(status).includes(KEY), false);
  assert.equal(status.servers.find((server) => server.name === "local").error, undefined);
  wrapper.destroy();
});

test("get_mcp_status says MCP is unavailable for a session without its own manager", async () => {
  const wrapper = new AgentSessionWrapper(makeInner());
  assert.deepEqual(await wrapper.send({ type: "get_mcp_status" }), { available: false, servers: [], dropped: [] });
  wrapper.destroy();
});

test("restart_mcp_server masks a failure's message and is refused while a response streams", async () => {
  const wrapper = new AgentSessionWrapper(makeInner(), { mcpManager: makeFakeManager() });
  await assert.rejects(wrapper.send({ type: "restart_mcp_server", name: "remote" }), (error) => {
    assert.equal(error.message, `connect failed with ${SECRET_MASK}`);
    return true;
  });
  wrapper.destroy();

  let restarts = 0;
  const busy = new AgentSessionWrapper(makeInner({ isStreaming: true }), {
    mcpManager: makeFakeManager(async () => { restarts += 1; }),
  });
  await assert.rejects(busy.send({ type: "restart_mcp_server", name: "remote" }), /Wait for the current response to finish/);
  assert.equal(restarts, 0);
  busy.destroy();
});

test("get_mcp_status and restart_mcp_server drive a real MCP manager", async () => {
  const cwd = await mkdtemp(join(tmpdir(), "omp-frond-mcp-status-"));
  const manager = new MCPManager(cwd, undefined, 0);
  let wrapper;
  try {
    await manager.connectServers({ fixture: { command: process.execPath, args: [fixture], timeout: 10_000 } }, {}, undefined, 10_000);
    wrapper = new AgentSessionWrapper(makeInner(), { mcpManager: manager });
    const before = await wrapper.send({ type: "get_mcp_status" });
    assert.equal(before.servers.length, 1);
    assert.equal(before.servers[0].name, "fixture");
    assert.equal(before.servers[0].status, "connected");
    assert.ok(before.servers[0].tools.some((tool) => tool.endsWith("record")));

    const restarted = await wrapper.send({ type: "restart_mcp_server", name: "fixture" });
    assert.equal(restarted.status, "connected");
    assert.ok(restarted.tools.some((tool) => tool.endsWith("record")));
    await assert.rejects(wrapper.send({ type: "restart_mcp_server", name: "missing" }), /Unknown MCP server "missing"/);
  } finally {
    wrapper?.destroy();
    await manager.disconnectAll();
    await rm(cwd, { recursive: true, force: true });
  }
});
