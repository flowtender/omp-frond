/** Remembers the most recent keys of effects that play once, so a row that remounts does not play its effect again. */

export function createPlayedKeys(limit: number) {
  const keys = new Set<string>();
  return {
    has: (key: string) => keys.has(key),
    add(key: string) {
      keys.add(key);
      if (keys.size <= limit) return;
      const oldest = keys.values().next().value;
      if (oldest !== undefined) keys.delete(oldest);
    },
  };
}
