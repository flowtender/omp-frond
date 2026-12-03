/** Tracks which live model requests are still drawing their wires, so a tool handoff waits only for the request it follows. */

const drawing = new Set<number>();
const listeners = new Set<() => void>();

/** Marks the request as drawing until the returned function is called. */
export function markRequestDrawing(request: number): () => void {
  drawing.add(request);
  for (const listener of listeners) listener();
  return () => {
    drawing.delete(request);
    for (const listener of listeners) listener();
  };
}

export function subscribeRequestDrawing(listener: () => void): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

export function isRequestDrawing(request: number | undefined): boolean {
  return request !== undefined && drawing.has(request);
}
