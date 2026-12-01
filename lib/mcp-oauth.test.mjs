import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { AuthStorage } from "@oh-my-pi/pi-coding-agent";
import { mcpOAuthCredentialIdsForServerUrl } from "@oh-my-pi/pi-coding-agent/mcp/oauth-credentials";
import { approveSignIn, startFakeOAuthServer } from "./__fixtures__/mcp-oauth-server.mjs";

// The preload (scripts/test-preload.mjs) already points the SDK at a throwaway agent directory.
const root = await mkdtemp(join(tmpdir(), "frond-mcp-oauth-"));
const agent = process.env.PI_CODING_AGENT_DIR;
const { signInMcpServer, signOutMcpServer } = await import("./mcp-oauth.ts");
const { PastedInputChannel, openMcpOAuthFlow, submitMcpOAuthInput } = await import("./mcp-oauth-flows.ts");
test.after(async () => {
  await rm(root, { recursive: true, force: true });
  await rm(join(agent, "mcp.json"), { force: true });
});

async function setup(t) {
  const server = await startFakeOAuthServer();
  t.after(() => server.close());
  const authStorage = await AuthStorage.create(":memory:");
  await writeFile(join(agent, "mcp.json"), JSON.stringify({ mcpServers: { docs: { type: "http", url: server.url } } }));
  const stored = () => mcpOAuthCredentialIdsForServerUrl(server.url).filter((id) => authStorage.credentials.get(id));
  return { server, authStorage, stored, selector: { name: "docs", scope: "user", enableProjectConfig: false } };
}

/** What the browser does: follows the sign-in page to its redirect, and pastes that address back into the flow. */
function browserApproves(channel) {
  return async (info) => channel.push(await approveSignIn(info.url));
}

test("signing in with a pasted redirect address stores a credential that signing out removes", async (t) => {
  const { authStorage, stored, selector } = await setup(t);
  const channel = new PastedInputChannel();
  const outcome = await signInMcpServer({
    ...selector,
    authStorage,
    signal: new AbortController().signal,
    onAuth: (info) => void browserApproves(channel)(info),
    onProgress: () => {},
    nextPastedInput: (signal) => channel.next(signal),
  });
  assert.deepEqual(outcome, { status: "success" });
  assert.equal(stored().length, 1);

  assert.deepEqual(await signOutMcpServer({ ...selector, authStorage }), { cleared: true });
  assert.deepEqual(stored(), []);
  assert.deepEqual(await signOutMcpServer({ ...selector, authStorage }), { cleared: false });
});

test("aborting a sign-in waiting for the browser reports it cancelled and stores nothing", async (t) => {
  const { authStorage, stored, selector } = await setup(t);
  const abort = new AbortController();
  const channel = new PastedInputChannel();
  const outcome = await signInMcpServer({
    ...selector,
    authStorage,
    signal: abort.signal,
    onAuth: () => abort.abort(),
    onProgress: () => {},
    nextPastedInput: (signal) => channel.next(signal),
  });
  assert.deepEqual(outcome, { status: "cancelled" });
  assert.deepEqual(stored(), []);
});

test("a pasted address from another sign-in is ignored and the flow keeps waiting for the right one", async (t) => {
  const { authStorage, stored, selector } = await setup(t);
  const channel = new PastedInputChannel();
  const outcome = await signInMcpServer({
    ...selector,
    authStorage,
    signal: new AbortController().signal,
    onAuth: async (info) => {
      channel.push("http://127.0.0.1:1/callback?code=stolen&state=someone-else");
      await browserApproves(channel)(info);
    },
    onProgress: () => {},
    nextPastedInput: (signal) => channel.next(signal),
  });
  assert.deepEqual(outcome, { status: "success" });
  assert.equal(stored().length, 1);
});

test("a project server resolves only while project configuration is enabled, and only from the tab that holds it", async (t) => {
  const { authStorage, server } = await setup(t);
  const cwd = await mkdtemp(join(root, "project-"));
  await mkdir(join(cwd, ".omp"));
  await writeFile(join(cwd, ".omp", "mcp.json"), JSON.stringify({ mcpServers: { docs: { type: "http", url: server.url } } }));
  const attempt = (scope, enableProjectConfig) => signOutMcpServer({ name: "docs", scope, cwd, enableProjectConfig, authStorage });
  await assert.rejects(attempt("project", false), /trusted project/);
  await assert.rejects(attempt("user", true), /project one takes precedence; use the Project tab/);
  assert.deepEqual(await attempt("project", true), { cleared: false });
});

test("signing out rewrites the server's auth block out of its file", async (t) => {
  const { authStorage, server, selector } = await setup(t);
  const file = join(agent, "mcp.json");
  await writeFile(file, JSON.stringify({ mcpServers: { docs: { type: "http", url: server.url, auth: { type: "oauth", credentialId: "mcp_oauth_gone" } } } }));
  assert.deepEqual(await signOutMcpServer({ ...selector, authStorage }), { cleared: true });
  assert.equal(JSON.parse(await readFile(file, "utf8")).mcpServers.docs.auth, undefined);
});

test("an unknown server is refused with a message, not a crash", async (t) => {
  const { authStorage, selector } = await setup(t);
  const outcome = await signInMcpServer({
    ...selector,
    name: "missing",
    authStorage,
    signal: new AbortController().signal,
    onAuth: () => {},
    onProgress: () => {},
    nextPastedInput: async () => "",
  });
  assert.equal(outcome.status, "error");
  assert.match(outcome.message, /"missing" is not in/);
});

test("a value pasted before the flow asks is kept for its next request, in order", async () => {
  const channel = new PastedInputChannel();
  channel.push("first");
  channel.push("second");
  assert.equal(await channel.next(), "first");
  assert.equal(await channel.next(), "second");
  const waiting = channel.next();
  channel.push("third");
  assert.equal(await waiting, "third");
});

test("a waiting request rejects when its signal aborts, and a later paste is not lost", async () => {
  const channel = new PastedInputChannel();
  const abort = new AbortController();
  const waiting = channel.next(abort.signal);
  abort.abort(new Error("stopped"));
  await assert.rejects(waiting, /stopped/);
  channel.push("after");
  assert.equal(await channel.next(), "after");
});

test("a pasted value reaches only the sign-in its token names", async () => {
  const first = openMcpOAuthFlow();
  const second = openMcpOAuthFlow();
  assert.equal(submitMcpOAuthInput(first.token, "for-first"), true);
  assert.equal(await first.channel.next(), "for-first");
  first.close();
  assert.equal(submitMcpOAuthInput(first.token, "late"), false);
  assert.equal(submitMcpOAuthInput("unknown", "x"), false);
  second.close();
});
