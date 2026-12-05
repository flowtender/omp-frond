import assert from "node:assert/strict";
import test from "node:test";
import { createJiti } from "jiti";

const jiti = createJiti(import.meta.url);
const { createScrollFollower, followTarget } = await jiti.import("./scroll-follow.ts");

function withAnimationEnvironment(run) {
  let pending = [];
  const saved = ["window", "requestAnimationFrame", "cancelAnimationFrame"].map((key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)]);
  Object.defineProperty(globalThis, "window", { configurable: true, writable: true, value: { matchMedia: () => ({ matches: false }) } });
  Object.defineProperty(globalThis, "requestAnimationFrame", { configurable: true, writable: true, value: (callback) => pending.push(callback) });
  Object.defineProperty(globalThis, "cancelAnimationFrame", { configurable: true, writable: true, value: () => {} });
  // Runs the callbacks queued so far at `time`; callbacks they queue wait for the next frame.
  const runFrame = (time = performance.now()) => {
    const frame = pending;
    pending = [];
    for (const callback of frame) callback(time);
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

const container = () => ({ scrollTop: 100, scrollHeight: 1000, clientHeight: 400, closest: () => ({}), querySelectorAll: () => [] });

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

test("a glide never moves back while the target holds still, even when the frame clock reads earlier than the follow call", () => {
  withAnimationEnvironment((runFrame) => {
    const follower = createScrollFollower();
    const element = container();
    follower.follow(element);
    // A frame timestamp is the vsync time, which a busy main thread leaves behind the clock follow() read.
    const start = performance.now() - 30;
    const tops = [];
    for (let frame = 0; frame < 120; frame++) {
      runFrame(start + frame * 16);
      tops.push(element.scrollTop);
    }
    assert.ok(tops.every((top, index) => top >= (tops[index - 1] ?? 100)), `scrollTop went backwards: ${tops.join(", ")}`);
    assert.equal(tops.at(-1), 600);
  });
});

test("each follower write claims the one scroll event it causes, and a cancel drops an unclaimed write", () => {
  withAnimationEnvironment((runFrame) => {
    const follower = createScrollFollower();
    const element = container();
    follower.follow(element);
    runFrame(performance.now() + 16);
    const written = element.scrollTop;
    assert.ok(written > 100);
    assert.equal(follower.claimScroll(written), true);
    assert.equal(follower.claimScroll(written), false, "a second event at the same offset is someone else's");

    runFrame(performance.now() + 32);
    assert.equal(follower.claimScroll(element.scrollTop - 40), false, "an offset the follower did not write is not claimed");
    follower.cancel();
    assert.equal(follower.claimScroll(element.scrollTop), false);
  });
});

const withMarks = ({ cursorBottom, stopTop, stop = {} }) => ({
  ...container(),
  getBoundingClientRect: () => ({ top: 50 }),
  querySelectorAll: (selector) => {
    if (selector === "[data-follow-cursor]" && cursorBottom !== undefined) return [{ getBoundingClientRect: () => ({ bottom: cursorBottom }) }];
    if (selector === "[data-follow-stop]" && stopTop !== undefined) return [Object.assign(stop, { getBoundingClientRect: () => ({ top: stopTop }) })];
    return [];
  },
});

test("a follow with no marks ends at the bottom", () => {
  assert.deepEqual(followTarget(container()), { top: 600, stop: null });
});

test("an edit cursor above the bottom ends the follow just below it, in container coordinates", () => {
  // Cursor sits 300px into the visible area (viewport y 350, container top 50) with scrollTop 100: content y 400.
  assert.equal(followTarget(withMarks({ cursorBottom: 350 })).top, 400 + 24 - 400);
});

test("an edit cursor never moves the follow past the bottom or above the top", () => {
  assert.equal(followTarget(withMarks({ cursorBottom: 5000 })).top, 600);
  assert.equal(followTarget(withMarks({ cursorBottom: -5000 })).top, 0);
});

test("a reply whose top would pass the viewport top ends the follow with its top 16px below it", () => {
  const stop = {};
  // Top at viewport y 350, container top 50, scrollTop 100: content y 400, less the 16px inset.
  assert.deepEqual(followTarget(withMarks({ stopTop: 350, stop })), { top: 384, stop });
});

test("a reply that still fits below the viewport top does not limit the follow, and a stop already held never does", () => {
  assert.deepEqual(followTarget(withMarks({ stopTop: 800 })), { top: 600, stop: null });
  const stop = {};
  assert.deepEqual(followTarget(withMarks({ stopTop: 350, stop }), stop), { top: 600, stop: null });
});

test("a follow that reaches a reply's top reports it once, and later follows go on to the bottom", () => {
  let stops = 0;
  const follower = createScrollFollower({ onStop: () => { stops++; } });
  const element = { ...withMarks({ stopTop: 350 }), closest: () => null };
  follower.follow(element);
  assert.equal(element.scrollTop, 384);
  assert.equal(stops, 1);
  follower.follow(element);
  assert.equal(element.scrollTop, 600);
  assert.equal(stops, 1);
});
