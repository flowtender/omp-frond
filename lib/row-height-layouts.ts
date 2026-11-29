/** Decides which stored transcript layouts of one conversation to keep: expired ones go, then the emptiest, never the one in use. */

/** The row heights measured while the transcript column was `width` px wide at a content font size of `fontSize` px. */
export interface RowHeightLayout {
  width: number;
  fontSize: number;
  heights: Record<string, number>;
  /** Row key to how many ms after its content mounted the row's height last changed; absent in layouts stored before it was tracked. */
  settleAges?: Record<string, number>;
  lastUsed: number;
}

export const MAX_LAYOUTS_PER_SESSION = 12;
export const MAX_LAYOUT_AGE_MS = 30 * 24 * 60 * 60 * 1000;

export function sameLayout(a: Pick<RowHeightLayout, "width" | "fontSize">, b: Pick<RowHeightLayout, "width" | "fontSize">) {
  return a.width === b.width && a.fontSize === b.fontSize;
}

export function isExpired(lastUsed: number, now: number) {
  return now - lastUsed > MAX_LAYOUT_AGE_MS;
}

const rowCount = (layout: RowHeightLayout) => Object.keys(layout.heights).length;

/**
 * Layouts a conversation keeps after `active` was used: the expired ones are dropped, then the ones
 * with the fewest measured rows (oldest first on a tie) until the cap holds. Widths crossed while
 * dragging a window edge measure only a few rows, so they go before layouts the reader worked in.
 */
export function pruneLayouts(layouts: readonly RowHeightLayout[], active: RowHeightLayout | null, now: number): RowHeightLayout[] {
  const kept = layouts.filter((layout) => layout === active || !isExpired(layout.lastUsed, now));
  while (kept.length > MAX_LAYOUTS_PER_SESSION) {
    let drop = -1;
    for (let i = 0; i < kept.length; i++) {
      if (kept[i] === active) continue;
      if (drop < 0 || rowCount(kept[i]) < rowCount(kept[drop])
        || (rowCount(kept[i]) === rowCount(kept[drop]) && kept[i].lastUsed < kept[drop].lastUsed)) drop = i;
    }
    if (drop < 0) break;
    kept.splice(drop, 1);
  }
  return kept;
}
