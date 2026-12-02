import assert from "node:assert/strict";
import { mkdir, mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { createJiti } from "jiti";
import { refreshDirsFromEnv } from "@oh-my-pi/pi-utils";
import { getSessionsDir } from "@oh-my-pi/pi-utils/dirs";

const jiti = createJiti(import.meta.url, {
  alias: { "@": process.cwd() },
  interopDefault: true,
});

test("refresh_system_prompt answers a chat with no live runtime without starting one", { timeout: 30_000 }, async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "pi-web-dormant-refresh-"));
  const previousDir = process.env.PI_CODING_AGENT_DIR;
  process.env.PI_CODING_AGENT_DIR = dir;
  refreshDirsFromEnv();
  t.after(async () => {
    if (previousDir === undefined) delete process.env.PI_CODING_AGENT_DIR;
    else process.env.PI_CODING_AGENT_DIR = previousDir;
    refreshDirsFromEnv();
    const sessionsRoot = getSessionsDir();
    for (const name of await readdir(sessionsRoot).catch(() => [])) {
      if (name.startsWith("-tmp-pi-web-dormant-refresh-")) await rm(join(sessionsRoot, name), { recursive: true, force: true });
    }
    await rm(dir, { recursive: true, force: true });
  });
  const cwd = join(dir, "project");
  await mkdir(cwd);
  await writeFile(join(dir, "settings.json"), "{}");

  const { startRpcSession, getRpcSession } = await jiti.import("../../../../lib/rpc-manager.ts");
  const { POST } = await jiti.import("./route.ts");
  const started = await startRpcSession("__new__dormant-refresh", "", cwd, {});
  const sessionId = started.realSessionId;
  const sessionFile = started.session.sessionFile;
  await started.session.shutdown();
  // The SDK writes a session file with its first message; a header alone makes the chat resolvable.
  await writeFile(sessionFile, `${JSON.stringify({ type: "session", version: 3, id: sessionId, timestamp: new Date().toISOString(), cwd })}\n`);
  assert.equal(getRpcSession(sessionId)?.isAlive() ?? false, false);

  const post = (type) =>
    POST(
      new Request("http://localhost/api/agent/x", {
        method: "POST",
        headers: { "content-type": "application/json", host: "localhost", origin: "http://localhost" },
        body: JSON.stringify({ type }),
      }),
      { params: Promise.resolve({ id: sessionId }) },
    );

  const response = await post("refresh_system_prompt");
  assert.equal(response.status, 200, sessionFile);
  assert.deepEqual(await response.json(), { success: true, data: { applied: false } });
  assert.equal(getRpcSession(sessionId)?.isAlive() ?? false, false);
});
