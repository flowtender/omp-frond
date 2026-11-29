/** Replaces the debug package in browser bundles with a no-op so micromark's dev build skips its per-token logging. */

const logNothing = () => {};

export default function createDebug() {
  return logNothing;
}
