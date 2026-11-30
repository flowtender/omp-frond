import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import { createJiti } from "jiti";

const jiti = createJiti(import.meta.url, { interopDefault: true, moduleCache: false });
const { AgentSessionWrapper } = await jiti.import("./rpc-manager.ts");
const { SessionManager } = await jiti.import("@oh-my-pi/pi-coding-agent");

const user = (text) => ({ role: "user", content: text, timestamp: Date.now() });
const assistant = (text) => ({ role: "assistant", content: [{ type: "text", text }], timestamp: Date.now() });

async function waitForFile(path) {
  for (let attempt = 0; attempt < 200; attempt += 1) {
    if (existsSync(path)) return;
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  throw new Error(`${path} was never written`);
}

test("a chat fork leaves the source wrapper alive, even while its run streams", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "omp-frond-rpc-fork-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const sessionDir = join(root, "sessions");
  const manager = SessionManager.create(join(root, "project"), sessionDir);
  manager.appendMessage(user("question"));
  manager.appendMessage(assistant("answer"));
  manager.appendMessage(user("follow-up"));
  const sessionFile = manager.getSessionFile();
  await waitForFile(sessionFile);

  let disposed = false;
  const inner = {
    sessionId: manager.getSessionId(),
    sessionFile,
    sessionManager: manager,
    isStreaming: true,
    isCompacting: false,
    isBashRunning: false,
    agent: { state: {} },
    extensionRunner: undefined,
    getQueuedMessages: () => ({ steering: [], followUp: [] }),
    abort: async () => {},
    abortBash: () => {},
    dispose: async () => { disposed = true; },
  };
  const wrapper = new AgentSessionWrapper(inner, { on: () => () => {} });

  const result = await wrapper.send({ type: "fork" });

  assert.equal(result.cancelled, false);
  assert.notEqual(result.newSessionId, manager.getSessionId());
  assert.equal(wrapper.isAlive(), true);
  assert.equal(disposed, false);
  wrapper.destroy();
});
