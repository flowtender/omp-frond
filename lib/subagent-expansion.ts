/** Stores whether a subagent's transcript opens thinking, tools and compaction summaries, apart from the main chat's expansion preferences. */

import { useCallback, useMemo, useSyncExternalStore } from "react";
import type { ExpansionScope } from "./expansion-preference";

export type SubagentExpansionKind = "thinking" | "tools" | "compaction";

export const SUBAGENT_EXPANSION_KINDS: readonly SubagentExpansionKind[] = ["thinking", "tools", "compaction"];

const eventName = "frond-subagent-expansion-changed";
const storageKey = (kind: SubagentExpansionKind) => `frond-subagent-expansion-${kind}`;

/** Subagent transcripts open only the kinds the user explicitly expanded. */
export function isSubagentExpanded(kind: SubagentExpansionKind): boolean {
  if (typeof window === "undefined") return false;
  try {
    return window.localStorage.getItem(storageKey(kind)) === "expanded";
  } catch {
    return false;
  }
}

export function setSubagentExpanded(kind: SubagentExpansionKind, expanded: boolean): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(storageKey(kind), expanded ? "expanded" : "collapsed");
  } catch {
    return;
  }
  window.dispatchEvent(new Event(eventName));
}

function subscribe(listener: () => void): () => void {
  window.addEventListener(eventName, listener);
  window.addEventListener("storage", listener);
  return () => {
    window.removeEventListener(eventName, listener);
    window.removeEventListener("storage", listener);
  };
}

/** The expansion scope for a subagent transcript and the current state of each kind. */
export function useSubagentExpansion(): { scope: ExpansionScope; expanded: Record<SubagentExpansionKind, boolean> } {
  const state = useSyncExternalStore(
    subscribe,
    () => SUBAGENT_EXPANSION_KINDS.map((kind) => (isSubagentExpanded(kind) ? "1" : "0")).join(""),
    () => "000",
  );
  return useMemo(() => {
    const expanded = Object.fromEntries(SUBAGENT_EXPANSION_KINDS.map((kind, index) => [kind, state[index] === "1"])) as Record<SubagentExpansionKind, boolean>;
    const scope = Object.fromEntries(SUBAGENT_EXPANSION_KINDS.map((kind) => [kind, expanded[kind] ? "expanded" : "collapsed"])) as ExpansionScope;
    return { scope, expanded };
  }, [state]);
}

export function useToggleSubagentExpansion(): (kind: SubagentExpansionKind) => void {
  return useCallback((kind) => setSubagentExpanded(kind, !isSubagentExpanded(kind)), []);
}
