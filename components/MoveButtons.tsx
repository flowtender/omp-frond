"use client";

/** Up and down buttons for one row of an ordered list, plus the Alt+Arrow shortcut and the focus that follows a moved row. */

import { useLayoutEffect, useRef, type KeyboardEvent, type RefObject } from "react";

type MoveAction = "up" | "down";

function Chevron({ direction }: { direction: MoveAction }) {
  return (
    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={direction === "up" ? "m6 15 6-6 6 6" : "m6 9 6 6 6-6"} />
    </svg>
  );
}

/**
 * Moves a row and keeps keyboard focus on it. A move re-orders the rows, which
 * drops the focus of the element that was pressed; after the new order renders,
 * focus goes back to the same row's button, or to the other one when this one
 * has reached the end of the list.
 */
export function useMovableRows(order: string, move: (id: string, delta: -1 | 1) => void): {
  containerRef: RefObject<HTMLDivElement | null>;
  moveRow: (id: string, delta: -1 | 1) => void;
  onRowKeyDown: (event: KeyboardEvent, id: string) => void;
} {
  const containerRef = useRef<HTMLDivElement>(null);
  const refocus = useRef<{ id: string; action: MoveAction } | null>(null);

  useLayoutEffect(() => {
    const target = refocus.current;
    if (!target) return;
    refocus.current = null;
    const row = Array.from(containerRef.current?.querySelectorAll<HTMLElement>("[data-move-row]") ?? []).find((element) => element.dataset.moveRow === target.id);
    const buttons = row?.querySelectorAll<HTMLButtonElement>("[data-move-action]:not(:disabled)") ?? [];
    (Array.from(buttons).find((button) => button.dataset.moveAction === target.action) ?? buttons[0])?.focus();
  }, [order]);

  const moveRow = (id: string, delta: -1 | 1) => {
    refocus.current = { id, action: delta < 0 ? "up" : "down" };
    move(id, delta);
  };
  const onRowKeyDown = (event: KeyboardEvent, id: string) => {
    if (!event.altKey || (event.key !== "ArrowUp" && event.key !== "ArrowDown")) return;
    event.preventDefault();
    moveRow(id, event.key === "ArrowUp" ? -1 : 1);
  };
  return { containerRef, moveRow, onRowKeyDown };
}

export function MoveButtons({ upLabel, downLabel, canMoveUp, canMoveDown, disabled = false, onMove }: {
  upLabel: string;
  downLabel: string;
  canMoveUp: boolean;
  canMoveDown: boolean;
  disabled?: boolean;
  onMove: (delta: -1 | 1) => void;
}) {
  return (
    <>
      <button type="button" className="settings-font-chip-button" data-move-action="up" title={upLabel} aria-label={upLabel} disabled={disabled || !canMoveUp} onClick={() => onMove(-1)}>
        <Chevron direction="up" />
      </button>
      <button type="button" className="settings-font-chip-button" data-move-action="down" title={downLabel} aria-label={downLabel} disabled={disabled || !canMoveDown} onClick={() => onMove(1)}>
        <Chevron direction="down" />
      </button>
    </>
  );
}
