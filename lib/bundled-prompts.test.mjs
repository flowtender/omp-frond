import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { createJiti } from "jiti";
import { refreshDirsFromEnv } from "@oh-my-pi/pi-utils";

const jiti = createJiti(import.meta.url, { alias: { "@": process.cwd() } });
const { readBundledPrompts } = await jiti.import("./bundled-prompts.ts");
const { buildSystemPrompt } = await jiti.import("@oh-my-pi/pi-coding-agent/system-prompt");

test("the bundled base prompt is the template omp renders when no file overrides it, so a copy of it reproduces omp's prompt", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "omp-frond-bundled-prompts-"));
  const userDir = join(root, "agent");
  const cwd = join(root, "project");
  await mkdir(userDir, { recursive: true });
  await mkdir(cwd, { recursive: true });
  const previous = process.env.PI_CODING_AGENT_DIR;
  process.env.PI_CODING_AGENT_DIR = userDir;
  refreshDirsFromEnv();
  t.after(async () => {
    if (previous === undefined) delete process.env.PI_CODING_AGENT_DIR;
    else process.env.PI_CODING_AGENT_DIR = previous;
    refreshDirsFromEnv();
    await rm(root, { recursive: true, force: true });
  });

  const { base } = await readBundledPrompts();
  assert.ok(base);
  const options = { cwd, contextFiles: [], skills: [], rules: [], toolNames: ["read", "edit"] };
  const bundled = await buildSystemPrompt(options);
  const copied = await buildSystemPrompt({ ...options, systemPromptTemplate: base });
  assert.deepEqual(copied.systemPrompt, bundled.systemPrompt);
});

test("the bundled title prompt is the one omp names sessions with", async () => {
  const { title } = await readBundledPrompts();
  assert.match(title ?? "", /<title>/);
});
