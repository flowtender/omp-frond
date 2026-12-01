import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { SessionManager, Settings } from "@oh-my-pi/pi-coding-agent";
import { refreshDirsFromEnv } from "@oh-my-pi/pi-utils";
import { createJiti } from "jiti";

const jiti = createJiti(import.meta.url, {
  alias: { "@": process.cwd() },
  interopDefault: true,
  moduleCache: false,
});
const { GET: getSessionDetail } = await jiti.import("./[id]/route.ts");
const { GET: getSessionContext } = await jiti.import("./[id]/context/route.ts");
const { GET: getSessionState } = await jiti.import("./[id]/state/route.ts");
const { GET: getAgentState } = await jiti.import("../agent/[id]/route.ts");
const { GET: getSessionList } = await jiti.import("./route.ts");
const { invalidateSessionListCache } = await jiti.import("../../../lib/session-reader.ts");

/** A scratch agent dir holding one saved session, so the list route scans files it owns. */
async function scratchAgentDir(t) {
  const dir = await mkdtemp(join(tmpdir(), "omp-frond-session-list-route-"));
  const previousAgentDir = process.env.PI_CODING_AGENT_DIR;
  const previousHome = process.env.HOME;
  const previousRegistry = globalThis.__ompSessions;
  process.env.PI_CODING_AGENT_DIR = dir;
  process.env.HOME = join(dir, "home");
  refreshDirsFromEnv();
  invalidateSessionListCache();
  t.after(async () => {
    globalThis.__ompSessions = previousRegistry;
    if (previousAgentDir === undefined) delete process.env.PI_CODING_AGENT_DIR;
    else process.env.PI_CODING_AGENT_DIR = previousAgentDir;
    if (previousHome === undefined) delete process.env.HOME;
    else process.env.HOME = previousHome;
    refreshDirsFromEnv();
    invalidateSessionListCache();
    await rm(dir, { recursive: true, force: true });
  });
  return dir;
}

async function saveSession(dir, name, text) {
  const manager = SessionManager.create(join(dir, name), join(dir, "sessions", name));
  manager.appendMessage({ role: "user", content: text, timestamp: Date.now() });
  manager.appendMessage({ role: "assistant", content: [{ type: "text", text: "ok" }], timestamp: Date.now() });
  await manager.flush();
  return manager.getSessionId();
}

const listSessions = async (query = "") => {
  const response = await getSessionList(new Request(`http://localhost/api/sessions${query}`));
  return { response, body: await response.json() };
};

test("the session list merges saved sessions with running ones, is never cached by the browser, and rescans on force", async (t) => {
  const dir = await scratchAgentDir(t);
  const savedId = await saveSession(dir, "first", "saved on disk");
  const liveEntry = {
    type: "message",
    id: "u1",
    parentId: null,
    timestamp: "2026-08-12T01:02:03.000Z",
    message: { role: "user", content: "still running" },
  };
  const liveId = "live-list-test";
  globalThis.__ompSessions = new Map([[liveId, {
    isAlive: () => true,
    isRunning: () => true,
    isAwaitingInput: () => false,
    sessionId: liveId,
    runtimeId: "runtime:live-list",
    sessionFile: join(dir, "not-written.jsonl"),
    cwd: dir,
    inner: {
      settings: Settings.isolated(),
      model: undefined,
      sessionManager: {
        getHeader: () => ({ type: "session", id: liveId, cwd: dir, timestamp: liveEntry.timestamp }),
        getEntries: () => [liveEntry],
        getSessionFile: () => join(dir, "not-written.jsonl"),
        getSessionName: () => undefined,
      },
    },
  }]]);

  const first = await listSessions();
  assert.equal(first.response.status, 200);
  assert.equal(first.response.headers.get("Cache-Control"), "no-store");
  assert.deepEqual(first.body.sessions.map((session) => session.id).sort(), [liveId, savedId].sort());
  assert.equal(first.body.sessions.find((session) => session.id === liveId).transient, true);
  assert.deepEqual(first.body.runningSessionIds, [liveId]);

  const laterId = await saveSession(dir, "second", "saved while the list was cached");
  const cached = await listSessions();
  assert.equal(cached.body.sessions.some((session) => session.id === laterId), false, "a plain read serves the cached scan");
  const forced = await listSessions("?force=1");
  assert.equal(forced.body.sessions.some((session) => session.id === laterId), true);
});

test("a cold session summary defers transcript details without populating the full-list cache", async (t) => {
  const dir = await scratchAgentDir(t);
  const id = await saveSession(dir, "cold", "read this from the transcript");

  const summary = await listSessions("?summary=1");
  assert.equal(summary.response.status, 200);
  const pending = summary.body.sessions.find((session) => session.id === id);
  assert.equal(pending?.detailsPending, true);
  assert.equal(pending.messageCount, 0);
  assert.equal(pending.firstMessage, "");

  const full = await listSessions();
  assert.equal(full.response.status, 200);
  const hydrated = full.body.sessions.find((session) => session.id === id);
  assert.equal(hydrated?.firstMessage, "read this from the transcript");
  assert.equal(hydrated.messageCount, 2);
  assert.equal(hydrated.detailsPending, undefined);

  const warm = await listSessions("?summary=1");
  assert.equal(warm.response.status, 200);
  assert.deepEqual(warm.body.sessions.find((session) => session.id === id), hydrated);
});

test("live detail and state routes work without a persisted JSONL file", async (t) => {
  const previousRegistry = globalThis.__ompSessions;
  const previousFinalIds = globalThis.__ompFinalSessionIds;
  const id = "live-route-test";
  const runtimeId = "live-route-after-fallback";
  const handle = "runtime:live-route";
  const timestamp = "2026-08-12T01:02:03.000Z";
  const entry = {
    type: "message",
    id: "u1",
    parentId: null,
    timestamp,
    message: { role: "user", content: "hello live" },
  };
  const sessionManager = {
    getHeader: () => ({ type: "session", id, cwd: "/tmp", timestamp }),
    getEntries: () => [entry],
    getLeafId: () => entry.id,
    getTree: () => [],
    getSessionName: () => undefined,
    getSessionFile: () => `/tmp/pi-web-live-route-not-persisted-${process.pid}.jsonl`,
    getLastModelChangeRole: () => undefined,
  };
  // What the detail route reads off a live AgentSession for its composer snapshot.
  const inner = {
    sessionManager,
    settings: Settings.isolated(),
    model: undefined,
    agent: { state: { thinkingLevel: "off" } },
    configuredThinkingLevel: () => undefined,
    getActiveToolNames: () => [],
  };
  globalThis.__ompSessions = new Map([[id, {
    isAlive: () => true,
    isRunning: () => true,
    inner,
    sessionFile: sessionManager.getSessionFile(),
    sessionId: runtimeId,
    runtimeId: handle,
    syncSessionIdentity: () => {},
    cwd: "/tmp",
    send: async () => ({ isStreaming: true }),
  }]]);
  t.after(() => {
    globalThis.__ompSessions = previousRegistry;
    globalThis.__ompFinalSessionIds = previousFinalIds;
  });

  const routeContext = { params: Promise.resolve({ id: handle }) };
  const detailResponse = await getSessionDetail(
    new Request(`http://localhost/api/sessions/${id}`, { headers: { host: "localhost" } }),
    routeContext,
  );
  const stateResponse = await getSessionState(
    new Request(`http://localhost/api/sessions/${id}/state`, { headers: { host: "localhost" } }),
    routeContext,
  );
  const detail = await detailResponse.json();

  assert.equal(detailResponse.status, 200);
  assert.equal(detail.sessionId, runtimeId);
  assert.equal(detail.runtimeId, handle);
  assert.equal(detail.info.transient, true);
  assert.deepEqual(detail.context.messages.map((message) => message.content), ["hello live"]);
  assert.equal(stateResponse.status, 200);
  assert.deepEqual(await stateResponse.json(), {
    running: true,
    state: { isStreaming: true },
  });

  globalThis.__ompFinalSessionIds = new Map([["runtime:expired-context", runtimeId]]);
  const contextResponse = await getSessionContext(new Request("http://localhost/api/sessions/runtime:expired-context/context"), {
    params: Promise.resolve({ id: "runtime:expired-context" }),
  });
  const context = await contextResponse.json();
  assert.equal(contextResponse.status, 200);
  assert.equal(context.sessionId, runtimeId);
  assert.equal(context.runtimeId, handle);
  assert.deepEqual(context.context.messages.map((message) => message.content), ["hello live"]);
});


test("an expired runtime reports a reopened canonical session's live state", async (t) => {
  const previousRegistry = globalThis.__ompSessions;
  const previousFinalIds = globalThis.__ompFinalSessionIds;
  const state = { sessionId: "reopened-b", runtimeId: "runtime:new", isStreaming: true };
  globalThis.__ompFinalSessionIds = new Map([["runtime:old", state.sessionId]]);
  globalThis.__ompSessions = new Map([[state.sessionId, {
    sessionId: state.sessionId,
    runtimeId: state.runtimeId,
    isAlive: () => true,
    syncSessionIdentity: () => {},
    send: async (command) => { assert.equal(command.type, "get_state"); return state; },
  }]]);
  t.after(() => {
    globalThis.__ompSessions = previousRegistry;
    globalThis.__ompFinalSessionIds = previousFinalIds;
  });
  const response = await getAgentState(new Request("http://localhost/api/agent/runtime:old"), {
    params: Promise.resolve({ id: "runtime:old" }),
  });
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { running: true, state });
});
