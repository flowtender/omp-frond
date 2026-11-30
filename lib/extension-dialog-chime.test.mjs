import assert from "node:assert/strict";
import test from "node:test";
import { extensionDialogChime } from "./extension-dialog-chime.ts";

/** Runs the dialog states a session passes through and returns which of them chimed. */
function chimes(states, enabled = true) {
  let shown = false;
  return states.map((dialogPresent) => {
    const result = extensionDialogChime(shown, dialogPresent, enabled);
    shown = result.shown;
    return result.chime;
  });
}

test("chimes once when a dialog appears on a clear screen", () => {
  assert.deepEqual(chimes([false, true, true, true]), [false, true, false, false]);
});

test("a second dialog that replaces the first stays quiet", () => {
  // The session keeps one dialog: the replacement arrives as another present state with no clear screen between.
  assert.deepEqual(chimes([true, true]), [true, false]);
});

test("chimes again once the screen has been clear", () => {
  assert.deepEqual(chimes([true, false, true]), [true, false, true]);
});

test("stays silent while notifications are off, yet still tracks what is on screen", () => {
  assert.deepEqual(chimes([true, true, false], false), [false, false, false]);
  assert.deepEqual(extensionDialogChime(false, true, false), { chime: false, shown: true });
});
