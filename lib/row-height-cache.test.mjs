import assert from "node:assert/strict";
import test from "node:test";
import { createJiti } from "jiti";

const jiti = createJiti(import.meta.url);
const cache = await jiti.import("./row-height-cache.ts");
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
