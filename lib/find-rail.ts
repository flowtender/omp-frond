/** Places conversation find hits along the transcript's height for the find rail and buckets them into ticks. A row's `data-row-spans` says which entry blocks it holds. */

import { findHitKey, type FindHit } from "./transcript-find";

/** The blocks of one entry a transcript row holds, by index into the message's content; a row that is a whole entry spans every block. */
export interface RowSpan {
  entryId: string;
  start: number;
  end: number;
}

/** A span of a row, with the row's top in the scroller's content, in pixels. */
export interface RailSpan {
  start: number;
  end: number;
  top: number;
}

/** The rows that hold each entry, from the top of the transcript down. */
export type RailIndex = ReadonlyMap<string, readonly RailSpan[]>;

export interface PlacedHit {
  hit: FindHit;
  /** Distance from the top of the scroller's content, in pixels. */
  top: number;
}

/** One mark on the rail: a pixel row's hits, standing for the current hit when it holds it. */
export interface RailTick {
  /** The rail pixel row; stable while the row's hits are. */
  key: number;
  /** Distance from the top of the rail's track, in pixels. */
  y: number;
  /** The hit a click jumps to: the current hit if this mark holds it, else the first. */
  hit: FindHit;
  current: boolean;
}

/** Entry ids are not tokens' separator: a range follows the last `#`. */
const RANGE = /^(.*)#(\d+)-(\d+)$/;

/** `data-row-spans` for a row: `entryId` for a whole entry, `entryId#start-end` for an assistant part's blocks. */
export function encodeRowSpans(spans: readonly RowSpan[]): string {
  return spans.map(({ entryId, start, end }) => end === Infinity ? entryId : `${entryId}#${start}-${end}`).join(" ");
}

/** The inverse of `encodeRowSpans`, with each span's row top left to the caller. */
export function decodeRowSpans(encoded: string): RowSpan[] {
  const spans: RowSpan[] = [];
  for (const token of encoded.split(" ")) {
    if (!token) continue;
    const range = RANGE.exec(token);
    spans.push(range ? { entryId: range[1], start: Number(range[2]), end: Number(range[3]) } : { entryId: token, start: 0, end: Infinity });
  }
  return spans;
}

/**
 * Where a hit's entry is in the rows: the row holding its block, else the entry's first row (a block the display
 * hides still has its message's place). Null when no row holds the entry, as for history the window has not reached.
 */
export function locateHit(index: RailIndex, hit: FindHit): number | null {
  const spans = index.get(hit.entryId);
  if (!spans || spans.length === 0) return null;
  const holding = spans.find((span) => hit.blockIndex >= span.start && hit.blockIndex < span.end);
  return (holding ?? spans[0]).top;
}

/** Splits `hits` into those `locate` can place, in the order given, and those it cannot. Hits are in message order, so the unplaced are the older ones. */
export function placeHits(hits: readonly FindHit[], locate: (hit: FindHit) => number | null): { placed: PlacedHit[]; earlier: FindHit[] } {
  const placed: PlacedHit[] = [];
  const earlier: FindHit[] = [];
  for (const hit of hits) {
    const top = locate(hit);
    if (top === null) earlier.push(hit);
    else placed.push({ hit, top });
  }
  return { placed, earlier };
}

/**
 * One tick per `step` pixels of rail, so thousands of hits stay a few hundred elements. A tick that holds the current
 * hit is that hit, and so stays distinct and jumps to it. `scrollHeight` of 0 (nothing laid out yet) places nothing.
 */
export function bucketTicks(placed: readonly PlacedHit[], currentKey: string | null, scrollHeight: number, trackHeight: number, step: number): RailTick[] {
  if (scrollHeight <= 0 || trackHeight <= 0) return [];
  const ticks = new Map<number, RailTick>();
  for (const { hit, top } of placed) {
    const y = Math.min(Math.max(top / scrollHeight, 0), 1) * trackHeight;
    const key = Math.min(Math.floor(y / step), Math.max(Math.ceil(trackHeight / step) - 1, 0));
    const current = findHitKey(hit) === currentKey;
    const held = ticks.get(key);
    if (!held) ticks.set(key, { key, y: key * step + step / 2, hit, current });
    else if (current) {
      held.hit = hit;
      held.current = true;
    }
  }
  return [...ticks.values()].sort((a, b) => a.key - b.key);
}
