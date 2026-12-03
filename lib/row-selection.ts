/** Tracks which mounted transcript rows a text selection touches, so scrolling away does not unmount selected text. */

const rows = new Map<Element, (selected: boolean) => void>();
const selected = new Set<Element>();

function setSelected(row: Element, notify: (selected: boolean) => void, hit: boolean) {
  if (hit === selected.has(row)) return;
  if (hit) selected.add(row);
  else selected.delete(row);
  notify(hit);
}

function currentRange(): Range | null {
  const selection = window.getSelection();
  return selection && !selection.isCollapsed && selection.rangeCount > 0 ? selection.getRangeAt(0) : null;
}

function onSelectionChange() {
  const range = currentRange();
  for (const [row, notify] of rows) setSelected(row, notify, range?.intersectsNode(row) ?? false);
}

/** Calls `notify` whenever the row starts or stops intersecting the selection; returns the unregister function. */
export function trackRowSelection(row: Element, notify: (selected: boolean) => void): () => void {
  if (rows.size === 0) document.addEventListener("selectionchange", onSelectionChange);
  rows.set(row, notify);
  setSelected(row, notify, currentRange()?.intersectsNode(row) ?? false);
  return () => {
    rows.delete(row);
    selected.delete(row);
    if (rows.size === 0) document.removeEventListener("selectionchange", onSelectionChange);
  };
}
