import assert from "node:assert/strict";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { after } from "node:test";
import { createJiti } from "jiti";
import { refreshDirsFromEnv } from "@oh-my-pi/pi-utils";
import { getSessionsDir } from "@oh-my-pi/pi-utils/dirs";

// Real SDK sessions, kept out of the developer's agent dir. The omp runtime is a
// process-wide singleton, so the file shares one agent dir.
const originalAgentDir = process.env.PI_CODING_AGENT_DIR;
const agentDir = await mkdtemp(join(tmpdir(), "pi-web-auto-title-agent-"));
process.env.PI_CODING_AGENT_DIR = agentDir;

const jiti = createJiti(import.meta.url, { tsconfigPaths: true });
const { getRpcSession } = await jiti.import("./rpc-manager.ts");
const { POST: createSession } = await jiti.import("../worker/api/agent/new/route.ts");
const { allowFileRoot } = await jiti.import("./allowed-roots.ts");
const { writeModelsConfig } = await jiti.import("./models-config-store.ts");
const { listAllSessions } = await jiti.import("./session-reader.ts");
refreshDirsFromEnv();

writeModelsConfig({ providers: { acme: {
  baseUrl: "https://acme.invalid", api: "anthropic-messages", apiKey: "acme-not-a-key",
  models: [{ id: "primary", contextWindow: 32000, maxTokens: 1024 }],
} } }, join(agentDir, "models.json"));

after(async () => {
  if (originalAgentDir === undefined) delete process.env.PI_CODING_AGENT_DIR;
  else process.env.PI_CODING_AGENT_DIR = originalAgentDir;
  refreshDirsFromEnv();
  const sessionsRoot = getSessionsDir();
  for (const name of await readdir(sessionsRoot).catch(() => [])) {
    if (name.startsWith("-tmp-pi-web-auto-title-")) await rm(join(sessionsRoot, name), { recursive: true, force: true });
  }
  await rm(agentDir, { recursive: true, force: true });
});

async function startChat(t) {
  const cwd = await mkdtemp(join(tmpdir(), "pi-web-auto-title-"));
  let wrapper;
  t.after(async () => {
    await wrapper?.shutdown();
    await rm(cwd, { recursive: true, force: true });
  });
  allowFileRoot(cwd);
  const created = await createSession(new Request("http://localhost/api/agent/new", {
    method: "POST",
    headers: { host: "localhost", "content-type": "application/json" },
    body: JSON.stringify({ type: "ensure_session", cwd, provider: "acme", modelId: "primary" }),
  }));
  const startup = await created.json();
  assert.equal(created.status, 200, startup.error);
  wrapper = getRpcSession(startup.sessionId);
  assert.ok(wrapper);
  return { wrapper, cwd };
}

/** An Anthropic streaming reply with `text`, as the provider sends it. */
function textReply(text) {
  const frames = [
    { type: "message_start", message: { id: "msg_1", type: "message", role: "assistant", model: "primary", content: [], stop_reason: null, usage: { input_tokens: 10, output_tokens: 1 } } },
    { type: "content_block_start", index: 0, content_block: { type: "text", text: "" } },
    { type: "content_block_delta", index: 0, delta: { type: "text_delta", text } },
    { type: "content_block_stop", index: 0 },
    { type: "message_delta", delta: { stop_reason: "end_turn" }, usage: { output_tokens: 8 } },
    { type: "message_stop" },
  ];
  const body = frames.map((frame) => `event: ${frame.type}\ndata: ${JSON.stringify(frame)}\n\n`).join("");
  return new Response(body, { headers: { "content-type": "text/event-stream" } });
}

async function until(read, what) {
  for (let attempt = 0; attempt < 40; attempt++) {
    const value = read();
    if (value) return value;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  assert.fail(`Timed out waiting for ${what}`);
}

test("a new chat is titled by omp once its first reply starts, as in omp's own TUI", async (t) => {
  t.mock.method(globalThis, "fetch", async (input) => {
    const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
    assert.equal(url.hostname, "acme.invalid", `Unexpected network request to ${url.href}`);
    // The reply doubles as the title fork's answer: omp's card form.
    return textReply('<title emoji="🔐" code="LOGIN">Fix login redirect loop</title>');
  });
  const { wrapper } = await startChat(t);
  const manager = wrapper.inner.sessionManager;
  assert.equal(manager.getSessionName(), undefined);

  await wrapper.inner.prompt("Fix the login redirect loop in auth.ts");

  const title = await until(() => manager.getSessionName(), "the automatic title");
  assert.match(title, /LOGIN: Fix login redirect loop$/);
  assert.equal(manager.titleSource, "auto");
});

test("a name omp sets in the background reaches the session list at once instead of after the list cache expires", async (t) => {
  const { wrapper } = await startChat(t);
  const { inner, sessionId } = wrapper;
  const manager = inner.sessionManager;
  const timestamp = Date.now();
  manager.appendMessage({ role: "user", content: "Fix the login redirect loop", timestamp });
  manager.appendMessage({
    role: "assistant", content: [{ type: "text", text: "Done." }],
    api: "anthropic-messages", provider: "acme", model: "primary",
    usage: { input: 0, output: 0 }, stopReason: "stop", timestamp,
  });
  await manager.flush();
  const rowName = async () => (await listAllSessions()).find((row) => row.id === sessionId)?.name;
  assert.equal(await rowName(), undefined, "the warm list holds the untitled row");

  await manager.setSessionName("Fix login redirect loop", "auto");

  assert.equal(await rowName(), "Fix login redirect loop");
});
