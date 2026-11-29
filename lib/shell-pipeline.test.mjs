import assert from "node:assert/strict";
import test from "node:test";
import { breakShellOperators } from "./shell-pipeline.ts";

test("each && || and | starts an indented line", () => {
  assert.equal(breakShellOperators("a && b || c | d"), "a\n  && b\n  || c\n  | d");
});

test("operators inside quotes or after a backslash stay on the line", () => {
  assert.equal(breakShellOperators(`grep "a|b" 'c && d' e\\|f | wc`), `grep "a|b" 'c && d' e\\|f\n  | wc`);
});

test("a redirect to a clobbering pipe is not a pipeline operator", () => {
  assert.equal(breakShellOperators("echo hi >| out.txt"), "echo hi >| out.txt");
});
