import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { after } from "node:test";
import { createJiti } from "jiti";
import { refreshDirsFromEnv } from "@oh-my-pi/pi-utils";
import { parse as parseYaml } from "yaml";

const root = await mkdtemp(join(tmpdir(), "omp-frond-skill-sources-"));
const agentDir = join(root, "agent");
const project = join(root, "project");
const customDirectory = join(root, "custom-skills");
const previousAgentDir = process.env.PI_CODING_AGENT_DIR;
const previousOffline = process.env.PI_OFFLINE;
process.env.PI_CODING_AGENT_DIR = agentDir;
process.env.PI_OFFLINE = "1";
refreshDirsFromEnv();

async function skill(dir, name) {
  await mkdir(join(dir, name), { recursive: true });
  await writeFile(join(dir, name, "SKILL.md"), `---\nname: ${name}\ndescription: ${name} skill\n---\nbody\n`);
}
await skill(join(agentDir, "skills"), "user-omp-skill");
await skill(join(project, ".omp", "skills"), "project-omp-skill");
await skill(join(project, ".claude", "skills"), "project-claude-skill");
await skill(join(project, ".agents", "skills"), "project-agents-skill");
await skill(customDirectory, "custom-skill");

const jiti = createJiti(import.meta.url, { alias: { "@": process.cwd() }, interopDefault: true, moduleCache: false });
const { allowFileRoot } = await jiti.import("../../../lib/file-access.ts");
const { getProjectTrustStatus, setProjectTrustDecision } = await jiti.import("../../../lib/project-trust.ts");
const { DELETE, GET, PATCH } = await jiti.import("./route.ts");
const { GET: listSkills } = await jiti.import("../skills/route.ts");
allowFileRoot(project);
allowFileRoot(customDirectory);
const { projectRoot } = await getProjectTrustStatus(project, agentDir);
await setProjectTrustDecision(project, agentDir, projectRoot, "always-trust", randomUUID());

after(async () => {
  if (previousAgentDir === undefined) delete process.env.PI_CODING_AGENT_DIR;
  else process.env.PI_CODING_AGENT_DIR = previousAgentDir;
  if (previousOffline === undefined) delete process.env.PI_OFFLINE;
  else process.env.PI_OFFLINE = previousOffline;
  refreshDirsFromEnv();
  await rm(root, { recursive: true, force: true });
});

const headers = { "Content-Type": "application/json", host: "localhost" };
const projectQuery = `project=${encodeURIComponent(project)}`;
const patch = (body) => PATCH(new Request("http://localhost/api/settings", { method: "PATCH", headers, body: JSON.stringify(body) }));
const remove = (query) => DELETE(new Request(`http://localhost/api/settings?${query}`, { method: "DELETE", headers }));
const readConfig = async (path) => parseYaml(await readFile(path, "utf8")) ?? {};

async function editorFields(scope = "") {
  const response = await GET(new Request(`http://localhost/api/settings?editor=skills${scope}`, { headers }));
  assert.equal(response.status, 200);
  return new Map((await response.json()).fields.map((field) => [field.path, field]));
}

/** The skills a new chat in the project is offered: what `NewChatSkills` lists. */
async function newChatSkills() {
  const response = await listSkills(new Request(`http://localhost/api/skills?cwd=${encodeURIComponent(project)}`, { headers }));
  assert.equal(response.status, 200);
  return new Set((await response.json()).skills.map((entry) => entry.name));
}

test("the editor lists the ten skills.* settings with their defaults and what each layer sets", async () => {
  const fields = await editorFields();
  assert.deepEqual([...fields.keys()].sort(), [
    "skills.customDirectories",
    "skills.enableAgentsProject",
    "skills.enableAgentsUser",
    "skills.enableClaudeProject",
    "skills.enablePiProject",
    "skills.enablePiUser",
    "skills.enabled",
    "skills.ignoredSkills",
    "skills.includeSkills",
    "skills.manualSkills",
  ]);
  assert.deepEqual([fields.get("skills.enablePiUser").type, fields.get("skills.enablePiUser").value], ["boolean", true]);
  assert.deepEqual([fields.get("skills.ignoredSkills").type, fields.get("skills.ignoredSkills").value], ["list", []]);
  const projectFields = await editorFields(`&${projectQuery}`);
  assert.equal(projectFields.get("skills.enablePiUser").projectOverride, false);
  assert.equal((await GET(new Request("http://localhost/api/settings?editor=nothing", { headers }))).status, 400);
});

test("turning a source off in a project removes its skills from a new chat's list, and using global brings them back", async () => {
  const before = await newChatSkills();
  for (const name of ["user-omp-skill", "project-omp-skill", "project-claude-skill", "project-agents-skill"]) assert.ok(before.has(name), name);

  for (const [path, hidden] of [
    ["skills.enablePiProject", "project-omp-skill"],
    ["skills.enableClaudeProject", "project-claude-skill"],
    ["skills.enableAgentsProject", "project-agents-skill"],
  ]) {
    assert.equal((await patch({ path, value: false, project })).status, 200);
    const shown = await newChatSkills();
    assert.equal(shown.has(hidden), false, `${path} off hides ${hidden}`);
    assert.ok(shown.has("user-omp-skill"), `${path} off leaves the user skill`);
    assert.equal((await editorFields(`&${projectQuery}`)).get(path).projectOverride, true);
  }
  assert.equal((await readConfig(join(project, ".omp", "config.yml"))).skills.enablePiProject, false);
  assert.equal((await editorFields()).get("skills.enablePiProject").value, true, "the global value is untouched");

  const paths = ["skills.enablePiProject", "skills.enableClaudeProject", "skills.enableAgentsProject"];
  assert.equal((await remove(`${projectQuery}&${paths.map((path) => `path=${path}`).join("&")}`)).status, 200);
  assert.deepEqual(await newChatSkills(), before);
});

test("turning a source off globally removes its skills from a new chat's list, and a reset brings them back", async () => {
  assert.equal((await patch({ path: "skills.enablePiUser", value: false })).status, 200);
  assert.equal((await newChatSkills()).has("user-omp-skill"), false);
  assert.ok((await newChatSkills()).has("project-omp-skill"));
  assert.equal((await readConfig(join(agentDir, "config.yml"))).skills.enablePiUser, false);
  assert.deepEqual(await editorFields().then((fields) => [fields.get("skills.enablePiUser").value, fields.get("skills.enablePiUser").configured]), [false, true]);

  assert.equal((await remove("path=skills.enablePiUser")).status, 200);
  assert.ok((await newChatSkills()).has("user-omp-skill"));
  assert.equal((await editorFields()).get("skills.enablePiUser").configured, false);
});

test("the master switch, custom folders, and the ignore, allow and load-on-demand lists change what a new chat lists", async () => {
  assert.equal((await patch({ path: "skills.customDirectories", value: [customDirectory] })).status, 200);
  assert.ok((await newChatSkills()).has("custom-skill"));

  assert.equal((await patch({ path: "skills.ignoredSkills", value: ["custom-*", "project-agents-*"] })).status, 200);
  const ignored = await newChatSkills();
  assert.equal(ignored.has("custom-skill"), false);
  assert.equal(ignored.has("project-agents-skill"), false);
  assert.ok(ignored.has("project-omp-skill"));
  assert.equal((await remove("path=skills.ignoredSkills")).status, 200);

  assert.equal((await patch({ path: "skills.includeSkills", value: ["project-omp-skill"] })).status, 200);
  assert.deepEqual([...await newChatSkills()], ["project-omp-skill"]);
  assert.equal((await remove("path=skills.includeSkills")).status, 200);

  // A load-on-demand skill stays listed, but hidden from the model prompt.
  assert.equal((await patch({ path: "skills.manualSkills", value: ["user-omp-skill"] })).status, 200);
  const manual = await (await listSkills(new Request(`http://localhost/api/skills?cwd=${encodeURIComponent(project)}`, { headers }))).json();
  assert.ok(manual.skills.some((entry) => entry.name === "user-omp-skill"));
  assert.equal((await remove("path=skills.manualSkills")).status, 200);

  assert.equal((await patch({ path: "skills.enabled", value: false })).status, 200);
  assert.equal((await newChatSkills()).size, 0);
  assert.equal((await remove("path=skills.enabled&path=skills.customDirectories")).status, 200);
  assert.ok((await newChatSkills()).has("user-omp-skill"));
});

test("a value the SDK setting rejects is refused with its message and nothing is written", async () => {
  for (const scope of [{}, { project }]) {
    const refused = await patch({ path: "skills.enablePiUser", value: "no", ...scope });
    assert.equal(refused.status, 400);
    assert.match((await refused.json()).error, /boolean/i);
    const list = await patch({ path: "skills.ignoredSkills", value: [1], ...scope });
    assert.equal(list.status, 400);
  }
  assert.equal((await editorFields()).get("skills.enablePiUser").configured, false);
});
