"use client";

/** A shared store, kept in localStorage, for the names of the skills the next new chat starts without. */

import { useSyncExternalStore } from "react";

export const NEXT_CHAT_SKILLS_STORAGE_KEY = "frond-next-chat-disabled-skills";

const NONE: readonly string[] = [];
let disabled: readonly string[] | undefined;
const listeners = new Set<() => void>();

function readStored(): readonly string[] {
  try {
    const parsed: unknown = JSON.parse(window.localStorage.getItem(NEXT_CHAT_SKILLS_STORAGE_KEY) ?? "[]");
    return Array.isArray(parsed) ? parsed.filter((name): name is string => typeof name === "string") : NONE;
  } catch {
    return NONE;
  }
}

/** Disabled names, so a skill installed later starts on. */
export function getNextChatDisabledSkills(): readonly string[] {
  disabled ??= readStored();
  return disabled;
}

export function setNextChatDisabledSkills(next: readonly string[]): void {
  disabled = next.length > 0 ? next : NONE;
  try {
    if (next.length > 0) window.localStorage.setItem(NEXT_CHAT_SKILLS_STORAGE_KEY, JSON.stringify(next));
    else window.localStorage.removeItem(NEXT_CHAT_SKILLS_STORAGE_KEY);
  } catch {}
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function useNextChatDisabledSkills(): readonly string[] {
  return useSyncExternalStore(subscribe, getNextChatDisabledSkills, () => NONE);
}
