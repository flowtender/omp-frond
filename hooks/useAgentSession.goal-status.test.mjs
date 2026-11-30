import assert from "node:assert/strict";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { createJiti } from "jiti";

// A tab that opens on a session already working towards a goal must show that
// goal at once, not only after the next goal event arrives.
const shimPath = fileURLToPath(new URL("./__fixtures__/react-hook-shim.mjs", import.meta.url));
const jiti = createJiti(import.meta.url, { tsconfigPaths: true, alias: { react: shimPath } });
const { renderHook } = await import(shimPath);
const { useAgentSession } = await jiti.import("./useAgentSession.ts");

globalThis.document ??= Object.assign(new EventTarget(), { visibilityState: "visible" });
globalThis.window ??= new EventTarget();
globalThis.localStorage ??= { getItem: () => null };
globalThis.requestAnimationFrame ??= (callback) => setTimeout(callback, 0);
globalThis.cancelAnimationFrame ??= (handle) => clearTimeout(handle);

const settle = async () => { for (let index = 0; index < 10; index++) await new Promise((resolve) => setImmediate(resolve)); };
const json = (body) => new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "application/json" } });

/** Opens session "b" whose runtime reports `state`, and returns what the hook then shows. */
async function openWith(state) {
  globalThis.EventSource = class { close() {} };
  globalThis.fetch = async (url, init = {}) => {
    if (url.startsWith("/api/models")) return json({ models: {}, modelList: [] });
    if (url.startsWith("/api/sessions/b?")) {
      return json({ sessionId: "b", runtimeId: "runtime:r1", leafId: "leaf", context: { messages: [], entryIds: [] } });
    }
    if (init.body) return json({ success: true, data: [] });
    if (url === "/api/agent/runtime%3Ar1") {
      return json({ running: true, state: { sessionId: "b", runtimeId: "runtime:r1", ...state } });
    }
    return json({});
  };
  const hook = renderHook(useAgentSession, {
    session: { id: "b", cwd: "/project", path: "/project/b.jsonl", name: "b", modified: "2026-01-01T00:00:00.000Z", messageCount: 0 },
    newSessionCwd: null,
  });
  await settle();
  hook.flush();
  const goalStatus = hook.result.goalStatus;
  hook.unmount();
  return goalStatus;
}

test("a tab opened on a session with a goal shows that goal", async () => {
  const goal = { objective: "ship the release", status: "active", enabled: true, tokensUsed: 1200, timeUsedSeconds: 90 };
  assert.deepEqual(await openWith({ goal }), goal);
});

test("a tab opened on a session without a goal shows none", async () => {
  assert.equal(await openWith({ goal: null }), null);
});
