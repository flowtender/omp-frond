import assert from "node:assert/strict";
import test from "node:test";
import { findTextSpans } from "./find-highlights.ts";

const matcher = (needle) => new RegExp(needle, "i");

test("a match inside one text is one span within that text", () => {
  assert.deepEqual(findTextSpans(["say Hello, hello"], matcher("hello")), [
    { startNode: 0, startOffset: 4, endNode: 0, endOffset: 9 },
    { startNode: 0, startOffset: 11, endNode: 0, endOffset: 16 },
  ]);
});

test("a match split across markdown spans or syntax tokens is one span from the first text to the last", () => {
  assert.deepEqual(findTextSpans(["const wid", "get", " = 1"], matcher("widget")), [
    { startNode: 0, startOffset: 6, endNode: 1, endOffset: 3 },
  ]);
  assert.deepEqual(findTextSpans(["a", "b", "c"], matcher("abc")), [
    { startNode: 0, startOffset: 0, endNode: 2, endOffset: 1 },
  ]);
});

test("a match ends in the text holding its last character, even where the next text starts", () => {
  assert.deepEqual(findTextSpans(["foo", "", "bar"], matcher("foo")), [
    { startNode: 0, startOffset: 0, endNode: 0, endOffset: 3 },
  ]);
  assert.deepEqual(findTextSpans(["foo", "", "bar"], matcher("bar")), [
    { startNode: 2, startOffset: 0, endNode: 2, endOffset: 3 },
  ]);
});

test("a long block's spans are capped", () => {
  assert.equal(findTextSpans(["x".repeat(5000)], matcher("x")).length, 500);
});
