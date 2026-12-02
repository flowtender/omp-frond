import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { after } from "node:test";
import { createJiti } from "jiti";
import { refreshDirsFromEnv } from "@oh-my-pi/pi-utils";
import { readFile as readSdkCachedFile } from "@oh-my-pi/pi-coding-agent/capability/fs";

const root = await mkdtemp(join(tmpdir(), "omp-frond-prompt-files-"));
const agentDir = join(root, "agent");
const cwd = join(root, "project");
await mkdir(agentDir, { recursive: true });
await mkdir(join(cwd, ".omp"), { recursive: true });
await writeFile(join(cwd, ".omp", "SYSTEM.md"), "project literal\n");
const previousAgentDir = process.env.PI_CODING_AGENT_DIR;
process.env.PI_CODING_AGENT_DIR = agentDir;
refreshDirsFromEnv();

const jiti = createJiti(import.meta.url, { alias: { "@": process.cwd() } });
const { allowFileRoot } = await jiti.import("../../../lib/file-access.ts");
const { GET, PUT } = await jiti.import("./route.ts");
allowFileRoot(cwd);

after(async () => {
  if (previousAgentDir === undefined) delete process.env.PI_CODING_AGENT_DIR;
  else process.env.PI_CODING_AGENT_DIR = previousAgentDir;
  refreshDirsFromEnv();
  await rm(root, { recursive: true, force: true });
});

const url = (params) => `http://localhost/api/prompt-files?${new URLSearchParams(params)}`;

test("a cwd inside an allowed root lists the blocks with the project file as winner", async () => {
  const response = await GET(new Request(url({ cwd })));
  assert.equal(response.status, 200);
  const { blocks } = await response.json();
  assert.deepEqual(blocks.map((block) => block.id), ["base", "append", "title"]);
  assert.equal(blocks[0].winnerPath, join(cwd, ".omp", "SYSTEM.md"));
});

test("a missing cwd is a 400 and a cwd outside every allowed root is a 403", async () => {
  assert.equal((await GET(new Request(url({})))).status, 400);
  assert.equal((await GET(new Request(url({ cwd: join(root, "elsewhere") })))).status, 403);
});

const work = join(root, "work");
await mkdir(work, { recursive: true });
allowFileRoot(work);

const put = (body) => PUT(new Request("http://localhost/api/prompt-files", { method: "PUT", body: JSON.stringify(body) }));
const sha256 = (text) => createHash("sha256").update(text).digest("hex");

async function project(name) {
  const dir = join(work, name);
  await mkdir(dir, { recursive: true });
  return dir;
}

test("a new file saves with baseHash null, creating its .omp directory, and the next save needs the returned hash", async () => {
  const dir = await project("create");
  const file = join(dir, ".omp", "APPEND_SYSTEM.md");
  const created = await put({ cwd: dir, path: file, content: "first", baseHash: null });
  assert.equal(created.status, 200);
  assert.deepEqual(await created.json(), { hash: sha256("first") });
  assert.equal(await readFile(file, "utf8"), "first");

  assert.equal((await put({ cwd: dir, path: file, content: "again", baseHash: null })).status, 409);
  assert.equal((await put({ cwd: dir, path: file, content: "second", baseHash: sha256("first") })).status, 200);
  assert.equal(await readFile(file, "utf8"), "second");
});

test("a stale baseHash answers 409 with the current content, and force overwrites it", async () => {
  const dir = await project("conflict");
  const file = join(dir, ".omp", "TITLE_SYSTEM.md");
  await mkdir(join(dir, ".omp"));
  await writeFile(file, "edited elsewhere");

  const stale = await put({ cwd: dir, path: file, content: "mine", baseHash: sha256("what I loaded") });
  assert.equal(stale.status, 409);
  assert.deepEqual(await stale.json(), { error: "The file changed since it was loaded", content: "edited elsewhere", hash: sha256("edited elsewhere") });
  assert.equal(await readFile(file, "utf8"), "edited elsewhere");

  const forced = await put({ cwd: dir, path: file, content: "mine", baseHash: sha256("what I loaded"), force: true });
  assert.equal(forced.status, 200);
  assert.equal(await readFile(file, "utf8"), "mine");
});

test("a save drops omp's cached copy so the next reader sees the new text", async () => {
  const dir = await project("cache");
  const file = join(dir, ".omp", "APPEND_SYSTEM.md");
  await mkdir(join(dir, ".omp"));
  await writeFile(file, "old");
  assert.equal(await readSdkCachedFile(file), "old");
  await put({ cwd: dir, path: file, content: "new", baseHash: sha256("old") });
  assert.equal(await readSdkCachedFile(file), "new");
});

test("an empty save is kept as an empty file that omp treats as absent, and a whitespace-only base prompt is saved as written", async () => {
  const dir = await project("empty");
  const system = join(dir, ".omp", "SYSTEM.md");
  assert.equal((await put({ cwd: dir, path: system, content: "", baseHash: null })).status, 200);
  assert.equal(await readFile(system, "utf8"), "");
  const [base] = (await (await GET(new Request(url({ cwd: dir })))).json()).blocks;
  assert.equal(base.candidates.find((candidate) => candidate.path === system).state, "open");

  assert.equal((await put({ cwd: dir, path: system, content: "  \n", baseHash: sha256("") })).status, 200);
  assert.equal(await readFile(system, "utf8"), "  \n");
});

test("the agent directory is writable although it lies outside the allowed roots", async () => {
  const dir = await project("user");
  const file = join(agentDir, "APPEND_SYSTEM.md");
  assert.equal((await put({ cwd: dir, path: file, content: "user", baseHash: null })).status, 200);
  assert.equal(await readFile(file, "utf8"), "user");
});

test("a typed .agents directory of an ancestor is writable for the base prompt only", async () => {
  const dir = await project("typed");
  const nested = join(dir, "packages", "app");
  await mkdir(nested, { recursive: true });
  const base = join(dir, ".agents", "SYSTEM.md");
  assert.equal((await put({ cwd: nested, path: base, content: "base", baseHash: null })).status, 200);
  const append = join(dir, ".agents", "APPEND_SYSTEM.md");
  assert.equal((await put({ cwd: nested, path: append, content: "append", baseHash: null })).status, 403);
  const ancestorOmp = join(dir, ".omp", "APPEND_SYSTEM.md");
  assert.equal((await put({ cwd: nested, path: ancestorOmp, content: "append", baseHash: null })).status, 403);
});

test("paths omp does not read or that leave the allowed roots are refused and write nothing", async () => {
  const dir = await project("refused");
  const outside = await mkdtemp(join(tmpdir(), "omp-frond-outside-"));
  const refused = [
    join(dir, ".omp", "notes.md"),
    join(dir, "SYSTEM.md"),
    join(dir, ".claude", "SYSTEM.md"),
    join(outside, ".omp", "SYSTEM.md"),
    `${dir}/.omp/../../refused-escape/.omp/SYSTEM.md`,
    "relative/.omp/SYSTEM.md",
  ];
  for (const path of refused) {
    assert.equal((await put({ cwd: dir, path, content: "x", baseHash: null })).status, 403, path);
  }
  assert.equal((await put({ cwd: join(root, "elsewhere"), path: join(dir, ".omp", "SYSTEM.md"), content: "x", baseHash: null })).status, 403);
  assert.equal(await readFile(join(outside, ".omp", "SYSTEM.md"), "utf8").catch(() => null), null);
  assert.equal(await readFile(join(dir, ".omp", "SYSTEM.md"), "utf8").catch(() => null), null);
  await rm(outside, { recursive: true, force: true });
});

test("a symlinked .omp directory or prompt file pointing outside the allowed roots is refused", async () => {
  const dir = await project("links");
  const outside = await mkdtemp(join(tmpdir(), "omp-frond-outside-"));
  await writeFile(join(outside, "target.md"), "precious");
  await symlink(outside, join(dir, ".omp"));
  assert.equal((await put({ cwd: dir, path: join(dir, ".omp", "SYSTEM.md"), content: "x", baseHash: null })).status, 403);
  await rm(join(dir, ".omp"));

  await mkdir(join(dir, ".omp"));
  await symlink(join(outside, "target.md"), join(dir, ".omp", "SYSTEM.md"));
  assert.equal((await put({ cwd: dir, path: join(dir, ".omp", "SYSTEM.md"), content: "x", baseHash: sha256("precious"), force: true })).status, 403);
  assert.equal(await readFile(join(outside, "target.md"), "utf8"), "precious");
  await rm(outside, { recursive: true, force: true });
});

test("a listing marks a project file that links outside the allowed roots as restricted and never returns its text", async () => {
  const dir = await project("restricted-read");
  const outside = await mkdtemp(join(tmpdir(), "omp-frond-outside-"));
  await writeFile(join(outside, "secret.md"), "secret marker");
  await mkdir(join(dir, ".omp"));
  await symlink(join(outside, "secret.md"), join(dir, ".omp", "SYSTEM.md"));
  const response = await GET(new Request(url({ cwd: dir })));
  const text = await response.text();
  assert.equal(response.status, 200);
  assert.equal(text.includes("secret marker"), false);
  const [base] = JSON.parse(text).blocks;
  const linked = base.candidates.find((candidate) => candidate.path === join(dir, ".omp", "SYSTEM.md"));
  assert.deepEqual([linked.exists, linked.restricted, linked.content, linked.hash], [true, true, "", null]);
  await rm(outside, { recursive: true, force: true });
});

test("saves that start from the same hash let one through and answer 409 to the rest", async () => {
  const dir = await project("race");
  const file = join(dir, ".omp", "APPEND_SYSTEM.md");
  await mkdir(join(dir, ".omp"));
  await writeFile(file, "base");
  const texts = ["a", "b", "c"];
  const answers = await Promise.all(texts.map((content) => put({ cwd: dir, path: file, content, baseHash: sha256("base") })));
  assert.deepEqual(answers.map((answer) => answer.status).sort(), [200, 409, 409]);
  assert.equal(await readFile(file, "utf8"), texts[answers.findIndex((answer) => answer.status === 200)]);
});

test("a template file saves in the templates directory, and a link out of that directory is refused", async () => {
  const dir = await project("templates");
  const promptsDir = join(agentDir, "prompts");
  await mkdir(promptsDir, { recursive: true });
  const file = join(promptsDir, "claude.md");
  assert.equal((await put({ cwd: dir, path: file, content: "template", baseHash: null })).status, 200);
  assert.equal(await readFile(file, "utf8"), "template");

  const outside = await mkdtemp(join(tmpdir(), "omp-frond-outside-"));
  await writeFile(join(outside, "target.md"), "precious");
  await symlink(join(outside, "target.md"), join(promptsDir, "linked.md"));
  assert.equal((await put({ cwd: dir, path: join(promptsDir, "linked.md"), content: "x", baseHash: sha256("precious"), force: true })).status, 403);
  assert.equal(await readFile(join(outside, "target.md"), "utf8"), "precious");
  await rm(outside, { recursive: true, force: true });
});

test("a body missing a field or carrying a wrongly typed one is a 400", async () => {
  const dir = await project("malformed");
  const file = join(dir, ".omp", "SYSTEM.md");
  assert.equal((await put({ cwd: dir, path: file, content: "x" })).status, 400);
  assert.equal((await put({ cwd: dir, path: file, content: 1, baseHash: null })).status, 400);
  assert.equal((await PUT(new Request("http://localhost/api/prompt-files", { method: "PUT", body: "not json" }))).status, 400);
});
