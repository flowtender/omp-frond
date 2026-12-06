/** Mounts one transcript's rows that have no measured height one at a time in idle slices, then rewrites every placeholder height in one pass with the scroll pinned. */

import { flushSync } from "react-dom";
import { whenIdle } from "./highlight-queue";
import { MAX_SETTLE_AGE_MS, type RowHeightCache } from "./row-height-cache";

/** How long the scroll container must not have scrolled before placeholders are rewritten; moving `scrollTop` mid-gesture cancels momentum. */
const SCROLL_QUIET_MS = 200;

export interface RowWarmup {
  /** The row being measured now; it mounts with its height held at the placeholder's, so nothing moves. */
  getWarmingRow(): string | null;
  subscribeRowWarmup(listener: () => void): () => void;
  /** The rows the transcript renders, oldest first, by height key. Those without a measurement are warmed, newest first. */
  setWarmCandidates(keys: readonly string[]): void;
  /** Called by the row once its content has settled and its height is stored. */
  finishWarmRow(key: string): void;
  /** Picks the queue up again when the page becomes visible; a hidden page warms nothing. */
  resume(): void;
}

function scrollQuiet(scroller: Element): Promise<void> {
  return new Promise((resolve) => {
    let timer: ReturnType<typeof setTimeout>;
    const finish = () => {
      scroller.removeEventListener("scroll", bump);
      resolve();
    };
    const bump = () => {
      clearTimeout(timer);
      timer = setTimeout(finish, SCROLL_QUIET_MS);
    };
    scroller.addEventListener("scroll", bump, { passive: true });
    bump();
  });
}

export function createRowWarmup(cache: RowHeightCache): RowWarmup {
  let candidates: readonly string[] = [];
  const tried = new Set<string>();
  let current: string | null = null;
  let scheduled = false;
  let measuredAny = false;
  let failsafe: ReturnType<typeof setTimeout> | undefined;
  const listeners = new Set<() => void>();

  function notify() {
    for (const listener of listeners) listener();
  }

  function schedule() {
    if (scheduled || current !== null || typeof document === "undefined") return;
    scheduled = true;
    whenIdle(warmNext);
  }

  function warmNext() {
    scheduled = false;
    if (current !== null) return;
    if (document.visibilityState === "hidden") return;
    const key = candidates.findLast((candidate) => !cache.hasRowHeight(candidate) && !tried.has(candidate));
    if (key === undefined) {
      if (measuredAny) {
        measuredAny = false;
        void rewritePlaceholders();
      }
      return;
    }
    tried.add(key);
    current = key;
    // A row that never mounts or never settles must not hold the queue.
    failsafe = setTimeout(() => finishWarmRow(key), MAX_SETTLE_AGE_MS);
    notify();
  }

  function finishWarmRow(key: string) {
    if (current !== key) return;
    clearTimeout(failsafe);
    current = null;
    measuredAny = true;
    notify();
    schedule();
  }

  /** Every placeholder takes its measured height at once; the first row on screen stays where it was, so the reader sees nothing move. */
  async function rewritePlaceholders() {
    const scroller = cache.getBoundRoot();
    if (!scroller) return;
    await scrollQuiet(scroller);
    if (scroller !== cache.getBoundRoot() || !scroller.isConnected) return;
    const top = scroller.getBoundingClientRect().top;
    // A floating prompt keeps its place on screen whatever the rewrite does, so it cannot stand for the first row in view.
    const anchor = Array.from(scroller.querySelectorAll(".transcript-viewport-row:not([data-transcript-sticky])")).find((row) => row.getBoundingClientRect().bottom > top);
    const before = anchor?.getBoundingClientRect().top;
    flushSync(cache.refreshRowHeights);
    // Read after the layout the rewrite caused: where the browser's own scroll anchoring already compensated, the difference is zero.
    if (anchor && before !== undefined) scroller.scrollTop += anchor.getBoundingClientRect().top - before;
  }

  return {
    getWarmingRow: () => current,
    subscribeRowWarmup(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    setWarmCandidates(keys) {
      candidates = keys;
      const present = new Set(keys);
      for (const key of tried) if (!present.has(key)) tried.delete(key);
      schedule();
    },
    finishWarmRow,
    resume: schedule,
  };
}
