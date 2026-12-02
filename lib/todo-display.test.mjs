import assert from "node:assert/strict";
import test from "node:test";
import { todoCallTitle } from "./todo-display.ts";

const t = (key, params) => `${key}:${params?.count ?? ""}`;

test("a new list is titled by its phases", () => {
  assert.equal(todoCallTitle({ op: "init", list: [{ phase: "Plan", items: ["a"] }, { phase: "Build", items: ["b", "c"] }] }, t), "Plan, Build");
  assert.equal(todoCallTitle({ op: "init", items: ["a", "b"] }, t), "chat.todoTaskCount:2");
});

test("an update names the task it changes", () => {
  assert.equal(todoCallTitle({ op: "done", task: "Write tests" }, t), "done Write tests");
  assert.equal(todoCallTitle({ op: "start", task: "Ship it" }, t), "start Ship it");
  assert.equal(todoCallTitle({ op: "done", task: ["a", "b", "c"] }, t), "done chat.todoTaskCount:3");
  assert.equal(todoCallTitle({ op: "done", items: ["only"] }, t), "done only", "done accepts items in place of task");
});

test("append names its phase and how many tasks it adds", () => {
  assert.equal(todoCallTitle({ op: "append", phase: "Build", items: ["x", "y"] }, t), "append Build · chat.todoTaskCount:2");
  assert.equal(todoCallTitle({ op: "append", items: ["x"] }, t), "append chat.todoTaskCountOne:1");
});

test("a legacy ops batch joins its titles; input without an op gives nothing", () => {
  assert.equal(todoCallTitle({ ops: [{ op: "done", task: "a" }, { op: "start", task: "b" }] }, t), "done a · start b");
  assert.equal(todoCallTitle({ op: "view" }, t), "view");
  assert.equal(todoCallTitle(undefined, t), "");
  assert.equal(todoCallTitle({}, t), "");
});
