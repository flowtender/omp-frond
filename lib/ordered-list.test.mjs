import assert from "node:assert/strict";
import test from "node:test";
import { createJiti } from "jiti";

const { moveInOrder, orderByList, withMember } = await createJiti(import.meta.url).import("./ordered-list.ts");

test("items the saved order names come first; unnamed and unknown ids do not reorder or appear", () => {
  assert.deepEqual(orderByList(["default", "smol", "slow", "plan"], ["slow", "gone", "smol", "slow"]), ["slow", "smol", "default", "plan"]);
  assert.deepEqual(orderByList(["a", "b"], []), ["a", "b"]);
});

test("a move swaps with the nearest shown neighbour and leaves entries the editor does not show in place", () => {
  assert.deepEqual(moveInOrder(["smol", "default", "slow"], "default", -1), ["default", "smol", "slow"]);
  assert.deepEqual(moveInOrder(["smol", "hidden", "slow"], "smol", 1, new Set(["smol", "slow"])), ["slow", "hidden", "smol"]);
});

test("a move past either end, or of an id outside the list, changes nothing", () => {
  assert.equal(moveInOrder(["smol", "default"], "smol", -1), null);
  assert.equal(moveInOrder(["smol", "default"], "default", 1), null);
  assert.equal(moveInOrder(["smol", "default"], "slow", 1), null);
  assert.equal(moveInOrder(["smol", "hidden"], "smol", 1, new Set(["smol"])), null);
});

test("switching a provider on or off adds it once and removes it, keeping the other ids", () => {
  assert.deepEqual(withMember(["a"], "b", true), ["a", "b"]);
  assert.deepEqual(withMember(["a", "b"], "a", true), ["a", "b"]);
  assert.deepEqual(withMember(["a", "b"], "a", false), ["b"]);
  assert.deepEqual(withMember(["a"], "z", false), ["a"]);
});
