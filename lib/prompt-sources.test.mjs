import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test from "node:test";
import { createJiti } from "jiti";
import { refreshDirsFromEnv } from "@oh-my-pi/pi-utils";

const jiti = createJiti(import.meta.url, { alias: { "@": process.cwd() } });
const { readPromptBlocks, hashPromptContent } = await jiti.import("./prompt-sources.ts");
const { buildSystemPrompt } = await jiti.import("@oh-my-pi/pi-coding-agent/system-prompt");

/** A project, a user agent dir and a home directory the test controls, so nothing real is discovered. */
async function createFixture(t) {
  const root = await mkdtemp(join(tmpdir(), "omp-frond-prompt-sources-"));
  const cwd = join(root, "project");
  const userDir = join(root, "home", ".omp", "agent");
  await mkdir(cwd, { recursive: true });
  await mkdir(userDir, { recursive: true });
  const previous = { agent: process.env.PI_CODING_AGENT_DIR, home: process.env.HOME };
  process.env.PI_CODING_AGENT_DIR = userDir;
  process.env.HOME = join(root, "home");
  refreshDirsFromEnv();
  t.after(async () => {
    for (const [name, value] of [["PI_CODING_AGENT_DIR", previous.agent], ["HOME", previous.home]]) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
    refreshDirsFromEnv();
    await rm(root, { recursive: true, force: true });
  });
  return { root, cwd, userDir };
}

async function put(file, content) {
  await mkdir(dirname(file), { recursive: true });
  await writeFile(file, content);
}

async function block(cwd, id) {
  return (await readPromptBlocks(cwd, new Set([tmpdir()]))).find((candidate) => candidate.id === id);
}

/** `state` of the candidate at `file`. */
function stateOf(view, file) {
  const found = view.candidates.find((candidate) => candidate.path === file);
  assert.ok(found, `${file} is not listed`);
  return found.state;
}

test("with no prompt files every omp candidate is open and nothing wins", async (t) => {
  const { cwd, userDir } = await createFixture(t);
  const view = await block(cwd, "base");
  assert.equal(view.winnerPath, null);
  assert.deepEqual(
    view.candidates.map((candidate) => [candidate.path, candidate.state, candidate.exists, candidate.hash]),
    [
      [join(cwd, ".omp", "SYSTEM.md"), "open", false, null],
      [join(cwd, ".omp", "SYSTEM_TEMPLATE.md"), "open", false, null],
      [join(userDir, "SYSTEM.md"), "open", false, null],
      [join(userDir, "SYSTEM_TEMPLATE.md"), "open", false, null],
    ],
  );
});

test("provenance keeps the source of the built prompt until omp rebuilds it, then follows the files saved since", async (t) => {
  const { cwd } = await createFixture(t);
  const { PromptBaseTracker, readPromptProvenance } = await jiti.import("./prompt-provenance.ts");
  const { invalidatePromptFileCache } = await jiti.import("./prompt-sources.ts");
  const { Settings } = await jiti.import("@oh-my-pi/pi-coding-agent/config/settings");
  const session = { settings: Settings.isolated({}), model: undefined, systemPromptSources: { sources: [] }, agent: { state: { systemPrompt: ["built"] } } };
  const tracker = new PromptBaseTracker(session, () => cwd);
  await tracker.capture();

  // A save after the build is declined: the chat still carries the bundled prompt.
  const file = join(cwd, ".omp", "SYSTEM.md");
  await put(file, "project literal\n");
  invalidatePromptFileCache(cwd);
  const built = { sources: [
    { kind: "instruction-files", label: "AGENTS.md", path: join(cwd, "AGENTS.md"), block: 0, start: 0, end: 5 },
    { kind: "skills", label: "review", block: 0, start: 6, end: 9 },
  ] };
  assert.deepEqual(await readPromptProvenance(tracker, built), {
    base: { kind: "bundled" },
    sources: [
      { kind: "instruction-files", label: "AGENTS.md", path: join(cwd, "AGENTS.md") },
      { kind: "skills", label: "review" },
    ],
  });

  // omp rebuilt the prompt, so it read the saved file.
  session.systemPromptSources = { sources: [] };
  session.agent.state.systemPrompt = ["rebuilt"];
  assert.deepEqual(await tracker.current(), { kind: "file", path: file, template: false });
});

test("the base source names the model template omp selected, or the bundled prompt with why it dropped one", async (t) => {
  const { cwd, root } = await createFixture(t);
  const { resolvePromptBase } = await jiti.import("./prompt-provenance.ts");
  const { invalidatePromptFileCache } = await jiti.import("./prompt-sources.ts");
  const { Settings } = await jiti.import("@oh-my-pi/pi-coding-agent/config/settings");
  const template = join(root, "claude.md");
  const session = {
    settings: Settings.isolated({ systemPromptTemplates: { claude: template } }),
    model: { provider: "anthropic", id: "claude-sonnet-4-5" },
  };
  assert.deepEqual(await resolvePromptBase(cwd, session), { kind: "bundled", fallback: { path: template, reason: "missing" } });
  await put(template, " \n");
  assert.deepEqual(await resolvePromptBase(cwd, session), { kind: "bundled", fallback: { path: template, reason: "empty" } });
  await put(template, "{% if cwd %}never closed\n");
  assert.deepEqual(await resolvePromptBase(cwd, session), { kind: "bundled", fallback: { path: template, reason: "invalid" } });
  await put(template, "model template marker\n");
  assert.deepEqual(await resolvePromptBase(cwd, session), { kind: "model-template", path: template, pattern: "claude" });
  assert.deepEqual(await resolvePromptBase(cwd, { ...session, model: { provider: "openai", id: "gpt-5" } }), { kind: "bundled" });

  // A project template that fails to render makes omp use its bundled prompt, not the model template.
  await put(join(cwd, ".omp", "SYSTEM_TEMPLATE.md"), "{% if cwd %}never closed\n");
  invalidatePromptFileCache(cwd);
  assert.deepEqual(await resolvePromptBase(cwd, session), { kind: "bundled", fallback: { path: join(cwd, ".omp", "SYSTEM_TEMPLATE.md"), reason: "invalid" } });
});

test("a project SYSTEM.md wins and every lower candidate is superseded, existing or not", async (t) => {
  const { cwd, userDir } = await createFixture(t);
  await put(join(cwd, ".omp", "SYSTEM.md"), "project literal\n");
  await put(join(userDir, "SYSTEM.md"), "user literal\n");
  const view = await block(cwd, "base");
  assert.equal(view.winnerPath, join(cwd, ".omp", "SYSTEM.md"));
  assert.equal(stateOf(view, join(cwd, ".omp", "SYSTEM.md")), "winner");
  assert.equal(stateOf(view, join(cwd, ".omp", "SYSTEM_TEMPLATE.md")), "superseded");
  assert.equal(stateOf(view, join(userDir, "SYSTEM.md")), "superseded");
  assert.equal(stateOf(view, join(userDir, "SYSTEM_TEMPLATE.md")), "superseded");
});

test("a project template beats a user SYSTEM.md, so the project literal slot stays open", async (t) => {
  const { cwd, userDir } = await createFixture(t);
  await put(join(cwd, ".omp", "SYSTEM_TEMPLATE.md"), "template {{ cwd }}\n");
  await put(join(userDir, "SYSTEM.md"), "user literal\n");
  const view = await block(cwd, "base");
  assert.equal(stateOf(view, join(cwd, ".omp", "SYSTEM.md")), "open");
  assert.equal(stateOf(view, join(cwd, ".omp", "SYSTEM_TEMPLATE.md")), "winner");
  assert.equal(stateOf(view, join(userDir, "SYSTEM.md")), "superseded");
});

test("an empty project SYSTEM.md is skipped by omp and stays open under the user file that wins", async (t) => {
  const { cwd, userDir } = await createFixture(t);
  await put(join(cwd, ".omp", "SYSTEM.md"), "");
  await put(join(userDir, "SYSTEM.md"), "user literal\n");
  const view = await block(cwd, "base");
  const empty = view.candidates.find((candidate) => candidate.path === join(cwd, ".omp", "SYSTEM.md"));
  assert.deepEqual([empty.state, empty.exists, empty.hash], ["open", true, hashPromptContent("")]);
  assert.equal(view.winnerPath, join(userDir, "SYSTEM.md"));
});

test("a whitespace-only SYSTEM.md wins, because omp then sends a blank prompt", async (t) => {
  const { cwd, userDir } = await createFixture(t);
  await put(join(cwd, ".omp", "SYSTEM.md"), "  \n");
  await put(join(userDir, "SYSTEM.md"), "user literal\n");
  assert.equal((await block(cwd, "base")).winnerPath, join(cwd, ".omp", "SYSTEM.md"));
});

test("a whitespace-only template is skipped and the user literal wins", async (t) => {
  const { cwd, userDir } = await createFixture(t);
  await put(join(cwd, ".omp", "SYSTEM_TEMPLATE.md"), " \n");
  await put(join(userDir, "SYSTEM.md"), "user literal\n");
  const view = await block(cwd, "base");
  assert.equal(view.winnerPath, join(userDir, "SYSTEM.md"));
  assert.equal(stateOf(view, join(cwd, ".omp", "SYSTEM_TEMPLATE.md")), "open");
});

test("the winner is the file that actually reaches the rendered prompt", async (t) => {
  const { cwd, userDir } = await createFixture(t);
  await put(join(cwd, ".omp", "SYSTEM_TEMPLATE.md"), "project template marker\n");
  await put(join(userDir, "SYSTEM.md"), "user literal marker\n");
  const view = await block(cwd, "base");
  const { systemPrompt } = await buildSystemPrompt({ cwd, toolNames: [] });
  assert.equal(view.winnerPath, join(cwd, ".omp", "SYSTEM_TEMPLATE.md"));
  assert.match(systemPrompt.join("\n"), /project template marker/);
});

test("invalidatePromptFileCache lets a session started after an outside edit read the new text", async (t) => {
  const { cwd } = await createFixture(t);
  const { invalidatePromptFileCache } = await jiti.import("./prompt-sources.ts");
  const file = join(cwd, ".omp", "SYSTEM.md");
  await put(file, "first marker\n");
  await block(cwd, "base");
  assert.match((await buildSystemPrompt({ cwd, toolNames: [] })).systemPrompt.join("\n"), /first marker/);
  await put(file, "second marker\n");
  assert.match((await buildSystemPrompt({ cwd, toolNames: [] })).systemPrompt.join("\n"), /first marker/);
  await invalidatePromptFileCache(cwd);
  assert.match((await buildSystemPrompt({ cwd, toolNames: [] })).systemPrompt.join("\n"), /second marker/);
});

test("the project directory is the nearest ancestor .omp, as omp reads it", async (t) => {
  const { root, userDir } = await createFixture(t);
  const cwd = join(root, "project", "packages", "app");
  await mkdir(cwd, { recursive: true });
  const ancestorFile = join(root, "project", ".omp", "SYSTEM.md");
  await put(ancestorFile, "ancestor literal\n");
  const view = await block(cwd, "base");
  assert.equal(view.winnerPath, ancestorFile);
  assert.deepEqual(view.candidates.map((candidate) => candidate.path).slice(0, 2), [ancestorFile, join(root, "project", ".omp", "SYSTEM_TEMPLATE.md")]);
  assert.equal(stateOf(view, join(userDir, "SYSTEM.md")), "superseded");
});

test("an existing .agents/SYSTEM.md is listed below the omp file of the same level and kind", async (t) => {
  const { cwd } = await createFixture(t);
  const agentsFile = join(cwd, ".agents", "SYSTEM.md");
  await put(agentsFile, "agents literal\n");
  let view = await block(cwd, "base");
  const listed = view.candidates.find((candidate) => candidate.path === agentsFile);
  assert.equal(listed.providerId, "agents");
  assert.equal(view.winnerPath, agentsFile);
  assert.equal(stateOf(view, join(cwd, ".omp", "SYSTEM.md")), "open");

  await put(join(cwd, ".omp", "SYSTEM.md"), "omp literal\n");
  view = await block(cwd, "base");
  assert.equal(view.winnerPath, join(cwd, ".omp", "SYSTEM.md"));
  assert.equal(stateOf(view, agentsFile), "superseded");
});

test("an edit made outside omp-frond shows up on the next read", async (t) => {
  const { cwd } = await createFixture(t);
  const file = join(cwd, ".omp", "SYSTEM.md");
  await put(file, "first\n");
  assert.equal((await block(cwd, "base")).candidates[0].content, "first\n");
  await put(file, "second\n");
  assert.equal((await block(cwd, "base")).candidates[0].content, "second\n");
});

test("append and title use the project file over the user file, and an empty project file still wins", async (t) => {
  const { cwd, userDir } = await createFixture(t);
  await put(join(cwd, ".omp", "APPEND_SYSTEM.md"), "");
  await put(join(userDir, "APPEND_SYSTEM.md"), "user append\n");
  await put(join(userDir, "TITLE_SYSTEM.md"), "user title\n");
  const append = await block(cwd, "append");
  assert.equal(append.winnerPath, join(cwd, ".omp", "APPEND_SYSTEM.md"));
  assert.equal(stateOf(append, join(userDir, "APPEND_SYSTEM.md")), "superseded");
  const title = await block(cwd, "title");
  assert.equal(title.winnerPath, join(userDir, "TITLE_SYSTEM.md"));
  assert.equal(stateOf(title, join(cwd, ".omp", "TITLE_SYSTEM.md")), "open");
});

test("scopes list the cwd, nearest, repository and user directories once each", async (t) => {
  const { root, userDir } = await createFixture(t);
  const repo = join(root, "project");
  const cwd = join(repo, "packages", "app");
  await mkdir(join(repo, ".git"), { recursive: true });
  await mkdir(cwd, { recursive: true });
  await put(join(repo, "packages", ".omp", "rules", "x.md"), "x");
  const base = await block(cwd, "base");
  assert.deepEqual(
    base.scopes.map((scope) => [scope.id, scope.dir, scope.level]),
    [
      ["cwd", join(cwd, ".omp"), "project"],
      ["nearest", join(repo, "packages", ".omp"), "project"],
      ["repo", join(repo, ".omp"), "project"],
      ["user", userDir, "user"],
    ],
  );
  const append = await block(cwd, "append");
  assert.deepEqual(append.scopes.map((scope) => scope.id), ["cwd", "user"]);
});

test("a project candidate that links outside the allowed roots is listed as restricted and its text is never read", async (t) => {
  const { root, cwd, userDir } = await createFixture(t);
  const secret = join(root, "outside", "secret.md");
  await put(secret, "secret marker\n");
  await put(join(root, "outside", "linked-dir", "APPEND_SYSTEM.md"), "secret append\n");
  await mkdir(join(cwd, ".omp"), { recursive: true });
  await symlink(secret, join(cwd, ".omp", "SYSTEM.md"));
  await put(join(userDir, "SYSTEM_TEMPLATE.md"), "user template\n");
  const systemFile = join(cwd, ".omp", "SYSTEM.md");

  const inside = new Set([cwd]);
  const [base] = await readPromptBlocks(cwd, inside);
  const linked = base.candidates.find((candidate) => candidate.path === systemFile);
  assert.deepEqual([linked.exists, linked.restricted, linked.content, linked.hash], [true, true, "", null]);
  assert.equal(JSON.stringify(base).includes("secret marker"), false);
  // The agent directory is the user's own config and needs no root.
  assert.equal(base.candidates.find((candidate) => candidate.path === join(userDir, "SYSTEM_TEMPLATE.md")).content, "user template\n");

  const [reachable] = await readPromptBlocks(cwd, new Set([root]));
  const readable = reachable.candidates.find((candidate) => candidate.path === systemFile);
  assert.deepEqual([readable.restricted, readable.content], [undefined, "secret marker\n"]);

  await rm(join(cwd, ".omp"), { recursive: true });
  await symlink(join(root, "outside", "linked-dir"), join(cwd, ".omp"));
  const [, append] = await readPromptBlocks(cwd, inside);
  const linkedAppend = append.candidates.find((candidate) => candidate.path === join(cwd, ".omp", "APPEND_SYSTEM.md"));
  assert.deepEqual([linkedAppend.restricted, linkedAppend.content], [true, ""]);
});

test("invalidatePromptFileCache shows a .agents/SYSTEM.md created after omp cached that no file was there", async (t) => {
  const { cwd } = await createFixture(t);
  const { invalidatePromptFileCache } = await jiti.import("./prompt-sources.ts");
  assert.doesNotMatch((await buildSystemPrompt({ cwd, toolNames: [] })).systemPrompt.join("\n"), /agents marker/);
  await put(join(cwd, ".agents", "SYSTEM.md"), "agents marker\n");
  assert.doesNotMatch((await buildSystemPrompt({ cwd, toolNames: [] })).systemPrompt.join("\n"), /agents marker/);
  invalidatePromptFileCache(cwd);
  assert.match((await buildSystemPrompt({ cwd, toolNames: [] })).systemPrompt.join("\n"), /agents marker/);
});
