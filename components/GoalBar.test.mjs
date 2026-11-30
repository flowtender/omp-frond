import assert from "node:assert/strict";
import test from "node:test";
import { Window } from "happy-dom";
import { createJiti } from "jiti";

const jiti = createJiti(import.meta.url, { jsx: { runtime: "automatic" }, tsconfigPaths: true });
const { act, createElement } = await jiti.import("react");
const { createRoot } = await jiti.import("react-dom/client");
const { GoalBar } = await jiti.import("./GoalBar.tsx");

const MESSAGES = {
  "chat.goalLabel": "Goal",
  "chat.goalPaused": "paused",
  "chat.goalBudgetLeft": "{left} left",
  "chat.goalTokensUsed": "{used} used",
};
const t = (key, params = {}) => MESSAGES[key].replace(/\{(\w+)\}/g, (_, name) => String(params[name]));

const goal = (overrides = {}) => ({
  objective: "ship the release",
  status: "active",
  enabled: true,
  tokensUsed: 1200,
  timeUsedSeconds: 90,
  ...overrides,
});

/** The bar's visible text pieces, in order, for one goal. */
function render(value) {
  const window = new Window({ url: "http://localhost" });
  const previous = ["window", "document", "IS_REACT_ACT_ENVIRONMENT"].map((key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)]);
  for (const [key, v] of [["window", window], ["document", window.document], ["IS_REACT_ACT_ENVIRONMENT", true]]) {
    Object.defineProperty(globalThis, key, { configurable: true, writable: true, value: v });
  }
  try {
    const host = window.document.createElement("div");
    window.document.body.append(host);
    const root = createRoot(host);
    act(() => root.render(createElement(GoalBar, { goal: value, t })));
    const parts = [...host.querySelectorAll("span")].map((span) => span.textContent);
    const empty = host.childNodes.length === 0;
    act(() => root.unmount());
    return { parts, empty };
  } finally {
    window.happyDOM.abort();
    for (const [key, descriptor] of previous) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else delete globalThis[key];
    }
  }
}

test("nothing is shown while the session has no goal", () => {
  assert.equal(render(null).empty, true);
});

test("an active goal shows its objective, state and the tokens used so far", () => {
  assert.deepEqual(render(goal()).parts, ["Goal", "ship the release", "active", "1k used"]);
});

test("a goal with a budget shows what is left of it, never below zero", () => {
  assert.equal(render(goal({ tokenBudget: 50_000 })).parts.at(-1), "49k left");
  assert.equal(render(goal({ tokenBudget: 1_000 })).parts.at(-1), "0 left");
});

test("a paused goal says paused instead of its status", () => {
  const { parts } = render(goal({ enabled: false, status: "paused" }));
  assert.deepEqual(parts, ["Goal", "ship the release", "paused", "1k used"]);
});
