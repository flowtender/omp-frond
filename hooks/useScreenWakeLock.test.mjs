import assert from "node:assert/strict";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { createJiti } from "jiti";

// The hook runs against React stand-ins, a fake document and a fake navigator.wakeLock
// whose sentinels the test can release the way a browser does when the page is hidden.
const shimPath = fileURLToPath(new URL("./__fixtures__/react-hook-shim.mjs", import.meta.url));
const jiti = createJiti(import.meta.url, { tsconfigPaths: true, alias: { react: shimPath } });
const { renderHook } = await import(shimPath);
const { useScreenWakeLock } = await jiti.import("./useScreenWakeLock.ts");

const flush = () => new Promise((resolve) => setImmediate(resolve));

let sentinels;
let requests;
let listeners;
let document;

function installBrowser({ refuse = false } = {}) {
  sentinels = [];
  requests = 0;
  listeners = new Set();
  document = {
    visibilityState: "visible",
    addEventListener: (_type, listener) => listeners.add(listener),
    removeEventListener: (_type, listener) => listeners.delete(listener),
  };
  globalThis.document = document;
  Object.defineProperty(globalThis, "navigator", {
    configurable: true,
    value: {
      wakeLock: {
        async request(type) {
          requests++;
          assert.equal(type, "screen");
          if (refuse) throw new DOMException("denied", "NotAllowedError");
          const releaseListeners = [];
          const sentinel = {
            released: false,
            addEventListener: (_type, listener) => releaseListeners.push(listener),
            async release() { this.released = true; },
            // What a browser does when the page goes hidden.
            drop() { this.released = true; releaseListeners.forEach((listener) => listener()); },
          };
          sentinels.push(sentinel);
          return sentinel;
        },
      },
    },
  });
}

function setVisibility(state) {
  document.visibilityState = state;
  listeners.forEach((listener) => listener());
}

test.afterEach(() => {
  delete globalThis.document;
  delete globalThis.navigator;
});

test("holds a screen lock while active and releases it when the run ends", async () => {
  installBrowser();
  const view = renderHook(({ active }) => useScreenWakeLock(active), { active: true });
  await flush();
  assert.equal(sentinels.length, 1);
  assert.equal(sentinels[0].released, false);
  view.rerender({ active: false });
  await flush();
  assert.equal(sentinels[0].released, true);
  assert.equal(listeners.size, 0);
});

test("asks for nothing while idle", async () => {
  installBrowser();
  renderHook(({ active }) => useScreenWakeLock(active), { active: false });
  await flush();
  assert.equal(requests, 0);
});

test("requests the lock again when the page returns after the browser dropped it", async () => {
  installBrowser();
  renderHook(({ active }) => useScreenWakeLock(active), { active: true });
  await flush();
  setVisibility("hidden");
  sentinels[0].drop();
  await flush();
  assert.equal(requests, 1, "no request while hidden");
  setVisibility("visible");
  await flush();
  assert.equal(requests, 2);
  assert.equal(sentinels[1].released, false);
});

test("a visibility change while the lock is still held does not stack requests", async () => {
  installBrowser();
  renderHook(({ active }) => useScreenWakeLock(active), { active: true });
  await flush();
  setVisibility("visible");
  await flush();
  assert.equal(requests, 1);
});

test("a lock granted after the run already ended is released", async () => {
  installBrowser();
  const view = renderHook(({ active }) => useScreenWakeLock(active), { active: true });
  view.rerender({ active: false });
  await flush();
  assert.equal(sentinels.length, 1);
  assert.equal(sentinels[0].released, true);
});

test("a refused request or a missing API leaves the page working", async () => {
  installBrowser({ refuse: true });
  renderHook(({ active }) => useScreenWakeLock(active), { active: true });
  await flush();
  assert.equal(requests, 1);
  Object.defineProperty(globalThis, "navigator", { configurable: true, value: {} });
  renderHook(({ active }) => useScreenWakeLock(active), { active: true });
  await flush();
});
