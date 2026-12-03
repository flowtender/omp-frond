/** React hooks and persisted setters for floating the latest prompt at the top of the transcript, and for pushing a floating prompt aside on mobile. */

import { useSyncExternalStore } from "react";

export const STICKY_PROMPT_STORAGE_KEY = "frond-sticky-prompt";
export const STICKY_PROMPT_COLLAPSED_STORAGE_KEY = "frond-sticky-prompt-collapsed";

/** A boolean kept in localStorage that components read with `use` and change with `set`. */
function storedFlag(key: string, fallback: boolean) {
  let value: boolean | null = null;
  const listeners = new Set<() => void>();
  const read = () => {
    try {
      const stored = window.localStorage.getItem(key);
      return stored === null ? fallback : stored === "true";
    } catch {
      return fallback;
    }
  };
  const getSnapshot = () => (value ??= read());
  const subscribe = (listener: () => void) => {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
  };
  return {
    use: () => useSyncExternalStore(subscribe, getSnapshot, () => fallback),
    set(next: boolean) {
      value = next;
      try {
        window.localStorage.setItem(key, String(next));
      } catch {}
      listeners.forEach((listener) => listener());
    },
  };
}

const sticky = storedFlag(STICKY_PROMPT_STORAGE_KEY, true);
const collapsed = storedFlag(STICKY_PROMPT_COLLAPSED_STORAGE_KEY, false);

export const setStickyPrompt = sticky.set;
export const setStickyPromptCollapsed = collapsed.set;

/** Whether the latest prompt floats at the top of the transcript. On by default. */
export const useStickyPrompt = sticky.use;

/** Whether a floating prompt is pushed to the side (mobile layout only; the stylesheet applies it). */
export const useStickyPromptCollapsed = collapsed.use;
