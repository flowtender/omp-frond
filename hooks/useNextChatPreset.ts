"use client";

/** A shared store, kept in localStorage, for the model preset the next new chat starts with. */

import { useSyncExternalStore } from "react";

export const NEXT_CHAT_PRESET_STORAGE_KEY = "frond-next-chat-preset";

let name: string | null | undefined;
const listeners = new Set<() => void>();

/** The chosen preset's name, or null when new chats follow the global role setup. */
export function getNextChatPreset(): string | null {
  if (name === undefined) {
    try {
      name = window.localStorage.getItem(NEXT_CHAT_PRESET_STORAGE_KEY);
    } catch {
      name = null;
    }
  }
  return name;
}

export function setNextChatPreset(next: string | null): void {
  name = next;
  try {
    if (next === null) window.localStorage.removeItem(NEXT_CHAT_PRESET_STORAGE_KEY);
    else window.localStorage.setItem(NEXT_CHAT_PRESET_STORAGE_KEY, next);
  } catch {}
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function useNextChatPreset(): string | null {
  return useSyncExternalStore(subscribe, getNextChatPreset, () => null);
}
