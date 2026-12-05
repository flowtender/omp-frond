import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { after } from "node:test";
import { createJiti } from "jiti";
import { refreshDirsFromEnv } from "@oh-my-pi/pi-utils";
import { parse as parseYaml } from "yaml";

const root = await mkdtemp(join(tmpdir(), "omp-frond-settings-structured-"));
const agentDir = join(root, "agent");
const previousAgentDir = process.env.PI_CODING_AGENT_DIR;
const previousOffline = process.env.PI_OFFLINE;
process.env.PI_CODING_AGENT_DIR = agentDir;
process.env.PI_OFFLINE = "1";
refreshDirsFromEnv();
await mkdir(agentDir, { recursive: true });

const jiti = createJiti(import.meta.url, { alias: { "@": process.cwd() }, interopDefault: true, moduleCache: false });
const { allowFileRoot } = await jiti.import("../../../lib/file-access.ts");
const { getOmpRuntime, getSettingsForCwd } = await jiti.import("../../../lib/omp-runtime.ts");
const { getSetting } = await jiti.import("../../../lib/omp-settings.ts");
const { getProjectTrustStatus } = await jiti.import("../../../lib/project-trust.ts");
const { DELETE, GET, PATCH } = await jiti.import("./route.ts");

after(async () => {
  if (previousAgentDir === undefined) delete process.env.PI_CODING_AGENT_DIR;
  else process.env.PI_CODING_AGENT_DIR = previousAgentDir;
  if (previousOffline === undefined) delete process.env.PI_OFFLINE;
  else process.env.PI_OFFLINE = previousOffline;
  refreshDirsFromEnv();
  await rm(root, { recursive: true, force: true });
});

const headers = { "Content-Type": "application/json", host: "localhost" };
const patch = (body) => PATCH(new Request("http://localhost/api/settings", { method: "PATCH", headers, body: JSON.stringify(body) }));
const remove = (query) => DELETE(new Request(`http://localhost/api/settings?${query}`, { method: "DELETE", headers }));
const query = (project) => (project ? `?project=${encodeURIComponent(project)}` : "");
async function field(path, project) {
  const response = await GET(new Request(`http://localhost/api/settings${query(project)}`, { headers }));
  assert.equal(response.status, 200);
  return (await response.json()).fields.find((item) => item.path === path);
}
const readConfig = async (dir) => parseYaml(await readFile(join(dir, "config.yml"), "utf8")) ?? {};
const readGlobalConfig = () => readConfig(agentDir);
const readProjectConfig = (project) => readConfig(join(project, ".omp"));
async function newProject(name) {
  const dir = join(root, name);
  await mkdir(dir);
  allowFileRoot(dir);
  return dir;
}
async function refused(body) {
  const response = await patch(body);
  assert.equal(response.status, 400);
  return (await response.json()).error;
}

test("edit.modelVariants round-trips as key-value rows with the edit modes as choices, and an unknown mode is refused with the reason", async () => {
  const shown = await field("edit.modelVariants");
  assert.equal(shown.type, "keyvalue");
  assert.deepEqual(shown.options.map((option) => option.value), ["apply_patch", "hashline", "patch", "replace", "sloppy"]);
  assert.deepEqual(shown.value, {});

  const saved = await patch({ path: "edit.modelVariants", value: { gpt: "apply_patch", "claude-sonnet": "hashline" } });
  assert.equal(saved.status, 200);
  assert.deepEqual((await readGlobalConfig()).edit.modelVariants, { gpt: "apply_patch", "claude-sonnet": "hashline" });
  assert.deepEqual(await field("edit.modelVariants").then(({ value, configured }) => ({ value, configured })), { value: { gpt: "apply_patch", "claude-sonnet": "hashline" }, configured: true });

  assert.match(await refused({ path: "edit.modelVariants", value: { gpt: "fuzzy" } }), /edit\.modelVariants\["gpt"\].*omp skips this entry.*"fuzzy" is not an edit mode/);
  assert.match(await refused({ path: "edit.modelVariants", value: { "  ": "patch" } }), /blank model selector/);
  assert.match(await refused({ path: "edit.modelVariants", value: ["gpt"] }), /must be an object of entries/);
  assert.deepEqual((await readGlobalConfig()).edit.modelVariants, { gpt: "apply_patch", "claude-sonnet": "hashline" });

  assert.equal((await remove("path=edit.modelVariants")).status, 200);
  assert.deepEqual((await field("edit.modelVariants")).value, {});
});

test("a project writes its own edit.modelVariants entries; the field shows only those, and the SDK merges them over the global ones", async () => {
  const project = await newProject("variants-project");
  assert.equal((await patch({ path: "edit.modelVariants", value: { gpt: "replace", kimi: "patch" } })).status, 200);
  assert.equal((await patch({ path: "edit.modelVariants", value: { gpt: "sloppy" }, project })).status, 200);

  assert.deepEqual((await readProjectConfig(project)).edit.modelVariants, { gpt: "sloppy" });
  const shown = await field("edit.modelVariants", project);
  assert.deepEqual([shown.value, shown.projectOverride, shown.merges], [{ gpt: "sloppy" }, true, true]);
  assert.deepEqual(getSetting(await getSettingsForCwd(project), "edit.modelVariants"), { gpt: "sloppy", kimi: "patch" });
  assert.deepEqual((await readGlobalConfig()).edit.modelVariants, { gpt: "replace", kimi: "patch" });

  assert.equal((await remove(`project=${encodeURIComponent(project)}&path=edit.modelVariants`)).status, 200);
  const cleared = await field("edit.modelVariants", project);
  assert.deepEqual([cleared.value, cleared.projectOverride], [{}, false]);
  assert.equal((await remove("path=edit.modelVariants")).status, 200);
});

test("images.urls.options round-trips destination objects as JSON values and refuses what omp would ignore", async () => {
  const shown = await field("images.urls.options");
  assert.equal(shown.type, "keyvalue");
  assert.equal(shown.options, undefined);

  const options = { "amazon-s3": { bucket: "pictures", region: "auto", pathStyle: true }, litterbox: { ttl: "12h" } };
  assert.equal((await patch({ path: "images.urls.options", value: options })).status, 200);
  assert.deepEqual((await readGlobalConfig()).images.urls.options, options);
  assert.deepEqual((await field("images.urls.options")).value, options);

  assert.match(await refused({ path: "images.urls.options", value: { nowhere: { a: 1 } } }), /images\.urls\.options\["nowhere"\]: omp has no image destination with this name/);
  assert.match(await refused({ path: "images.urls.options", value: { "amazon-s3": "pictures" } }), /images\.urls\.options\["amazon-s3"\] must be an object of fields/);
  assert.match(await refused({ path: "images.urls.options", value: { "amazon-s3": { nested: { a: 1 } } } }), /images\.urls\.options\["amazon-s3"\]\.nested: omp ignores an option that is not text, a number or true\/false/);
  assert.deepEqual((await readGlobalConfig()).images.urls.options, options);

  assert.equal((await remove("path=images.urls.options")).status, 200);
  assert.equal((await readGlobalConfig()).images?.urls?.options, undefined);
});

test("images.urls.credentials is written globally, never returned, never echoed in an error, and refused in a project", async () => {
  const secrets = ["AKIA-TEST-KEY", "wJalr-test-secret"];
  const value = { "amazon-s3": { accessKeyId: secrets[0], secretAccessKey: secrets[1] } };
  const saved = await patch({ path: "images.urls.credentials", value });
  assert.equal(saved.status, 200);
  const savedBody = JSON.stringify(await saved.json());
  for (const secret of secrets) assert.doesNotMatch(savedBody, new RegExp(secret));
  assert.deepEqual((await readGlobalConfig()).images.urls.credentials, value);

  const shown = await field("images.urls.credentials");
  assert.deepEqual([shown.type, shown.value, shown.defaultValue, shown.configured, shown.writeOnly, shown.globalOnly], ["json", null, null, true, true, true]);
  for (const secret of secrets) assert.doesNotMatch(JSON.stringify(shown), new RegExp(secret));

  for (const bad of [{ "amazon-s3": "topsecret-not-an-object" }, { "amazon-s3": { secretAccessKey: 7 } }, "topsecret-bare-text", { "amazon-s3": { token: ["topsecret-list"] } }]) {
    const message = await refused({ path: "images.urls.credentials", value: bad });
    assert.doesNotMatch(message, /topsecret/);
    assert.match(message, /images\.urls\.credentials/);
  }
  assert.match(await refused({ path: "images.urls.credentials", value: { elsewhere: { a: "b" } } }), /omp has no image destination with this name/);

  const project = await newProject("credentials-project");
  assert.match(await refused({ path: "images.urls.credentials", value, project }), /globally/);
  await assert.rejects(readFile(join(project, ".omp", "config.yml"), "utf8"), { code: "ENOENT" });
  const inProject = await field("images.urls.credentials", project);
  assert.deepEqual([inProject.value, inProject.globalOnly, inProject.warningKey], [null, true, "settingsHidden.warning.credential"]);

  assert.equal((await remove("path=images.urls.credentials")).status, 200);
  assert.equal((await field("images.urls.credentials")).configured, false);
});

test("bashInterceptor.patterns round-trips rules, scoped entries and nested lists, and says why a rule would be skipped", async () => {
  const shown = await field("bashInterceptor.patterns");
  assert.equal(shown.type, "json");
  assert.ok(shown.value.length > 5, "the default rules are listed until a list is saved");

  const rules = [
    { pattern: "^\\s*curl\\s", tool: "fetch", message: "Use the fetch tool.", flags: "i" },
    { path: "/work/api", patterns: [{ pattern: "^\\s*psql", tool: "sql", message: "Use the sql tool." }] },
    { pathPrefix: ["/work/web"], pattern: "^npm\\s", tool: "bash", message: "Use bun." },
  ];
  assert.equal((await patch({ path: "bashInterceptor.patterns", value: rules })).status, 200);
  assert.deepEqual((await readGlobalConfig()).bashInterceptor.patterns, rules);
  assert.deepEqual((await field("bashInterceptor.patterns")).value, rules);

  const message = (value) => refused({ path: "bashInterceptor.patterns", value });
  assert.match(await message([{ pattern: "(", tool: "read", message: "x" }]), /bashInterceptor\.patterns\[0\]: omp skips this rule because .*[Ii]nvalid regular expression/);
  assert.match(await message([{ pattern: "a", flags: "zz", tool: "read", message: "x" }]), /\[0\]: omp skips this rule because/);
  assert.match(await message([{ tool: "read", message: "x" }]), /\[0\]\.pattern must be a regular expression as text; without one the rule matches every command/);
  assert.match(await message([{ pattern: "a", message: "x" }]), /\[0\]\.tool must name the tool/);
  assert.match(await message([{ pattern: "a", tool: "read" }]), /\[0\]\.message must say why/);
  assert.match(await message(["grep"]), /\[0\] must be an object; omp skips anything else/);
  assert.match(await message([{ path: "/work", patterns: [{ pattern: "ok", tool: "read", message: "m" }, { pattern: "(", tool: "read", message: "m" }] }]), /\[0\]\.patterns\[1\]: omp skips this rule/);
  assert.match(await message([{ path: 7, pattern: "a", tool: "read", message: "m" }]), /\[0\]\.path must be a folder path or a list of them/);
  assert.match(await message({ pattern: "a" }), /must be a list/);
  assert.deepEqual((await readGlobalConfig()).bashInterceptor.patterns, rules);

  assert.equal((await remove("path=bashInterceptor.patterns")).status, 200);
  assert.equal((await readGlobalConfig()).bashInterceptor?.patterns, undefined);
});

test("bashInterceptor.patterns in a project shows and writes only the project's own rules, not the merged list", async () => {
  const project = await newProject("interceptor-project");
  const globalRules = [{ pattern: "^global", tool: "read", message: "global rule" }];
  const projectRules = [{ pattern: "^project", tool: "grep", message: "project rule" }];
  assert.equal((await patch({ path: "bashInterceptor.patterns", value: globalRules })).status, 200);

  const before = await field("bashInterceptor.patterns", project);
  assert.deepEqual([before.value, before.projectOverride, before.merges], [[], false, true]);

  const saved = await patch({ path: "bashInterceptor.patterns", value: projectRules, project });
  assert.equal(saved.status, 200);
  assert.deepEqual((await saved.json()).value, projectRules);
  assert.deepEqual((await readProjectConfig(project)).bashInterceptor.patterns, projectRules);
  assert.deepEqual((await readGlobalConfig()).bashInterceptor.patterns, globalRules);

  const shown = await field("bashInterceptor.patterns", project);
  assert.deepEqual([shown.value, shown.projectOverride], [projectRules, true]);
  assert.deepEqual(getSetting(await getSettingsForCwd(project), "bashInterceptor.patterns"), [...projectRules, ...globalRules], "omp puts the project's rules before the global ones");

  assert.equal((await remove(`project=${encodeURIComponent(project)}&path=bashInterceptor.patterns`)).status, 200);
  assert.deepEqual((await field("bashInterceptor.patterns", project)).value, []);
  assert.equal((await remove("path=bashInterceptor.patterns")).status, 200);
});

test("modelTags round-trips and names the field that omp would ignore", async () => {
  const tags = { review: { name: "Review", color: "accent", hidden: false }, smol: { color: "success" } };
  assert.equal((await field("modelTags")).type, "json");
  assert.equal((await patch({ path: "modelTags", value: tags })).status, 200);
  assert.deepEqual((await readGlobalConfig()).modelTags, tags);
  assert.deepEqual((await field("modelTags")).value, tags);

  assert.match(await refused({ path: "modelTags", value: { review: { color: "chartreuse-ish" } } }), /modelTags\["review"\]\.color: omp ignores a color that is not one of its theme's foreground colors/);
  assert.match(await refused({ path: "modelTags", value: { review: "Review" } }), /modelTags\["review"\] must be an object with name, color and hidden/);
  assert.match(await refused({ path: "modelTags", value: { review: { name: 3 } } }), /\.name must be text/);
  assert.match(await refused({ path: "modelTags", value: { review: { hidden: "no" } } }), /\.hidden must be true or false/);
  assert.match(await refused({ path: "modelTags", value: [] }), /must be an object of entries/);
  assert.deepEqual((await readGlobalConfig()).modelTags, tags);

  const project = await newProject("tags-project");
  assert.equal((await patch({ path: "modelTags", value: { audit: { name: "Audit" } }, project })).status, 200);
  assert.deepEqual((await field("modelTags", project)).value, { audit: { name: "Audit" } });
  assert.deepEqual(Object.keys(getSetting(await getSettingsForCwd(project), "modelTags")).sort(), ["audit", "review", "smol"]);
  assert.equal((await remove("path=modelTags")).status, 200);
});

test("auth.accountPolicies round-trips and answers with omp's own message for each way a policy is invalid", async () => {
  const shown = await field("auth.accountPolicies");
  assert.deepEqual([shown.type, shown.value, shown.globalOnly, shown.requiresProjectTrust, shown.merges], ["json", [], undefined, undefined, undefined]);

  const policies = [
    { provider: "anthropic", account: { email: "work@example.com" }, priority: 10, reservePct: 20, reclaimAbovePct: 40 },
    { provider: "openai-codex", account: { accountId: "acct-1", orgId: "org-1" } },
  ];
  assert.equal((await patch({ path: "auth.accountPolicies", value: policies })).status, 200);
  assert.deepEqual((await readGlobalConfig()).auth.accountPolicies, policies);
  assert.deepEqual((await field("auth.accountPolicies")).value, policies);

  const message = (value) => refused({ path: "auth.accountPolicies", value });
  assert.match(await message({ provider: "anthropic" }), /auth\.accountPolicies must be an array/);
  assert.match(await message(["anthropic"]), /auth\.accountPolicies\[0\] must be an object/);
  assert.match(await message([{ provider: "anthropic", account: { email: "a@b.c" }, colour: "red" }]), /auth\.accountPolicies\[0\] has unknown fields: colour/);
  assert.match(await message([{ provider: " anthropic", account: { email: "a@b.c" } }]), /\[0\]\.provider must not contain surrounding whitespace/);
  assert.match(await message([{ provider: "anthropic", account: { orgId: "o" } }]), /\[0\]\.account must include at least one of email, accountId, or projectId/);
  assert.match(await message([{ provider: "anthropic", account: { email: "a@b.c" }, reservePct: 120 }]), /\[0\]\.reservePct must be between 0 and 100/);
  assert.match(await message([{ provider: "anthropic", account: { email: "a@b.c" }, reservePct: 20, reclaimAbovePct: 10 }]), /\[0\]\.reclaimAbovePct must be a finite number above the account's reserve \(20%\) and at most 100/);
  assert.match(await message([{ provider: "anthropic", account: { email: "a@b.c" }, reclaimAbovePct: 5 }]), /\[0\]\.reclaimAbovePct must be a finite number above the account's reserve \(10%\)/);
  assert.deepEqual((await readGlobalConfig()).auth.accountPolicies, policies);

  assert.equal((await remove("path=auth.accountPolicies")).status, 200);
  assert.deepEqual((await field("auth.accountPolicies")).value, []);
});

test("auth.accountPolicies refuses a selector that names several stored accounts, and accepts one that names a single account", async () => {
  const { authStorage } = await getOmpRuntime();
  const login = (accountId) => ({ type: "oauth", access: `access-${accountId}`, refresh: `refresh-${accountId}`, expires: Date.now() + 3_600_000, email: "shared@example.com", accountId, orgId: `org-${accountId}` });
  await authStorage.credentials.set("openai-codex", [login("one"), login("two")]);
  assert.equal(authStorage.credentials.list("openai-codex").length, 2);
  try {
    assert.match(
      await refused({ path: "auth.accountPolicies", value: [{ provider: "openai-codex", account: { email: "shared@example.com" } }] }),
      /auth\.accountPolicies\[0\]\.account matches 2 stored OAuth accounts for openai-codex; add another identity field/,
    );
    assert.match(
      await refused({ path: "auth.accountPolicies", value: [{ provider: "openai-codex", account: { accountId: "one" } }, { provider: "openai-codex", account: { email: "shared@example.com", accountId: "one" } }] }),
      /auth\.accountPolicies\[0\] and auth\.accountPolicies\[1\] match the same stored OAuth account for openai-codex/,
    );
    assert.equal((await patch({ path: "auth.accountPolicies", value: [{ provider: "openai-codex", account: { accountId: "two" }, priority: 5 }] })).status, 200);
  } finally {
    await authStorage.credentials.remove("openai-codex");
    await remove("path=auth.accountPolicies");
  }
});

test("a global write or clear of auth.accountPolicies or retry.usageReservePct reaches the live auth storage without a restart", async () => {
  const { authStorage } = await getOmpRuntime();
  const applied = [];
  const original = authStorage.setAccountPolicies;
  authStorage.setAccountPolicies = (config) => { applied.push(config); return original.call(authStorage, config); };
  try {
    const policies = [{ provider: "anthropic", account: { email: "home@example.com" }, priority: 2 }];
    assert.equal((await patch({ path: "auth.accountPolicies", value: policies })).status, 200);
    assert.deepEqual(applied.at(-1)?.accountPolicies, policies);

    assert.equal((await patch({ path: "retry.usageReservePct", value: 25 })).status, 200);
    assert.equal(applied.at(-1)?.defaultReservePct, 25);
    assert.deepEqual(applied.at(-1)?.accountPolicies, policies);

    assert.equal((await remove("path=auth.accountPolicies&path=retry.usageReservePct")).status, 200);
    assert.deepEqual(applied.at(-1)?.accountPolicies, []);
    assert.notEqual(applied.at(-1)?.defaultReservePct, 25);
  } finally {
    authStorage.setAccountPolicies = original;
  }
});

test("a global retry.usageReservePct that the stored account policies reject is refused before it is saved", async () => {
  const policies = [{ provider: "anthropic", account: { email: "home@example.com" }, reclaimAbovePct: 15 }];
  assert.equal((await patch({ path: "auth.accountPolicies", value: policies })).status, 200);
  try {
    assert.equal((await patch({ path: "retry.usageReservePct", value: 10 })).status, 200);
    assert.match(await refused({ path: "retry.usageReservePct", value: 20 }), /reclaimAbovePct must be a finite number above the account's reserve \(20%\)/);
    assert.equal((await readGlobalConfig()).retry?.usageReservePct, 10);
  } finally {
    await remove("path=auth.accountPolicies&path=retry.usageReservePct");
  }
});

test("a project writes its own auth.accountPolicies: the field shows it, the global list stays, the live shared policy is untouched, and the project then needs trust", async () => {
  const project = await newProject("policies-project");
  const { authStorage } = await getOmpRuntime();
  const applied = [];
  const original = authStorage.setAccountPolicies;
  authStorage.setAccountPolicies = (config) => { applied.push(config); return original.call(authStorage, config); };
  try {
    const global = [{ provider: "anthropic", account: { email: "home@example.com" } }];
    const own = [{ provider: "anthropic", account: { email: "work@example.com" }, priority: 4 }];
    assert.equal((await patch({ path: "auth.accountPolicies", value: global })).status, 200);
    applied.length = 0;
    assert.equal((await getProjectTrustStatus(project, agentDir)).requiresTrust, false);

    assert.equal((await patch({ path: "auth.accountPolicies", value: own, project })).status, 200);
    assert.deepEqual((await readProjectConfig(project)).auth.accountPolicies, own);
    assert.deepEqual((await readGlobalConfig()).auth.accountPolicies, global);
    const shown = await field("auth.accountPolicies", project);
    assert.deepEqual([shown.value, shown.projectOverride, shown.globalOnly], [own, true, undefined]);
    assert.equal(applied.length, 0);
    assert.equal((await getProjectTrustStatus(project, agentDir)).requiresTrust, true);

    assert.equal((await remove(`project=${encodeURIComponent(project)}&path=auth.accountPolicies`)).status, 200);
    const cleared = await field("auth.accountPolicies", project);
    assert.deepEqual([cleared.value, cleared.projectOverride], [global, false]);
  } finally {
    authStorage.setAccountPolicies = original;
    await remove("path=auth.accountPolicies");
  }
});
