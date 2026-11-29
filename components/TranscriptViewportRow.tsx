/** A React component that virtualizes chat transcript rows by unmounting off-screen content while preserving their height, keeping rows mounted when pinned, focused, or expanded by the reader. */

import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { getRowHeight, setRowHeight } from "@/lib/row-height-cache";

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

// Every mounted row reports its height into the cache as it changes, so a row that replaces
// several (a fold swallowing the rows before a steering message) can start at their combined height.
const heightKeys = new WeakMap<Element, string>();
const heightObserver = typeof ResizeObserver === "undefined" ? null : new ResizeObserver((entries) => {
  for (const { target, contentRect } of entries) {
    const key = heightKeys.get(target);
    if (key && !target.hasAttribute("data-transcript-gap")) setRowHeight(key, contentRect.height);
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
  const [{ near, height }, setWindow] = useState(() => ({ near: false, height: startingHeight(cacheKey, absorbedKeys) }));
  const [focused, setFocused] = useState(false);
  const [unfoldedByReader, setUnfoldedByReader] = useState(false);
  const keepMounted = pinned || focused || unfoldedByReader;
  const mounted = keepMounted || near;

  useLayoutEffect(() => {
    const row = ref.current;
    const root = row?.closest("[data-chat-transcript-scroll]");
    if (keepMounted || !row || !root || typeof IntersectionObserver === "undefined") {
      // Keep the content until the observer gets a fresh position after a jump.
      setWindow((window) => window.near ? window : { ...window, near: true });
      return;
    }
    // A row that appears in view mounts before the first paint instead of waiting for the observer's first report.
    const rowRect = row.getBoundingClientRect();
    const rootRect = root.getBoundingClientRect();
    const inView = rootRect.height > 0
      && rowRect.bottom > rootRect.top - ROW_OVERSCAN_PX && rowRect.top < rootRect.bottom + ROW_OVERSCAN_PX;
    if (inView) setWindow((window) => window.near ? window : { ...window, near: true });
    return observeRow(root, row, (entry) => {
      const near = entry.isIntersecting;
      setWindow((window) => near === window.near ? window : { ...window, near });
    });
  }, [keepMounted]);

  useLayoutEffect(() => {
    const row = ref.current;
    if (!row || !heightObserver) return;
    heightKeys.set(row, cacheKey);
    heightObserver.observe(row);
    return () => {
      heightObserver.unobserve(row);
      heightKeys.delete(row);
    };
  }, [cacheKey]);

  // The placeholder takes the latest measured height whenever the row's content is about to unmount.
  const placeholderHeight = mounted ? height : getRowHeight(cacheKey) ?? height;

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
      {mounted && render()}
    </div>
  );
}
