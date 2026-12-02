import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { createJiti } from "jiti";
import { refreshDirsFromEnv } from "@oh-my-pi/pi-utils";

const jiti = createJiti(import.meta.url, { alias: { "@": process.cwd() } });
const { renderPromptPreview } = await jiti.import("./prompt-preview.ts");

async function createCwd(t) {
  const root = await mkdtemp(join(tmpdir(), "omp-frond-prompt-preview-"));
  const previous = process.env.PI_CODING_AGENT_DIR;
  process.env.PI_CODING_AGENT_DIR = join(root, "agent");
  refreshDirsFromEnv();
  await mkdir(join(root, "agent"), { recursive: true });
  const cwd = join(root, "project");
  await mkdir(cwd, { recursive: true });
  t.after(async () => {
    if (previous === undefined) delete process.env.PI_CODING_AGENT_DIR;
    else process.env.PI_CODING_AGENT_DIR = previous;
    refreshDirsFromEnv();
    await rm(root, { recursive: true, force: true });
  });
  return cwd;
}

const TEMPLATE = "cwd={{ cwd }} model={{ model }} tools:{% for tool in tools %} {{ tool }}{% endfor %}";

test("without a chat a template renders with omp's default tools and no model", async (t) => {
  const cwd = await createCwd(t);
  const result = await renderPromptPreview({ cwd, kind: "template", draft: TEMPLATE });
  assert.equal(result.ok, true);
  assert.equal(result.basis, "generic");
  assert.equal(result.blocks[0], `cwd=${cwd} model= tools: read bash edit write`);
});

test("with a chat the template sees that chat's active tools and model", async (t) => {
  const cwd = await createCwd(t);
  const tool = (name) => ({ name, label: name, description: `${name} tool`, parameters: { type: "object", properties: {} }, execute: async () => ({ content: [] }) });
  const session = {
    model: { provider: "anthropic", id: "claude-x" },
    getActiveToolNames: () => ["read", "grep"],
    getToolByName: tool,
    promptSkills: [],
  };
  const result = await renderPromptPreview({ cwd, kind: "template", draft: TEMPLATE, session });
  assert.equal(result.ok, true);
  assert.equal(result.basis, "chat");
  assert.equal(result.blocks[0], `cwd=${cwd} model=anthropic/claude-x tools: read grep`);
});

test("a literal draft renders through omp's custom-prompt wrapper, not as a template", async (t) => {
  const cwd = await createCwd(t);
  const result = await renderPromptPreview({ cwd, kind: "text", draft: "literal {{ cwd }} stays" });
  assert.equal(result.ok, true);
  assert.match(result.blocks[0], /literal \{\{ cwd \}\} stays/);
});

test("a syntax error comes back with its line and column instead of throwing", async (t) => {
  const cwd = await createCwd(t);
  const result = await renderPromptPreview({ cwd, kind: "template", draft: "ok\n{% if x %}unclosed" });
  assert.equal(result.ok, false);
  assert.equal(typeof result.line, "number");
  assert.match(result.error, /\S/);
});

test("an empty template is an error, not the bundled prompt", async (t) => {
  const cwd = await createCwd(t);
  const result = await renderPromptPreview({ cwd, kind: "template", draft: "  \n" });
  assert.equal(result.ok, false);
  assert.match(result.error, /must not be empty/);
});

test("the wrapper's preview_system_prompt reads the chat's tools and refuses a bad kind", async (t) => {
  const cwd = await createCwd(t);
  const { AgentSessionWrapper } = await jiti.import("./rpc-manager.ts");
  const tool = (name) => ({ name, label: name, description: name, parameters: { type: "object", properties: {} }, execute: async () => ({ content: [] }) });
  const inner = {
    sessionId: "preview",
    isStreaming: false,
    isCompacting: false,
    isBashRunning: false,
    agent: { state: {} },
    sessionManager: { getCwd: () => cwd },
    model: { provider: "anthropic", id: "claude-x" },
    getActiveToolNames: () => ["grep"],
    getToolByName: tool,
    promptSkills: [],
    queuedMessageCount: 0,
    getQueuedMessages: () => ({ steering: [], followUp: [] }),
    abort: async () => {},
    abortBash: () => {},
    dispose: async () => {},
  };
  const wrapper = new AgentSessionWrapper(inner, {});
  const result = await wrapper.send({ type: "preview_system_prompt", kind: "template", draft: TEMPLATE });
  assert.equal(result.blocks[0], `cwd=${cwd} model=anthropic/claude-x tools: grep`);
  await assert.rejects(wrapper.send({ type: "preview_system_prompt", kind: "other", draft: "x" }), /kind must be/);
});
