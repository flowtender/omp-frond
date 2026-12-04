import assert from "node:assert/strict";
import test from "node:test";
import { Window } from "happy-dom";
import { createJiti } from "jiti";

const jiti = createJiti(import.meta.url, { jsx: { runtime: "automatic" }, tsconfigPaths: true });
const { act, createElement } = await jiti.import("react");
const { createRoot } = await jiti.import("react-dom/client");
const {
  isDisplaySettingPath,
  refreshDisplaySettings,
  useDisplaySettings,
  useSyncedDisplaySettings,
} = await jiti.import("./useDisplaySettings.ts");

const response = (data, status = 200) => ({ ok: status < 400, status, json: async () => data });

function deferred() {
  let resolve;
  const promise = new Promise((done) => { resolve = done; });
  return { promise, resolve };
}

/** Runs `run` with a DOM and a scripted `fetch`; `requests` records every URL fetched. */
async function withDom(handler, run) {
  const window = new Window({ url: "http://localhost" });
  const requests = [];
  const globals = {
    window, document: window.document, navigator: window.navigator, IS_REACT_ACT_ENVIRONMENT: true,
    fetch: async (url, init) => {
      requests.push(url);
      return handler(url, init);
    },
  };
  const previous = Object.keys(globals).map((key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)]);
  for (const [key, value] of Object.entries(globals)) Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
  const host = window.document.createElement("div");
  window.document.body.append(host);
  try {
    return await run({ host, requests });
  } finally {
    window.happyDOM.abort();
    for (const [key, descriptor] of previous) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else delete globalThis[key];
    }
  }
}

/** Puts the shared store at known values, whatever an earlier test left in it. */
async function resetStore() {
  await withDom(() => response({ hideThinkingBlock: false, cacheMissMarker: false }), () => refreshDisplaySettings());
}

function mount(host, Component) {
  const root = createRoot(host);
  act(() => root.render(createElement(Component)));
  return { unmount: () => act(() => root.unmount()) };
}

const flags = (settings) => `${settings.hideThinkingBlock}/${settings.cacheMissMarker}`;

test("one refresh updates every component reading the shared store", async () => {
  await resetStore();
  await withDom(() => response({ hideThinkingBlock: true, cacheMissMarker: true }), async ({ host, requests }) => {
    const first = host.ownerDocument.createElement("div");
    const second = host.ownerDocument.createElement("div");
    host.append(first, second);
    const Reader = () => createElement("span", null, flags(useDisplaySettings()));
    const a = createRoot(first);
    const b = createRoot(second);
    act(() => { a.render(createElement(Reader)); b.render(createElement(Reader)); });
    assert.equal(first.textContent, "false/false");
    assert.equal(second.textContent, "false/false");

    await act(() => refreshDisplaySettings());

    assert.deepEqual(requests, ["/api/display-settings"]);
    assert.equal(first.textContent, "true/true");
    assert.equal(second.textContent, "true/true");
    act(() => { a.unmount(); b.unmount(); });
  });
  await resetStore();
});

test("a slower earlier response does not overwrite a newer one", async () => {
  await resetStore();
  const older = deferred();
  const newer = deferred();
  const pending = [older, newer];
  await withDom(() => pending.shift().promise, async ({ host }) => {
    const Reader = () => createElement("span", null, flags(useDisplaySettings()));
    const view = mount(host, Reader);

    const earlier = refreshDisplaySettings();
    const later = refreshDisplaySettings();
    await act(async () => {
      newer.resolve(response({ hideThinkingBlock: true, cacheMissMarker: false }));
      await later;
    });
    assert.equal(host.textContent, "true/false");

    await act(async () => {
      older.resolve(response({ hideThinkingBlock: false, cacheMissMarker: true }));
      await earlier;
    });
    assert.equal(host.textContent, "true/false");
    view.unmount();
  });
  await resetStore();
});

test("an answer equal to the current values does not re-render readers", async () => {
  await resetStore();
  await withDom(() => response({ hideThinkingBlock: false, cacheMissMarker: false }), async ({ host }) => {
    let renders = 0;
    const Reader = () => {
      renders += 1;
      return createElement("span", null, flags(useDisplaySettings()));
    };
    const view = mount(host, Reader);
    const before = renders;
    await act(() => refreshDisplaySettings());
    assert.equal(renders, before);
    view.unmount();
  });
});

test("anything other than a literal true reads as off", async () => {
  await resetStore();
  await withDom(() => response({ hideThinkingBlock: "yes", cacheMissMarker: 1 }), async ({ host }) => {
    const Reader = () => createElement("span", null, flags(useDisplaySettings()));
    const view = mount(host, Reader);
    await act(() => refreshDisplaySettings());
    assert.equal(host.textContent, "false/false");
    view.unmount();
  });
});

test("a failed read rejects and leaves the shown values alone", async () => {
  await resetStore();
  await withDom(() => response({ hideThinkingBlock: true, cacheMissMarker: false }), async ({ host }) => {
    const Reader = () => createElement("span", null, flags(useDisplaySettings()));
    const view = mount(host, Reader);
    await act(() => refreshDisplaySettings());
    assert.equal(host.textContent, "true/false");
    view.unmount();
  });
  await withDom(() => response({ error: "boom" }, 500), async ({ host }) => {
    const Reader = () => createElement("span", null, flags(useDisplaySettings()));
    const view = mount(host, Reader);
    await assert.rejects(() => refreshDisplaySettings(), /Display settings request failed \(500\)/);
    assert.equal(host.textContent, "true/false");
    view.unmount();
  });
  await resetStore();
});

test("the synced hook reads on mount and again when the working directory changes, passing it along", async () => {
  await resetStore();
  await withDom(() => response({ hideThinkingBlock: true, cacheMissMarker: false }), async ({ host, requests }) => {
    let cwd = "/work/a b";
    const Synced = () => createElement("span", null, flags(useSyncedDisplaySettings(cwd)));
    const root = createRoot(host);
    await act(async () => root.render(createElement(Synced)));
    assert.deepEqual(requests, ["/api/display-settings?cwd=%2Fwork%2Fa%20b"]);
    assert.equal(host.textContent, "true/false");

    cwd = "/work/c";
    await act(async () => root.render(createElement(Synced)));
    assert.deepEqual(requests, ["/api/display-settings?cwd=%2Fwork%2Fa%20b", "/api/display-settings?cwd=%2Fwork%2Fc"]);

    cwd = null;
    await act(async () => root.render(createElement(Synced)));
    assert.equal(requests.at(-1), "/api/display-settings");
    act(() => root.unmount());
  });
  await resetStore();
});

test("the synced hook keeps the last known values when the read fails", async () => {
  await resetStore();
  await withDom(() => response({ hideThinkingBlock: true, cacheMissMarker: true }), async ({ host }) => {
    await act(() => refreshDisplaySettings());
    const Synced = () => createElement("span", null, flags(useSyncedDisplaySettings("/work")));
    const view = mount(host, Synced);
    await act(async () => {});
    assert.equal(host.textContent, "true/true");
    view.unmount();
  });
  await withDom(() => response({ error: "down" }, 503), async ({ host }) => {
    const Synced = () => createElement("span", null, flags(useSyncedDisplaySettings("/other")));
    const view = mount(host, Synced);
    await act(async () => {});
    assert.equal(host.textContent, "true/true");
    view.unmount();
  });
  await resetStore();
});

test("only the settings the transcript renders are applied without a reload", () => {
  assert.equal(isDisplaySettingPath("hideThinkingBlock"), true);
  assert.equal(isDisplaySettingPath("display.cacheMissMarker"), true);
  assert.equal(isDisplaySettingPath("theme.dark"), false);
  assert.equal(isDisplaySettingPath("defaultThinkingLevel"), false);
  assert.equal(isDisplaySettingPath("toString"), false);
  assert.equal(isDisplaySettingPath("tui.reactions"), true);
});
