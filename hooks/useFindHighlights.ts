"use client";

/** Marks the conversation find's hits in the mounted transcript: a tint and rule on each hit block, and highlights on the matched text. */

import { useEffect, useRef, type RefObject } from "react";
import { blockRanges, hitBlockIn, paintFindHighlights, revealRange, supportsTextHighlights } from "@/lib/find-highlights";
import { compileFindQuery, findHitKey, type FindHit } from "@/lib/transcript-find";

const HIT_ATTRIBUTES = ["data-find-hit", "data-find-current"];

/**
 * Marks rows imperatively, not through props, so typing re-renders no row. A MutationObserver marks rows as they
 * mount and again when their content changes. Blocks are found from the hit list, so a collapsed block is marked
 * though its text is not in the DOM; only open blocks get text highlights. When the query changes and the current
 * hit stays, no jump follows, so the current match is scrolled into view here.
 */
export function useFindHighlights({ containerRef, hits, current, occurrence, query }: {
  containerRef: RefObject<HTMLElement | null>;
  hits: readonly FindHit[];
  current: FindHit | null;
  /** The current occurrence inside `current`; the rendered text can hold fewer matches than the source, so it is clamped. */
  occurrence: number;
  query: string;
}) {
  const currentKey = current ? findHitKey(current) : null;
  const previous = useRef({ query, currentKey });
  useEffect(() => {
    const before = previous.current;
    previous.current = { query, currentKey };
    const container = containerRef.current;
    const matcher = compileFindQuery(query);
    if (!container || !matcher || hits.length === 0) return;

    const hitsByEntry = new Map<string, FindHit[]>();
    for (const hit of hits) {
      const entryHits = hitsByEntry.get(hit.entryId);
      if (entryHits) entryHits.push(hit);
      else hitsByEntry.set(hit.entryId, [hit]);
    }
    const textHighlights = supportsTextHighlights();
    const blocks = new Map<HTMLElement, { ranges: Range[]; current: boolean }>();

    const markRow = (row: Element) => {
      for (const hit of hitsByEntry.get(row.getAttribute("data-entry-id") ?? "") ?? []) {
        const block = hitBlockIn(row, hit.blockIndex);
        if (!block) continue;
        const isCurrent = findHitKey(hit) === currentKey || blocks.get(block)?.current === true;
        block.setAttribute("data-find-hit", "");
        if (isCurrent) block.setAttribute("data-find-current", "");
        blocks.set(block, { ranges: textHighlights ? blockRanges(block, matcher) : [], current: isCurrent });
      }
    };
    /** Paints every block's matches and returns the current match. */
    const paint = () => {
      const others: Range[] = [];
      let active: Range | undefined;
      for (const [block, { ranges, current: isCurrent }] of blocks) {
        if (!block.isConnected) {
          blocks.delete(block);
          continue;
        }
        if (isCurrent && ranges.length > 0) {
          const at = Math.min(occurrence, ranges.length - 1);
          active = ranges[at];
          others.push(...ranges.slice(0, at), ...ranges.slice(at + 1));
        } else others.push(...ranges);
      }
      paintFindHighlights(others, active ? [active] : []);
      return active;
    };

    container.querySelectorAll("[data-entry-id]").forEach(markRow);
    const activeRange = paint();
    if (activeRange && before.currentKey === currentKey && before.query !== query) revealRange(container, activeRange);

    const dirty = new Set<Element>();
    let frame = 0;
    const flush = () => {
      frame = 0;
      for (const row of dirty) if (row.isConnected) markRow(row);
      dirty.clear();
      paint();
    };
    const observer = new MutationObserver((records) => {
      for (const record of records) {
        const target = record.target instanceof Element ? record.target : record.target.parentElement;
        const row = target?.closest("[data-entry-id]");
        if (row) dirty.add(row);
        for (const node of record.addedNodes) {
          if (!(node instanceof Element)) continue;
          if (node.matches("[data-entry-id]")) dirty.add(node);
          node.querySelectorAll("[data-entry-id]").forEach((added) => dirty.add(added));
        }
      }
      if (dirty.size > 0 && frame === 0) frame = requestAnimationFrame(flush);
    });
    observer.observe(container, { childList: true, subtree: true, characterData: true });

    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
      for (const block of blocks.keys()) for (const attribute of HIT_ATTRIBUTES) block.removeAttribute(attribute);
      paintFindHighlights([], []);
    };
  }, [containerRef, hits, currentKey, occurrence, query]);
}
