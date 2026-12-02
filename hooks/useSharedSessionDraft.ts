/** A React hook that keeps a saved session's composer draft synchronized across devices by re-reading it when the activity stream reports a newer revision, and returns a save trigger. */

import { useCallback, useEffect, useRef } from "react";
import { watchActivityTopic } from "@/lib/activity-client";
import type { SharedSessionDraft } from "@/lib/session-draft-shared";
import { getSessionDraftSync, type SessionDraftComposer } from "@/lib/session-draft-sync";

export interface SharedSessionDraftOptions {
  /** The saved session shown in the composer, or null for a new or unsaved session. */
  sessionId: string | null;
  readDraft: () => SharedSessionDraft;
  applyRemoteDraft: (draft: SharedSessionDraft) => void;
}

/**
 * Keeps the composer's draft for a saved session in step with other devices
 * viewing it (lib/session-draft-sync.ts). Returns `saveSoon`, which the composer
 * calls after each local change to schedule a save.
 */
export function useSharedSessionDraft({ sessionId, readDraft, applyRemoteDraft }: SharedSessionDraftOptions): () => void {
  const composerRef = useRef({ readDraft, applyRemoteDraft });

  useEffect(() => {
    composerRef.current = { readDraft, applyRemoteDraft };
  });

  useEffect(() => {
    if (!sessionId) return;
    const sync = getSessionDraftSync(sessionId);
    const composer: SessionDraftComposer = {
      readDraft: () => composerRef.current.readDraft(),
      applyRemoteDraft: (draft) => composerRef.current.applyRemoteDraft(draft),
    };
    sync.attach(composer);
    void sync.refresh();
    const stopWatching = watchActivityTopic("composer-draft", (frame) => {
      const revision = frame.draftRevisions[sessionId];
      if (revision !== undefined && revision > sync.knownRevision) void sync.refresh();
    });
    // A suspended page runs no timers, so the last edits would wait for the user to come back.
    const saveWhenHidden = () => {
      if (document.visibilityState === "hidden") sync.flushNow();
    };
    document.addEventListener("visibilitychange", saveWhenHidden);
    return () => {
      stopWatching();
      document.removeEventListener("visibilitychange", saveWhenHidden);
      sync.detach(composer);
      // Save what this composer held; the sync reads the draft store once detached.
      sync.kick();
    };
  }, [sessionId]);

  return useCallback(() => {
    if (sessionId) getSessionDraftSync(sessionId).kick();
  }, [sessionId]);
}
