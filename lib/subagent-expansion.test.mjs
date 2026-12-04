import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  ExpansionScopeProvider,
  getExpansionPreference,
  setExpansionPreference,
  useExpansionPreference,
  useToolExpansionPreference,
  useToolExpansionPreferences,
} from "./expansion-preference.ts";
import { isSubagentExpanded, setSubagentExpanded, useSubagentExpansion } from "./subagent-expansion.ts";

function createStorage() {
  const store = new Map();
  return {
    getItem: (key) => store.get(key) ?? null,
    setItem: (key, value) => store.set(key, String(value)),
  };
}

function installWindow(t, localStorage = createStorage()) {
  const previous = Object.getOwnPropertyDescriptor(globalThis, "window");
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, "window", previous);
    else delete globalThis.window;
  });
  const target = new EventTarget();
  globalThis.window = {
    localStorage,
    addEventListener: (...args) => target.addEventListener(...args),
    removeEventListener: (...args) => target.removeEventListener(...args),
    dispatchEvent: (event) => target.dispatchEvent(event),
  };
}

function Probe() {
  const thinking = useExpansionPreference("thinking");
  const bash = useToolExpansionPreference("bash");
  const [read, edit] = useToolExpansionPreferences(["read", "edit"]);
  return createElement("span", null, [thinking, bash, read, edit].join(","));
}

const render = (scope) => renderToStaticMarkup(
  scope ? createElement(ExpansionScopeProvider, { value: scope }, createElement(Probe)) : createElement(Probe),
);

test("a scope replaces the expansion modes only inside it", (t) => {
  installWindow(t);
  assert.equal(render({ thinking: "expanded", tools: "expanded" }), "<span>expanded,expanded,expanded,expanded</span>");
  // Server rendering reads the defaults: everything collapsed, and no tool names resolved yet.
  assert.equal(render(), "<span>collapsed,collapsed,,</span>");
});

test("a scope that omits a kind leaves that kind on the browser-wide preference", (t) => {
  installWindow(t);
  assert.equal(render({ tools: "expanded" }), "<span>collapsed,expanded,expanded,expanded</span>");
});

test("unset subagent kinds stay collapsed regardless of the main chat preferences", (t) => {
  installWindow(t);
  for (const kind of ["thinking", "tools", "compaction"]) {
    setExpansionPreference(kind, "expanded");
    assert.equal(isSubagentExpanded(kind), false, kind);
  }
});

test("subagent kinds round-trip independent choices through browser storage", (t) => {
  installWindow(t);
  setSubagentExpanded("thinking", true);
  assert.equal(isSubagentExpanded("tools"), false);
  assert.equal(isSubagentExpanded("compaction"), false);
  setSubagentExpanded("tools", true);
  setSubagentExpanded("tools", false);
  setSubagentExpanded("compaction", true);

  assert.equal(isSubagentExpanded("thinking"), true);
  assert.equal(isSubagentExpanded("tools"), false);
  assert.equal(isSubagentExpanded("compaction"), true);
  setExpansionPreference("tools", "expanded");
  assert.equal(isSubagentExpanded("tools"), false);
  assert.equal(getExpansionPreference("thinking"), "collapsed");
  assert.equal(getExpansionPreference("compaction"), "collapsed");
});

test("the subagent transcript renders collapsed before reading browser preferences", () => {
  function SubagentProbe() {
    const { scope } = useSubagentExpansion();
    return createElement("span", null, [scope.thinking, scope.tools, scope.compaction].join(","));
  }
  assert.equal(renderToStaticMarkup(createElement(SubagentProbe)), "<span>collapsed,collapsed,collapsed</span>");
});

test("unreadable subagent preferences fall back to collapsed", (t) => {
  const unavailable = () => { throw new Error("Storage unavailable"); };
  installWindow(t, { getItem: unavailable, setItem: unavailable });
  setSubagentExpanded("thinking", true);
  for (const kind of ["thinking", "tools", "compaction"]) {
    assert.equal(isSubagentExpanded(kind), false, kind);
  }
});
