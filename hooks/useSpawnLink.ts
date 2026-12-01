"use client";

/** Marks the transcript card that spawned a hovered subagent and measures a connector from that card to the subagent's row. */

import { useCallback, useEffect, useState, type RefObject } from "react";
import type { SubagentSnapshot } from "@/lib/types";

const SPAWN_LINKED_ATTRIBUTE = "data-dock-linked";

/** Endpoints in the coordinates of the column that holds both the transcript and the row. */
export interface SpawnLine {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

interface HoveredRow {
  callId: string;
  row: HTMLElement;
}

export function useSpawnLink(columnRef: RefObject<HTMLElement | null>) {
  const [hovered, setHovered] = useState<HoveredRow | null>(null);
  const [line, setLine] = useState<SpawnLine | null>(null);

  const onRowHover = useCallback((subagent: SubagentSnapshot | null, row: HTMLElement | null) => {
    setHovered(subagent?.parentToolCallId && row ? { callId: subagent.parentToolCallId, row } : null);
  }, []);

  useEffect(() => {
    const column = columnRef.current;
    if (!hovered || !column) return;
    let marked: Element | null = null;
    const measure = () => {
      // A row that was replaced under the pointer never fires mouseleave.
      if (!hovered.row.isConnected) { setHovered(null); return; }
      // The transcript mounts rows as they scroll into view, so look the card up on every measure.
      const card = column.querySelector(`[data-tool-call-id="${CSS.escape(hovered.callId)}"]`);
      if (card !== marked) {
        marked?.removeAttribute(SPAWN_LINKED_ATTRIBUTE);
        card?.setAttribute(SPAWN_LINKED_ATTRIBUTE, "");
        marked = card;
      }
      const bounds = column.getBoundingClientRect();
      const cardBox = card?.getBoundingClientRect();
      if (!cardBox || cardBox.bottom < bounds.top || cardBox.top > bounds.bottom) { setLine(null); return; }
      const rowBox = hovered.row.getBoundingClientRect();
      setLine({
        x1: cardBox.right - bounds.left,
        y1: (Math.max(cardBox.top, bounds.top) + Math.min(cardBox.bottom, bounds.bottom)) / 2 - bounds.top,
        x2: rowBox.left - bounds.left,
        y2: rowBox.top + rowBox.height / 2 - bounds.top,
      });
    };
    measure();
    column.addEventListener("scroll", measure, true);
    const observer = new ResizeObserver(measure);
    observer.observe(column);
    return () => {
      column.removeEventListener("scroll", measure, true);
      observer.disconnect();
      marked?.removeAttribute(SPAWN_LINKED_ATTRIBUTE);
      setLine(null);
    };
  }, [hovered, columnRef]);

  return { onRowHover, line };
}
