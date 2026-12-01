import assert from "node:assert/strict";
import test from "node:test";
import { createJiti } from "jiti";

const { getSessionFamily, listSessionFamilies } = await createJiti(import.meta.url).import("./session-family.ts");

function session(id, modified, relation) {
  return {
    path: `/tmp/${id}.jsonl`,
    id,
    cwd: "/tmp",
    created: modified,
    modified,
    messageCount: 1,
    firstMessage: id,
    ...(relation ? { relation } : {}),
  };
}

test("each session, forks included, is a family of its own, newest first", () => {
  const origin = session("origin", "2026-01-01T00:00:00.000Z");
  const fork = session("fork", "2026-01-02T00:00:00.000Z", { kind: "fork", originSessionId: "origin" });

  const families = listSessionFamilies([origin, fork]);
  assert.deepEqual(families.map((family) => family.root.id), ["fork", "origin"]);
  assert.equal(getSessionFamily([origin, fork], "origin")?.root.id, "origin");
  assert.equal(getSessionFamily([origin, fork], "missing"), null);
});
