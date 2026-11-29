/** Reads and writes the browser-local switches for features that trade storage or work for speed, and notifies subscribers when one changes. */

const persistRowHeightsKey = "omp-persist-row-heights";
const changeEvent = "omp-optimizations-changed";

/** Whether measured transcript row heights are saved in the browser for later visits; on unless switched off. */
export function readPersistRowHeights(): boolean {
  try { return window.localStorage.getItem(persistRowHeightsKey) !== "off"; }
  catch { return true; }
}

export function setPersistRowHeights(enabled: boolean): void {
  try { window.localStorage.setItem(persistRowHeightsKey, enabled ? "on" : "off"); }
  catch { return; }
  window.dispatchEvent(new Event(changeEvent));
}

export function subscribeOptimizations(listener: () => void): () => void {
  const onStorage = (event: StorageEvent) => {
    if (event.key === persistRowHeightsKey || event.key === null) listener();
  };
  window.addEventListener(changeEvent, listener);
  window.addEventListener("storage", onStorage);
  return () => {
    window.removeEventListener(changeEvent, listener);
    window.removeEventListener("storage", onStorage);
  };
}
