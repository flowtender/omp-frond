/** Keeps open `ctx.ui.custom()` views as a stack: the newest takes the screen and input, and closing it returns to the one beneath. */

/**
 * omp's overlay stack (`ui/shell/overlays.ts` in the SDK) does the same: opening a view moves
 * focus into it, closing it hands focus back to the view beneath. Every helper returns the
 * stack it was given when nothing changes, so a repeated close does not re-render.
 */

/** Replaces the view with the same id where it stands (a repaint), or pushes it on top. */
export function pushCustomView<T extends { id: string }>(stack: T[], view: T): T[] {
  const index = stack.findIndex((item) => item.id === view.id);
  if (index === -1) return [...stack, view];
  if (stack[index] === view) return stack;
  return stack.map((item, itemIndex) => itemIndex === index ? view : item);
}

/** Removes exactly the view with this id. */
export function closeCustomView<T extends { id: string }>(stack: T[], id: string): T[] {
  if (!stack.some((item) => item.id === id)) return stack;
  return stack.filter((item) => item.id !== id);
}

/** Keeps only the views the server still holds; a close sent while the event stream was down never arrives. */
export function retainCustomViews<T extends { id: string }>(stack: T[], ids: ReadonlySet<string>): T[] {
  if (stack.every((item) => ids.has(item.id))) return stack;
  return stack.filter((item) => ids.has(item.id));
}

/** The view that takes the screen and the input. */
export function topCustomView<T>(stack: readonly T[]): T | null {
  return stack.at(-1) ?? null;
}

/** How many open views sit beneath the one that is shown. */
export function hiddenCustomViewCount(stack: readonly unknown[]): number {
  return Math.max(0, stack.length - 1);
}
