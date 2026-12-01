import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { allowFileRoot } from "../../../../lib/allowed-roots.ts";
import { approveSignIn, startFakeOAuthServer } from "../../../../lib/__fixtures__/mcp-oauth-server.mjs";

// The preload (scripts/test-preload.mjs) points the SDK at a throwaway agent directory.
process.env.PI_OFFLINE = "1";
const agent = process.env.PI_CODING_AGENT_DIR;
const root = await mkdtemp(join(tmpdir(), "frond-mcp-oauth-route-"));
const { GET, POST, DELETE } = await import("./route.ts");
test.after(async () => {
  await rm(root, { recursive: true, force: true });
  await rm(join(agent, "mcp.json"), { force: true });
});

const headers = { host: "localhost" };
const url = (params) => `http://localhost/api/mcp/oauth?${new URLSearchParams(params)}`;

/** The `data:` events of a server-sent-event response, as they arrive. */
async function* events(response) {
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return;
    buffer += decoder.decode(value, { stream: true });
    for (let end = buffer.indexOf("\n\n"); end !== -1; end = buffer.indexOf("\n\n")) {
      yield JSON.parse(buffer.slice(0, end).replace(/^data: /, ""));
      buffer = buffer.slice(end + 2);
    }
  }
}

test("a sign-in streams its sign-in address, takes the pasted redirect address, and ends in success", async (t) => {
  const server = await startFakeOAuthServer();
  t.after(() => server.close());
  await writeFile(join(agent, "mcp.json"), JSON.stringify({ mcpServers: { docs: { type: "http", url: server.url } } }));
  const response = await GET(new Request(url({ name: "docs", scope: "user" }), { headers }));
  assert.equal(response.headers.get("content-type"), "text/event-stream");
  let token;
  const seen = [];
  for await (const event of events(response)) {
    seen.push(event.type);
    if (event.type === "started") token = event.token;
    if (event.type === "auth") {
      assert.ok(event.url.startsWith(`${server.origin}/authorize`), "the address the browser must open is the server's own, not this machine's loopback");
      const paste = await POST(new Request("http://localhost/api/mcp/oauth", {
        method: "POST",
        headers: { ...headers, "content-type": "application/json" },
        body: JSON.stringify({ token, code: await approveSignIn(event.url) }),
      }));
      assert.equal(paste.status, 200);
    }
  }
  assert.equal(seen.at(-1), "success", seen.join(","));
  assert.equal((await POST(new Request("http://localhost/api/mcp/oauth", {
    method: "POST",
    headers: { ...headers, "content-type": "application/json" },
    body: JSON.stringify({ token, code: "late" }),
  }))).status, 404, "a finished sign-in no longer takes input");
  const { GET: listServers } = await import("../route.ts");
  const listed = async () => (await (await listServers(new Request("http://localhost/api/mcp", { headers }))).json()).user.servers.find((server) => server.name === "docs").signedIn;
  assert.equal(await listed(), true, "a finished sign-in is listed as signed in");
  assert.deepEqual(await (await DELETE(new Request(url({ name: "docs", scope: "user" }), { method: "DELETE", headers }))).json(), { cleared: true });
  assert.equal(await listed(), false, "a signed-out server is no longer listed as signed in");
});

test("a project server cannot be signed out while its project is untrusted", async () => {
  const cwd = await mkdtemp(join(root, "project-"));
  await mkdir(join(cwd, ".omp"));
  await writeFile(join(cwd, ".omp", "mcp.json"), JSON.stringify({ mcpServers: { docs: { type: "http", url: "http://127.0.0.1:1/mcp" } } }));
  allowFileRoot(cwd);
  const response = await DELETE(new Request(url({ name: "docs", scope: "project", cwd }), { method: "DELETE", headers }));
  assert.equal(response.status, 400);
  assert.match((await response.json()).error, /trusted project/);
});

test("a directory outside the allowed roots is refused", async (t) => {
  const outside = await mkdtemp(join(tmpdir(), "frond-mcp-oauth-outside-"));
  t.after(() => rm(outside, { recursive: true, force: true }));
  const response = await DELETE(new Request(url({ name: "docs", scope: "user", cwd: outside }), { method: "DELETE", headers }));
  assert.equal(response.status, 403);
});

test("requests that are not from this site, or are malformed, are refused", async () => {
  const post = (init) => POST(new Request("http://localhost/api/mcp/oauth", { method: "POST", ...init }));
  assert.equal((await post({ headers: { host: "evil.example", "content-type": "application/json" }, body: "{}" })).status, 403);
  assert.equal((await post({ headers: { ...headers, "content-type": "text/plain" }, body: "{}" })).status, 415);
  assert.equal((await post({ headers: { ...headers, "content-type": "application/json" }, body: JSON.stringify({ token: "x" }) })).status, 400);
  assert.equal((await GET(new Request(url({ name: "docs", scope: "user" }), { headers: { host: "evil.example" } }))).status, 403);
  assert.equal((await GET(new Request(url({ name: "docs", scope: "everywhere" }), { headers }))).status, 400);
});
