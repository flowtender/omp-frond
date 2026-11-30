/** Tokenizes split-view diff hunks into syntax-highlighted old and new source fragments, and gates highlighting by total patch size. */

import { highlightLines, type SyntaxToken } from "./syntax-lines";
import type { SplitDiffCell, SplitDiffFile } from "./patch";

export type DiffToken = SyntaxToken;

/** Tokenize each contiguous hunk as a complete old and new source fragment. */
export function highlightDiffFile(file: SplitDiffFile, language: string): WeakMap<SplitDiffCell, DiffToken[]> {
  const result = new WeakMap<SplitDiffCell, DiffToken[]>();
  let left: SplitDiffCell[] = [];
  let right: SplitDiffCell[] = [];
  const highlightSide = (cells: SplitDiffCell[]) => {
    if (!cells.length) return;
    const lines = highlightLines(cells.map((cell) => cell.text).join("\n"), language);
    if (lines) cells.forEach((cell, index) => result.set(cell, lines[index] ?? []));
  };
  const flush = () => {
    highlightSide(left);
    highlightSide(right);
    left = [];
    right = [];
  };
  for (const row of file.rows) {
    if (row.type === "gap" || (row.type === "hunk" && row.text.startsWith("@@"))) {
      flush();
    } else if (row.type === "line") {
      if (row.left.type !== "empty" && !row.left.unloaded) left.push(row.left);
      if (row.right.type !== "empty" && !row.right.unloaded) right.push(row.right);
    }
  }
  flush();
  return result;
}

export const MAX_STREAMING_HIGHLIGHT_CHARS = 100_000;

/** Keep tokenization bounded while each new patch snapshot arrives. A finished diff has the same limit as its streaming preview, so highlighting does not appear or vanish when the result lands. */
export function canHighlightDiff(files: SplitDiffFile[]): boolean {
  const limit = MAX_STREAMING_HIGHLIGHT_CHARS;
  let size = 0;
  for (const file of files) {
    for (const row of file.rows) {
      if (row.type === "line") {
        size += row.left.text.length + row.right.text.length + 2;
        if (size > limit) return false;
      }
    }
  }
  return true;
}
