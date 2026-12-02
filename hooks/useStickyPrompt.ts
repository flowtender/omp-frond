/** A React hook and persisted setter for floating the latest prompt at the top of the transcript while its reply scrolls beneath it. */

import { useSyncExternalStore } from "react";

export const STICKY_PROMPT_STORAGE_KEY = "frond-sticky-prompt";

function readStored(): boolean {
  try {
    return window.localStorage.getItem(STICKY_PROMPT_STORAGE_KEY) !== "false";
  } catch {
    return true;
  }
}

let enabled: boolean | null = null;
const listeners = new Set<() => void>();

function getSnapshot(): boolean {
  if (enabled === null) enabled = readStored();
  return enabled;
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function setStickyPrompt(next: boolean): void {
  enabled = next;
  try {
    window.localStorage.setItem(STICKY_PROMPT_STORAGE_KEY, String(next));
  } catch {}
  listeners.forEach((listener) => listener());
}

/** Whether the latest prompt floats at the top of the transcript. On by default. */
export function useStickyPrompt(): boolean {
  return useSyncExternalStore(subscribe, getSnapshot, () => true);
}
