import assert from "node:assert/strict";
import test from "node:test";
import { createJiti } from "jiti";

const jiti = createJiti(import.meta.url);
const { FOLD_SAMPLES, foldOpenShare, foldOpenShareAt, foldScrollOffsets, foldShifts, foldTiltForShare } = await jiti.import("./fold-motion.ts");

test("a fold shows all of its height untilted and none of it edge-on", () => {
  assert.equal(foldOpenShare(0), 1);
  assert.ok(Math.abs(foldOpenShare(Math.PI / 2)) < 1e-12);
});

test("the tilt that shows a share of the height reproduces that share", () => {
  for (const share of [1, 0.9, 0.5, 0.1, 0]) {
    assert.ok(Math.abs(foldOpenShare(foldTiltForShare(share)) - share) < 1e-12);
  }
});

test("a closing fold starts with the rows below shifted by its full extent and ends with none", () => {
  const shifts = foldShifts({ from: 1, to: 0 }, 308, false);
  assert.equal(shifts.length, FOLD_SAMPLES + 1);
  assert.ok(Math.abs(shifts[0] - 308) < 1e-9);
  assert.ok(Math.abs(shifts[FOLD_SAMPLES]) < 1e-9);
  for (let i = 1; i < shifts.length; i++) assert.ok(shifts[i] <= shifts[i - 1]);
});

test("an opening fold starts with the rows below pulled up by its full extent and ends with none", () => {
  const shifts = foldShifts({ from: 0, to: 1 }, 300, true);
  assert.ok(Math.abs(shifts[0] + 300) < 1e-9);
  assert.ok(Math.abs(shifts[FOLD_SAMPLES]) < 1e-9);
  for (let i = 1; i < shifts.length; i++) assert.ok(shifts[i] >= shifts[i - 1]);
});

test("a fold reopened partway starts from the share it had reached", () => {
  const reached = foldOpenShareAt({ from: 1, to: 0 }, 0.4);
  const shifts = foldShifts({ from: reached, to: 1 }, 500, true);
  assert.ok(Math.abs(shifts[0] - 500 * (reached - 1)) < 1e-9);
});

test("a collapse near the end keeps the reader's offset until the shrinking range reaches it", () => {
  const shifts = foldShifts({ from: 1, to: 0 }, 300, false);
  const offsets = foldScrollOffsets(shifts, 1000, 800, false);
  assert.equal(offsets[0], 1000);
  assert.ok(Math.abs(offsets[FOLD_SAMPLES] - 800) < 1e-9);
  for (let i = 1; i < offsets.length; i++) assert.ok(offsets[i] <= offsets[i - 1]);
});

test("a collapse from a toggle below the fold moves the offset with the shift, never below the top", () => {
  const shifts = foldShifts({ from: 1, to: 0 }, 300, false);
  const kept = foldScrollOffsets(shifts, 1000, 5000, true);
  for (let i = 0; i <= FOLD_SAMPLES; i++) assert.ok(Math.abs(kept[i] - (700 + shifts[i])) < 1e-9);
  const nearTop = foldScrollOffsets(shifts, 120, 5000, true);
  assert.equal(nearTop[0], 120);
  assert.equal(nearTop[FOLD_SAMPLES], 0);
});
