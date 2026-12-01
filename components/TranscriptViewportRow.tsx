/** A React component that virtualizes chat transcript rows by unmounting off-screen content while preserving their height, keeping rows mounted when pinned, focused, or expanded by the reader. */

import { useLayoutEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import {
  getRowEstimate, getRowEstimatesGeneration, getRowHeight, getRowHeightsGeneration, getRowSettleAge, layoutAccepts, readFontSize, reportRowHeight,
  reportRowHeightAfterInteraction, requestRowHeightSettle, subscribeRowEstimates,
  subscribeRowHeights,
} from "@/lib/row-height-cache";

const ROW_OVERSCAN_PX = 700;
// Content that has mounted stays until its row is this far from the scrollport, so a short scroll back does not remount it.
const ROW_KEEP_PX = 2000;
const rowMargin = (px: number) => `${px}px 0px`;
const ESTIMATED_ROW_HEIGHT = 96;

type RowObserver = { enter: () => void; leave: () => void };
const viewports = new WeakMap<Element, { rows: WeakMap<Element, RowObserver>; observers: IntersectionObserver[] }>();

function observeRow(root: Element, row: Element, observer: RowObserver) {
  let viewport = viewports.get(root);
  if (!viewport) {
    const rows = new WeakMap<Element, RowObserver>();
    // The keep margin contains the mount margin, so an entry the mount observer reports is never one the keep observer would undo.
    const mountObserver = new IntersectionObserver((entries) => {
      for (const entry of entries) if (entry.isIntersecting) rows.get(entry.target)?.enter();
    }, { root, rootMargin: rowMargin(ROW_OVERSCAN_PX) });
    const keepObserver = new IntersectionObserver((entries) => {
      for (const entry of entries) if (!entry.isIntersecting) rows.get(entry.target)?.leave();
    }, { root, rootMargin: rowMargin(ROW_KEEP_PX) });
    viewport = { rows, observers: [mountObserver, keepObserver] };
    viewports.set(root, viewport);
  }
  const { rows, observers } = viewport;
  rows.set(row, observer);
  for (const each of observers) each.observe(row);
  return () => {
    rows.delete(row);
    for (const each of observers) each.unobserve(row);
  };
}

// Every mounted row reports its content's height into the cache as it changes, so a row that replaces
// several (a fold swallowing the rows before a steering message) can start at their combined height.
// Heights measured while the column is between layouts are not stored; the cache settles on the new layout instead.
// Once the reader has clicked inside the row, its height changes are theirs (a fold opening), not deferred content settling.
type MeasuredContent = { key: string; mountedAt: number; interacted: boolean; endHold?: () => void };
const measuredContent = new WeakMap<Element, MeasuredContent>();

function reportContentHeight(measured: MeasuredContent, height: number, age: number) {
  if (measured.interacted) reportRowHeightAfterInteraction(measured.key, height);
  else reportRowHeight(measured.key, height, age);
}

const heightObserver = typeof ResizeObserver === "undefined" ? null : new ResizeObserver((entries) => {
  const fontSize = readFontSize();
  const now = performance.now();
  for (const { target, contentRect } of entries) {
    const measured = measuredContent.get(target);
    if (!measured) continue;
    if (layoutAccepts({ width: Math.round(contentRect.width), fontSize })) reportContentHeight(measured, contentRect.height, now - measured.mountedAt);
    else requestRowHeightSettle();
  }
});

function startingHeight(cacheKey: string, absorbedKeys?: readonly string[]) {
  const own = getRowHeight(cacheKey);
  if (own !== undefined) return own;
  const absorbed = absorbedKeys?.reduce((sum, key) => sum + (getRowHeight(key) ?? 0), 0);
  return absorbed || getRowEstimate(cacheKey) || ESTIMATED_ROW_HEIGHT;
}

/**
 * Keep row positions in normal flow, but only mount the transcript near the scrollport.
 * `cacheKey` identifies the row across remounts, so its measured height outlives the component;
 * `absorbedKeys` are the rows this one replaces, whose heights stand in until it has its own.
 */
export function TranscriptViewportRow({ pinned, cacheKey, absorbedKeys, render }: {
  pinned?: boolean;
  cacheKey: string;
  absorbedKeys?: readonly string[];
  render: () => ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const [near, setNear] = useState(false);
  const generation = useSyncExternalStore(subscribeRowHeights, getRowHeightsGeneration, () => 0);
  useSyncExternalStore(subscribeRowEstimates, getRowEstimatesGeneration, () => 0);
  const [focused, setFocused] = useState(false);
  const [unfoldedByReader, setUnfoldedByReader] = useState(false);
  const keepMounted = pinned || focused || unfoldedByReader;
  const mounted = keepMounted || near;

  useLayoutEffect(() => {
    const row = ref.current;
    const root = row?.closest("[data-chat-transcript-scroll]");
    if (keepMounted || !row || !root || typeof IntersectionObserver === "undefined") {
      // Keep the content until the observer gets a fresh position after a jump.
      setNear(true);
      return;
    }
    // A row that appears in view mounts before the first paint instead of waiting for the observer's first report.
    const rowRect = row.getBoundingClientRect();
    const rootRect = root.getBoundingClientRect();
    const inView = rootRect.height > 0
      && rowRect.bottom > rootRect.top - ROW_OVERSCAN_PX && rowRect.top < rootRect.bottom + ROW_OVERSCAN_PX;
    if (inView) setNear(true);
    return observeRow(root, row, { enter: () => setNear(true), leave: () => setNear(false) });
  }, [keepMounted]);

  useLayoutEffect(() => {
    const row = ref.current;
    const content = contentRef.current;
    if (!row || !content || !heightObserver) return;
    const measured: MeasuredContent = { key: cacheKey, mountedAt: performance.now(), interacted: false };
    measuredContent.set(content, measured);
    // Content that finished late last time keeps the height it finished at until it has had that long to finish again.
    // The held height belongs to the state the row settled in, so a fold that mounts collapsed is never held to its expanded height.
    const settleAge = getRowSettleAge(cacheKey);
    const held = getRowHeight(cacheKey);
    let release: ReturnType<typeof setTimeout> | undefined;
    if (settleAge > 0 && held !== undefined && !content.querySelector('[data-transcript-fold="collapsed"]')) {
      row.style.minHeight = `${held}px`;
      const endHold = () => {
        clearTimeout(release);
        row.style.minHeight = "";
        measured.endHold = undefined;
      };
      measured.endHold = endHold;
      release = setTimeout(() => {
        endHold();
        reportContentHeight(measured, content.getBoundingClientRect().height, settleAge);
      }, settleAge);
    }
    heightObserver.observe(content);
    return () => {
      clearTimeout(release);
      row.style.minHeight = "";
      heightObserver.unobserve(content);
      measuredContent.delete(content);
    };
  }, [cacheKey, mounted]);

  // A new layout replaced the heights in memory; rows already on screen measure again into it.
  useLayoutEffect(() => {
    const content = contentRef.current;
    const measured = content && measuredContent.get(content);
    if (generation && content && measured) reportContentHeight(measured, content.getBoundingClientRect().height, performance.now() - measured.mountedAt);
  }, [generation, cacheKey]);

  // The placeholder takes the latest measured height whenever the row's content is about to unmount.
  const placeholderHeight = startingHeight(cacheKey, absorbedKeys);

  return (
    <div
      ref={ref}
      className="transcript-viewport-row"
      data-transcript-gap={mounted ? undefined : ""}
      style={mounted ? undefined : { height: placeholderHeight }}
      onFocusCapture={() => setFocused(true)}
      onBlurCapture={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setFocused(false);
      }}
      onClickCapture={(event) => {
        // Whatever the reader clicks may change the row's height; that is not content settling, and any hold on the old height ends.
        const measured = contentRef.current && measuredContent.get(contentRef.current);
        if (measured) {
          measured.interacted = true;
          measured.endHold?.();
        }
        // Explicitly opened content can hold fetched thinking, an inner scroll, or a form.
        if (event.target instanceof Element && event.target.closest('[aria-expanded="false"], summary')) {
          setUnfoldedByReader(true);
        }
      }}
    >
      {mounted && <div ref={contentRef} className="transcript-viewport-content">{render()}</div>}
    </div>
  );
}
