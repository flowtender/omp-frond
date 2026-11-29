import assert from "node:assert/strict";
import test from "node:test";
import { stepSpring } from "./scroll-follow.ts";

function run(state, target, seconds, dt) {
  for (let t = 0; t < seconds; t += dt) state = stepSpring(state, target, dt);
  return state;
}

test("the spring lands on the target without overshooting it", () => {
  let state = { position: 0, velocity: 0 };
  let highest = 0;
  for (let i = 0; i < 300; i++) {
    state = stepSpring(state, 400, 1 / 60);
    highest = Math.max(highest, state.position);
  }
  assert.ok(highest <= 400 + 1e-6);
  assert.ok(Math.abs(state.position - 400) < 0.5);
});

test("one long step equals the same time in short steps, so frame rate does not change the glide", () => {
  const start = { position: 10, velocity: 120 };
  const coarse = run(start, 300, 0.2, 0.05);
  const fine = run(start, 300, 0.2, 0.005);
  assert.ok(Math.abs(coarse.position - fine.position) < 1e-6);
  assert.ok(Math.abs(coarse.velocity - fine.velocity) < 1e-6);
});

test("moving the target mid-glide keeps the speed continuous instead of snapping it", () => {
  const moving = run({ position: 0, velocity: 0 }, 300, 0.2, 1 / 60);
  const after = stepSpring(moving, 900, 1e-6);
  assert.ok(moving.velocity > 100);
  assert.ok(Math.abs(after.velocity - moving.velocity) < 1);
});
