import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import test, { after } from "node:test";
import { createJiti } from "jiti";
import { refreshDirsFromEnv } from "@oh-my-pi/pi-utils";

const root = await mkdtemp(join(tmpdir(), "omp-frond-prompt-templates-"));
const agentDir = join(root, "agent");
const cwd = join(root, "project");
await mkdir(agentDir, { recursive: true });
await mkdir(cwd, { recursive: true });
const previousAgentDir = process.env.PI_CODING_AGENT_DIR;
const previousOffline = process.env.PI_OFFLINE;
process.env.PI_CODING_AGENT_DIR = agentDir;
process.env.PI_OFFLINE = "1";
refreshDirsFromEnv();

const jiti = createJiti(import.meta.url, { alias: { "@": process.cwd() } });
const { allowFileRoot } = await jiti.import("../../../../lib/file-access.ts");
const files = await jiti.import("../route.ts");
const templates = await jiti.import("./route.ts");
allowFileRoot(cwd);

after(async () => {
  if (previousAgentDir === undefined) delete process.env.PI_CODING_AGENT_DIR;
  else process.env.PI_CODING_AGENT_DIR = previousAgentDir;
  if (previousOffline === undefined) delete process.env.PI_OFFLINE;
  else process.env.PI_OFFLINE = previousOffline;
  refreshDirsFromEnv();
  await rm(root, { recursive: true, force: true });
});

const promptsDir = join(agentDir, "prompts");
const send = (handler, method, body) =>
  handler(new Request("http://localhost/api/prompt-files/templates", { method, body: JSON.stringify(body) }));
const add = (pattern, fileName) => send(templates.POST, "POST", { pattern, fileName });
const remove = (pattern) => send(templates.DELETE, "DELETE", { pattern });
const save = (body) => files.PUT(new Request("http://localhost/api/prompt-files", { method: "PUT", body: JSON.stringify({ cwd, ...body }) }));
const list = async () => (await (await files.GET(new Request(`http://localhost/api/prompt-files?${new URLSearchParams({ cwd })}`))).json()).templates;

test("an added pattern maps to a file in the templates directory and shows as missing until it is saved", async () => {
  const response = await add("claude-sonnet", "claude-sonnet.md");
  assert.equal(response.status, 200);
  const view = await list();
  assert.equal(view.dir, promptsDir);
  assert.deepEqual(view.entries.map(({ pattern, path, editable, exists, hash }) => ({ pattern, path, editable, exists, hash })), [
    { pattern: "claude-sonnet", path: join(promptsDir, "claude-sonnet.md"), editable: true, exists: false, hash: null },
  ]);
  assert.match(await readFile(join(agentDir, "config.yml"), "utf8"), /claude-sonnet:.*claude-sonnet\.md/);
});

test("saving the entry's file creates the templates directory and the next save needs the returned hash", async () => {
  const path = join(promptsDir, "claude-sonnet.md");
  const first = await save({ path, content: "template one", baseHash: null });
  assert.equal(first.status, 200);
  const { hash } = await first.json();
  assert.equal(await readFile(path, "utf8"), "template one");
  assert.equal((await save({ path, content: "template two", baseHash: null })).status, 409);
  assert.equal((await save({ path, content: "template two", baseHash: hash })).status, 200);
  const [entry] = (await list()).entries;
  assert.equal(entry.content, "template two");
  assert.equal(entry.exists, true);
});

test("a case-only duplicate pattern, a blank pattern and an unsafe file name are refused and change nothing", async () => {
  assert.equal((await add("CLAUDE-Sonnet", "other.md")).status, 400);
  assert.equal((await add("   ", "blank.md")).status, 400);
  for (const fileName of ["../escape.md", "nested/file.md", "..\\escape.md", ".hidden.md", "notes.txt", ".md", ""]) {
    assert.equal((await add("gpt", fileName)).status, 400, fileName);
  }
  assert.deepEqual((await list()).entries.map((entry) => entry.pattern), ["claude-sonnet"]);
});

test("only .md files directly in the templates directory can be saved as templates", async () => {
  const refused = [
    join(promptsDir, ".hidden.md"),
    join(promptsDir, "notes.txt"),
    join(promptsDir, "nested", "deep.md"),
    join(agentDir, "stray.md"),
    `${promptsDir}/../escape.md`,
  ];
  for (const path of refused) {
    assert.equal((await save({ path, content: "x", baseHash: null })).status, 403, path);
  }
  assert.equal(await readFile(join(agentDir, "stray.md"), "utf8").catch(() => null), null);
});

test("a hand-written entry outside the templates directory is listed read-only with its file read from disk, `~/` expanded", async () => {
  const { getOmpRuntime } = await jiti.import("../../../../lib/omp-runtime.ts");
  const { setSetting } = await jiti.import("../../../../lib/omp-settings.ts");
  const outside = join(root, "elsewhere.md");
  await writeFile(outside, "outside template");
  const { settings } = await getOmpRuntime();
  setSetting(settings, "systemPromptTemplates", { claude: join(promptsDir, "claude-sonnet.md"), gpt: outside, "~home": "~/omp-frond-missing-template.md" });
  const byPattern = Object.fromEntries((await list()).entries.map((entry) => [entry.pattern, entry]));
  assert.equal(byPattern.claude.editable, true);
  assert.deepEqual([byPattern.gpt.editable, byPattern.gpt.content], [false, "outside template"]);
  assert.equal(byPattern["~home"].path, join(homedir(), "omp-frond-missing-template.md"));
  assert.equal(byPattern["~home"].exists, false);
  setSetting(settings, "systemPromptTemplates", { "claude-sonnet": join(promptsDir, "claude-sonnet.md") });
});

test("removing an entry drops it from config.yml and keeps its file", async () => {
  assert.equal((await remove("claude-sonnet")).status, 200);
  assert.equal((await remove("claude-sonnet")).status, 400);
  assert.equal((await list()).entries.some((entry) => entry.pattern === "claude-sonnet"), false);
  assert.equal(await readFile(join(promptsDir, "claude-sonnet.md"), "utf8"), "template two");
  assert.doesNotMatch(await readFile(join(agentDir, "config.yml"), "utf8"), /systemPromptTemplates/);
});

test("a body missing a field is a 400", async () => {
  assert.equal((await send(templates.POST, "POST", { pattern: "x" })).status, 400);
  assert.equal((await send(templates.DELETE, "DELETE", {})).status, 400);
});
