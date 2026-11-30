import assert from "node:assert/strict";
import test from "node:test";

import { closeCustomView, hiddenCustomViewCount, pushCustomView, retainCustomViews, topCustomView } from "./custom-view-stack.ts";

const view = (id, ...lines) => ({ type: "extension_ui_request", id, method: "custom", lines });
const ids = (stack) => stack.map((item) => item.id);

test("the newest view is on top, and closing it returns to the one beneath", () => {
  let stack = [];
  stack = pushCustomView(stack, view("main", "main"));
  stack = pushCustomView(stack, view("overlay", "overlay"));
  assert.equal(topCustomView(stack).id, "overlay");

  stack = closeCustomView(stack, "overlay");
  assert.equal(topCustomView(stack).id, "main");
  assert.equal(topCustomView(closeCustomView(stack, "main")), null);
});

test("a repaint replaces its view in place and does not change which view is on top", () => {
  let stack = pushCustomView(pushCustomView([], view("main", "v1")), view("overlay", "o"));
  stack = pushCustomView(stack, view("main", "v2"));
  assert.deepEqual(ids(stack), ["main", "overlay"]);
  assert.equal(stack[0].lines[0], "v2");
  assert.equal(topCustomView(stack).id, "overlay");
});

test("closing an unknown id or re-pushing the same view keeps the stack's identity", () => {
  const only = view("a", "x");
  const stack = pushCustomView([], only);
  assert.equal(closeCustomView(stack, "missing"), stack);
  assert.equal(pushCustomView(stack, only), stack);
});

test("a reconnect drops views the server closed while the stream was down", () => {
  const stack = [view("a"), view("b"), view("c")];
  assert.deepEqual(ids(retainCustomViews(stack, new Set(["a", "c"]))), ["a", "c"]);
  assert.equal(retainCustomViews(stack, new Set(["a", "b", "c"])), stack);
});

test("the views beneath the shown one are counted as hidden", () => {
  assert.equal(hiddenCustomViewCount([]), 0);
  assert.equal(hiddenCustomViewCount([view("a")]), 0);
  const stack = [view("a"), view("b"), view("c")];
  assert.equal(hiddenCustomViewCount(stack), 2);
  assert.equal(hiddenCustomViewCount(closeCustomView(stack, "c")), 1);
});
