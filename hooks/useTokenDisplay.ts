/** React hook that persists and subscribes to the user's token display mode (flow, text, or off) via localStorage. */

import { useSyncExternalStore } from "react";

export const TOKEN_DISPLAY_MODES = ["flow", "text", "off"] as const;
export type TokenDisplayMode = typeof TOKEN_DISPLAY_MODES[number];

const storageKey = "omp-token-display";
const combineFoldInputKey = "omp-combine-fold-input";
const changeEvent = "omp-token-display-changed";
const defaultMode = () => "text" as const;

function separateFoldInput(): boolean {
  return false;
}

function readCombineFoldInput(): boolean {
  try {
    return window.localStorage.getItem(combineFoldInputKey) === "true";
  } catch {
    return separateFoldInput();
  }
}

function readMode(): TokenDisplayMode {
  try {
    const value = window.localStorage.getItem(storageKey);
    return value === "flow" || value === "off" ? value : defaultMode();
  } catch {
    return defaultMode();
  }
}

function subscribe(listener: () => void): () => void {
  window.addEventListener(changeEvent, listener);
  window.addEventListener("storage", listener);
  return () => {
    window.removeEventListener(changeEvent, listener);
    window.removeEventListener("storage", listener);
  };
}

function writePreference(key: string, value: string): void {
  try { window.localStorage.setItem(key, value); }
  catch { return; }
  window.dispatchEvent(new Event(changeEvent));
}

export function setTokenDisplay(mode: TokenDisplayMode): void {
  writePreference(storageKey, mode);
}

export function useTokenDisplay(): TokenDisplayMode {
  return useSyncExternalStore(subscribe, readMode, defaultMode);
}

export function setCombineFoldInput(combine: boolean): void {
  writePreference(combineFoldInputKey, String(combine));
}

export function useCombineFoldInput(): boolean {
  return useSyncExternalStore(subscribe, readCombineFoldInput, separateFoldInput);
}
