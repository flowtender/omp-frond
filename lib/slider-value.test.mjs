import assert from "node:assert/strict";
import test from "node:test";
import { sliderValueFromDrag, sliderValueFromKey, snapSliderValue } from "./slider-value.ts";

const width = { min: 600, max: 1400, step: 10 };
const weight = { min: 100, max: 900, step: 100 };

test("a drag lands on the step nearest the pointer and stays inside the range", () => {
  assert.equal(sliderValueFromDrag(800, 0, 200, width), 800);
  assert.equal(sliderValueFromDrag(800, 50, 200, width), 1000);
  assert.equal(sliderValueFromDrag(800, 1, 200, width), 800);
  assert.equal(sliderValueFromDrag(800, 900, 200, width), 1400);
  assert.equal(sliderValueFromDrag(800, -900, 200, width), 600);
});

test("a drag on a track with no travel keeps the value", () => {
  assert.equal(sliderValueFromDrag(800, 40, 0, width), 800);
});

test("snapping rounds to the step grid anchored at min", () => {
  assert.equal(snapSliderValue(449, weight), 400);
  assert.equal(snapSliderValue(451, weight), 500);
  assert.equal(snapSliderValue(36, { min: 3, max: 50, step: 5 }), 38);
  assert.equal(snapSliderValue(1005, { min: 3, max: 50, step: 5 }), 50);
});

test("arrow keys move one step, page keys ten, and both clamp", () => {
  assert.equal(sliderValueFromKey("ArrowRight", 800, width), 810);
  assert.equal(sliderValueFromKey("ArrowDown", 800, width), 790);
  assert.equal(sliderValueFromKey("PageUp", 800, width), 900);
  assert.equal(sliderValueFromKey("PageDown", 650, width), 600);
  assert.equal(sliderValueFromKey("ArrowRight", 1400, width), 1400);
  assert.equal(sliderValueFromKey("Home", 800, width), 600);
  assert.equal(sliderValueFromKey("End", 800, width), 1400);
});

test("keys that do not move a slider return null", () => {
  assert.equal(sliderValueFromKey("Tab", 800, width), null);
  assert.equal(sliderValueFromKey("a", 800, width), null);
});
