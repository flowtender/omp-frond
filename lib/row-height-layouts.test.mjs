import assert from "node:assert/strict";
import test from "node:test";
import { createJiti } from "jiti";

const jiti = createJiti(import.meta.url);
const { pruneLayouts, MAX_LAYOUTS_PER_SESSION, MAX_LAYOUT_AGE_MS } = await jiti.import("./row-height-layouts.ts");

const NOW = 1_000_000_000_000;
const layout = (width, rows, lastUsed = NOW) => ({
  width, fontSize: 14, lastUsed,
  heights: Object.fromEntries(Array.from({ length: rows }, (_, i) => [`row-${i}`, 100])),
});

test("a layout unused for longer than the age limit is dropped", () => {
  const stale = layout(800, 50, NOW - MAX_LAYOUT_AGE_MS - 1);
  const fresh = layout(900, 5, NOW - 1000);
  assert.deepEqual(pruneLayouts([stale, fresh], fresh, NOW), [fresh]);
});

test("past the cap the layouts with the fewest rows go first, whatever their age", () => {
  const filled = Array.from({ length: MAX_LAYOUTS_PER_SESSION }, (_, i) => layout(1000 + i, 100 + i, NOW - i));
  const dragged = layout(777, 3, NOW);
  const kept = pruneLayouts([...filled, dragged], filled[0], NOW);
  assert.equal(kept.length, MAX_LAYOUTS_PER_SESSION);
  assert.ok(!kept.includes(dragged));
});

test("equally filled layouts are dropped oldest first", () => {
  const older = layout(800, 10, NOW - 5000);
  const newer = layout(801, 10, NOW - 1000);
  const rest = Array.from({ length: MAX_LAYOUTS_PER_SESSION - 1 }, (_, i) => layout(900 + i, 200));
  const kept = pruneLayouts([older, newer, ...rest], rest[0], NOW);
  assert.ok(!kept.includes(older));
  assert.ok(kept.includes(newer));
});

test("the layout in use survives even when it is the emptiest", () => {
  const fresh = layout(640, 1);
  const filled = Array.from({ length: MAX_LAYOUTS_PER_SESSION }, (_, i) => layout(1000 + i, 100));
  assert.ok(pruneLayouts([...filled, fresh], fresh, NOW).includes(fresh));
});
