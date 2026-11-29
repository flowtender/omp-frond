/** A React component that virtualizes chat transcript rows by unmounting off-screen content while preserving their height, keeping rows mounted when pinned, focused, or expanded by the reader. */

import { useLayoutEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import {
  getRowHeight, getRowHeightsGeneration, getRowSettleAge, layoutAccepts, readFontSize, reportRowHeight, requestRowHeightSettle,
  subscribeRowHeights,
} from "@/lib/row-height-cache";

const ROW_OVERSCAN_PX = 700;
const ROW_OVERSCAN = `${ROW_OVERSCAN_PX}px 0px`;
const ESTIMATED_ROW_HEIGHT = 96;

type ObserveRow = (entry: IntersectionObserverEntry) => void;
const viewports = new WeakMap<Element, { observer: IntersectionObserver; rows: WeakMap<Element, ObserveRow> }>();

function observeRow(root: Element, row: Element, update: ObserveRow) {
  let viewport = viewports.get(root);
  if (!viewport) {
    const rows = new WeakMap<Element, ObserveRow>();
    const observer = new IntersectionObserver((entries) => {
      for (const entry of entries) rows.get(entry.target)?.(entry);
    }, { root, rootMargin: ROW_OVERSCAN });
    viewport = { observer, rows };
    viewports.set(root, viewport);
  }
  const { observer, rows } = viewport;
  rows.set(row, update);
  observer.observe(row);
  return () => {
    rows.delete(row);
    observer.unobserve(row);
  };
}

// Every mounted row reports its content's height into the cache as it changes, so a row that replaces
// several (a fold swallowing the rows before a steering message) can start at their combined height.
// Heights measured while the column is between layouts are not stored; the cache settles on the new layout instead.
const measuredContent = new WeakMap<Element, { key: string; mountedAt: number }>();
const heightObserver = typeof ResizeObserver === "undefined" ? null : new ResizeObserver((entries) => {
  const fontSize = readFontSize();
  const now = performance.now();
  for (const { target, contentRect } of entries) {
    const measured = measuredContent.get(target);
    if (!measured) continue;
    if (layoutAccepts({ width: Math.round(contentRect.width), fontSize })) reportRowHeight(measured.key, contentRect.height, now - measured.mountedAt);
    else requestRowHeightSettle();
  }
});

function startingHeight(cacheKey: string, absorbedKeys?: readonly string[]) {
  const own = getRowHeight(cacheKey);
  if (own !== undefined) return own;
  const absorbed = absorbedKeys?.reduce((sum, key) => sum + (getRowHeight(key) ?? 0), 0);
  return absorbed || ESTIMATED_ROW_HEIGHT;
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
    return observeRow(root, row, (entry) => setNear(entry.isIntersecting));
  }, [keepMounted]);

  useLayoutEffect(() => {
    const row = ref.current;
    const content = contentRef.current;
    if (!row || !content || !heightObserver) return;
    const mountedAt = performance.now();
    measuredContent.set(content, { key: cacheKey, mountedAt });
    // Content that finished late last time keeps the height it finished at until it has had that long to finish again.
    const settleAge = getRowSettleAge(cacheKey);
    const held = getRowHeight(cacheKey);
    let release: ReturnType<typeof setTimeout> | undefined;
    if (settleAge > 0 && held !== undefined) {
      row.style.minHeight = `${held}px`;
      release = setTimeout(() => {
        row.style.minHeight = "";
        reportRowHeight(cacheKey, content.getBoundingClientRect().height, settleAge);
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
    if (generation && content && measured) reportRowHeight(cacheKey, content.getBoundingClientRect().height, performance.now() - measured.mountedAt);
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
