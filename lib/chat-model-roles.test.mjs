import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { Settings } from "@oh-my-pi/pi-coding-agent/config/settings";
import { lookup } from "@oh-my-pi/pi-coding-agent/config/registry";
import "@oh-my-pi/pi-coding-agent/config/all-settings";
import { SessionManager } from "@oh-my-pi/pi-coding-agent/session/session-manager";
import { createJiti } from "jiti";

const { appendChatModelRoles, applyChatModelRoles, overlayChatModelRoles, parseChatModelRolesInput, readChatModelRoles, resetChatModelRoles } =
  await createJiti(import.meta.url).import("./chat-model-roles.ts");

async function withSettings(run) {
  const root = await mkdtemp(join(tmpdir(), "omp-frond-chat-model-roles-"));
  const cwd = join(root, "cwd");
  const agentDir = join(root, "agent");
  await mkdir(cwd);
  await mkdir(agentDir);
  try {
    await run(await Settings.loadIsolated({ cwd, agentDir, inMemory: true }));
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

test("an overlay carries exactly the snapshot's roles, hides the rest, and leaves the global settings alone", async () => {
  await withSettings(async (settings) => {
    settings.setModelRole("default", "anthropic/claude-opus");
    settings.setModelRole("smol", "anthropic/claude-haiku");
    lookup("defaultThinkingLevel").set(settings, "low");

    const chat = overlayChatModelRoles(settings, {
      modelRoles: { default: "openai/gpt-5" },
      defaultThinkingLevel: "high",
    });

    assert.deepEqual({ ...chat.getModelRoles() }, { default: "openai/gpt-5" });
    assert.equal(lookup("defaultThinkingLevel").get(chat), "high");
    assert.deepEqual({ ...settings.getModelRoles() }, { default: "anthropic/claude-opus", smol: "anthropic/claude-haiku" });
    assert.equal(lookup("defaultThinkingLevel").get(settings), "low");
  });
});

test("a subagent's derived settings inherit the chat's roles", async () => {
  await withSettings(async (settings) => {
    settings.setModelRole("smol", "anthropic/claude-haiku");
    const chat = overlayChatModelRoles(settings, { modelRoles: { default: "openai/gpt-5", task: "openai/gpt-5-mini" } });

    const subagent = chat.overlay({}, { derived: true });

    assert.deepEqual({ ...subagent.getModelRoles() }, { default: "openai/gpt-5", task: "openai/gpt-5-mini" });
  });
});

test("a chat without a snapshot reads global roles live, and a later snapshot replaces an earlier one", async () => {
  await withSettings(async (settings) => {
    settings.setModelRole("default", "anthropic/claude-opus");
    lookup("defaultThinkingLevel").set(settings, "low");
    const chat = overlayChatModelRoles(settings);

    settings.setModelRole("smol", "anthropic/claude-haiku");
    assert.deepEqual({ ...chat.getModelRoles() }, { default: "anthropic/claude-opus", smol: "anthropic/claude-haiku" });

    applyChatModelRoles(chat, { modelRoles: { default: "openai/gpt-5" }, defaultThinkingLevel: "high" });
    applyChatModelRoles(chat, { modelRoles: { smol: "openai/gpt-5-mini" } });
    assert.deepEqual({ ...chat.getModelRoles() }, { smol: "openai/gpt-5-mini" });
    assert.equal(lookup("defaultThinkingLevel").get(chat), "low");

    resetChatModelRoles(chat);
    assert.deepEqual({ ...chat.getModelRoles() }, { default: "anthropic/claude-opus", smol: "anthropic/claude-haiku" });
  });
});

test("the latest snapshot on a session's branch wins, and a malformed one is skipped", () => {
  const sessionManager = SessionManager.inMemory();
  assert.equal(readChatModelRoles(sessionManager.getBranch()), undefined);

  appendChatModelRoles(sessionManager, { presetName: "work", modelRoles: { default: "anthropic/claude-opus" } });
  appendChatModelRoles(sessionManager, { presetName: "play", modelRoles: { default: "openai/gpt-5" }, defaultThinkingLevel: "high" });
  sessionManager.appendCustomEntry("model-roles", { modelRoles: { default: "" } });

  assert.deepEqual(readChatModelRoles(sessionManager.getBranch()), {
    presetName: "play",
    modelRoles: { default: "openai/gpt-5" },
    defaultThinkingLevel: "high",
  });
});

test("the browser's snapshot is validated like a preset", () => {
  assert.throws(() => parseChatModelRolesInput({ modelRoles: { default: 3 } }), { status: 400 });
  assert.throws(() => parseChatModelRolesInput({ modelRoles: {}, presetName: 4 }), { status: 400 });
  assert.deepEqual(parseChatModelRolesInput({ modelRoles: { default: " a/b " }, presetName: "work" }), {
    modelRoles: { default: "a/b" },
    presetName: "work",
  });
});
