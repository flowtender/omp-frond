import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { access, mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { after } from "node:test";
import { createJiti } from "jiti";
import { refreshDirsFromEnv } from "@oh-my-pi/pi-utils";
import { getSessionsDir } from "@oh-my-pi/pi-utils/dirs";

// The worker routes build real SDK sessions; keep them out of the developer's
// agent dir. The omp runtime is a process-wide singleton, so the whole file
// shares one agent dir (same convention as rpc-manager-lifecycle.test.mjs).
const originalAgentDir = process.env.PI_CODING_AGENT_DIR;
const agentDir = await mkdtemp(join(tmpdir(), "pi-web-model-config-agent-"));
process.env.PI_CODING_AGENT_DIR = agentDir;

const jiti = createJiti(import.meta.url, { tsconfigPaths: true });
const { getRpcSession } = await jiti.import("./rpc-manager.ts");
const { GET: readSession } = await jiti.import("../worker/api/sessions/[id]/route.ts");
const { POST: sendCommand } = await jiti.import("../worker/api/agent/[id]/route.ts");
const { GET: openEvents } = await jiti.import("../worker/api/agent/[id]/events/route.ts");
const { POST: createSession } = await jiti.import("../worker/api/agent/new/route.ts");
const { allowFileRoot } = await jiti.import("./allowed-roots.ts");
const { writeModelsConfig } = await jiti.import("./models-config-store.ts");
const { refreshOmpRuntime } = await jiti.import("./omp-runtime.ts");
refreshDirsFromEnv();

// omp migrates settings.json to config.yml (archiving the JSON verbatim as
// *.bak) and models.json to models.yml on the first session load. The fork's
// store still writes the JSON paths, so seed those and let the migration run;
// after it the SDK reads only the YAML, so saved edits must target models.yml
// (JSON text is valid YAML).
const settingsPath = join(agentDir, "settings.json");
const settingsBefore = JSON.stringify({ defaultThinkingLevel: "low", retry: { enabled: false }, compaction: { enabled: false } });
await writeFile(settingsPath, settingsBefore);
const config = { providers: { acme: {
  baseUrl: "https://acme.invalid", api: "anthropic-messages", apiKey: "acme-not-a-key",
  models: [
    { id: "primary", reasoning: true, contextWindow: 32000, maxTokens: 1024 },
    { id: "secondary", reasoning: true, contextWindow: 32000, maxTokens: 1024 },
  ],
} } };
writeModelsConfig(config, join(agentDir, "models.json"));
const configPath = join(agentDir, "config.yml");
const save = () => writeFile(join(agentDir, "models.yml"), JSON.stringify(config));

after(async () => {
  if (originalAgentDir === undefined) delete process.env.PI_CODING_AGENT_DIR;
  else process.env.PI_CODING_AGENT_DIR = originalAgentDir;
  refreshDirsFromEnv();
  // Session startup can ensureDir the per-cwd store directory against the
  // pre-refresh (real) store root; sweep this file's temp projects so no
  // run leaves empty rows in the developer's session store.
  const sessionsRoot = getSessionsDir();
  for (const name of await readdir(sessionsRoot).catch(() => [])) {
    if (name.startsWith("-tmp-pi-web-model-reselect-")) {
      await rm(join(sessionsRoot, name), { recursive: true, force: true });
    }
  }
  await rm(agentDir, { recursive: true, force: true });
});

for (const name of ["alpha", "beta"]) {
  await mkdir(join(agentDir, "skills", `frond-test-${name}`), { recursive: true });
  await writeFile(join(agentDir, "skills", `frond-test-${name}`, "SKILL.md"), `---\nname: frond-test-${name}\ndescription: Test skill ${name}\n---\n\nBody.\n`);
}

async function fixture(t, thinkingLevel = "high", startExtras = {}) {
  const cwd = await mkdtemp(join(tmpdir(), "pi-web-model-reselect-"));
  // No real credentials, extensions, catalog fetches or model requests.
  t.mock.method(globalThis, "fetch", async () => { throw new Error("Unexpected network request"); });
  let wrapper;
  // The SDK's debounced settings writer must settle before the temp dir goes.
  t.after(async () => {
    await wrapper?.shutdown();
    await rm(cwd, { recursive: true, force: true });
  });
  allowFileRoot(cwd);
  const created = await createSession(new Request("http://localhost/api/agent/new", {
    method: "POST",
    headers: { host: "localhost", "content-type": "application/json" },
    body: JSON.stringify({ type: "ensure_session", cwd, provider: "acme", modelId: "primary", thinkingLevel, ...startExtras }),
  }));
  const startup = await created.json();
  assert.equal(created.status, 200, startup.error);
  wrapper = getRpcSession(startup.sessionId);
  assert.ok(wrapper);
  assert.deepEqual(startup.model, { provider: "acme", modelId: "primary" });
  assert.equal(startup.configuredThinkingLevel, thinkingLevel);
  // First-load migration facts; stable across tests once the runtime exists.
  assert.equal(await access(settingsPath).then(() => true, () => false), false, "settings.json must migrate away");
  assert.equal(await readFile(`${settingsPath}.bak`, "utf8"), settingsBefore);
  assert.equal(await access(join(agentDir, "models.yml")).then(() => true, () => false), true, "models.json must migrate to models.yml");
  const configAfterStart = await readFile(configPath, "utf8");
  return { wrapper, config, save, settingsPath, configPath, configAfterStart };
}

const modelEntries = (inner) => inner.sessionManager.getEntries().filter((entry) =>
  entry.type === "model_change" || entry.type === "thinking_level_change");

test("refreshing an active session keeps Auto before the first thinking receipt", async (t) => {
  const { wrapper } = await fixture(t, "auto");
  const { sessionId } = wrapper;
  const request = new Request(`http://localhost/api/sessions/${sessionId}`, {
    headers: { host: "localhost" },
  });
  const params = Promise.resolve({ id: sessionId });
  const refresh = async () => {
    const response = await readSession(request, { params });
    assert.equal(response.status, 200);
    return (await response.json()).context;
  };

  assert.equal(modelEntries(wrapper.inner).some((entry) => entry.type === "thinking_level_change"), false);
  const live = await wrapper.send({ type: "get_state" });
  const automatic = await refresh();
  assert.equal(automatic.configuredThinkingLevel, "auto");
  assert.equal(automatic.thinkingLevel, live.thinkingLevel);

  await wrapper.send({ type: "set_thinking_level", level: "off" });
  const disabled = await refresh();
  assert.equal(disabled.configuredThinkingLevel, "off");
  assert.equal(disabled.thinkingLevel, "off");
});

test("a reopened chat restores its composer before switching to live readings", async (t) => {
  const { wrapper } = await fixture(t);
  const { sessionId, inner } = wrapper;
  const manager = inner.sessionManager;
  const timestamp = Date.now();
  manager.appendModelChange("acme/primary", "slow");
  await wrapper.send({ type: "set_thinking_level", level: "medium" });
  manager.appendMessage({ role: "user", content: "hello", timestamp });
  manager.appendMessage({
    role: "assistant", content: [{ type: "text", text: "hi" }],
    api: "anthropic-messages", provider: "acme", model: "primary",
    usage: { input: 0, output: 0 }, stopReason: "stop", timestamp,
  });
  await manager.flush();
  t.after(async () => { await getRpcSession(sessionId)?.shutdown(); });

  const params = Promise.resolve({ id: sessionId });
  const headers = { host: "localhost", "content-type": "application/json" };
  await wrapper.shutdown();

  const result = await readSession(new Request(`http://localhost/api/sessions/${sessionId}`, { headers }), { params });
  assert.equal(result.status, 200);
  const { context } = await result.json();
  const model = { provider: "acme", modelId: "primary" };
  assert.equal(context.source, "restored");
  assert.deepEqual(context.model, model);
  assert.equal(context.modelRole, "slow");
  assert.equal(context.configuredThinkingLevel, "medium");
  assert.equal(getRpcSession(sessionId), undefined);

  const stream = await openEvents(new Request(`http://localhost/api/agent/${sessionId}/events?openingId=${randomUUID()}`, { headers }), { params });
  assert.equal(stream.status, 200);
  const reader = stream.body.getReader();
  try {
    // The first chunk only opens the transport; the state frame follows it.
    await reader.read();
    const { value } = await reader.read();
    const { composer } = JSON.parse(new TextDecoder().decode(value).slice("data: ".length));
    assert.equal(composer.source, "live");
    assert.deepEqual(composer.model, model);
    assert.equal(composer.modelRole, "slow");
    assert.equal(composer.configuredThinkingLevel, "medium");

    const response = await sendCommand(new Request(`http://localhost/api/agent/${sessionId}`, {
      method: "POST", headers, body: JSON.stringify({ type: "get_tools" }),
    }), { params });
    assert.equal(response.status, 200);
    const { data: tools } = await response.json();
    assert.ok(tools.some((tool) => tool.name === "read" && tool.active));
  } finally {
    await reader.cancel();
  }
});

test("reselecting a model applies a saved same-id edit and keeps the thinking level", async (t) => {
  const f = await fixture(t);
  const modelsPath = join(agentDir, "models.yml");
  const originalModels = await readFile(modelsPath, "utf8");
  t.after(async () => {
    await writeFile(modelsPath, originalModels);
    await refreshOmpRuntime();
  });
  const { inner } = f.wrapper;
  Object.assign(f.config.providers.acme.models[0], {
    api: "openai-responses", baseUrl: "https://acme.invalid/v1", contextWindow: 64000,
  });
  await f.save();
  assert.equal(inner.model.api, "anthropic-messages", "Saving must not touch a live session");
  await f.wrapper.send({ type: "set_model", provider: "acme", modelId: "primary" });
  assert.equal(inner.model.api, "openai-responses");
  assert.equal(inner.model.baseUrl, "https://acme.invalid/v1");
  assert.equal(inner.model.contextWindow, 64000);
  assert.equal(inner.thinkingLevel, "high", "defaultThinkingLevel=low must not replace the session's level");
  assert.equal(await readFile(f.configPath, "utf8"), f.configAfterStart, "reselecting must not rewrite the migrated config");

  const requests = [];
  t.mock.method(globalThis, "fetch", async (input) => {
    const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
    requests.push(`${url.hostname}${url.pathname}`);
    return new Response(JSON.stringify({ error: { message: "Offline interception", type: "fixture" } }), {
      status: 400, headers: { "content-type": "application/json" },
    });
  });
  await inner.prompt("Synthetic request, intercepted locally.");
  assert.deepEqual(requests, ["acme.invalid/v1/responses"], "The SDK request uses the new route");

  // A model that no longer reasons clamps the kept level, as any model switch does.
  f.config.providers.acme.models[0].reasoning = false;
  await f.save();
  await f.wrapper.send({ type: "set_model", provider: "acme", modelId: "primary" });
  assert.equal(inner.thinkingLevel, "off");
});

test("reselecting an unchanged model writes no model or thinking entries", async (t) => {
  const { wrapper } = await fixture(t);
  const selected = wrapper.inner.model;
  const setModel = t.mock.method(wrapper.inner, "setModel");
  const before = modelEntries(wrapper.inner);
  await wrapper.send({ type: "set_model", provider: "acme", modelId: "primary" });
  assert.equal(setModel.mock.callCount(), 0);
  assert.deepEqual(modelEntries(wrapper.inner), before);
  assert.deepEqual(wrapper.inner.model, selected);
});

const readContext = async ({ sessionId }) => {
  const response = await readSession(new Request(`http://localhost/api/sessions/${sessionId}`, { headers: { host: "localhost" } }), {
    params: Promise.resolve({ id: sessionId }),
  });
  assert.equal(response.status, 200);
  return (await response.json()).context;
};

test("switching a live chat to a preset pins its roles to that chat and leaves the saved config alone", async (t) => {
  const { wrapper, configPath, configAfterStart } = await fixture(t);
  const roles = { presetName: "work", modelRoles: { default: "acme/primary", smol: "acme/primary" }, defaultThinkingLevel: "low" };

  assert.deepEqual(await wrapper.send({ type: "set_chat_model_roles", modelRoles: roles }), { provider: "acme", modelId: "primary" });

  assert.deepEqual({ ...wrapper.inner.settings.getModelRoles() }, roles.modelRoles);
  assert.equal((await readContext(wrapper)).chatModelRoles?.presetName, "work");
  assert.equal(await readFile(configPath, "utf8"), configAfterStart);
});

test("a switch that cannot resolve its default model keeps the chat's earlier roles and records nothing", async (t) => {
  const { wrapper } = await fixture(t);
  const earlier = { presetName: "work", modelRoles: { default: "acme/primary" } };
  await wrapper.send({ type: "set_chat_model_roles", modelRoles: earlier });

  await assert.rejects(wrapper.send({ type: "set_chat_model_roles", modelRoles: { presetName: "broken", modelRoles: { default: "acme/missing" } } }));

  assert.deepEqual({ ...wrapper.inner.settings.getModelRoles() }, earlier.modelRoles);
  assert.equal((await readContext(wrapper)).chatModelRoles?.presetName, "work");
});

test("switching a live chat to a preset whose default role is another model moves the chat onto that model", async (t) => {
  const { wrapper } = await fixture(t);

  const switched = await wrapper.send({ type: "set_chat_model_roles", modelRoles: { presetName: "other", modelRoles: { default: "acme/secondary" } } });

  assert.deepEqual(switched, { provider: "acme", modelId: "secondary" });
  assert.equal(wrapper.inner.model.id, "secondary");
  const context = await readContext(wrapper);
  assert.deepEqual(context.model, { provider: "acme", modelId: "secondary" });
  assert.equal(context.chatModelRoles?.presetName, "other");
});

test("a live chat with a warm prompt cache holds a preset switch back until it is confirmed, and keeps its roles meanwhile", async (t) => {
  const { wrapper } = await fixture(t);
  const earlier = { presetName: "work", modelRoles: { default: "acme/primary" } };
  const other = { presetName: "other", modelRoles: { default: "acme/secondary" } };
  await wrapper.send({ type: "set_chat_model_roles", modelRoles: earlier });
  t.mock.method(wrapper.inner, "getPromptCacheStatus", (nowMs = Date.now()) => ({ state: "warm", inferred: false, tier: "short", touchedAt: nowMs - 60_000, ttlMs: 300_000 }));

  await assert.rejects(wrapper.send({ type: "set_chat_model_roles", modelRoles: other }), (error) => error.name === "PromptCacheLossError");
  assert.equal(wrapper.inner.model.id, "primary");
  assert.deepEqual({ ...wrapper.inner.settings.getModelRoles() }, earlier.modelRoles);
  assert.equal((await readContext(wrapper)).chatModelRoles?.presetName, "work");

  assert.deepEqual(await wrapper.send({ type: "set_chat_model_roles", modelRoles: other, confirmCacheLoss: true }), { provider: "acme", modelId: "secondary" });
  assert.equal((await readContext(wrapper)).chatModelRoles?.presetName, "other");
});

const roleSnapshots = (inner) => inner.sessionManager.getEntries().filter((entry) =>
  entry.type === "custom" && entry.customType === "model-roles");

test("a hand-edited role set is pinned without a preset name, and the chat runs on the chosen role at the chosen level", async (t) => {
  const { wrapper } = await fixture(t);
  const roles = { modelRoles: { default: "acme/primary", smol: "acme/secondary:low" } };

  const switched = await wrapper.send({ type: "set_chat_model_roles", modelRoles: roles, activeRole: "smol", activeThinkingLevel: "high" });

  assert.deepEqual(switched, { provider: "acme", modelId: "secondary" });
  assert.equal(wrapper.inner.model.id, "secondary");
  const context = await readContext(wrapper);
  assert.equal(context.modelRole, "smol");
  assert.equal(context.configuredThinkingLevel, "high", "the explicit level beats the role's own :low");
  assert.deepEqual(context.chatModelRoles, roles);
});

test("switching only the active role pins no new roles and keeps the chat's snapshot", async (t) => {
  const { wrapper } = await fixture(t);
  const roles = { presetName: "work", modelRoles: { default: "acme/primary", smol: "acme/secondary" } };
  await wrapper.send({ type: "set_chat_model_roles", modelRoles: roles, activeRole: "smol" });
  assert.equal(roleSnapshots(wrapper.inner).length, 1);

  const switched = await wrapper.send({ type: "set_chat_model_roles", activeRole: "default" });

  assert.deepEqual(switched, { provider: "acme", modelId: "primary" });
  assert.equal(roleSnapshots(wrapper.inner).length, 1, "no second entry");
  const context = await readContext(wrapper);
  assert.equal(context.modelRole, "default");
  assert.deepEqual(context.chatModelRoles, roles);
});

test("a role with no model, or a level omp does not know, refuses the switch and leaves the chat as it was", async (t) => {
  const { wrapper } = await fixture(t);
  const earlier = { presetName: "work", modelRoles: { default: "acme/primary" } };
  await wrapper.send({ type: "set_chat_model_roles", modelRoles: earlier });

  await assert.rejects(
    wrapper.send({ type: "set_chat_model_roles", modelRoles: { modelRoles: { default: "acme/secondary" } }, activeRole: "plan" }),
    /No model configured for role "plan"/,
  );
  await assert.rejects(wrapper.send({ type: "set_chat_model_roles", activeThinkingLevel: "sideways" }), { status: 400 });

  assert.equal(wrapper.inner.model.id, "primary");
  assert.deepEqual({ ...wrapper.inner.settings.getModelRoles() }, earlier.modelRoles);
  assert.deepEqual((await readContext(wrapper)).chatModelRoles, earlier);
});

test("a slash command that changes a setting says it applies to this chat only, and writes no config", async (t) => {
  const { wrapper, configPath, configAfterStart } = await fixture(t);

  const changed = await wrapper.send({ type: "execute_slash_command", message: "/extended-context on" });
  const unchanged = await wrapper.send({ type: "execute_slash_command", message: "/extended-context status" });

  assert.match(changed.output.at(-1), /this chat only/);
  assert.doesNotMatch(unchanged.output.join("\n"), /this chat only/);
  assert.equal(await readFile(configPath, "utf8"), configAfterStart);
});

const skillNames = (inner) => inner.skills.map((skill) => skill.name).filter((name) => name.startsWith("frond-test-"));
const promptSkillNames = (inner) => inner.promptSkills.map((skill) => skill.name).filter((name) => name.startsWith("frond-test-"));
const skillEntries = (inner) => inner.sessionManager.getEntries().filter((entry) =>
  entry.type === "custom" && entry.customType === "disabled-skills");

test("a new chat started with a disabled skill does not load it and records the choice", async (t) => {
  const { wrapper } = await fixture(t, "high", { disabledSkills: ["frond-test-beta"] });

  assert.deepEqual(skillNames(wrapper.inner), ["frond-test-alpha"]);
  assert.deepEqual(promptSkillNames(wrapper.inner), ["frond-test-alpha"]);
  assert.deepEqual(skillEntries(wrapper.inner).map((entry) => entry.data), [{ skills: ["frond-test-beta"] }]);
});

test("a checklist change before the first message reaches the empty chat, and one after it is refused", async (t) => {
  const { wrapper } = await fixture(t);
  assert.deepEqual(skillNames(wrapper.inner), ["frond-test-alpha", "frond-test-beta"]);

  await wrapper.send({ type: "set_chat_disabled_skills", disabledSkills: ["frond-test-alpha"] });
  assert.deepEqual(skillNames(wrapper.inner), ["frond-test-beta"]);
  assert.deepEqual(promptSkillNames(wrapper.inner), ["frond-test-beta"]);
  await assert.rejects(wrapper.send({ type: "set_chat_disabled_skills", disabledSkills: [3] }), { status: 400 });

  await wrapper.send({ type: "set_chat_disabled_skills", disabledSkills: [] });
  assert.deepEqual(skillNames(wrapper.inner), ["frond-test-alpha", "frond-test-beta"]);

  wrapper.inner.sessionManager.appendMessage({ role: "user", content: "hello", timestamp: Date.now() });
  await assert.rejects(wrapper.send({ type: "set_chat_disabled_skills", disabledSkills: ["frond-test-alpha"] }), /before the first message/);
});

test("a reopened chat keeps its disabled skills", async (t) => {
  const { wrapper } = await fixture(t, "high", { disabledSkills: ["frond-test-beta"] });
  const { sessionId } = wrapper;
  const timestamp = Date.now();
  wrapper.inner.sessionManager.appendMessage({ role: "user", content: "hello", timestamp });
  wrapper.inner.sessionManager.appendMessage({
    role: "assistant", content: [{ type: "text", text: "hi" }],
    api: "anthropic-messages", provider: "acme", model: "primary",
    usage: { input: 0, output: 0 }, stopReason: "stop", timestamp,
  });
  await wrapper.inner.sessionManager.flush();
  await wrapper.shutdown();
  t.after(async () => { await getRpcSession(sessionId)?.shutdown(); });

  const headers = { host: "localhost", "content-type": "application/json" };
  const stream = await openEvents(new Request(`http://localhost/api/agent/${sessionId}/events?openingId=${randomUUID()}`, { headers }), { params: Promise.resolve({ id: sessionId }) });
  assert.equal(stream.status, 200);
  await stream.body.cancel();

  assert.deepEqual(skillNames(getRpcSession(sessionId).inner), ["frond-test-alpha"]);
});
