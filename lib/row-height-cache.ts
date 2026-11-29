/** Remembers the last measured height of each transcript row by render key, so a row that unmounts or scrolls away gets its real height back as a placeholder. */

const MAX_ROWS = 4000;
const heights = new Map<string, number>();

export function getRowHeight(key: string): number | undefined {
  return heights.get(key);
}

/** Keeps the most recently measured rows; the oldest measurement is dropped first. */
export function setRowHeight(key: string, height: number) {
  if (!(height > 0)) return;
  heights.delete(key);
  heights.set(key, height);
  if (heights.size > MAX_ROWS) heights.delete(heights.keys().next().value!);
}
