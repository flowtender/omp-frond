import assert from "node:assert/strict";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { createJiti } from "jiti";

// A session is bound to the runtime that serves it, and a response may only
// change what the chat shows while its request still owns that binding. These
// tests render the real hook against a scripted server and watch what a
// delayed or superseded context response does to the transcript, the parent
// callbacks and the tab's saved continuation.
const shimPath = fileURLToPath(new URL("./__fixtures__/react-hook-shim.mjs", import.meta.url));
const jiti = createJiti(import.meta.url, { tsconfigPaths: true, alias: { react: shimPath } });
const { renderHook } = await import(shimPath);
const { useAgentSession } = await jiti.import("./useAgentSession.ts");
const memory = await jiti.import("@/lib/workspace-memory");

globalThis.document ??= Object.assign(new EventTarget(), { visibilityState: "visible" });
globalThis.localStorage ??= { getItem: () => null };
globalThis.requestAnimationFrame ??= (callback) => setTimeout(callback, 0);
globalThis.cancelAnimationFrame ??= (handle) => clearTimeout(handle);

const settle = async () => { for (let index = 0; index < 10; index++) await new Promise((resolve) => setImmediate(resolve)); };
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

function deferred() {
  let resolve;
  const promise = new Promise((done) => { resolve = done; });
  return { promise, resolve };
}

const usage = { percent: 73, contextWindow: 1000, tokens: 730 };
const context = (label, identity = { sessionId: "b", runtimeId: "runtime:r1" }) => ({
  ...identity,
  context: {
    messages: [{ role: "user", content: label }],
    entryIds: [`${label}-entry`],
  },
  contextUsage: usage,
});

/** A session read as the server answers it: the transcript `label` served by `runtimeId`. */
const sessionRead = (label, sessionId, runtimeId) => ({
  sessionId,
  runtimeId,
  leafId: `${label}-leaf`,
  context: { messages: [{ role: "user", content: label }], entryIds: [`${label}-entry`] },
  contextUsage: usage,
});

/**
 * Mounts the hook on session "b", served by runtime r1, against a scripted
 * server. `server.route` answers first; a request it declines gets the default
 * answer for what a mounted chat asks for.
 */
async function mounted() {
  const storage = new Map();
  globalThis.window = Object.assign(new EventTarget(), {
    sessionStorage: {
      getItem: (key) => storage.get(key) ?? null,
      setItem: (key, value) => { storage.set(key, value); },
      removeItem: (key) => { storage.delete(key); },
    },
  });
  globalThis.EventSource = class {
    readyState = 0;
    close() { this.readyState = 2; }
  };

  const server = {
    requests: [],
    reload: sessionRead("mounted", "b", "runtime:r1"),
    route: async () => undefined,
  };
  globalThis.fetch = async (url, init = {}) => {
    const command = init.body ? JSON.parse(init.body) : null;
    server.requests.push({ url, command });
    const routed = await server.route(url, command);
    if (routed) return routed;
    if (url.startsWith("/api/models")) return json({ models: {}, modelList: [] });
    if (url.startsWith("/api/sessions/b?")) return json(server.reload);
    if (url.startsWith("/api/sessions/runtime%3Ar") && url.includes("/context?")) return json(context("default"));
    if (command) return json({ success: true, data: command.type === "get_tools" ? [] : null });
    if (url.startsWith("/api/agent/runtime")) {
      return json({ running: true, state: { sessionId: server.reload.sessionId, runtimeId: server.reload.runtimeId } });
    }
    return json({});
  };

  const forks = [];
  const hook = renderHook(useAgentSession, {
    session: { id: "b", cwd: "/project", path: "/project/b.jsonl", name: "b", modified: "2026-01-01T00:00:00.000Z", messageCount: 1 },
    newSessionCwd: null,
    onSessionForked: (...args) => forks.push(args),
  });
  await settle();
  hook.flush();
  assert.equal(memory.getSessionContinuation("b"), "runtime:r1", "the mounted chat is bound to runtime r1");
  forks.length = 0;
  server.requests.length = 0;

  return {
    hook,
    server,
    forks,
    storage,
    /** What the chat shows and which transcript it follows, for before/after comparisons. */
    view() {
      hook.flush();
      return structuredClone({
        sessionId: hook.result.sessionIdRef.current,
        messages: hook.result.messages,
        entryIds: hook.result.entryIds,
        contextUsage: hook.result.contextUsage,
        continuation: [...storage],
        forks,
      });
    },
    unmount() { hook.unmount(); },
  };
}

const sessionReloads = (server) => server.requests.filter(({ url }) => url.startsWith("/api/sessions/b?"));

for (const [label, identity] of [
  ["explicit null runtime", { sessionId: "b", runtimeId: null }],
  ["missing runtime", { sessionId: "b" }],
  ["old live runtime", { sessionId: "b", runtimeId: "runtime:r1" }],
]) {
  test(`navigation ignores delayed context with ${label} after its command reopens B/R2`, async () => {
    const h = await mounted();
    try {
      const expiredCommand = deferred();
      const oldContext = deferred();
      const contextRequested = deferred();
      h.server.reload = sessionRead("reopened", "b", "runtime:r2");
      h.server.route = async (url, command) => {
        if (url === "/api/agent/runtime%3Ar1" && command?.type === "navigate_tree") return expiredCommand.promise;
        if (url === "/api/agent/b" && command?.type === "navigate_tree") {
          return json({ success: true, data: {}, sessionId: "b", runtimeId: "runtime:r2" });
        }
        if (url.startsWith("/api/sessions/runtime%3Ar1/context?")) {
          contextRequested.resolve();
          return { ok: true, json: () => oldContext.promise };
        }
        return undefined;
      };

      const navigating = h.hook.result.handleNavigate("old-leaf");
      const reading = h.hook.result.loadContext("b", "old-leaf");
      await contextRequested.promise;
      expiredCommand.resolve(json({
        error: "Runtime session expired", code: "runtime_expired", accepted: false, sessionId: "b",
      }, 404));
      assert.equal(await navigating, true);
      await settle();

      assert.deepEqual(
        h.server.requests.filter(({ command }) => command).map(({ url, command }) => [url, command.type, command.targetId]),
        [
          ["/api/agent/runtime%3Ar1", "navigate_tree", "old-leaf"],
          ["/api/agent/b", "navigate_tree", "old-leaf"],
        ],
      );
      assert.equal(sessionReloads(h.server).length, 1, "the reopened transcript is read once");
      assert.equal(memory.getSessionContinuation("b"), "runtime:r2");
      const reopened = h.view();
      assert.deepEqual(reopened.messages, [{ role: "user", content: "reopened" }]);
      h.forks.length = 0;

      // The response body completes only after the expiry retry has rebound the
      // same transcript to R2 and persisted that continuation.
      oldContext.resolve(context("obsolete branch", identity));
      assert.equal(await reading, false);
      assert.deepEqual(h.view(), { ...reopened, forks: [] }, "stale context must not clear R2 or replace its UI and storage");
    } finally {
      h.unmount();
    }
  });
}

test("a cancelled edit cannot submit a replacement on the current branch", async () => {
  const h = await mounted();
  try {
    h.server.route = async (url, command) => command?.type === "navigate_tree"
      ? json({ success: true, data: { cancelled: true } })
      : undefined;
    assert.equal(await h.hook.result.handleNavigate("earlier-user-turn"), false);
    assert.equal(sessionReloads(h.server).length, 0);
  } finally {
    h.unmount();
  }
});

test("an owned expired runtime still clears its continuation and applies historical context", async () => {
  const h = await mounted();
  try {
    const historical = context("historical", { sessionId: "b", runtimeId: null });
    h.server.route = async (url) => url.includes("/context?") ? json(historical) : undefined;

    assert.equal(await h.hook.result.loadContext("b", null), true);
    const shown = h.view();

    assert.equal(memory.getSessionContinuation("b"), undefined);
    assert.deepEqual(shown.messages, historical.context.messages);
    assert.deepEqual(shown.entryIds, historical.context.entryIds);
    assert.deepEqual(shown.contextUsage, historical.contextUsage);
    assert.deepEqual(h.forks, [["b", null]]);
    // With no runtime left, the next read goes by the transcript id.
    await h.hook.result.loadContext("b", null);
    assert.ok(h.server.requests.at(-1).url.startsWith("/api/sessions/b/context?"));
  } finally {
    h.unmount();
  }
});

test("a same-runtime context response still applies its messages, entry IDs and usage", async () => {
  const h = await mounted();
  try {
    const current = context("owned branch");
    h.server.route = async (url) => url.includes("/context?") ? json(current) : undefined;

    assert.equal(await h.hook.result.loadContext("b", "owned-leaf"), true);
    const shown = h.view();

    assert.equal(memory.getSessionContinuation("b"), "runtime:r1");
    assert.deepEqual(shown.messages, current.context.messages);
    assert.deepEqual(shown.entryIds, current.context.entryIds);
    assert.deepEqual(shown.contextUsage, current.contextUsage);
    assert.deepEqual(h.forks, []);
  } finally {
    h.unmount();
  }
});

test("an owned same-runtime relocation still follows its new transcript", async () => {
  const h = await mounted();
  try {
    const relocated = context("relocated", { sessionId: "c", runtimeId: "runtime:r1" });
    h.server.route = async (url) => url.includes("/context?") ? json(relocated) : undefined;

    assert.equal(await h.hook.result.loadContext("b", "owned-leaf"), true);
    const shown = h.view();

    assert.equal(shown.sessionId, "c");
    assert.equal(memory.getSessionContinuation("c"), "runtime:r1");
    assert.deepEqual(shown.messages, relocated.context.messages);
    assert.deepEqual(h.forks, [["c", "runtime:r1"]]);
  } finally {
    h.unmount();
  }
});

test("a newer context request owns the UI even when the runtime stays the same", async () => {
  const h = await mounted();
  try {
    const older = deferred();
    const requested = deferred();
    const latest = context("latest branch");
    h.server.route = async (url) => {
      if (url.endsWith("leafId=old-leaf")) {
        return { ok: true, json: () => { requested.resolve(); return older.promise; } };
      }
      if (url.endsWith("leafId=latest-leaf")) return json(latest);
      return undefined;
    };

    const loadingOld = h.hook.result.loadContext("b", "old-leaf");
    await requested.promise;
    assert.equal(await h.hook.result.loadContext("b", "latest-leaf"), true);
    const newest = h.view();
    assert.deepEqual(newest.messages, latest.context.messages);

    older.resolve(context("obsolete", { sessionId: "b", runtimeId: null }));
    assert.equal(await loadingOld, false);
    assert.deepEqual(h.view(), newest);
  } finally {
    h.unmount();
  }
});

for (const superseded of ["different session selection", "unmount"]) {
  test(`context does not apply after ${superseded}`, async () => {
    const h = await mounted();
    try {
      const older = deferred();
      const requested = deferred();
      h.server.route = async (url, command) => {
        if (url.includes("/context?")) return { ok: true, json: () => { requested.resolve(); return older.promise; } };
        // A reply naming another transcript on another runtime moves the chat there.
        if (command?.type === "get_tools") return json({ success: true, data: [], sessionId: "c", runtimeId: "runtime:r2" });
        return undefined;
      };

      const loading = h.hook.result.loadContext("b", "old-leaf");
      await requested.promise;
      if (superseded === "unmount") h.unmount();
      else await h.hook.result.loadTools("b");
      const current = h.view();
      if (superseded === "different session selection") assert.equal(current.sessionId, "c");
      h.forks.length = 0;

      older.resolve(context("obsolete", { sessionId: "b", runtimeId: null }));
      assert.equal(await loading, false);
      assert.deepEqual(h.view(), { ...current, forks: [] });
    } finally {
      h.unmount();
    }
  });
}
