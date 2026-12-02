/** Names the expansion state a transcript row renders in, so its measured height is stored per state, and signals when that state changes. */

import { useSyncExternalStore } from "react";
import { getExpansionPreference, getToolExpansionPreference, subscribeExpansionPreference, type ExpansionKind } from "./expansion-preference";
import { isToolCallExpanded, subscribeToolCallExpansion } from "./tool-call-expansion";

const GLOBAL_KINDS: readonly ExpansionKind[] = ["thinking", "process", "compaction"];

/** One letter per card: the reader's own choice for the call, else the mode its tool follows. */
function callState(toolCallId: string, toolName: string): string {
  const own = isToolCallExpanded(toolCallId);
  if (own !== undefined) return own ? "E" : "C";
  return getToolExpansionPreference(toolName)[0];
}

/**
 * The expansion state a row mounts in. A fold the reader opens is not part of it: that row stays mounted and
 * measures under its own key, and a remount starts folded again.
 */
export function rowExpansionState(calls: readonly { toolCallId: string; toolName: string }[]): string {
  return GLOBAL_KINDS.map((kind) => getExpansionPreference(kind)[0]).join("") + calls.map(({ toolCallId, toolName }) => callState(toolCallId, toolName)).join("");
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
