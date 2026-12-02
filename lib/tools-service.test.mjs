import assert from "node:assert/strict";
import { mkdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import test, { after } from "node:test";
import { getAgentDir } from "@oh-my-pi/pi-coding-agent";
import { createJiti } from "jiti";

// omp caches capability discovery per directory, so the fixture tool must exist
// before the first listing.
const toolsDir = join(getAgentDir(), "tools");
const fixture = join(toolsDir, "frond-sessionless.ts");
await mkdir(toolsDir, { recursive: true });
await writeFile(fixture, `export default () => ({
  name: "frond_sessionless",
  description: "fixture",
  parameters: { type: "object", properties: {} },
  execute: async () => ({ content: [] }),
});\n`);
after(() => rm(fixture, { force: true }));

const jiti = createJiti(import.meta.url, { alias: { "@": join(import.meta.dirname, "..") } });
const { listSessionlessTools } = await jiti.import("./tools-service.ts");

test("lists builtins by their default state without a session", async () => {
  const byName = new Map((await listSessionlessTools()).map((tool) => [tool.name, tool]));
  assert.equal(byName.get("read")?.active, true);
  assert.equal(byName.get("find")?.active, false, "detected tools stay off");
  assert.ok(!byName.has("yield"), "hidden tools are not listed");
});

test("lists a user-level custom tool by the name its module declares", async () => {
  const tool = (await listSessionlessTools()).find((entry) => entry.name === "frond_sessionless");
  assert.ok(tool, "the custom tool is listed");
  assert.equal(tool.active, true);
});
