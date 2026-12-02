"use client";

/** Holds the conversation find bar's state: instant hits in the loaded messages, the server's hits for the rest of the branch, and the hit the reader is on. */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { findHitKey, findInMessages, mergeFindHits, type FindHit } from "@/lib/transcript-find";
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
  total: number;
  /** The hits the bar counts, in order; empty while the bar is closed or the query is blank. */
  hits: readonly FindHit[];
  /** The hit the reader is on, if any. */
  activeHit: FindHit | null;
  /** 1-based; 0 while no hit is selected. */
  position: number;
  /** The server is still reading history the browser does not hold. */
  searchingFarther: boolean;
  failed: boolean;
  next: () => void;
  previous: () => void;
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
  onJump: (hit: FindHit) => void;
}): TranscriptFindState {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [deep, setDeep] = useState(false);
  const [activeKey, setActiveKey] = useState<string | null>(null);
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

  const activeIndex = activeKey === null ? -1 : hits.findIndex((hit) => findHitKey(hit) === activeKey);

  const select = useCallback((hit: FindHit) => {
    setActiveKey(findHitKey(hit));
    onJump(hit);
  }, [onJump]);

  // The newest hit is where the reader starts; it is picked again when the one they were on stops matching.
  useEffect(() => {
    if (searching && hits.length > 0 && activeIndex < 0) select(hits[hits.length - 1]);
  }, [searching, hits, activeIndex, select]);

  useEffect(() => {
    setActiveKey(null);
    setRemote(null);
  }, [sessionId, leafId]);

  const step = useCallback((delta: 1 | -1) => {
    if (hits.length === 0) return;
    const from = activeIndex < 0 ? (delta > 0 ? -1 : hits.length) : activeIndex;
    select(hits[(from + delta + hits.length) % hits.length]);
  }, [hits, activeIndex, select]);

  return {
    open, setOpen, query, setQuery, deep, setDeep,
    total: hits.length,
    hits: searching ? hits : NO_HITS,
    activeHit: searching && activeIndex >= 0 ? hits[activeIndex] : null,
    /** 1-based; 0 while no hit is selected. */
    position: activeIndex + 1,
    searchingFarther, failed,
    next: useCallback(() => step(1), [step]),
    previous: useCallback(() => step(-1), [step]),
  };
}
