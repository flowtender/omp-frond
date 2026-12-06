/**
 * Remembers the last measured height of each row of one transcript by render key, so a row that unmounts or scrolls away gets its real height back as a placeholder.
 * Heights belong to the layout they were measured in (column width and font size) and are persisted per conversation, so reopening one at the same layout starts from real heights.
 * Rows with no measurement at the layout get a text-based estimate from a worker until they mount. Each transcript on screen holds its own cache.
 */

import type { EstimateBlock } from "./row-height-estimate";
import { estimateRowsInWorker, type RowEstimator } from "./row-height-estimator";
import { readPersistRowHeights } from "./optimization-preferences";
import { pruneLayouts, sameLayout, type RowHeightLayout } from "./row-height-layouts";
import { indexedDbRowHeightStore, type RowHeightStore, type RowHeightStoreUsage } from "./row-height-store";

const MAX_ROWS = 4000;
const SETTLE_DELAY_MS = 250;
const SAVE_DELAY_MS = 1000;
/** The longest a row's content is expected to keep settling after it mounts; a later change came from the reader or a live update, not from deferred content. */
export const MAX_SETTLE_AGE_MS = 5000;

type MeasuredLayout = Pick<RowHeightLayout, "width" | "fontSize">;

let store: RowHeightStore = indexedDbRowHeightStore;
let estimator: RowEstimator = estimateRowsInWorker;
/** Counts up when every stored height is deleted, so each cache drops the layouts it read before. */
let storeEpoch = 0;

/** Replaces the in-memory test seam; production uses IndexedDB. */
export function configureRowHeightStore(next: RowHeightStore) {
  store = next;
}

/** Replaces the worker-backed estimator; tests use it to avoid a Worker. */
export function configureRowEstimator(next: RowEstimator) {
  estimator = next;
}

export function getStoredRowHeightUsage(): Promise<RowHeightStoreUsage> {
  return store.usage();
}

/** Deletes every conversation's stored heights; the layouts on screen keep measuring and save again on their next change. */
export async function clearStoredRowHeights() {
  await store.clear();
  storeEpoch++;
}

export function measureLayout(root: Element): MeasuredLayout | null {
  const row = root.querySelector(".transcript-viewport-row");
  const width = row ? Math.round(row.getBoundingClientRect().width) : 0;
  return width > 0 ? { width, fontSize: readFontSize() } : null;
}

export function readFontSize() {
  if (typeof document === "undefined") return 14;
  return parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--chat-content-font-size")) || 14;
}

function readFontFamily() {
  if (typeof document === "undefined") return "sans-serif";
  return getComputedStyle(document.documentElement).fontFamily || "sans-serif";
}

export interface EstimableRow {
  key: string;
  /** Keys of the rows this one replaces; a row whose replaced rows were measured needs no estimate. */
  absorbedKeys?: readonly string[];
  blocks: () => EstimateBlock[];
}

export interface RowHeightCache {
  getRowHeight(key: string): number | undefined;
  hasRowHeight(key: string): boolean;
  getRowSettleAge(key: string): number;
  setRowHeight(key: string, height: number): void;
  reportRowHeight(key: string, height: number, age: number): void;
  reportRowHeightAfterInteraction(key: string, height: number): void;
  reportRowHeightSettled(key: string, height: number): void;
  getBoundRoot(): Element | null;
  getRowEstimate(key: string): number | undefined;
  getRowEstimatesGeneration(): number;
  subscribeRowEstimates(listener: () => void): () => void;
  estimateMissingRows(rows: readonly EstimableRow[]): Promise<void>;
  getRowHeightsGeneration(): number;
  subscribeRowHeights(listener: () => void): () => void;
  rowHeightsReady(): Promise<void>;
  layoutAccepts(layout: MeasuredLayout): boolean;
  bindRowHeights(sessionId: string | undefined, root: Element | null): void;
  requestRowHeightSettle(): void;
  settleRowHeights(): Promise<void>;
  saveRowHeights(): Promise<void>;
  refreshRowHeights(): void;
}

/** One transcript's heights; it holds a conversation's heights once `bindRowHeights` points it at that conversation's scroll container. */
export function createRowHeightCache(): RowHeightCache {
  const heights = new Map<string, number>();
  /** Per row, how long after its content mounted its height last changed; reports earlier than that are transient. */
  const settleAges = new Map<string, number>();
  let bound: { sessionId: string; root: Element } | null = null;
  let layouts: RowHeightLayout[] = [];
  let layoutsEpoch = storeEpoch;
  let active: RowHeightLayout | null = null;
  let activation = 0;
  let ready: Promise<void> = Promise.resolve();
  let generation = 0;
  let settleTimer: ReturnType<typeof setTimeout> | undefined;
  let saveTimer: ReturnType<typeof setTimeout> | undefined;
  let dirty = false;
  const listeners = new Set<() => void>();

  /** Heights computed from a row's text for rows never measured at the current layout; never persisted, dropped with the layout. */
  const estimates = new Map<string, number>();
  const estimating = new Set<string>();
  let estimateEpoch = 0;
  let estimateGeneration = 0;
  const estimateListeners = new Set<() => void>();

  const getRowHeight = (key: string): number | undefined => heights.get(key);
  const getRowSettleAge = (key: string): number => settleAges.get(key) ?? 0;

  function resetEstimates() {
    estimateEpoch++;
    estimates.clear();
    estimating.clear();
  }

  function notify() {
    generation++;
    for (const listener of listeners) listener();
  }

  /** Keeps the most recently measured rows; the oldest measurement is dropped first. */
  function setRowHeight(key: string, height: number) {
    if (!(height > 0)) return;
    heights.delete(key);
    heights.set(key, height);
    if (heights.size > MAX_ROWS) {
      const oldest = heights.keys().next().value!;
      heights.delete(oldest);
      settleAges.delete(oldest);
    }
    if (!active) return;
    dirty = true;
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => void saveRowHeights(), SAVE_DELAY_MS);
  }

  /**
   * Stores a height that changed because the reader acted on the row (opening or closing a fold) or the row was updated live.
   * The settle age described the state the row mounted in, so a changed height drops it instead of holding this height on the next mount.
   */
  function reportRowHeightAfterInteraction(key: string, height: number) {
    if (Math.abs(height - (heights.get(key) ?? 0)) > 1) settleAges.delete(key);
    setRowHeight(key, height);
  }

  async function saveRowHeights() {
    clearTimeout(saveTimer);
    if (layoutsEpoch !== storeEpoch) {
      // Everything stored was deleted: what was read before is gone, and the next change saves the layout on screen.
      layoutsEpoch = storeEpoch;
      layouts = active ? [active] : [];
      dirty = false;
      return;
    }
    if (!dirty || !active || !bound || !readPersistRowHeights()) return;
    dirty = false;
    active.heights = Object.fromEntries(heights);
    active.settleAges = Object.fromEntries(settleAges);
    active.lastUsed = Date.now();
    layouts = pruneLayouts(layouts.filter((layout) => layout === active || Object.keys(layout.heights).length > 0), active, Date.now());
    await store.save(bound.sessionId, layouts);
  }

  function settleRowHeights(): Promise<void> {
    const target = bound;
    const layout = target && measureLayout(target.root);
    if (!target || !layout) return ready;
    if (active && sameLayout(active, layout)) return ready;
    const mine = ++activation;
    ready = (async () => {
      await saveRowHeights();
      const stored = layouts.length ? layouts : readPersistRowHeights() ? await store.load(target.sessionId) : [];
      if (mine !== activation) return;
      layouts = stored;
      layoutsEpoch = storeEpoch;
      active = layouts.find((candidate) => sameLayout(candidate, layout))
        ?? { ...layout, heights: {}, lastUsed: Date.now() };
      if (!layouts.includes(active)) layouts.push(active);
      heights.clear();
      settleAges.clear();
      resetEstimates();
      for (const [key, height] of Object.entries(active.heights)) heights.set(key, height);
      for (const [key, age] of Object.entries(active.settleAges ?? {})) if (age <= MAX_SETTLE_AGE_MS) settleAges.set(key, age);
      dirty = false;
      notify();
    })();
    return ready;
  }

  return {
    getRowHeight,
    hasRowHeight: (key: string): boolean => heights.has(key),
    getRowSettleAge,
    setRowHeight,
    reportRowHeightAfterInteraction,

    /** The transcript scroll container the cache is bound to, or null when no conversation is bound. */
    getBoundRoot: (): Element | null => bound?.root ?? null,

    getRowEstimate: (key: string): number | undefined => estimates.get(key),
    getRowEstimatesGeneration: () => estimateGeneration,
    subscribeRowEstimates(listener: () => void) {
      estimateListeners.add(listener);
      return () => void estimateListeners.delete(listener);
    },

    /**
     * Estimates, off the main thread, the height of every row that has neither a measurement nor an estimate at the current layout.
     * Results for a layout or conversation that has since changed are discarded.
     */
    async estimateMissingRows(rows: readonly EstimableRow[]) {
      await ready;
      const target = bound;
      const layout = target && measureLayout(target.root);
      if (!target || !layout) return;
      const epoch = estimateEpoch;
      const missing = rows.filter(({ key, absorbedKeys }) => !heights.has(key) && !estimates.has(key) && !estimating.has(key)
        && !absorbedKeys?.some((absorbed) => heights.has(absorbed)));
      if (!missing.length) return;
      for (const { key } of missing) estimating.add(key);
      const result = await estimator(
        { width: layout.width, fontSize: layout.fontSize, fontFamily: readFontFamily() },
        missing.map(({ key, blocks }) => ({ key, blocks: blocks() })),
      );
      if (epoch !== estimateEpoch) return;
      for (const { key } of missing) {
        estimating.delete(key);
        if (result[key] > 0) estimates.set(key, result[key]);
      }
      estimateGeneration++;
      for (const listener of estimateListeners) listener();
    },

    /**
     * Stores a height the row's mounted content reported `age` ms after it mounted.
     * A row whose content has taken `n` ms to reach its final height before still shows unfinished content
     * earlier than that, so reports before `n` are ignored; a later report that changes the height moves `n` to its age.
     * A change later than `MAX_SETTLE_AGE_MS` is not deferred content settling, so it only stores the height and drops `n`.
     */
    reportRowHeight(key: string, height: number, age: number) {
      if (age < getRowSettleAge(key)) return;
      if (age > MAX_SETTLE_AGE_MS) return reportRowHeightAfterInteraction(key, height);
      if (Math.abs(height - (heights.get(key) ?? 0)) > 1) settleAges.set(key, age);
      setRowHeight(key, height);
    },

    /**
     * Stores a height a card announced it had settled at (hooks/useSettling.ts). Unlike a height that merely stopped changing,
     * this one needs no hold on the next mount, so the row's settle age is dropped.
     */
    reportRowHeightSettled(key: string, height: number) {
      settleAges.delete(key);
      setRowHeight(key, height);
    },

    /** Counts up whenever the heights in memory were replaced wholesale, so rows can re-read them. */
    getRowHeightsGeneration: () => generation,
    subscribeRowHeights(listener: () => void) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },

    /** Resolves once the heights for the current layout are in memory. */
    rowHeightsReady: () => ready,

    /** Whether a height measured at this layout belongs to the layout in memory; without a bound conversation everything does. */
    layoutAccepts(layout: MeasuredLayout) {
      if (!bound) return true;
      return Boolean(active && sameLayout(active, layout));
    },

    /** Points the cache at a conversation's transcript; its stored heights for the current layout load into memory. */
    bindRowHeights(sessionId: string | undefined, root: Element | null) {
      if (bound && bound.sessionId === sessionId && bound.root === root) return;
      const switching = bound?.sessionId !== sessionId;
      if (switching) void saveRowHeights();
      bound = sessionId && root ? { sessionId, root } : null;
      if (switching) {
        layouts = [];
        active = null;
        heights.clear();
        settleAges.clear();
        resetEstimates();
        notify();
      }
      void settleRowHeights();
    },

    /** Re-reads the layout after a resize or font change has stopped, once the heights reported meanwhile were discarded. */
    requestRowHeightSettle() {
      clearTimeout(settleTimer);
      settleTimer = setTimeout(() => void settleRowHeights(), SETTLE_DELAY_MS);
    },
    settleRowHeights,

    /** Writes pending heights now, as when the page is hidden or the transcript closes. */
    saveRowHeights,

    /** Re-reads every row's height, so placeholders take the measurements made since they last rendered. */
    refreshRowHeights: notify,
  };
}
