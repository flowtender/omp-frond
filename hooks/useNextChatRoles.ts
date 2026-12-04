"use client";

/** A shared store, kept in localStorage, for the roles and active role the next new chat starts with. */

import { useSyncExternalStore } from "react";
import type { NextChatChoice } from "@/lib/model-role-edits";

export const NEXT_CHAT_ROLES_STORAGE_KEY = "frond-next-chat-roles";

let choice: NextChatChoice | null | undefined;
const listeners = new Set<() => void>();

function readStored(): NextChatChoice | null {
  try {
    const raw = window.localStorage.getItem(NEXT_CHAT_ROLES_STORAGE_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : null;
    return parsed && typeof parsed === "object" ? parsed as NextChatChoice : null;
  } catch {
    return null;
  }
}

/** The stored choice, or null when new chats follow the global role setup. */
export function getNextChatRoles(): NextChatChoice | null {
  if (choice === undefined) choice = readStored();
  return choice;
}

export function setNextChatRoles(next: NextChatChoice | null): void {
  choice = next;
  try {
    if (next === null) window.localStorage.removeItem(NEXT_CHAT_ROLES_STORAGE_KEY);
    else window.localStorage.setItem(NEXT_CHAT_ROLES_STORAGE_KEY, JSON.stringify(next));
  } catch {}
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function useNextChatRoles(): NextChatChoice | null {
  return useSyncExternalStore(subscribe, getNextChatRoles, () => null);
}
