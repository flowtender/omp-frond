import assert from "node:assert/strict";
import test from "node:test";
import { createJiti } from "jiti";

const jiti = createJiti(import.meta.url);
const { getRowHeight, setRowHeight } = await jiti.import("./row-height-cache.ts");

test("a measured height is returned for its key and replaced by a newer one", () => {
  setRowHeight("a", 120);
  assert.equal(getRowHeight("a"), 120);
  setRowHeight("a", 300);
  assert.equal(getRowHeight("a"), 300);
});

test("an empty or detached measurement does not replace a real one", () => {
  setRowHeight("b", 80);
  setRowHeight("b", 0);
  setRowHeight("b", Number.NaN);
  assert.equal(getRowHeight("b"), 80);
});

test("the least recently measured rows are dropped past the cap", () => {
  setRowHeight("old", 10);
  for (let i = 0; i < 4000; i++) setRowHeight(`fill-${i}`, 10);
  assert.equal(getRowHeight("old"), undefined);
  assert.equal(getRowHeight("fill-3999"), 10);
});
