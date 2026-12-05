import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test, { after } from "node:test";
import { createJiti } from "jiti";
import { refreshDirsFromEnv } from "@oh-my-pi/pi-utils";

// startRpcSession() builds real SDK sessions here; keep them and their credentials out of ~/.omp.
const root = await mkdtemp(join(tmpdir(), "omp-frond-session-auth-"));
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
const { applyGlobalAccountPolicies, getOmpRuntime, refreshOmpRuntime } = await jiti.import("./omp-runtime.ts");
const { getProjectTrustStatus, setProjectTrustDecision } = await jiti.import("./project-trust.ts");
const { getSetting, setSetting } = await jiti.import("./omp-settings.ts");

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

const WORK = { provider: "anthropic", account: { email: "work@example.com" }, priority: 4 };
const login = (email) => ({ type: "oauth", access: `access-${email}`, refresh: `refresh-${email}`, expires: Date.now() + 3_600_000, email });

/** A project whose own config sets `policies` (none: no `auth` entry), with a saved transcript to reopen. */
async function newProject(name, policies) {
  const cwd = join(root, name);
  await mkdir(join(cwd, ".omp"), { recursive: true });
  if (policies) {
    const entries = policies.map((policy) => `    - provider: ${policy.provider}\n      account:\n        email: ${policy.account.email}\n      priority: ${policy.priority}\n`).join("");
    await writeFile(join(cwd, ".omp", "config.yml"), `auth:\n  accountPolicies:\n${entries}`);
  } else {
    await writeFile(join(cwd, ".omp", "config.yml"), "theme:\n  dark: dark\n");
  }
  const manager = SessionManager.create(cwd);
  manager.appendMessage({ role: "user", content: "persisted before the wrapper starts", timestamp: Date.now() });
  manager.appendMessage({ role: "assistant", content: [{ type: "text", text: "done" }], api: "test", provider: "test", model: "test", usage: { input: 0, output: 0 }, stopReason: "stop", timestamp: Date.now() });
  await manager.flush();
  sessionStoreDirs.add(dirname(manager.getSessionFile()));
  return { cwd, sessionId: manager.getSessionId(), sessionFile: manager.getSessionFile() };
}

/** Opens `project` as a chat; `choice` is the trust decision for the opening, when the project asks for one. */
async function openChat(t, project, choice) {
  const opening = randomUUID();
  const { projectRoot } = await getProjectTrustStatus(project.cwd, agentDir);
  if (choice) await setProjectTrustDecision(project.cwd, agentDir, projectRoot, choice, opening, project.sessionId);
  const { session } = await startRpcSession(project.sessionId, project.sessionFile, undefined, { openingId: opening });
  t.after(() => session.destroy());
  return session;
}

const workPolicyOf = (authStorage) => authStorage.oauth.policy("anthropic", { email: "work@example.com" });

test("a trusted project's own auth.accountPolicies gives its chat its own storage and registry, and another project's chat keeps the shared ones", async (t) => {
  const runtime = await getOmpRuntime();
  const work = await newProject("work-project", [WORK]);
  const personal = await newProject("personal-project");

  assert.equal((await getProjectTrustStatus(work.cwd, agentDir)).requiresTrust, true);
  const workChat = await openChat(t, work, "trust-chat");
  const workAuth = workChat.inner.modelRegistry.authStorage;
  assert.equal(workChat.projectTrusted, true);
  assert.notEqual(workAuth, runtime.authStorage);
  assert.notEqual(workChat.inner.modelRegistry, runtime.modelRegistry);
  assert.deepEqual(workPolicyOf(workAuth), WORK);
  assert.equal(workPolicyOf(runtime.authStorage), undefined);

  const personalChat = await openChat(t, personal);
  assert.equal(personalChat.inner.modelRegistry, runtime.modelRegistry);
  assert.equal(personalChat.inner.modelRegistry.authStorage, runtime.authStorage);
});

test("restricted mode ignores the project's own auth.accountPolicies and keeps the shared storage", async (t) => {
  const runtime = await getOmpRuntime();
  const work = await newProject("restricted-project", [WORK]);
  const chat = await openChat(t, work, "distrust-chat");
  assert.equal(chat.projectTrusted, false);
  assert.equal(chat.inner.modelRegistry, runtime.modelRegistry);
  assert.equal(workPolicyOf(chat.inner.modelRegistry.authStorage), undefined);
});

test("disposing the chat closes its own storage and leaves the shared one open", async (t) => {
  const runtime = await getOmpRuntime();
  const project = await newProject("closing-project", [WORK]);
  const chat = await openChat(t, project, "trust-chat");
  const own = chat.inner.modelRegistry.authStorage;
  let closed = 0;
  const close = own.close.bind(own);
  own.close = () => { closed += 1; close(); };
  let sharedClosed = 0;
  const sharedClose = runtime.authStorage.close.bind(runtime.authStorage);
  runtime.authStorage.close = () => { sharedClosed += 1; sharedClose(); };
  try {
    assert.equal(closed, 0);
    chat.destroy();
    const deadline = Date.now() + 5_000;
    while (closed === 0 && Date.now() < deadline) await new Promise((resolve) => setTimeout(resolve, 10));
    assert.equal(closed, 1);
    assert.equal(sharedClosed, 0);
  } finally {
    runtime.authStorage.close = sharedClose;
  }
});

test("a login stored through the shared storage and a global reserve edit reach the open chat's own storage and registry", async (t) => {
  const runtime = await getOmpRuntime();
  const project = await newProject("following-project", [WORK]);
  await runtime.authStorage.credentials.set("anthropic", [login("work@example.com")]);
  const chat = await openChat(t, project, "trust-chat");
  const own = chat.inner.modelRegistry.authStorage;
  assert.notEqual(own, runtime.authStorage);
  assert.equal(own.credentials.list("anthropic").length, 1);

  try {
    await runtime.authStorage.credentials.set("anthropic", [login("work@example.com"), login("home@example.com")]);
    await refreshOmpRuntime();
    assert.deepEqual(own.credentials.list("anthropic").map(({ credential }) => credential.email).sort(), ["home@example.com", "work@example.com"]);

    const applied = [];
    const setAccountPolicies = own.setAccountPolicies.bind(own);
    own.setAccountPolicies = (config) => { applied.push(config); return setAccountPolicies(config); };
    assert.equal(getSetting(chat.inner.settings, "retry.usageReservePct") === 25, false);
    setSetting(runtime.settings, "retry.usageReservePct", 25);
    await runtime.settings.flush();
    await applyGlobalAccountPolicies();
    assert.equal(getSetting(chat.inner.settings, "retry.usageReservePct"), 25);
    assert.equal(applied.at(-1)?.defaultReservePct, 25);
    assert.deepEqual(applied.at(-1)?.accountPolicies, [WORK]);
  } finally {
    await runtime.authStorage.credentials.remove("anthropic");
  }
});
