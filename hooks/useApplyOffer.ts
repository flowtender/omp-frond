/** Holds the chat a saved edit was made for, fixed when the edit is saved, so a later chat switch cannot redirect the offer to apply it. */

import { useCallback, useState } from "react";

/** The chat that was open when the edit was saved. */
export interface ApplyTarget {
  sessionId: string;
  runtimeId?: string;
  openingId?: string;
  chatName?: string;
}

/** The chat open in the panel right now. */
interface OpenChat {
  sessionId: string | null | undefined;
  runtimeId?: string;
  openingId?: string;
  chatName?: string;
}

/**
 * `offer()` records `chat` as the target of the apply offer, or clears the offer when no chat is open.
 * Call it from the handler that saves, so `chat` is the chat open when the save started.
 */
export function useApplyOffer(chat: OpenChat): { target: ApplyTarget | null; offer: () => void; dismiss: () => void } {
  const [target, setTarget] = useState<ApplyTarget | null>(null);
  const { sessionId, runtimeId, openingId, chatName } = chat;
  const offer = useCallback(() => {
    setTarget(sessionId ? { sessionId, runtimeId, openingId, chatName } : null);
  }, [sessionId, runtimeId, openingId, chatName]);
  const dismiss = useCallback(() => setTarget(null), []);
  return { target, offer, dismiss };
}
