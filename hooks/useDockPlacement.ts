"use client";

/** Stores in browser localStorage where the floating todo and subagent panels sit: beside the transcript or in the screen margins. */

import { useSyncExternalStore } from "react";

export const DOCK_PLACEMENTS = ["beside", "margins"] as const;
export type DockPlacement = (typeof DOCK_PLACEMENTS)[number];

const storageKey = "omp-dock-placement";
const changeEvent = "omp-dock-placement-changed";

function readPlacement(): DockPlacement {
  try {
    const stored = window.localStorage.getItem(storageKey);
    return DOCK_PLACEMENTS.find((placement) => placement === stored) ?? "beside";
  } catch {
    return "beside";
  }
}

function subscribe(listener: () => void): () => void {
  const onStorage = (event: StorageEvent) => {
    if (event.key === storageKey || event.key === null) listener();
  };
  window.addEventListener(changeEvent, listener);
  window.addEventListener("storage", onStorage);
  return () => {
    window.removeEventListener(changeEvent, listener);
    window.removeEventListener("storage", onStorage);
  };
}

export function setDockPlacement(placement: DockPlacement): void {
  try { window.localStorage.setItem(storageKey, placement); }
  catch { return; }
  window.dispatchEvent(new Event(changeEvent));
}

export function useDockPlacement(): DockPlacement {
  return useSyncExternalStore(subscribe, readPlacement, () => "beside");
}
