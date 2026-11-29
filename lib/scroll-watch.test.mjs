import assert from "node:assert/strict";
import test from "node:test";
import { createJiti } from "jiti";

const jiti = createJiti(import.meta.url);
const { createScrollWatch } = await jiti.import("./scroll-watch.ts");

const at = (time, scrollTop, overrides = {}) => ({
  time, scrollTop, scrollHeight: 2000, clientHeight: 500, following: true, userIntent: false, ...overrides,
});
const kinds = (watch, samples) => samples.flatMap((sample) => watch.observe(sample)).map((anomaly) => anomaly.kind);

test("the offset falling while follow is on is reported, unless the user scrolled", () => {
  assert.deepEqual(kinds(createScrollWatch(), [at(0, 1500), at(16, 400)]), ["scroll-decreased"]);
  assert.deepEqual(kinds(createScrollWatch(), [at(0, 1500), at(16, 400, { userIntent: true })]), []);
  assert.deepEqual(kinds(createScrollWatch(), [at(0, 1500), at(16, 400, { following: false })]), []);
  assert.deepEqual(kinds(createScrollWatch(), [at(0, 1500), at(16, 1499.5)]), []);
});

test("a fall caused by shorter content is told apart from one the code wrote", () => {
  const watch = createScrollWatch();
  watch.observe(at(0, 1500));
  const [clamped] = watch.observe(at(16, 1100, { scrollHeight: 1600 }));
  assert.equal(clamped.clampedByShrink, true);
  const rewound = createScrollWatch();
  rewound.observe(at(0, 1500));
  assert.equal(rewound.observe(at(16, 0))[0].clampedByShrink, false);
});

test("follow staying off at the bottom is reported once, after a grace period", () => {
  const watch = createScrollWatch();
  const off = (time) => at(time, 1500, { following: false });
  assert.deepEqual(kinds(watch, [off(0), off(200)]), []);
  assert.deepEqual(kinds(watch, [off(400), off(600), off(800)]), ["follow-missed-at-bottom"]);
});

test("follow off is not a fault away from the bottom, during user input, or once it comes back on", () => {
  assert.deepEqual(kinds(createScrollWatch(), [at(0, 800, { following: false }), at(900, 800, { following: false })]), []);
  assert.deepEqual(kinds(createScrollWatch(), [at(0, 1500, { following: false, userIntent: true }), at(900, 1500, { following: false, userIntent: true })]), []);
  const watch = createScrollWatch();
  assert.deepEqual(kinds(watch, [at(0, 1500, { following: false }), at(300, 1500), at(900, 1500, { following: false })]), []);
});
