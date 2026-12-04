import assert from "node:assert/strict";
import test from "node:test";
import { bucketTicks, decodeRowSpans, encodeRowSpans, locateHit, placeHits } from "./find-rail.ts";

const hit = (entryId, blockIndex = 0) => ({ entryId, blockIndex, count: 1 });

test("row spans survive an entry id that holds a hash, and a whole entry has no range", () => {
  const spans = [{ entryId: "a#1", start: 2, end: 4 }, { entryId: "b", start: 0, end: Infinity }];
  assert.deepEqual(decodeRowSpans(encodeRowSpans(spans)), spans);
  assert.deepEqual(decodeRowSpans(""), []);
});

test("a hit lies in the row holding its block, else in its entry's first row, else nowhere", () => {
  const index = new Map([["a", [{ start: 0, end: 2, top: 100 }, { start: 2, end: 3, top: 400 }]]]);
  assert.equal(locateHit(index, hit("a", 2)), 400);
  assert.equal(locateHit(index, hit("a", 1)), 100);
  assert.equal(locateHit(index, hit("a", 7)), 100);
  assert.equal(locateHit(index, hit("gone")), null);
});

test("hits no row holds are the earlier ones, in order", () => {
  const { placed, earlier } = placeHits([hit("old1"), hit("old2"), hit("new")], (h) => (h.entryId === "new" ? 50 : null));
  assert.deepEqual(placed.map((p) => p.hit.entryId), ["new"]);
  assert.deepEqual(earlier.map((h) => h.entryId), ["old1", "old2"]);
});

test("hits in the same pixel row share one tick, and the current hit takes it", () => {
  const placed = [
    { hit: hit("a"), top: 0 },
    { hit: hit("b"), top: 10 },
    { hit: hit("c"), top: 5000 },
    { hit: hit("d"), top: 5005 },
  ];
  const ticks = bucketTicks(placed, "d:0", 10000, 500, 6);
  assert.deepEqual(ticks.map((t) => [t.hit.entryId, t.current]), [["a", false], ["d", true]]);
  assert.ok(ticks[0].y < ticks[1].y);
});

test("a hit below the content or a track of no height is clamped or dropped", () => {
  assert.equal(bucketTicks([{ hit: hit("a"), top: 99999 }], null, 1000, 120, 6)[0].y, 117);
  assert.deepEqual(bucketTicks([{ hit: hit("a"), top: 10 }], null, 0, 120, 6), []);
  assert.deepEqual(bucketTicks([{ hit: hit("a"), top: 10 }], null, 1000, 0, 6), []);
});
