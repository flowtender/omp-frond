/**
 * When each block of a streaming reply first appeared. A thinking block lasts until the next block starts, and the
 * rows of one reply render in separate components, so the times live here, keyed by the reply's start timestamp.
 */
const MAX_TRACKED_REPLIES = 32;
const firstSeen = new Map<number, number[]>();

/** Records the blocks that have appeared since the last call. Safe to call on every update. */
export function noteStreamedBlocks(timestamp: number | undefined, count: number, now = Date.now()) {
  if (timestamp === undefined) return;
  let times = firstSeen.get(timestamp);
  if (!times) {
    times = [];
    firstSeen.set(timestamp, times);
    if (firstSeen.size > MAX_TRACKED_REPLIES) firstSeen.delete(firstSeen.keys().next().value!);
  }
  while (times.length < count) times.push(now);
}

/** Whole seconds block `index` lasted, once the next block has started; undefined while it is the newest. */
export function streamedBlockSeconds(timestamp: number | undefined, index: number): number | undefined {
  const times = timestamp === undefined ? undefined : firstSeen.get(timestamp);
  if (!times || times[index + 1] === undefined) return undefined;
  return Math.round((times[index + 1] - times[index]) / 1000);
}
