import assert from "node:assert/strict";
import test from "node:test";
import { Window } from "happy-dom";
import { createJiti } from "jiti";

// The row's shared height observer is created when its module loads, so a controllable one must exist first.
const observed = new Set();
let deliver = () => {};
globalThis.ResizeObserver = class {
  constructor(callback) {
    deliver = (entries) => callback(entries);
  }
  observe(target) { observed.add(target); }
  unobserve(target) { observed.delete(target); }
};

const jiti = createJiti(import.meta.url, { jsx: { runtime: "automatic" }, tsconfigPaths: true });
const { act, createElement } = await jiti.import("react");
const { createRoot } = await jiti.import("react-dom/client");
const { ProcessDetailsGroup } = await jiti.import("./ProcessDetailsGroup.tsx");
const { TranscriptViewportRow } = await jiti.import("./TranscriptViewportRow.tsx");
const { TranscriptRowHeightsProvider, createTranscriptRowHeights } = await jiti.import("@/hooks/useTranscriptRowHeights");
const { useSettling } = await jiti.import("@/hooks/useSettling");
const { setExpansionPreference } = await jiti.import("@/lib/expansion-preference");

const rowHeights = createTranscriptRowHeights();
const cache = rowHeights.cache;
const inTranscript = (row) => createElement(TranscriptRowHeightsProvider, { value: rowHeights }, row);

const realNow = performance.now.bind(performance);
let clock = 0;

function withDom(run) {
  const window = new Window({ url: "http://localhost" });
  const { document } = window;
  const globals = {
    window, document, navigator: window.navigator, Element: window.Element, Event: window.Event,
    getComputedStyle: window.getComputedStyle.bind(window), IS_REACT_ACT_ENVIRONMENT: true,
  };
  const previous = Object.keys(globals).map((key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)]);
  for (const [key, value] of Object.entries(globals)) Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
  performance.now = () => realNow() + clock;
  const host = document.createElement("div");
  host.setAttribute("data-chat-transcript-scroll", "");
  document.body.append(host);
  try {
    return run(host);
  } finally {
    performance.now = realNow;
    clock = 0;
    window.happyDOM.abort();
    for (const [key, descriptor] of previous) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else delete globalThis[key];
    }
  }
}

function mountFold(host, cacheKey) {
  const root = createRoot(host);
  const fold = () => createElement(ProcessDetailsGroup, {
    messageCount: 2, toolCallCount: 1, failureCount: 0, renderDetails: () => createElement("p", null, "details"), t: (key) => key,
  });
  act(() => root.render(inTranscript(createElement(TranscriptViewportRow, { cacheKey, render: fold }))));
  const row = host.querySelector(".transcript-viewport-row");
  const content = row.querySelector(".transcript-viewport-content");
  const report = (height) => act(() => deliver([{ target: content, contentRect: { width: 800, height } }]));
  return { row, content, report, unmount: () => act(() => root.unmount()) };
}

test("a fold opened long after mount does not hold its expanded height when the conversation reopens collapsed", () => {
  withDom((host) => {
    setExpansionPreference("process", "automatic");
    const first = mountFold(host, "fold-opened-late");
    first.report(40);
    assert.equal(first.content.querySelector('[data-transcript-fold="collapsed"]') !== null, true);

    clock = 60_000;
    act(() => first.content.querySelector("button").click());
    assert.equal(first.content.querySelector('[data-transcript-fold="expanded"]') !== null, true);
    first.report(640);
    assert.equal(cache.getRowHeight("fold-opened-late~open"), 640);
    assert.equal(cache.getRowHeight("fold-opened-late"), 40);
    assert.equal(cache.getRowSettleAge("fold-opened-late~open"), 0);
    first.unmount();

    clock = 0;
    const reopened = mountFold(host, "fold-opened-late");
    assert.equal(reopened.content.querySelector('[data-transcript-fold="collapsed"]') !== null, true);
    assert.equal(reopened.row.style.minHeight, "");
    reopened.unmount();
  });
});

test("a fold the reader opens soon after mount does not count as settling content", () => {
  withDom((host) => {
    setExpansionPreference("process", "automatic");
    const first = mountFold(host, "fold-opened-fast");
    first.report(40);
    clock = 800;
    act(() => first.content.querySelector("button").click());
    first.report(640);
    assert.equal(cache.getRowSettleAge("fold-opened-fast~open"), 0);
    first.unmount();

    const reopened = mountFold(host, "fold-opened-fast");
    assert.equal(reopened.row.style.minHeight, "");
    reopened.unmount();
  });
});

test("a held height applies to an expanded fold but never to one that mounts collapsed", () => {
  withDom((host) => {
    // A fold that settled late while expanded, then the reader's preference changed to collapsed.
    cache.reportRowHeight("fold-settled", 40, 0);
    cache.reportRowHeight("fold-settled", 640, 400);
    assert.equal(cache.getRowSettleAge("fold-settled"), 400);

    setExpansionPreference("process", "collapsed");
    const collapsed = mountFold(host, "fold-settled");
    assert.equal(collapsed.row.style.minHeight, "");
    collapsed.unmount();

    setExpansionPreference("process", "expanded");
    const expanded = mountFold(host, "fold-settled");
    assert.equal(expanded.row.style.minHeight, "640px");
    act(() => expanded.content.querySelector("button").click());
    assert.equal(expanded.row.style.minHeight, "");
    expanded.unmount();
  });
});

test("content mounts near the viewport and stays until its row is far outside it", () => {
  withDom((host) => {
    const observers = [];
    globalThis.IntersectionObserver = class {
      constructor(callback, { rootMargin }) { observers.push({ callback, rootMargin }); }
      observe() {}
      unobserve() {}
    };
    try {
      const root = createRoot(host);
      act(() => root.render(inTranscript(createElement(TranscriptViewportRow, { cacheKey: "far-row", render: () => createElement("p", null, "details") }))));
      const row = host.querySelector(".transcript-viewport-row");
      const [mountObserver, keepObserver] = [...observers].sort((a, b) => parseInt(a.rootMargin) - parseInt(b.rootMargin));
      const report = (observer, isIntersecting) => act(() => observer.callback([{ target: row, isIntersecting }]));
      assert.equal(row.querySelector("p"), null);

      report(keepObserver, true);
      assert.equal(row.querySelector("p"), null, "inside the keep margin alone does not mount");
      report(mountObserver, true);
      assert.ok(row.querySelector("p"));
      report(mountObserver, false);
      assert.ok(row.querySelector("p"), "leaving the mount margin keeps the content");
      report(keepObserver, false);
      assert.equal(row.querySelector("p"), null);
      act(() => root.unmount());
    } finally {
      delete globalThis.IntersectionObserver;
    }
  });
});

test("content holding selected text stays mounted outside the viewport until the selection ends", () => {
  withDom((host) => {
    const observers = [];
    globalThis.IntersectionObserver = class {
      constructor(callback, { rootMargin }) { observers.push({ callback, rootMargin }); }
      observe() {}
      unobserve() {}
    };
    try {
      const root = createRoot(host);
      act(() => root.render(inTranscript(createElement(TranscriptViewportRow, { cacheKey: "selected-row", render: () => createElement("p", null, "details") }))));
      const row = host.querySelector(".transcript-viewport-row");
      const [mountObserver, keepObserver] = [...observers].sort((a, b) => parseInt(a.rootMargin) - parseInt(b.rootMargin));
      const report = (observer, isIntersecting) => act(() => observer.callback([{ target: row, isIntersecting }]));
      const select = (change) => act(change);
      report(mountObserver, true);

      select(() => window.getSelection().selectAllChildren(row.querySelector("p")));
      report(keepObserver, false);
      assert.ok(row.querySelector("p"), "selected text is not unmounted");

      select(() => window.getSelection().removeAllRanges());
      report(keepObserver, false);
      assert.equal(row.querySelector("p"), null, "the row unmounts once the selection is gone");
      act(() => root.unmount());
    } finally {
      delete globalThis.IntersectionObserver;
    }
  });
});

test("a card that announced it is settling keeps its row mounted outside the viewport, and its height is stored when it settles", () => {
  withDom((host) => {
    const observers = [];
    globalThis.IntersectionObserver = class {
      constructor(callback, { rootMargin }) { observers.push({ callback, rootMargin }); }
      observe() {}
      unobserve() {}
    };
    try {
      let pending = true;
      const Card = () => {
        const ref = useSettling(pending);
        return createElement("p", { ref }, "card");
      };
      const root = createRoot(host);
      const show = () => act(() => root.render(inTranscript(createElement(TranscriptViewportRow, { cacheKey: "settling-row", render: () => createElement(Card) }))));
      show();
      const row = host.querySelector(".transcript-viewport-row");
      const [mountObserver, keepObserver] = [...observers].sort((a, b) => parseInt(a.rootMargin) - parseInt(b.rootMargin));
      const report = (observer, isIntersecting) => act(() => observer.callback([{ target: row, isIntersecting }]));
      report(keepObserver, true);
      report(mountObserver, true);
      row.querySelector(".transcript-viewport-content").getBoundingClientRect = () => ({ width: 800, height: 123 });

      report(mountObserver, false);
      report(keepObserver, false);
      assert.ok(row.querySelector("p"), "a pending card keeps the row mounted past the keep margin");

      pending = false;
      show();
      assert.equal(cache.getRowHeight("settling-row"), 123);
      assert.equal(row.querySelector("p"), null, "once settled the row unmounts as usual");
      act(() => root.unmount());
    } finally {
      delete globalThis.IntersectionObserver;
    }
  });
});
