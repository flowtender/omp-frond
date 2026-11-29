import assert from "node:assert/strict";
import test from "node:test";
import { createJiti } from "jiti";

const jiti = createJiti(import.meta.url);
const { createScrollFollower } = await jiti.import("./scroll-follow.ts");

function withAnimationEnvironment(run) {
  let pending = [];
  const saved = ["window", "requestAnimationFrame", "cancelAnimationFrame"].map((key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)]);
  Object.defineProperty(globalThis, "window", { configurable: true, writable: true, value: { matchMedia: () => ({ matches: false }) } });
  Object.defineProperty(globalThis, "requestAnimationFrame", { configurable: true, writable: true, value: (callback) => pending.push(callback) });
  Object.defineProperty(globalThis, "cancelAnimationFrame", { configurable: true, writable: true, value: () => {} });
  // Runs the callbacks queued so far; callbacks they queue wait for the next frame.
  const runFrame = () => {
    const frame = pending;
    pending = [];
    for (const callback of frame) callback(performance.now());
  };
  try {
    return run(runFrame);
  } finally {
    for (const [key, descriptor] of saved) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else delete globalThis[key];
    }
  }
}

const container = () => ({ scrollTop: 100, scrollHeight: 1000, clientHeight: 400, closest: () => ({}) });

test("the follow after snapNextFollow lands on the bottom at once, and a later one glides", () => {
  withAnimationEnvironment(() => {
    const follower = createScrollFollower();
    follower.snapNextFollow();
    const element = container();
    follower.follow(element);
    assert.equal(element.scrollTop, 600);

    element.scrollHeight = 2000;
    follower.follow(element);
    assert.equal(element.scrollTop, 600, "the second follow starts a glide instead of jumping");
  });
});

test("a snap request nobody used lapses after the first paint", () => {
  withAnimationEnvironment((runFrame) => {
    const follower = createScrollFollower();
    follower.snapNextFollow();
    runFrame();
    runFrame();
    const element = container();
    follower.follow(element);
    assert.equal(element.scrollTop, 100, "an idle session's first run glides");
  });
});

test("a snap requested and used within the first frames still snaps", () => {
  withAnimationEnvironment((runFrame) => {
    const follower = createScrollFollower();
    follower.snapNextFollow();
    runFrame();
    const element = container();
    follower.follow(element);
    assert.equal(element.scrollTop, 600);
  });
});

test("without snapNextFollow the first follow glides", () => {
  withAnimationEnvironment(() => {
    const follower = createScrollFollower();
    const element = container();
    follower.follow(element);
    assert.equal(element.scrollTop, 100);
  });
});
