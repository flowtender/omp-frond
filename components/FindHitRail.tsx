"use client";

/** Draws a tick in a strip beside the transcript for each conversation find hit, at the hit's place in the conversation; clicking one jumps to it. */

import { useEffect, useRef, useState, type RefObject } from "react";
import { useI18n } from "@/hooks/useI18n";
import type { TranscriptFindState } from "@/hooks/useTranscriptFind";
import { hitBlockIn } from "@/lib/find-highlights";
import { bucketTicks, decodeRowSpans, locateHit, placeHits, type RailSpan, type RailTick } from "@/lib/find-rail";
import { findHitKey, type FindHit } from "@/lib/transcript-find";

/** Pixels of rail one tick stands for; also the height a click lands on. */
const TICK_STEP = 6;
/** Settling time after a scroll before ticks are placed again; rows mounting under the reader's eye shift blocks by a few pixels. */
const SCROLL_SETTLE_MS = 160;

interface RailLayout {
  ticks: RailTick[];
  earlier: FindHit[];
}

const EMPTY: RailLayout = { ticks: [], earlier: [] };

/** The row's place in the flow: a floating prompt's row sits at the top of the scroller, so its zero-height marker stands in. */
function flowTop(element: Element): number {
  const floating = element.closest("[data-transcript-sticky]");
  if (!floating) return element.getBoundingClientRect().top;
  const marker = floating.previousElementSibling;
  return (marker ?? floating).getBoundingClientRect().top + element.getBoundingClientRect().top - floating.getBoundingClientRect().top;
}

/** Measures every hit's place in the scroller's content: the block itself in a mounted row, else the row that holds it. */
function layoutHits(scroller: HTMLElement, track: HTMLElement, hits: readonly FindHit[], currentKey: string | null): RailLayout {
  const origin = scroller.getBoundingClientRect().top - scroller.scrollTop;
  const index = new Map<string, RailSpan[]>();
  for (const row of scroller.querySelectorAll("[data-row-spans]")) {
    const top = flowTop(row) - origin;
    for (const { entryId, start, end } of decodeRowSpans(row.getAttribute("data-row-spans")!)) {
      const spans = index.get(entryId);
      if (spans) spans.push({ start, end, top });
      else index.set(entryId, [{ start, end, top }]);
    }
  }
  const mounted = new Map<string, Element[]>();
  for (const row of scroller.querySelectorAll("[data-entry-id]")) {
    const id = row.getAttribute("data-entry-id")!;
    const rows = mounted.get(id);
    if (rows) rows.push(row);
    else mounted.set(id, [row]);
  }
  const { placed, earlier } = placeHits(hits, (hit) => {
    for (const row of mounted.get(hit.entryId) ?? []) {
      const block = hitBlockIn(row, hit.blockIndex);
      if (block) return flowTop(block) - origin;
    }
    return locateHit(index, hit);
  });
  return { ticks: bucketTicks(placed, currentKey, scroller.scrollHeight, track.clientHeight, TICK_STEP), earlier };
}

export function FindHitRail({ find, scrollRef, isMobile }: {
  find: TranscriptFindState;
  scrollRef: RefObject<HTMLElement | null>;
  isMobile: boolean;
}) {
  const { t } = useI18n();
  const { hits, activeHit, goTo } = find;
  const trackRef = useRef<HTMLDivElement>(null);
  const [layout, setLayout] = useState(EMPTY);
  const currentKey = activeHit ? findHitKey(activeHit) : null;
  const hasHits = hits.length > 0;

  // Rows are not re-rendered for this: the rail reads the DOM, and only its own ticks change per keystroke.
  useEffect(() => {
    const scroller = scrollRef.current;
    const track = trackRef.current;
    if (!hasHits || !scroller || !track) {
      setLayout(EMPTY);
      return;
    }
    let frame = 0;
    let settle = 0;
    const measure = () => {
      frame = 0;
      setLayout(layoutHits(scroller, track, hits, currentKey));
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(measure);
    };
    const onScroll = () => {
      window.clearTimeout(settle);
      settle = window.setTimeout(schedule, SCROLL_SETTLE_MS);
    };
    measure();
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(schedule);
    observer?.observe(scroller);
    observer?.observe(track);
    if (scroller.firstElementChild) observer?.observe(scroller.firstElementChild);
    scroller.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      cancelAnimationFrame(frame);
      window.clearTimeout(settle);
      observer?.disconnect();
      scroller.removeEventListener("scroll", onScroll);
    };
  }, [hasHits, hits, currentKey, scrollRef]);

  if (!hasHits) return null;
  const { ticks, earlier } = layout;
  const earlierHolds = currentKey !== null && earlier.some((hit) => findHitKey(hit) === currentKey);

  return (
    // A press must not pull the keyboard out of the find field.
    <div className="chat-find-rail" role="group" aria-label={t("chat.findRail")} style={{ right: isMobile ? 2 : 10 }} onMouseDown={(event) => event.preventDefault()}>
      {earlier.length > 0 && (
        <button
          type="button"
          tabIndex={-1}
          className="chat-find-rail-earlier"
          data-current={earlierHolds ? "" : undefined}
          title={t("chat.findEarlierHits", { count: earlier.length })}
          aria-label={t("chat.findEarlierHits", { count: earlier.length })}
          onClick={() => goTo(earlier[earlier.length - 1])}
        >
          {"\u2191"}{earlier.length}
        </button>
      )}
      <div ref={trackRef} className="chat-find-rail-track">
        {ticks.map((tick) => (
          <button
            key={tick.key}
            type="button"
            tabIndex={-1}
            className="chat-find-rail-tick"
            data-current={tick.current ? "" : undefined}
            style={{ top: tick.y }}
            title={t("chat.findRailJump")}
            aria-label={t("chat.findRailJump")}
            onClick={() => goTo(tick.hit)}
          />
        ))}
      </div>
    </div>
  );
}
