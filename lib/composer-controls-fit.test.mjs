import assert from "node:assert/strict";
import test from "node:test";
import { createJiti } from "jiti";

const jiti = createJiti(import.meta.url, { interopDefault: true, moduleCache: false });
const { controlsShedLevel } = await jiti.import("./composer-controls-fit.ts");

// Widths the row needs at steps 0..7.
const NEEDED = [533, 482, 429, 356, 318, 290, 256, 224];

test("sheds one step at a time as the row narrows", () => {
  const levels = [600, 533, 532, 482, 450, 429, 400, 356, 330, 318, 300, 290, 270, 256, 240, 224].map((width) => controlsShedLevel(NEEDED, width));
  assert.deepEqual(levels, [0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7]);
});

test("a step that frees nothing is passed over (no Compact button while streaming)", () => {
  assert.equal(controlsShedLevel([500, 450, 450, 380, 340, 300, 270, 240], 449), 3);
});

test("with no step fitting, the one that needs the least room wins", () => {
  assert.equal(controlsShedLevel(NEEDED, 100), 7);
});

test("collapsing is skipped when the hidden controls are no wider than the more button", () => {
  // Streaming with only the sound toggle in the cluster: step 7 needs as much room as step 6.
  const streaming = [420, 420, 420, 360, 330, 314, 280, 280];
  assert.equal(controlsShedLevel(streaming, 300), 6);
  assert.equal(controlsShedLevel(streaming, 250), 6);
});
