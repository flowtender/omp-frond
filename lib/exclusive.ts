/** Runs async tasks that share a key one after another, so a read-compare-write on one file never overlaps itself. */

const tails = new Map<string, Promise<void>>();

/** Starts `task` once every earlier task with the same `key` has settled; a failed task does not hold up the next. */
export async function runExclusive<T>(key: string, task: () => Promise<T>): Promise<T> {
  const previous = tails.get(key) ?? Promise.resolve();
  const run = previous.then(task);
  const tail = run.then(() => undefined, () => undefined);
  tails.set(key, tail);
  try {
    return await run;
  } finally {
    if (tails.get(key) === tail) tails.delete(key);
  }
}
