import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  ExpansionScopeProvider,
  setExpansionPreference,
  useExpansionPreference,
  useToolExpansionPreference,
  useToolExpansionPreferences,
} from "./expansion-preference.ts";
import { isSubagentExpanded, setSubagentExpanded } from "./subagent-expansion.ts";

function installWindow() {
  const store = new Map();
  const target = new EventTarget();
  globalThis.window = {
    localStorage: {
      getItem: (key) => store.get(key) ?? null,
      setItem: (key, value) => store.set(key, String(value)),
      removeItem: (key) => store.delete(key),
    },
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

test("a scope replaces the expansion modes only inside it", () => {
  installWindow();
  assert.equal(render({ thinking: "expanded", tools: "expanded" }), "<span>expanded,expanded,expanded,expanded</span>");
  // Server rendering reads the defaults: everything collapsed, and no tool names resolved yet.
  assert.equal(render(), "<span>collapsed,collapsed,,</span>");
});

test("a scope that omits a kind leaves that kind on the browser-wide preference", () => {
  installWindow();
  assert.equal(render({ tools: "expanded" }), "<span>collapsed,expanded,expanded,expanded</span>");
});

test("subagent transcripts open everything until the user closes a kind, independent of the main chat", () => {
  installWindow();
  setExpansionPreference("thinking", "collapsed");
  assert.equal(isSubagentExpanded("thinking"), true);
  setSubagentExpanded("thinking", false);
  assert.equal(isSubagentExpanded("thinking"), false);
  assert.equal(isSubagentExpanded("tools"), true);
  setSubagentExpanded("thinking", true);
  assert.equal(isSubagentExpanded("thinking"), true);
});
