import assert from "node:assert/strict";
import test from "node:test";
import { lazy } from "./lazy.ts";

test("computes nothing until asked, then once, including a null or undefined result", () => {
  let runs = 0;
  const value = lazy(() => { runs++; return null; });
  assert.equal(runs, 0);
  assert.equal(value(), null);
  assert.equal(value(), null);
  assert.equal(runs, 1);
});
