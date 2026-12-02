import assert from "node:assert/strict";
import test from "node:test";
import {
  getExpansionPreference,
  setExpansionPreference,
  subscribeExpansionPreference,
  getToolExpansionPreference,
  setAllToolExpansionPreferences,
  setToolExpansionPreference,
} from "./expansion-preference.ts";

function installWindow() {
  const store = new Map();
  const target = new EventTarget();
  const fakeWindow = {
    localStorage: {
      getItem: (key) => store.get(key) ?? null,
      setItem: (key, value) => store.set(key, String(value)),
      removeItem: (key) => store.delete(key),
    },
    addEventListener: target.addEventListener.bind(target),
    removeEventListener: target.removeEventListener.bind(target),
    dispatchEvent: target.dispatchEvent.bind(target),
  };
  globalThis.window = fakeWindow;
  return { fakeWindow, store };
}

test("defaults and legacy thinking preference", () => {
  const { store } = installWindow();
  assert.equal(getExpansionPreference("thinking"), "collapsed");
  assert.equal(getExpansionPreference("tools"), "collapsed");
  assert.equal(getExpansionPreference("process"), "automatic");
  assert.equal(getExpansionPreference("compaction"), "collapsed");
  store.set("frond-thinking-expanded", "true");
  assert.equal(getExpansionPreference("thinking"), "expanded");
  store.set("frond-thinking-expanded", "false");
  assert.equal(getExpansionPreference("thinking"), "collapsed");
  store.set("frond-thinking-expanded", "true");
  setExpansionPreference("thinking", "collapsed");
  assert.equal(getExpansionPreference("thinking"), "collapsed", "new selection overrides legacy preference");
});

test("persists independent modes and notifies subscribers in this and other tabs", () => {
  const { fakeWindow } = installWindow();
  let notifications = 0;
  const unsubscribe = subscribeExpansionPreference(() => notifications++);
  setExpansionPreference("tools", "failed");
  setExpansionPreference("process", "expanded");
  setExpansionPreference("compaction", "expanded");
  assert.equal(getExpansionPreference("tools"), "failed");
  assert.equal(getExpansionPreference("process"), "expanded");
  assert.equal(getExpansionPreference("compaction"), "expanded");
  assert.equal(notifications, 3);
  fakeWindow.dispatchEvent(new Event("storage"));
  assert.equal(notifications, 4);
  unsubscribe();
  setExpansionPreference("tools", "collapsed");
  fakeWindow.dispatchEvent(new Event("storage"));
  assert.equal(notifications, 4);
});

test("rejects invalid modes and stored values", () => {
  const { store } = installWindow();
  store.set("frond-expansion-thinking", "failed");
  store.set("frond-expansion-tools", "automatic");
  store.set("frond-expansion-process", "failed");
  assert.equal(getExpansionPreference("thinking"), "collapsed");
  assert.equal(getExpansionPreference("tools"), "collapsed");
  assert.equal(getExpansionPreference("process"), "automatic");
  setExpansionPreference("compaction", "failed");
  assert.equal(store.has("frond-expansion-compaction"), false);
});

test("storage failures and server rendering use defaults without notifying", () => {
  const { fakeWindow } = installWindow();
  let notifications = 0;
  const unsubscribe = subscribeExpansionPreference(() => notifications++);
  Object.defineProperty(fakeWindow, "localStorage", {
    get() { throw new DOMException("blocked", "SecurityError"); },
  });
  assert.equal(getExpansionPreference("thinking"), "collapsed");
  assert.equal(getExpansionPreference("process"), "automatic");
  assert.doesNotThrow(() => setExpansionPreference("thinking", "expanded"));
  assert.equal(notifications, 0);
  unsubscribe();
  delete globalThis.window;
  assert.equal(getExpansionPreference("thinking"), "collapsed");
  assert.equal(getExpansionPreference("process"), "automatic");
  assert.doesNotThrow(() => setExpansionPreference("thinking", "expanded"));
});

test("a tool follows its own override, else the mode shared by all tools", () => {
  const { store } = installWindow();
  setExpansionPreference("tools", "failed");
  setToolExpansionPreference("read", "collapsed");
  setToolExpansionPreference("edit", "expanded");
  assert.equal(getToolExpansionPreference("read"), "collapsed");
  assert.equal(getToolExpansionPreference("edit"), "expanded");
  assert.equal(getToolExpansionPreference("grep"), "failed", "a tool without an override follows the shared mode");
  assert.equal(getToolExpansionPreference("constructor"), "failed", "object prototype names are not overrides");
  setAllToolExpansionPreferences("expanded");
  assert.equal(getToolExpansionPreference("read"), "expanded", "setting all tools drops their overrides");
  assert.equal(getToolExpansionPreference("grep"), "expanded");
  assert.equal(store.has("frond-expansion-tool-overrides"), false);
});

test("ignores invalid tool overrides", () => {
  const { store } = installWindow();
  store.set("frond-expansion-tool-overrides", JSON.stringify({ read: "automatic", grep: "expanded" }));
  assert.equal(getToolExpansionPreference("read"), "collapsed");
  assert.equal(getToolExpansionPreference("grep"), "expanded");
  setToolExpansionPreference("write", "automatic");
  assert.equal(getToolExpansionPreference("write"), "collapsed");
  store.set("frond-expansion-tool-overrides", "{not json");
  assert.equal(getToolExpansionPreference("grep"), "collapsed");
});
