import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { after } from "node:test";
import { createJiti } from "jiti";
import { refreshDirsFromEnv } from "@oh-my-pi/pi-utils";

const root = await mkdtemp(join(tmpdir(), "omp-frond-prompt-preview-route-"));
const cwd = join(root, "project");
await mkdir(cwd, { recursive: true });
await mkdir(join(root, "agent"), { recursive: true });
const previousAgentDir = process.env.PI_CODING_AGENT_DIR;
process.env.PI_CODING_AGENT_DIR = join(root, "agent");
refreshDirsFromEnv();

const jiti = createJiti(import.meta.url, { alias: { "@": process.cwd() } });
const { allowFileRoot } = await jiti.import("../../../../lib/file-access.ts");
const { POST } = await jiti.import("./route.ts");
allowFileRoot(cwd);

after(async () => {
  if (previousAgentDir === undefined) delete process.env.PI_CODING_AGENT_DIR;
  else process.env.PI_CODING_AGENT_DIR = previousAgentDir;
  refreshDirsFromEnv();
  await rm(root, { recursive: true, force: true });
});

const post = (body) => POST(new Request("http://localhost/api/prompt-files/preview", { method: "POST", body: JSON.stringify(body) }));

test("a template draft renders with the generic basis", async () => {
  const response = await post({ cwd, kind: "template", draft: "in {{ cwd }}" });
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.basis, "generic");
  assert.equal(body.blocks[0], `in ${cwd}`);
});

test("a broken template is a 200 with the error, so the editor can show it inline", async () => {
  const body = await (await post({ cwd, kind: "template", draft: "{% if x %}" })).json();
  assert.equal(body.ok, false);
});

test("a bad request or a cwd outside the allowed roots is refused", async () => {
  assert.equal((await post({ cwd, kind: "nope", draft: "x" })).status, 400);
  assert.equal((await post({ cwd, kind: "text" })).status, 400);
  assert.equal((await post({ cwd: join(root, "elsewhere"), kind: "text", draft: "x" })).status, 403);
});
