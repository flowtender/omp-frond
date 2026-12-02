/** Orders runs of tool calls and their results by when each tool finished, keeping a call that is still running last, in call order. */

import type { ToolResultMessage } from "./types";

/** When a tool finished, or `Infinity` while it is running or has no result. */
export function toolFinishedAt(result: ToolResultMessage | undefined): number {
  if (!result) return Infinity;
  if (result.liveTiming) return result.liveTiming.endedAt ?? Infinity;
  return result.timestamp ?? Infinity;
}

/** Sorts every run of consecutive tool items by finish time; items outside a run keep their place, and equal finish times keep their order. */
export function orderToolRuns<T, U extends T>(items: readonly T[], isTool: (item: T) => item is U, finishedAt: (item: U) => number): T[] {
  const ordered: T[] = [];
  let run: { item: U; at: number }[] = [];
  const flush = () => {
    run.sort((a, b) => (a.at === b.at ? 0 : a.at < b.at ? -1 : 1));
    for (const { item } of run) ordered.push(item);
    run = [];
  };
  for (const item of items) {
    if (isTool(item)) {
      run.push({ item, at: finishedAt(item) });
    } else {
      flush();
      ordered.push(item);
    }
  }
  flush();
  return ordered;
}
