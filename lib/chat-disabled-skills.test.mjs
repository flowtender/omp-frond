import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { Settings } from "@oh-my-pi/pi-coding-agent/config/settings";
import { lookup } from "@oh-my-pi/pi-coding-agent/config/registry";
import "@oh-my-pi/pi-coding-agent/config/all-settings";
import { SessionManager } from "@oh-my-pi/pi-coding-agent/session/session-manager";
import { createJiti } from "jiti";

const { appendChatDisabledSkills, applyChatDisabledSkills, parseChatDisabledSkillsInput, readChatDisabledSkills } =
  await createJiti(import.meta.url).import("./chat-disabled-skills.ts");

async function withProject(configYml, run) {
  const root = await mkdtemp(join(tmpdir(), "omp-frond-chat-disabled-skills-"));
  const cwd = join(root, "cwd");
  const agentDir = join(root, "agent");
  await mkdir(join(cwd, ".omp"), { recursive: true });
  await mkdir(agentDir);
  await writeFile(join(agentDir, "config.yml"), "disabledExtensions:\n  - extension-module:global\n  - skill:global-off\n");
  if (configYml) await writeFile(join(cwd, ".omp", "config.yml"), configYml);
  try {
    await run(await Settings.loadIsolated({ cwd, agentDir, inMemory: false }));
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

const disabled = (settings) => [...lookup("disabledExtensions").get(settings)];

test("a chat's skills are added to the inherited disabled list, which stays whole and unwritten", async () => {
  await withProject(undefined, async (settings) => {
    const chat = settings.overlay();
    applyChatDisabledSkills(chat, ["a", "b"]);

    assert.deepEqual(disabled(chat), ["extension-module:global", "skill:global-off", "skill:a", "skill:b"]);
    assert.deepEqual(disabled(settings), ["extension-module:global", "skill:global-off"]);
  });
});

test("a project's own list replaces the global one, and the chat adds to that list", async () => {
  await withProject("disabledExtensions:\n  - skill:project-off\n", async (settings) => {
    const chat = settings.overlay();
    applyChatDisabledSkills(chat, ["a"]);

    assert.deepEqual(disabled(chat), ["skill:project-off", "skill:a"]);
  });
});

test("a later selection replaces an earlier one, and an empty one restores the inherited list", async () => {
  await withProject(undefined, async (settings) => {
    const chat = settings.overlay();
    applyChatDisabledSkills(chat, ["a"]);
    applyChatDisabledSkills(chat, ["b"]);
    assert.deepEqual(disabled(chat), ["extension-module:global", "skill:global-off", "skill:b"]);

    applyChatDisabledSkills(chat, []);
    assert.deepEqual(disabled(chat), ["extension-module:global", "skill:global-off"]);
  });
});

test("the latest selection on a session's branch wins, and a malformed one is skipped", () => {
  const sessionManager = SessionManager.inMemory();
  assert.equal(readChatDisabledSkills(sessionManager.getBranch()), undefined);

  appendChatDisabledSkills(sessionManager, ["a"]);
  appendChatDisabledSkills(sessionManager, ["b", "c"]);
  sessionManager.appendCustomEntry("disabled-skills", { skills: [3] });
  assert.deepEqual(readChatDisabledSkills(sessionManager.getBranch()), ["b", "c"]);

  appendChatDisabledSkills(sessionManager, []);
  assert.deepEqual(readChatDisabledSkills(sessionManager.getBranch()), []);
});

test("the browser's list is validated and deduplicated", () => {
  assert.throws(() => parseChatDisabledSkillsInput("a"), { status: 400 });
  assert.throws(() => parseChatDisabledSkillsInput(["a", ""]), { status: 400 });
  assert.deepEqual(parseChatDisabledSkillsInput([" a ", "a", "b"]), ["a", "b"]);
});
