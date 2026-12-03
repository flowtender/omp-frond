import assert from "node:assert/strict";
import test from "node:test";
import { isRequestDrawing, markRequestDrawing, subscribeRequestDrawing } from "./live-request-wires.ts";

test("a request drawing its wires blocks only its own handoff and notifies subscribers on each change", () => {
  let notified = 0;
  const unsubscribe = subscribeRequestDrawing(() => notified++);
  const done = markRequestDrawing(100);
  assert.equal(isRequestDrawing(100), true);
  assert.equal(isRequestDrawing(200), false);
  assert.equal(isRequestDrawing(undefined), false);
  done();
  assert.equal(isRequestDrawing(100), false);
  assert.equal(notified, 2);
  unsubscribe();
});
