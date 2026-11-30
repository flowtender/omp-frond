import assert from "node:assert/strict";
import test from "node:test";
import { attentionNotification, completionNotification } from "./session-notifications.ts";

const translate = (key) => `t(${key})`;
const away = { visibilityState: "hidden", hasFocus: () => false };
const unfocused = { visibilityState: "visible", hasFocus: () => false };
const watching = { visibilityState: "visible", hasFocus: () => true };
const session = { id: "s1", name: "Refactor auth" };
const subagent = { id: "s2", relation: { kind: "subagent", parentSessionId: "s1", profile: "explore", description: "", status: "running" } };
const request = (fields) => ({ type: "extension_ui_request", id: "r1", ...fields });

test("a finished run notifies a page the user is not looking at, tagged by session", () => {
  for (const state of [away, unfocused]) {
    assert.deepEqual(completionNotification({ aborted: false }, session, translate, state), {
      title: "Refactor auth",
      body: "t(i18n.taskFinished)",
      tag: "pi-session-complete:s1",
    });
  }
});

test("a finished run with no session record uses the generic title and tag", () => {
  assert.deepEqual(completionNotification({ aborted: false }, null, translate, away), {
    title: "t(i18n.sessionComplete)",
    body: "t(i18n.taskFinished)",
    tag: "pi-session-complete",
  });
  assert.equal(completionNotification({ aborted: false }, { id: "s3" }, translate, away).title, "t(i18n.sessionComplete)");
});

test("a stopped run, a subagent's run and a watched page raise no completion notification", () => {
  assert.equal(completionNotification({ aborted: true }, session, translate, away), null);
  assert.equal(completionNotification({ aborted: false }, subagent, translate, away), null);
  assert.equal(completionNotification({ aborted: false }, session, translate, watching), null);
});

test("a blocking request notifies once per request id, saying what it waits for", () => {
  const notified = new Set();
  const confirm = request({ method: "confirm", title: "Delete the file?", message: "" });
  assert.deepEqual(attentionNotification(confirm, session, notified, translate, away), {
    title: "t(i18n.attentionNeeded)",
    body: "Delete the file?",
    tag: "pi-extension-ui:r1",
  });
  assert.equal(attentionNotification(confirm, session, notified, translate, away), null, "a request already announced stays quiet");
  assert.equal(attentionNotification({ ...confirm, id: "r2" }, session, notified, translate, away).tag, "pi-extension-ui:r2");

  assert.equal(attentionNotification(request({ id: "c1", method: "custom" }), session, notified, translate, away).body, "t(i18n.extensionInputNeeded)");
  assert.equal(attentionNotification(request({ id: "f1", method: "form" }), session, notified, translate, away).body, "t(chat.agentQuestion)");
});

test("requests that block nothing, and subagent sessions, never notify", () => {
  const notified = new Set();
  assert.equal(attentionNotification(request({ method: "notify", message: "done" }), session, notified, translate, away), null);
  assert.equal(attentionNotification(request({ id: "c2", method: "custom", closed: true }), session, notified, translate, away), null);
  assert.equal(attentionNotification(request({ method: "confirm", title: "?", message: "" }), subagent, notified, translate, away), null);
  assert.equal(notified.size, 0);
});

test("a request hidden behind the focused page is not claimed, so it can notify once focus is lost", () => {
  const notified = new Set();
  const confirm = request({ method: "confirm", title: "Continue?", message: "" });
  assert.equal(attentionNotification(confirm, session, notified, translate, watching), null);
  assert.equal(notified.size, 0);
  assert.equal(attentionNotification(confirm, session, notified, translate, unfocused).title, "t(i18n.attentionNeeded)");
});
