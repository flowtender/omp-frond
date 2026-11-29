import assert from "node:assert/strict";
import test from "node:test";
import { createJiti } from "jiti";

const jiti = createJiti(import.meta.url);
const { stepScrollHold, isScrollHoldSettled } = await jiti.import("./hold-scroll-target.ts");

test("drift of a pixel or more asks for a correction and restarts the settle count", () => {
  const hold = stepScrollHold({ stableFrames: 8, correction: 0 }, -240);
  assert.deepEqual(hold, { stableFrames: 0, correction: -240 });
});

test("the hold settles after enough consecutive frames without drift", () => {
  let hold = { stableFrames: 0, correction: 0 };
  for (let i = 0; i < 11; i++) hold = stepScrollHold(hold, 0.4);
  assert.equal(isScrollHoldSettled(hold), false);
  hold = stepScrollHold(hold, 0.4);
  assert.equal(isScrollHoldSettled(hold), true);
});

test("one late shift while settling starts the count over", () => {
  let hold = { stableFrames: 0, correction: 0 };
  for (let i = 0; i < 11; i++) hold = stepScrollHold(hold, 0);
  hold = stepScrollHold(hold, 36);
  assert.equal(isScrollHoldSettled(hold), false);
  assert.equal(hold.correction, 36);
});
