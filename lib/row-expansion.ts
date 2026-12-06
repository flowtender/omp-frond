/** Names the expansion state a transcript row renders in, so its measured height is stored per state, and signals when that state changes. */

import { useSyncExternalStore } from "react";
import { getExpansionPreference, getToolExpansionPreference, subscribeExpansionPreference, type ExpansionKind, type ExpansionScope } from "./expansion-preference";
import { isToolCallExpanded, subscribeToolCallExpansion } from "./tool-call-expansion";

const GLOBAL_KINDS: readonly ExpansionKind[] = ["thinking", "process", "compaction"];

/** One letter per card: the reader's own choice for the call, else the mode its tool follows. */
function callState(toolCallId: string, toolName: string, scope: ExpansionScope | null): string {
  const own = isToolCallExpanded(toolCallId);
  if (own !== undefined) return own ? "E" : "C";
  return (scope?.tools ?? getToolExpansionPreference(toolName))[0];
}

/**
 * The expansion state a row mounts in, under the scope its transcript renders in. A fold the reader opens is not part of it:
 * that row stays mounted and measures under its own key, and a remount starts folded again.
 */
export function rowExpansionState(calls: readonly { toolCallId: string; toolName: string }[], scope: ExpansionScope | null): string {
  return GLOBAL_KINDS.map((kind) => (scope?.[kind] ?? getExpansionPreference(kind))[0]).join("")
    + calls.map(({ toolCallId, toolName }) => callState(toolCallId, toolName, scope)).join("");
}

/** The key a row's height is stored and read under: the row's identity, then its expansion state. */
export function rowHeightKey(rowKey: string, expansion: string): string {
  return `${rowKey}|${expansion}`;
}

let version = 0;

function subscribe(listener: () => void): () => void {
  const bump = () => {
    version++;
    listener();
  };
  const stops = [subscribeExpansionPreference(bump), subscribeToolCallExpansion(bump)];
  return () => stops.forEach((stop) => stop());
}

/** Re-renders the caller whenever any expansion preference or call override changes, so row states are read again. */
export function useRowExpansionVersion(): number {
  return useSyncExternalStore(subscribe, () => version, () => 0);
}
