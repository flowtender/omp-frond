import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { createJiti } from "jiti";

const jiti = createJiti(import.meta.url, { alias: { "@": process.cwd() } });
const { reparentChildrenOf } = await jiti.import("./session-forget.ts");

const header = (id, parentSession) => `${JSON.stringify({ type: "session", id, timestamp: "2026-01-01T00:00:00.000Z", cwd: "/tmp", ...(parentSession ? { parentSession } : {}) })}\n`;

test("forks of a session omp deleted move up to its parent, or to none when it had none, and other sessions stay", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "omp-frond-forget-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const root = join(dir, "root.jsonl");
  const deleted = join(dir, "deleted.jsonl");
  const fork = join(dir, "fork.jsonl");
  const unrelated = join(dir, "unrelated.jsonl");
  await writeFile(root, header("root"));
  await writeFile(fork, header("fork", deleted));
  await writeFile(unrelated, header("unrelated", root));

  reparentChildrenOf(deleted, root);
  assert.equal(JSON.parse((await readFile(fork, "utf8")).split("\n")[0]).parentSession, root);
  assert.equal(JSON.parse((await readFile(unrelated, "utf8")).split("\n")[0]).parentSession, root);

  await writeFile(fork, header("fork", deleted));
  reparentChildrenOf(deleted, undefined);
  assert.equal(JSON.parse((await readFile(fork, "utf8")).split("\n")[0]).parentSession, undefined);
});
