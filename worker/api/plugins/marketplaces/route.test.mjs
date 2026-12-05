import assert from "node:assert/strict";
import { mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { after } from "node:test";
import { createJiti } from "jiti";
import { refreshDirsFromEnv } from "@oh-my-pi/pi-utils";

const root = await realpath(await mkdtemp(join(tmpdir(), "pi-web-marketplace-route-")));
const agentDir = join(root, "agent");
const allowed = join(root, "allowed");
const outside = join(root, "outside");
const previousAgentDir = process.env.PI_CODING_AGENT_DIR;
process.env.PI_CODING_AGENT_DIR = agentDir;
refreshDirsFromEnv();

const jiti = createJiti(import.meta.url, { alias: { "@": process.cwd() } });
const { allowFileRoot } = await jiti.import("../../../../lib/file-access.ts");
const { GET, POST } = await jiti.import("./route.ts");
allowFileRoot(allowed);

after(async () => {
  if (previousAgentDir === undefined) delete process.env.PI_CODING_AGENT_DIR;
  else process.env.PI_CODING_AGENT_DIR = previousAgentDir;
  refreshDirsFromEnv();
  await rm(root, { recursive: true, force: true });
});

async function writeCatalog(dir, name) {
  await mkdir(join(dir, ".claude-plugin"), { recursive: true });
  await writeFile(
    join(dir, ".claude-plugin", "marketplace.json"),
    JSON.stringify({ name, owner: { name: "Test" }, plugins: [] }),
  );
}

function post(body) {
  return POST(new Request("http://localhost/api/plugins/marketplaces", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  }));
}

const catalogDir = join(allowed, "catalog");

test("adds a local marketplace, rejects a duplicate, refreshes and removes it", async () => {
  await writeCatalog(catalogDir, "frond-test");

  const added = await post({ action: "add", source: catalogDir });
  const addedBody = await added.json();
  assert.equal(added.status, 200);
  assert.equal(addedBody.marketplace.name, "frond-test");
  assert.equal(addedBody.marketplace.sourceType, "local");
  assert.deepEqual(addedBody.marketplaces.map((m) => m.name), ["frond-test"]);

  const listed = await (await GET()).json();
  assert.deepEqual(listed.marketplaces.map((m) => m.name), ["frond-test"]);

  const duplicate = await post({ action: "add", source: catalogDir });
  assert.equal(duplicate.status, 400);
  assert.equal((await duplicate.json()).error, 'Marketplace "frond-test" already exists');

  const updatedOne = await post({ action: "update", name: "frond-test" });
  assert.equal(updatedOne.status, 200);
  const updatedAll = await post({ action: "update" });
  assert.equal(updatedAll.status, 200);

  const unknown = await post({ action: "update", name: "nope" });
  assert.equal(unknown.status, 400);
  assert.equal((await unknown.json()).error, 'Marketplace "nope" not found');

  const removed = await post({ action: "remove", name: "frond-test" });
  assert.equal(removed.status, 200);
  assert.deepEqual((await removed.json()).marketplaces, []);
});

test("rejects an update when the catalog was renamed upstream", async () => {
  await writeCatalog(catalogDir, "before");
  assert.equal((await post({ action: "add", source: catalogDir })).status, 200);
  await writeCatalog(catalogDir, "after");

  const response = await post({ action: "update", name: "before" });
  assert.equal(response.status, 400);
  assert.match((await response.json()).error, /catalog name changed from "before" to "after"/);
  assert.deepEqual((await (await GET()).json()).marketplaces.map((m) => m.name), ["before"]);
  assert.equal((await post({ action: "remove", name: "before" })).status, 200);
});

test("refuses a local source outside the allowed roots", async () => {
  await writeCatalog(outside, "outsider");

  const response = await post({ action: "add", source: outside });
  assert.equal(response.status, 403);
  assert.deepEqual((await (await GET()).json()).marketplaces, []);
});

test("rejects malformed requests", async () => {
  assert.equal((await post({ action: "add" })).status, 400);
  assert.equal((await post({ action: "remove" })).status, 400);
  assert.equal((await post({ action: "bogus" })).status, 400);
});
