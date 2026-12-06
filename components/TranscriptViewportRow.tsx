/** A React component that virtualizes chat transcript rows by unmounting off-screen content while preserving their height, keeping rows mounted when pinned, focused, selected, or expanded by the reader. */

import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { ROW_SETTLED_EVENT, ROW_SETTLING_EVENT } from "@/hooks/useSettling";
import { useStickyPromptCollapsed } from "@/hooks/useStickyPrompt";
import { useStuckRow } from "@/hooks/useStuckRow";
import { useTranscriptRowHeights } from "@/hooks/useTranscriptRowHeights";
import { readFontSize, type RowHeightCache } from "@/lib/row-height-cache";
import { trackRowSelection } from "@/lib/row-selection";
import { StickyPromptToggle } from "./StickyPromptToggle";

const ROW_OVERSCAN_PX = 700;
// Content that has mounted stays until its row is this far from the scrollport, so a short scroll back does not remount it.
const ROW_KEEP_PX = 2000;
const rowMargin = (px: number) => `${px}px 0px`;
const ESTIMATED_ROW_HEIGHT = 96;
/** Read by `.chat-find-dock` in globals.css. */
const STUCK_PROMPT_BOTTOM = "--transcript-stuck-prompt-bottom";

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
type MeasuredContent = { cache: RowHeightCache; key: string; mountedAt: number; interacted: boolean; endHold?: () => void };
const measuredContent = new WeakMap<Element, MeasuredContent>();

function reportContentHeight(measured: MeasuredContent, height: number, age: number) {
  if (measured.interacted) measured.cache.reportRowHeightAfterInteraction(measured.key, height);
  else measured.cache.reportRowHeight(measured.key, height, age);
}

const heightObserver = typeof ResizeObserver === "undefined" ? null : new ResizeObserver((entries) => {
  const fontSize = readFontSize();
  const now = performance.now();
  for (const { target, contentRect } of entries) {
    const measured = measuredContent.get(target);
    if (!measured) continue;
    if (measured.cache.layoutAccepts({ width: Math.round(contentRect.width), fontSize })) reportContentHeight(measured, contentRect.height, now - measured.mountedAt);
    else measured.cache.requestRowHeightSettle();
  }
});

/** Stores the height a row's content has settled at, unless the column is between layouts. */
function storeSettledHeight(cache: RowHeightCache, content: Element, key: string) {
  const { width, height } = content.getBoundingClientRect();
  if (cache.layoutAccepts({ width: Math.round(width), fontSize: readFontSize() })) cache.reportRowHeightSettled(key, height);
}

function startingHeight(cache: RowHeightCache, cacheKey: string, absorbedKeys?: readonly string[]) {
  const own = cache.getRowHeight(cacheKey);
  if (own !== undefined) return own;
  const absorbed = absorbedKeys?.reduce((sum, key) => sum + (cache.getRowHeight(key) ?? 0), 0);
  return absorbed || cache.getRowEstimate(cacheKey) || ESTIMATED_ROW_HEIGHT;
}

/**
 * Keep row positions in normal flow, but only mount the transcript near the scrollport.
 * `cacheKey` identifies the row across remounts, so its measured height outlives the component;
 * `absorbedKeys` are the rows this one replaces, whose heights stand in until it has its own.
 */
export function TranscriptViewportRow({ pinned, sticky, cacheKey, absorbedKeys, spans, render }: {
  pinned?: boolean;
  /** Floats the row at the top of the scroll container while the rows after it scroll beneath. */
  sticky?: boolean;
  cacheKey: string;
  absorbedKeys?: readonly string[];
  /** The entry blocks the row holds, from `encodeRowSpans`; the find rail places hits by it while the content is unmounted. */
  spans?: string;
  render: () => ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const stuck = useStuckRow(ref, Boolean(sticky));
  const collapsed = useStickyPromptCollapsed();
  const contentRef = useRef<HTMLDivElement>(null);
  const [near, setNear] = useState(false);
  const { cache, warmup } = useTranscriptRowHeights();
  const generation = useSyncExternalStore(cache.subscribeRowHeights, cache.getRowHeightsGeneration, () => 0);
  useSyncExternalStore(cache.subscribeRowEstimates, cache.getRowEstimatesGeneration, () => 0);
  const warming = useSyncExternalStore(warmup.subscribeRowWarmup, () => warmup.getWarmingRow() === cacheKey, () => false);
  const [focused, setFocused] = useState(false);
  const [unfoldedByReader, setUnfoldedByReader] = useState(false);
  // Text the reader has selected in this row stays mounted, or scrolling away would drop it from the selection.
  const [selected, setSelected] = useState(false);
  // Cards that announced they are still changing (hooks/useSettling.ts) keep the row mounted until they stop.
  const [settling, setSettling] = useState(false);
  const pendingCards = useRef(new Set<EventTarget>());
  const keepMounted = pinned || focused || unfoldedByReader || selected;
  const mounted = keepMounted || near || warming || settling;
  // A row mounted only to be measured keeps its placeholder's height and stays out of the wires, so nothing on screen moves.
  const warmingOnly = warming && !keepMounted && !near && !settling;
  // A fold the reader opened measures under its own key; a remount starts folded again.
  const heightKey = unfoldedByReader ? `${cacheKey}~open` : cacheKey;
  const heightKeyRef = useRef(heightKey);
  heightKeyRef.current = heightKey;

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

  // The find bar docks below a floating prompt, or below its toggle once the prompt is pushed aside.
  useLayoutEffect(() => {
    const row = ref.current;
    const scroller = row?.closest<HTMLElement>("[data-chat-transcript-scroll]");
    if (!sticky || !stuck || !row || !scroller || typeof ResizeObserver === "undefined") return;
    const measure = () => {
      const covering = row.querySelector(collapsed ? ".transcript-sticky-toggle" : ".transcript-user-bubble") ?? row;
      const bottom = covering.getBoundingClientRect().bottom - scroller.getBoundingClientRect().top;
      scroller.style.setProperty(STUCK_PROMPT_BOTTOM, `${Math.ceil(bottom)}px`);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(row);
    return () => {
      observer.disconnect();
      scroller.style.removeProperty(STUCK_PROMPT_BOTTOM);
    };
  }, [sticky, stuck, collapsed]);

  // Only mounted content can hold selected text.
  useEffect(() => {
    const row = ref.current;
    if (!mounted || !row) return;
    return trackRowSelection(row, setSelected);
  }, [mounted]);

  // The row's own element outlives its content, so it hears a card's first announcement, made while the content mounts.
  useEffect(() => {
    const row = ref.current;
    if (!row) return;
    const onSettling = (event: Event) => {
      pendingCards.current.add(event.target!);
      setSettling(true);
    };
    const onSettled = (event: Event) => {
      pendingCards.current.delete(event.target!);
      for (const card of pendingCards.current) if (!(card as Element).isConnected) pendingCards.current.delete(card);
      if (pendingCards.current.size > 0) return;
      // Before the state change below can unmount the content.
      if (contentRef.current) storeSettledHeight(cache, contentRef.current, heightKeyRef.current);
      setSettling(false);
    };
    row.addEventListener(ROW_SETTLING_EVENT, onSettling);
    row.addEventListener(ROW_SETTLED_EVENT, onSettled);
    return () => {
      row.removeEventListener(ROW_SETTLING_EVENT, onSettling);
      row.removeEventListener(ROW_SETTLED_EVENT, onSettled);
    };
  }, [cache]);

  // A row being warmed is done once its content has settled: its height is stored and the next row may mount.
  useEffect(() => {
    if (!warming || settling || !mounted) return;
    let second = 0;
    const first = requestAnimationFrame(() => {
      second = requestAnimationFrame(() => {
        if (contentRef.current) storeSettledHeight(cache, contentRef.current, heightKeyRef.current);
        warmup.finishWarmRow(cacheKey);
      });
    });
    return () => {
      cancelAnimationFrame(first);
      cancelAnimationFrame(second);
    };
  }, [warming, settling, mounted, cacheKey, cache, warmup]);

  useLayoutEffect(() => {
    const row = ref.current;
    const content = contentRef.current;
    if (!row || !content || !heightObserver) return;
    const measured: MeasuredContent = { cache, key: heightKey, mountedAt: performance.now(), interacted: unfoldedByReader };
    measuredContent.set(content, measured);
    // Content that finished late last time keeps the height it finished at until it has had that long to finish again.
    // The held height belongs to the state the row settled in, so a fold that mounts collapsed is never held to its expanded height.
    const settleAge = cache.getRowSettleAge(heightKey);
    const held = cache.getRowHeight(heightKey);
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
  }, [heightKey, mounted, unfoldedByReader, cache]);

  // A new layout replaced the heights in memory; rows already on screen measure again into it.
  useLayoutEffect(() => {
    const content = contentRef.current;
    const measured = content && measuredContent.get(content);
    if (generation && content && measured) reportContentHeight(measured, content.getBoundingClientRect().height, performance.now() - measured.mountedAt);
  }, [generation, heightKey]);

  // The placeholder takes the latest measured height whenever the row's content is about to unmount.
  const placeholderHeight = startingHeight(cache, heightKey, absorbedKeys);
  const warmingHeight = useRef<number | null>(null);
  warmingHeight.current = warmingOnly ? warmingHeight.current ?? placeholderHeight : null;
  const shown = mounted && !warmingOnly;

  return (
    <div
      ref={ref}
      className="transcript-viewport-row"
      data-row-spans={spans || undefined}
      data-transcript-sticky={sticky ? "" : undefined}
      data-transcript-stuck={sticky && stuck ? "" : undefined}
      data-transcript-collapsed={sticky && collapsed ? "" : undefined}
      style={shown ? undefined : { height: warmingHeight.current ?? placeholderHeight, overflow: warmingOnly ? "hidden" : undefined }}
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
      {mounted && <div ref={contentRef} className="transcript-viewport-content"
        data-transcript-warming={warmingOnly ? "" : undefined} style={warmingOnly ? { visibility: "hidden" } : undefined}>{render()}</div>}
      {sticky && stuck && <StickyPromptToggle collapsed={collapsed} />}
    </div>
  );
}
