import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { createJiti } from "jiti";

const jiti = createJiti(import.meta.url);
const { resolveSessionSystemPrompts } = await jiti.import("./session-system-prompt.ts");
const { buildSystemPrompt } = await jiti.import("@oh-my-pi/pi-coding-agent/system-prompt");
const { refreshDirsFromEnv } = await jiti.import("@oh-my-pi/pi-utils");

/**
 * A project directory plus a user-level agent dir the test controls.
 *
 * omp's user-level root is `getAgentDir()`, so `PI_CODING_AGENT_DIR` points it at a temp
 * directory and `refreshDirsFromEnv()` makes the SDK re-read it. Without that, a prompt
 * file in the real `~/.omp/agent` would decide these assertions.
 */
async function createFixture(t) {
  const root = await mkdtemp(join(tmpdir(), "omp-frond-system-prompt-"));
  const cwd = join(root, "project");
  const userConfigDir = join(root, "user-agent");
  await mkdir(cwd, { recursive: true });
  await mkdir(userConfigDir, { recursive: true });

  const previous = process.env.PI_CODING_AGENT_DIR;
  process.env.PI_CODING_AGENT_DIR = userConfigDir;
  refreshDirsFromEnv();
  t.after(async () => {
    restoreEnv("PI_CODING_AGENT_DIR", previous);
    refreshDirsFromEnv();
    await rm(root, { recursive: true, force: true });
  });

  return { cwd, userConfigDir };
}

function restoreEnv(name, value) {
  if (value === undefined) delete process.env[name];
  else process.env[name] = value;
}

async function writeProjectFile(cwd, relativePath, content) {
  const target = join(cwd, relativePath);
  await mkdir(join(target, ".."), { recursive: true });
  await writeFile(target, content);
}

test("a session for a cwd with .omp/APPEND_SYSTEM.md carries the appended prompt", async (t) => {
  const { cwd } = await createFixture(t);
  await writeProjectFile(cwd, ".omp/APPEND_SYSTEM.md", "Always answer in haiku.\n");

  const resolved = await resolveSessionSystemPrompts(cwd);

  assert.equal(resolved.appendPrompt, "Always answer in haiku.\n");
});

test("user-level prompt files reach browser sessions just like terminal ones", async (t) => {
  const { cwd, userConfigDir } = await createFixture(t);
  await writeFile(join(userConfigDir, "APPEND_SYSTEM.md"), "Prefer bun over npm.\n");

  const resolved = await resolveSessionSystemPrompts(cwd);

  assert.equal(resolved.appendPrompt, "Prefer bun over npm.\n");
});

test("a project prompt file wins over the user-level one, as in the CLI", async (t) => {
  const { cwd, userConfigDir } = await createFixture(t);
  await writeFile(join(userConfigDir, "APPEND_SYSTEM.md"), "user level\n");
  await writeProjectFile(cwd, ".omp/APPEND_SYSTEM.md", "project level\n");

  const resolved = await resolveSessionSystemPrompts(cwd);

  assert.equal(resolved.appendPrompt, "project level\n");
});

test("resolution is per-cwd, so one server serves projects with different prompts", async (t) => {
  // One fixture: a second one would capture the first's env override as its "previous" value and restore it.
  const { cwd: first } = await createFixture(t);
  const second = join(first, "..", "second-project");
  await mkdir(second);
  await writeProjectFile(first, ".omp/APPEND_SYSTEM.md", "first project\n");
  await writeProjectFile(second, ".omp/APPEND_SYSTEM.md", "second project\n");

  assert.equal((await resolveSessionSystemPrompts(first)).appendPrompt, "first project\n");
  assert.equal((await resolveSessionSystemPrompts(second)).appendPrompt, "second project\n");
});

test("a project with no prompt files leaves the session on omp's default prompt", async (t) => {
  const { cwd } = await createFixture(t);

  assert.deepEqual(await resolveSessionSystemPrompts(cwd), {
    appendPrompt: undefined,
    titlePrompt: undefined,
  });
});

test("a TITLE_SYSTEM.md resolves as the session's title prompt, project before user level", async (t) => {
  const { cwd, userConfigDir } = await createFixture(t);
  await writeFile(join(userConfigDir, "TITLE_SYSTEM.md"), "user title prompt\n");
  assert.equal((await resolveSessionSystemPrompts(cwd)).titlePrompt, "user title prompt\n");

  await writeProjectFile(cwd, ".omp/TITLE_SYSTEM.md", "project title prompt\n");
  assert.equal((await resolveSessionSystemPrompts(cwd)).titlePrompt, "project title prompt\n");
});

test("an untrusted project's prompt files still load — they are data, not code", async (t) => {
  const { cwd } = await createFixture(t);
  // `.omp/extensions` is what makes a project require trust; a prompt file is
  // deliberately outside that gate (see docs/project-trust.md).
  await mkdir(join(cwd, ".omp", "extensions"), { recursive: true });
  await writeProjectFile(cwd, ".omp/APPEND_SYSTEM.md", "untrusted but loaded\n");

  const resolved = await resolveSessionSystemPrompts(cwd);

  assert.equal(resolved.appendPrompt, "untrusted but loaded\n");
});

test("the resolved append prompt is folded into the rendered system prompt", async (t) => {
  const { cwd } = await createFixture(t);
  await writeProjectFile(cwd, ".omp/APPEND_SYSTEM.md", "Ship notes go in CHANGELOG.md.\n");

  const resolved = await resolveSessionSystemPrompts(cwd);
  // What `createAgentSession` does with `appendSystemPrompt`, minus the session:
  // the prompt a session for this cwd ends up carrying.
  const { systemPrompt } = await buildSystemPrompt({
    cwd,
    resolvedAppendSystemPrompt: resolved.appendPrompt,
  });

  assert.ok(systemPrompt.join("\n").includes("Ship notes go in CHANGELOG.md."));
});

test("a project SYSTEM.md replaces the default prompt body", async (t) => {
  const { cwd } = await createFixture(t);
  await writeProjectFile(cwd, ".omp/SYSTEM.md", "You only write commit messages.\n");

  const { systemPrompt } = await buildSystemPrompt({ cwd });

  assert.ok(systemPrompt.join("\n").includes("You only write commit messages."));
});

test("a project SYSTEM_TEMPLATE.md reaches the rendered prompt", async (t) => {
  const { cwd } = await createFixture(t);
  await writeProjectFile(cwd, ".omp/SYSTEM_TEMPLATE.md", "Template body for {{ cwd }}.\n");

  const { systemPrompt } = await buildSystemPrompt({ cwd });

  assert.ok(systemPrompt.join("\n").includes(`Template body for ${cwd}.`));
});

test("a project template beats a user-level SYSTEM.md, as in the CLI", async (t) => {
  const { cwd, userConfigDir } = await createFixture(t);
  await writeFile(join(userConfigDir, "SYSTEM.md"), "user literal prompt\n");
  await writeProjectFile(cwd, ".omp/SYSTEM_TEMPLATE.md", "project template prompt\n");

  const { systemPrompt } = await buildSystemPrompt({ cwd });
  const rendered = systemPrompt.join("\n");

  assert.ok(rendered.includes("project template prompt"));
  assert.ok(!rendered.includes("user literal prompt"));
});

test("a SYSTEM.md in an ancestor project directory reaches the rendered prompt from a nested cwd", async (t) => {
  const { cwd } = await createFixture(t);
  const nested = join(cwd, "packages", "app");
  await mkdir(nested, { recursive: true });
  await writeProjectFile(cwd, ".omp/SYSTEM.md", "Repo-root prompt.\n");

  const { systemPrompt } = await buildSystemPrompt({ cwd: nested });

  assert.ok(systemPrompt.join("\n").includes("Repo-root prompt."));
});
