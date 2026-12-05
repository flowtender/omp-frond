import assert from "node:assert/strict";
import test from "node:test";
import { itemsToSwitch, projectTrustReloadKey } from "./settings-ui-helpers.ts";

const rows = [
  { name: "on", on: true },
  { name: "off", on: false },
  { name: "also-on", on: true },
  { name: "also-off", on: false },
];
const isOn = (row) => row.on;
const names = (items) => items.map((row) => row.name);

test("a group switch targets only the rows not already in the requested state", () => {
  assert.deepEqual(names(itemsToSwitch(rows, true, isOn)), ["off", "also-off"]);
  assert.deepEqual(names(itemsToSwitch(rows, false, isOn)), ["on", "also-on"]);
  assert.deepEqual(itemsToSwitch(rows.filter(isOn), true, isOn), []);
  assert.deepEqual(itemsToSwitch([], false, isOn), []);
});

test("returns the original rows in their order", () => {
  const result = itemsToSwitch(rows, true, isOn);
  assert.equal(result[0], rows[1]);
  assert.equal(result[1], rows[3]);
});

test("the page's trust status reloads a settings panel only when its decision changes", () => {
  const untrusted = { requiresTrust: true, trusted: false, decision: null, inherited: false };
  const trusted = { requiresTrust: true, trusted: true, decision: true, decisionPath: "/repo", inherited: false };
  assert.equal(projectTrustReloadKey(null), "");
  assert.equal(projectTrustReloadKey(undefined), "");
  // A new object with the same decision (the dialog re-reading an unchanged folder) keeps the key.
  assert.equal(projectTrustReloadKey(untrusted), projectTrustReloadKey({ ...untrusted }));
  assert.equal(projectTrustReloadKey(trusted), projectTrustReloadKey({ ...trusted, decisionError: "ignored" }));
  const keys = new Set([
    untrusted,
    trusted,
    { ...trusted, inherited: true, decisionPath: "/" },
    { ...untrusted, decision: false, decisionPath: "/repo" },
    { requiresTrust: false, trusted: true, decision: null, inherited: false },
  ].map(projectTrustReloadKey));
  assert.equal(keys.size, 5);
  assert.ok(![...keys].includes(""));
});
