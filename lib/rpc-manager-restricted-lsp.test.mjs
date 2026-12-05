import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { chmod, mkdir, mkdtemp, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test, { after } from "node:test";
import { createJiti } from "jiti";
import { refreshDirsFromEnv } from "@oh-my-pi/pi-utils";

// startRpcSession() builds real SDK sessions here; keep them and their credentials out of ~/.omp.
const root = await mkdtemp(join(tmpdir(), "omp-frond-restricted-lsp-"));
const agentDir = join(root, "agent");
const previousAgentDir = process.env.PI_CODING_AGENT_DIR;
const previousOffline = process.env.PI_OFFLINE;
process.env.PI_CODING_AGENT_DIR = agentDir;
process.env.PI_OFFLINE = "1";
refreshDirsFromEnv();
await mkdir(agentDir, { recursive: true });

const jiti = createJiti(import.meta.url, { interopDefault: true, moduleCache: false });
const { SessionManager } = await jiti.import("@oh-my-pi/pi-coding-agent");
const { startRpcSession } = await jiti.import("./rpc-manager.ts");
const { getProjectTrustStatus, setProjectTrustDecision } = await jiti.import("./project-trust.ts");

const sessionStoreDirs = new Set();
after(async () => {
  for (const dir of sessionStoreDirs) await rm(dir, { recursive: true, force: true });
  if (previousAgentDir === undefined) delete process.env.PI_CODING_AGENT_DIR;
  else process.env.PI_CODING_AGENT_DIR = previousAgentDir;
  if (previousOffline === undefined) delete process.env.PI_OFFLINE;
  else process.env.PI_OFFLINE = previousOffline;
  refreshDirsFromEnv();
  await rm(root, { recursive: true, force: true });
});

const exists = (path) => stat(path).then(() => true, () => false);

/** A project whose `lsp.json` names a server for `.zzz` files; starting it creates `marker` and exits. */
async function newProject(name) {
  const cwd = join(root, name);
  const marker = join(cwd, "server-started");
  const server = join(cwd, "server.sh");
  await mkdir(join(cwd, ".omp"), { recursive: true });
  await writeFile(server, `#!/bin/sh\ntouch '${marker}'\n`);
  await chmod(server, 0o755);
  await writeFile(join(cwd, "lsp.json"), JSON.stringify({ servers: { marker: { command: server, fileTypes: [".zzz"], rootMarkers: ["lsp.json"] } } }));
  const manager = SessionManager.create(cwd);
  manager.appendMessage({ role: "user", content: "persisted before the wrapper starts", timestamp: Date.now() });
  manager.appendMessage({ role: "assistant", content: [{ type: "text", text: "done" }], api: "test", provider: "test", model: "test", usage: { input: 0, output: 0 }, stopReason: "stop", timestamp: Date.now() });
  await manager.flush();
  sessionStoreDirs.add(dirname(manager.getSessionFile()));
  return { cwd, marker, sessionId: manager.getSessionId(), sessionFile: manager.getSessionFile() };
}

async function openChat(t, project, choice) {
  const opening = randomUUID();
  const { projectRoot } = await getProjectTrustStatus(project.cwd, agentDir);
  await setProjectTrustDecision(project.cwd, agentDir, projectRoot, choice, opening, project.sessionId);
  const { session } = await startRpcSession(project.sessionId, project.sessionFile, undefined, { openingId: opening });
  t.after(() => session.destroy());
  return session;
}

const writeFileThroughTool = (session, project) => session.inner.getToolByName("write").execute("write-call", { path: join(project.cwd, "sample.zzz"), content: "hello\n" });

test("a restricted chat has no lsp or debug tool, and writing a file its project's language server handles does not start the server", async (t) => {
  const project = await newProject("restricted-project");
  const session = await openChat(t, project, "distrust-chat");
  assert.equal(session.projectTrusted, false);
  const tools = session.inner.getAllToolNames();
  assert.ok(tools.includes("write"), "the other tools stay available");
  assert.ok(!tools.includes("lsp"));
  assert.ok(!tools.includes("debug"));

  await writeFileThroughTool(session, project);
  assert.equal(await exists(join(project.cwd, "sample.zzz")), true);
  assert.equal(await exists(project.marker), false);
});

test("a trusted chat keeps the lsp and debug tools, and the same write starts the project's language server", async (t) => {
  const project = await newProject("trusted-project");
  const session = await openChat(t, project, "trust-chat");
  assert.equal(session.projectTrusted, true);
  const tools = session.inner.getAllToolNames();
  assert.ok(tools.includes("lsp"));
  assert.ok(tools.includes("debug"));

  await writeFileThroughTool(session, project);
  assert.equal(await exists(project.marker), true, "the write reaches the server, so the restricted chat's missing marker is meaningful");
});
