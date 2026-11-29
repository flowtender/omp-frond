"use client";

/** Provides the transcript's file-line lookup to tool cards, so a streaming edit can show the lines it replaces. */

import { createContext, useContext, useMemo, useRef } from "react";
import { createSnapshotLines, type SnapshotLines } from "@/lib/snapshot-lines";
import type { AgentMessage } from "@/lib/types";

export const SnapshotLinesContext = createContext<SnapshotLines | undefined>(undefined);

export function useSnapshotLines(): SnapshotLines | undefined {
  return useContext(SnapshotLinesContext);
}

/**
 * A lookup over the committed messages whose identity never changes, so providing it re-renders no tool card.
 * It reads the newest messages when asked and rebuilds its index when a message has been committed since.
 */
export function useSnapshotLinesProvider(messages: readonly AgentMessage[], committedCount: number): SnapshotLines {
  const latest = useRef({ messages, committedCount });
  latest.current = { messages, committedCount };
  return useMemo<SnapshotLines>(() => {
    let built: { count: number; lookup: SnapshotLines } | undefined;
    return (path, tag) => {
      const { messages: current, committedCount: count } = latest.current;
      if (built?.count !== count) built = { count, lookup: createSnapshotLines(current.slice(0, count)) };
      return built.lookup(path, tag);
    };
  }, []);
}
