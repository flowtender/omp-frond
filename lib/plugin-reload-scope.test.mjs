// Pins what an open chat picks up after a plugin change: reload rediscovers skills, file slash commands and task agents, while extension modules and their tools stay as bound at session creation.
import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { AuthStorage, createAgentSession, SessionManager, Settings } from "@oh-my-pi/pi-coding-agent";
import { AgentSessionWrapper } from "./rpc-manager.ts";

const EXTENSION = `export default (pi) => {
  pi.registerTool({
    name: "late_tool",
    label: "late",
    description: "late",
    parameters: { type: "object", properties: {} },
    execute: async () => ({ content: [{ type: "text", text: "ok" }] }),
  });
};
`;

const hasLateTool = async (wrapper) => (await wrapper.send({ type: "get_tools" })).some((tool) => tool.name === "late_tool");
const hasCommand = async (wrapper, name) => (await wrapper.send({ type: "get_commands" })).commands.some((command) => command.name === name);
const taskDescription = async (wrapper) => (await wrapper.send({ type: "get_tools" })).find((tool) => tool.name === "task").description;

test("reload picks up a new skill, file slash command and task agent but not a new extension tool; a new chat gets the tool", async () => {
  const root = await mkdtemp(join(tmpdir(), "omp-frond-reload-scope-"));
  const cwd = join(root, "project");
  const agentDir = join(root, "agent");
  await mkdir(cwd, { recursive: true });
  await mkdir(agentDir, { recursive: true });
  const authStorage = await AuthStorage.create(":memory:");
  const wrappers = [];
  const open = async (name, additionalExtensionPaths = []) => {
    const { session } = await createAgentSession({
      cwd,
      agentDir,
      authStorage,
      settings: Settings.isolated({}),
      sessionManager: SessionManager.create(cwd, join(root, "sessions", name)),
      bindProcessState: false,
      noContextFiles: true,
      enableLsp: false,
      enableIrc: false,
      skipPythonPreflight: true,
      toolNames: ["read", "task"],
      additionalExtensionPaths,
    });
    const wrapper = new AgentSessionWrapper(session);
    wrappers.push(wrapper);
    return { session, wrapper };
  };
  try {
    const { session, wrapper } = await open("open-chat");
    assert.equal(session.skills.some((skill) => skill.name === "late-skill"), false);
    assert.equal(await hasCommand(wrapper, "late-command"), false);
    assert.doesNotMatch(await taskDescription(wrapper), /late-agent/);

    const skillDir = join(cwd, ".agents", "skills", "late-skill");
    await mkdir(skillDir, { recursive: true });
    await writeFile(join(skillDir, "SKILL.md"), "---\nname: late-skill\ndescription: added after the chat opened\n---\nbody\n");
    await mkdir(join(agentDir, "extensions"), { recursive: true });
    await writeFile(join(agentDir, "extensions", "late.ts"), EXTENSION);
    await mkdir(join(cwd, ".omp", "commands"), { recursive: true });
    await writeFile(join(cwd, ".omp", "commands", "late-command.md"), "---\ndescription: added after the chat opened\n---\nbody\n");
    await mkdir(join(cwd, ".omp", "agents"), { recursive: true });
    await writeFile(join(cwd, ".omp", "agents", "late-agent.md"), "---\nname: late-agent\ndescription: added after the chat opened\n---\nYou are late.\n");

    await wrapper.send({ type: "reload" });
    assert.equal(session.skills.some((skill) => skill.name === "late-skill"), true, "skills are rediscovered");
    assert.equal(await hasCommand(wrapper, "late-command"), true, "file slash commands are rediscovered");
    assert.match(await taskDescription(wrapper), /late-agent/, "task agents are rediscovered");
    assert.equal(await hasLateTool(wrapper), false, "extension tools stay as bound at creation");

    const { wrapper: fresh } = await open("new-chat", [join(agentDir, "extensions", "late.ts")]);
    assert.equal(await hasLateTool(fresh), true, "a new chat binds the extension tool");
  } finally {
    for (const wrapper of wrappers) await wrapper.shutdown();
    authStorage.close();
    await rm(root, { recursive: true, force: true });
  }
});
