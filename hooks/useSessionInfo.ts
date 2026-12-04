"use client";

/** Reads omp's own session stats and `/session` details for the open chat while the Session panel shows. */

import { useEffect, useRef, useState } from "react";
import { isPromptRejectedError, sendAgentCommand, type RuntimeSessionBinding } from "@/lib/agent-client";
import type { SessionStatsInfo } from "@/lib/omp-types";

/**
 * Asks the worker (starting the chat's runtime when it has none) once the panel opens, and again whenever
 * `version` changes. The answer belongs to the chat it was read for, so a chat switch shows none until the next read.
 * A runtime handle the worker no longer knows (it restarted) is dropped, and the saved chat is asked by its id.
 */
export function useSessionInfo(
  open: boolean,
  sessionId: string | undefined,
  runtimeId: string | undefined,
  openingId: string,
  onIdentity: RuntimeSessionBinding["onIdentity"],
  version: string,
): { info: SessionStatsInfo | null; error: string | null } {
  const [read, setRead] = useState<{ sessionId: string; info: SessionStatsInfo } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const binding = useRef<RuntimeSessionBinding>({ current: null });
  binding.current.current = runtimeId ?? null;
  binding.current.openingId = openingId;
  binding.current.onIdentity = onIdentity;

  useEffect(() => {
    if (!open || !sessionId) return;
    let stale = false;
    const command = { type: "get_session_stats" };
    sendAgentCommand<SessionStatsInfo>(sessionId, command, binding.current)
      .catch((caught) => {
        if (!isPromptRejectedError(caught)) throw caught;
        return sendAgentCommand<SessionStatsInfo>(sessionId, command, { current: null, openingId });
      })
      .then((info) => {
        if (stale) return;
        setRead({ sessionId, info });
        setError(null);
      })
      .catch((caught) => {
        if (stale) return;
        setRead(null);
        setError(caught instanceof Error ? caught.message : String(caught));
      });
    return () => { stale = true; };
  }, [open, sessionId, openingId, version]);

  return { info: read && read.sessionId === sessionId ? read.info : null, error };
}
