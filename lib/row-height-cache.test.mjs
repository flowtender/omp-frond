import assert from "node:assert/strict";
import test from "node:test";
import { createJiti } from "jiti";

const jiti = createJiti(import.meta.url);
const rowHeights = await jiti.import("./row-height-cache.ts");
// One transcript's cache beside the module's store, estimator and constants, as the tests below share them.
const cache = { ...rowHeights, ...rowHeights.createRowHeightCache() };
const { getRowHeight, setRowHeight } = cache;

test("a measured height is returned for its key and replaced by a newer one", () => {
  setRowHeight("a", 120);
  assert.equal(getRowHeight("a"), 120);
  setRowHeight("a", 300);
  assert.equal(getRowHeight("a"), 300);
});

test("an empty or detached measurement does not replace a real one", () => {
  setRowHeight("b", 80);
  setRowHeight("b", 0);
  setRowHeight("b", Number.NaN);
  assert.equal(getRowHeight("b"), 80);
});

test("the least recently measured rows are dropped past the cap", () => {
  setRowHeight("old", 10);
  for (let i = 0; i < 4000; i++) setRowHeight(`fill-${i}`, 10);
  assert.equal(getRowHeight("old"), undefined);
  assert.equal(getRowHeight("fill-3999"), 10);
});

test("a report earlier than the row's last settle age is ignored, and a later change moves the settle age", () => {
  cache.reportRowHeight("late", 226, 0);
  cache.reportRowHeight("late", 358, 439);
  assert.equal(getRowHeight("late"), 358);
  assert.equal(cache.getRowSettleAge("late"), 439);

  cache.reportRowHeight("late", 226, 0);
  cache.reportRowHeight("late", 300, 438);
  assert.equal(getRowHeight("late"), 358);

  cache.reportRowHeight("late", 400, 1356);
  assert.equal(getRowHeight("late"), 400);
  assert.equal(cache.getRowSettleAge("late"), 1356);
});

test("a report that leaves the height unchanged does not move the settle age", () => {
  cache.reportRowHeight("steady", 500, 0);
  cache.reportRowHeight("steady", 500.4, 900);
  assert.equal(cache.getRowSettleAge("steady"), 0);
});

test("a change long after mount, or made by the reader, stores the height but drops the settle age", () => {
  cache.reportRowHeight("opened-late", 90, 0);
  cache.reportRowHeight("opened-late", 120, 300);
  assert.equal(cache.getRowSettleAge("opened-late"), 300);
  cache.reportRowHeight("opened-late", 640, cache.MAX_SETTLE_AGE_MS + 1);
  assert.equal(getRowHeight("opened-late"), 640);
  assert.equal(cache.getRowSettleAge("opened-late"), 0);

  cache.reportRowHeight("clicked", 90, 0);
  cache.reportRowHeight("clicked", 120, 300);
  cache.reportRowHeightAfterInteraction("clicked", 90);
  assert.equal(getRowHeight("clicked"), 90);
  assert.equal(cache.getRowSettleAge("clicked"), 0);

  cache.reportRowHeight("clicked-same", 120, 300);
  cache.reportRowHeightAfterInteraction("clicked-same", 120.4);
  assert.equal(cache.getRowSettleAge("clicked-same"), 300);
});

function fakeStore() {
  const saved = new Map();
  return {
    saved,
    load: async (id) => structuredClone(saved.get(id) ?? []),
    save: async (id, layouts) => void saved.set(id, structuredClone(layouts)),
    clear: async () => saved.clear(),
  };
}

const fakeRoot = (width) => ({ querySelector: () => ({ getBoundingClientRect: () => ({ width }) }) });

test("heights measured at one layout come back when the conversation reopens at that layout, not at another", async () => {
  const store = fakeStore();
  cache.configureRowHeightStore(store);

  cache.bindRowHeights("conv-a", fakeRoot(800));
  await cache.rowHeightsReady();
  setRowHeight("a-1", 321);

  cache.bindRowHeights("conv-b", fakeRoot(800));
  await cache.rowHeightsReady();
  assert.equal(getRowHeight("a-1"), undefined);

  cache.bindRowHeights("conv-a", fakeRoot(640));
  await cache.rowHeightsReady();
  assert.equal(getRowHeight("a-1"), undefined);

  cache.bindRowHeights("conv-a", fakeRoot(800));
  await cache.rowHeightsReady();
  assert.equal(getRowHeight("a-1"), 321);
});

test("a height measured at a width other than the stored layout's is refused", async () => {
  cache.configureRowHeightStore(fakeStore());
  cache.bindRowHeights("conv-c", fakeRoot(800));
  await cache.rowHeightsReady();
  assert.equal(cache.layoutAccepts({ width: 800, fontSize: 14 }), true);
  assert.equal(cache.layoutAccepts({ width: 801, fontSize: 14 }), false);
  assert.equal(cache.layoutAccepts({ width: 800, fontSize: 16 }), false);
});

test("with saving switched off nothing is read from or written to the store", async () => {
  const store = fakeStore();
  let calls = 0;
  const { load, save } = store;
  store.load = async (...args) => (calls++, load(...args));
  store.save = async (...args) => (calls++, save(...args));
  cache.configureRowHeightStore(store);
  globalThis.window = { localStorage: { getItem: () => "off" } };
  try {
    cache.bindRowHeights("conv-d", fakeRoot(800));
    await cache.rowHeightsReady();
    setRowHeight("d-1", 200);
    cache.bindRowHeights("conv-e", fakeRoot(800));
    await cache.rowHeightsReady();
    assert.equal(calls, 0);
    assert.equal(store.saved.size, 0);
  } finally {
    delete globalThis.window;
  }
});

test("a stored settle age longer than a row can settle is not loaded, but its height still is", async () => {
  const store = fakeStore();
  store.saved.set("conv-f", [{
    width: 800, fontSize: 14, lastUsed: Date.now(),
    heights: { opened: 900, slow: 300 }, settleAges: { opened: 60_000, slow: 439 },
  }]);
  cache.configureRowHeightStore(store);
  cache.bindRowHeights("conv-f", fakeRoot(800));
  await cache.rowHeightsReady();
  assert.equal(getRowHeight("opened"), 900);
  assert.equal(cache.getRowSettleAge("opened"), 0);
  assert.equal(cache.getRowSettleAge("slow"), 439);
});

test("rows with no measurement are estimated once per layout, and a layout change discards estimates in flight", async () => {
  cache.configureRowHeightStore(fakeStore());
  const requested = [];
  let release;
  cache.configureRowEstimator(async (metrics, rows) => {
    requested.push({ width: metrics.width, keys: rows.map((row) => row.key) });
    await new Promise((resolve) => { release = resolve; });
    return Object.fromEntries(rows.map((row) => [row.key, 500]));
  });
  const rows = ["m-1", "m-2", "m-3", "fold-x"].map((key) => ({ key, blocks: () => [], absorbedKeys: key === "fold-x" ? ["m-3"] : undefined }));

  cache.bindRowHeights("conv-est", fakeRoot(800));
  await cache.rowHeightsReady();
  setRowHeight("m-1", 70);
  setRowHeight("m-3", 90);
  const first = cache.estimateMissingRows(rows);
  await cache.estimateMissingRows(rows);
  assert.deepEqual(requested, [{ width: 800, keys: ["m-2"] }]);
  release();
  await first;
  assert.equal(cache.getRowEstimate("m-2"), 500);
  assert.equal(cache.getRowEstimate("m-1"), undefined);

  const stale = cache.estimateMissingRows([{ key: "m-4", blocks: () => [] }]);
  await new Promise((resolve) => setTimeout(resolve, 0));
  cache.bindRowHeights("conv-est", fakeRoot(640));
  await cache.rowHeightsReady();
  release();
  await stale;
  assert.equal(cache.getRowEstimate("m-2"), undefined);
  assert.equal(cache.getRowEstimate("m-4"), undefined);
});

test("two transcripts on screen keep their own conversations' heights", async () => {
  rowHeights.configureRowHeightStore(fakeStore());
  const chat = rowHeights.createRowHeightCache();
  const peek = rowHeights.createRowHeightCache();
  chat.bindRowHeights("chat", fakeRoot(800));
  await chat.rowHeightsReady();
  chat.setRowHeight("row", 400);

  peek.bindRowHeights("subagent", fakeRoot(360));
  await peek.rowHeightsReady();
  peek.setRowHeight("row", 900);

  assert.equal(chat.getRowHeight("row"), 400);
  assert.equal(peek.getRowHeight("row"), 900);
  assert.equal(chat.layoutAccepts({ width: 800, fontSize: 14 }), true, "the peek's narrower column does not move the chat's layout");
});

test("after every stored height is deleted, a cache saves only the layout on screen, on its next change", async () => {
  const store = fakeStore();
  store.saved.set("conv-g", [
    { width: 640, fontSize: 14, lastUsed: Date.now(), heights: { narrow: 50 } },
    { width: 800, fontSize: 14, lastUsed: Date.now(), heights: { wide: 60 } },
  ]);
  rowHeights.configureRowHeightStore(store);
  const own = rowHeights.createRowHeightCache();
  own.bindRowHeights("conv-g", fakeRoot(800));
  await own.rowHeightsReady();

  await rowHeights.clearStoredRowHeights();
  await own.saveRowHeights();
  assert.equal(store.saved.size, 0, "nothing pending is written back right after the deletion");

  own.setRowHeight("wide", 70);
  await own.saveRowHeights();
  assert.deepEqual(store.saved.get("conv-g").map((layout) => [layout.width, layout.heights]), [[800, { wide: 70 }]]);
});
