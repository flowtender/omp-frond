"use client";

/** Holds the conversation find bar's state: instant hits in the loaded messages, the server's hits for the rest of the branch, and the occurrence the reader is on. */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { findHitKey, findInMessages, mergeFindHits, stepFindPosition, type FindHit, type FindPosition } from "@/lib/transcript-find";
import type { AgentMessage } from "@/lib/types";

/** How long typing pauses before the server is asked; the loaded messages answer on every keystroke. */
const REMOTE_DEBOUNCE_MS = 250;

interface RemoteFind {
  key: string;
  hits?: FindHit[];
  failed?: boolean;
}

/** What the find bar shows and does. */
export interface TranscriptFindState {
  open: boolean;
  setOpen: (open: boolean) => void;
  query: string;
  setQuery: (query: string) => void;
  /** Whether tool calls and results (diffs included), shell output and thinking are searched too. */
  deep: boolean;
  setDeep: (deep: boolean) => void;
  /** Occurrences across all hits; the bar steps through each one. */
  total: number;
  /** The blocks holding hits, in order; empty while the bar is closed or the query is blank. */
  hits: readonly FindHit[];
  /** The block holding the occurrence the reader is on, if any. */
  activeHit: FindHit | null;
  /** 0-based occurrence inside `activeHit`. */
  activeOccurrence: number;
  /** 1-based over all occurrences; 0 while none is selected. */
  position: number;
  /** The server is still reading history the browser does not hold. */
  searchingFarther: boolean;
  failed: boolean;
  next: () => void;
  previous: () => void;
  /** Jumps to `hit`: its first occurrence, or the current one when it is the block the reader is on. */
  goTo: (hit: FindHit) => void;
}

const NO_HITS: readonly FindHit[] = [];

export function useTranscriptFind({ sessionId, leafId, messages, entryIds, hasEarlierMessages, hideThinking, onJump }: {
  /** The id the find route addresses the session by. */
  sessionId: string | undefined;
  leafId: string | null;
  messages: readonly AgentMessage[];
  entryIds: readonly (string | undefined)[];
  hasEarlierMessages: boolean;
  hideThinking: boolean;
  onJump: (hit: FindHit, occurrence: number) => void;
}): TranscriptFindState {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [deep, setDeep] = useState(false);
  const [active, setActive] = useState<{ key: string; occurrence: number } | null>(null);
  const [remote, setRemote] = useState<RemoteFind | null>(null);

  const needle = query.trim();
  const searching = open && needle.length > 0;
  const local = useMemo(
    () => searching ? findInMessages(messages, entryIds, needle, { deep, hideThinking }) : { hits: [], missingThinking: false },
    [searching, messages, entryIds, needle, deep, hideThinking],
  );
  // Older history is not in the browser, and neither is thinking it holds as a preview.
  const needsRemote = searching && Boolean(sessionId) && (hasEarlierMessages || local.missingThinking);
  const needsRemoteRef = useRef(needsRemote);
  needsRemoteRef.current = needsRemote;

  const remoteKey = `${sessionId}|${leafId}|${deep}|${hideThinking}|${needle}`;
  useEffect(() => {
    if (!searching || !sessionId || !needsRemoteRef.current) return;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      const params = new URLSearchParams({ q: needle });
      if (leafId) params.set("leafId", leafId);
      if (deep) params.set("deep", "1");
      if (hideThinking) params.set("hideThinking", "1");
      try {
        const response = await fetch(`/api/sessions/${encodeURIComponent(sessionId)}/find?${params}`, { signal: controller.signal });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const { hits } = await response.json() as { hits: FindHit[] };
        if (!controller.signal.aborted) setRemote({ key: remoteKey, hits });
      } catch {
        if (!controller.signal.aborted) setRemote({ key: remoteKey, failed: true });
      }
    }, REMOTE_DEBOUNCE_MS);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [searching, sessionId, leafId, needle, deep, hideThinking, remoteKey]);

  const current = remote?.key === remoteKey ? remote : null;
  const hits = useMemo(() => mergeFindHits(local.hits, current?.hits), [local.hits, current?.hits]);
  const failed = needsRemote && current?.failed === true;
  const searchingFarther = needsRemote && !current;

  const activeIndex = active === null ? -1 : hits.findIndex((hit) => findHitKey(hit) === active.key);
  const activeHit = activeIndex < 0 ? null : hits[activeIndex];
  // The block's count can shrink as the server's reading replaces the local one.
  const activeOccurrence = activeHit ? Math.min(active!.occurrence, activeHit.count - 1) : 0;
  const { starts, total } = useMemo(() => {
    const starts: number[] = [];
    let total = 0;
    for (const hit of hits) {
      starts.push(total);
      total += hit.count;
    }
    return { starts, total };
  }, [hits]);

  const select = useCallback((position: FindPosition | null) => {
    if (!position) return;
    const hit = hits[position.index];
    setActive({ key: findHitKey(hit), occurrence: position.occurrence });
    onJump(hit, position.occurrence);
  }, [hits, onJump]);

  // The newest occurrence is where the reader starts; it is picked again when the block they were on stops matching.
  useEffect(() => {
    if (searching && activeIndex < 0) select(stepFindPosition(hits, null, -1));
  }, [searching, hits, activeIndex, select]);

  useEffect(() => {
    setActive(null);
    setRemote(null);
  }, [sessionId, leafId]);

  const step = useCallback((delta: 1 | -1) => {
    select(stepFindPosition(hits, activeIndex < 0 ? null : { index: activeIndex, occurrence: activeOccurrence }, delta));
  }, [hits, activeIndex, activeOccurrence, select]);
  const goTo = useCallback((hit: FindHit) => {
    const index = hits.indexOf(hit);
    if (index >= 0) select({ index, occurrence: index === activeIndex ? activeOccurrence : 0 });
  }, [hits, activeIndex, activeOccurrence, select]);

  return {
    open, setOpen, query, setQuery, deep, setDeep,
    total,
    hits: searching ? hits : NO_HITS,
    activeHit: searching ? activeHit : null,
    activeOccurrence,
    position: activeIndex < 0 ? 0 : starts[activeIndex] + activeOccurrence + 1,
    searchingFarther, failed,
    next: useCallback(() => step(1), [step]),
    previous: useCallback(() => step(-1), [step]),
    goTo,
  };
}
