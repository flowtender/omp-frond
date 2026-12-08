import assert from "node:assert/strict";
import test from "node:test";
import { todoCallTitle } from "./todo-display.ts";

const t = (key, params) => `${key}:${params?.count ?? ""}`;

test("a new list is titled by its phases", () => {
  assert.equal(todoCallTitle({ op: "init", list: [{ phase: "Plan", items: ["a"] }, { phase: "Build", items: ["b", "c"] }] }, t), "Plan, Build");
  assert.equal(todoCallTitle({ op: "init", items: ["a", "b"] }, t), "chat.todoTaskCount:2");
});

test("a malformed phase list falls back to the flat task count", () => {
  assert.equal(todoCallTitle({ op: "init", list: '[{"phase":"Plan"}]' }, t), "chat.todoTaskCount:0");
  assert.equal(todoCallTitle({ op: "init", list: { length: 1 }, items: ["a"] }, t), "chat.todoTaskCountOne:1");
  assert.equal(todoCallTitle({ op: "init", list: [], items: ["a", "b"] }, t), "chat.todoTaskCount:2");
  assert.equal(todoCallTitle({ op: "init", list: [null, { phase: {} }], items: ["a"] }, t), "chat.todoTaskCountOne:1");
});

test("a phase list keeps the valid names in order despite malformed entries", () => {
  const list = [null, { phase: "Plan" }, "not a phase record", { phase: 2 }, { phase: "" }, { phase: "Build" }];
  assert.equal(todoCallTitle({ ops: [{ op: "init", list }, { op: "start", task: "a" }] }, t), "Plan, Build · start a");
});

test("an update names the task it changes", () => {
  assert.equal(todoCallTitle({ op: "done", task: "Write tests" }, t), "✓\u00a0Write tests");
  assert.equal(todoCallTitle({ op: "start", task: "Ship it" }, t), "start Ship it");
  assert.equal(todoCallTitle({ op: "done", task: ["a", "b", "c"] }, t), "✓\u00a0a · ✓\u00a0b · ✓\u00a0c", "a wrapped title never strands the check from its name");
  assert.equal(todoCallTitle({ op: "done", items: ["only"] }, t), "✓\u00a0only", "done accepts items in place of task");
});

test("append names its phase and how many tasks it adds", () => {
  assert.equal(todoCallTitle({ op: "append", phase: "Build", items: ["x", "y"] }, t), "append Build · chat.todoTaskCount:2");
  assert.equal(todoCallTitle({ op: "append", items: ["x"] }, t), "append chat.todoTaskCountOne:1");
});

test("a legacy ops batch joins its titles; input without an op gives nothing", () => {
  assert.equal(todoCallTitle({ ops: [{ op: "done", task: "a" }, { op: "start", task: "b" }] }, t), "✓\u00a0a · start b");
  assert.equal(todoCallTitle({ op: "view" }, t), "view");
  assert.equal(todoCallTitle(undefined, t), "");
  assert.equal(todoCallTitle({}, t), "");
});
