import assert from "node:assert/strict";
import test from "node:test";
import { loadMcpDrafts, mcpDraftProblem, savedDraftKey, saveMcpDrafts } from "./mcp-drafts.ts";

function memoryStorage(initial = {}) {
  const items = new Map(Object.entries(initial));
  return {
    items,
    getItem: (key) => items.get(key) ?? null,
    setItem: (key, value) => { items.set(key, value); },
    removeItem: (key) => { items.delete(key); },
  };
}

test("drafts come back as saved, apart per scope and per project folder", () => {
  const storage = memoryStorage();
  const edit = { [savedDraftKey("linear")]: { name: "linear", json: '{"url": ' } };
  saveMcpDrafts("user", "/a", edit, storage);
  saveMcpDrafts("project", "/a", { "new:1": { name: "x", json: "{}", added: true } }, storage);
  assert.deepEqual(loadMcpDrafts("user", "/b", storage), edit, "the user scope ignores the folder");
  assert.deepEqual(loadMcpDrafts("project", "/a", storage), { "new:1": { name: "x", json: "{}", added: true } });
  assert.deepEqual(loadMcpDrafts("project", "/b", storage), {});
});

test("saving no drafts removes the stored entry", () => {
  const storage = memoryStorage();
  saveMcpDrafts("user", null, { "new:1": { name: "x", json: "{}", added: true } }, storage);
  saveMcpDrafts("user", null, {}, storage);
  assert.equal(storage.items.size, 0);
});

test("a malformed or tampered save reads as the drafts that are valid", () => {
  const key = "frond:mcp-drafts:v1:user:";
  assert.deepEqual(loadMcpDrafts("user", null, memoryStorage({ [key]: "{not json" })), {});
  assert.deepEqual(loadMcpDrafts("user", null, memoryStorage({ [key]: "[1]" })), {});
  const mixed = {
    "saved:ok": { name: "ok", json: "{}" },
    "saved:badshape": { name: 3, json: "{}" },
    "new:flagless": { name: "n", json: "{}" },
    "other:key": { name: "o", json: "{}" },
  };
  assert.deepEqual(loadMcpDrafts("user", null, memoryStorage({ [key]: JSON.stringify(mixed) })), { "saved:ok": { name: "ok", json: "{}" } });
});

test("storage that throws leaves drafts unheld without throwing", () => {
  const storage = { getItem() { throw new Error("blocked"); }, setItem() { throw new Error("full"); }, removeItem() { throw new Error("blocked"); } };
  saveMcpDrafts("user", null, { "new:1": { name: "x", json: "{}", added: true } }, storage);
  assert.deepEqual(loadMcpDrafts("user", null, storage), {});
});

test("mcpDraftProblem names why text is not one server object", () => {
  assert.equal(mcpDraftProblem('{"type":"http","url":"https://x"}'), null);
  assert.match(mcpDraftProblem('{"url": '), /JSON/i);
  assert.match(mcpDraftProblem("[1]"), /one JSON object/);
  assert.match(mcpDraftProblem("null"), /one JSON object/);
});
