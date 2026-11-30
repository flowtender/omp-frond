"use client";

/** Gives a transcript card the questions and answers of a finished ask call, undefined until the server has read them or when it cannot. */

import { useEffect, useReducer } from "react";
import { askAnswersRequest, type AskAnswersView } from "@/lib/ask-display";

export function useAskAnswersView(toolCallId: string, details: unknown, input: unknown): AskAnswersView | undefined {
  const [, refresh] = useReducer((count: number) => count + 1, 0);
  const request = askAnswersRequest(toolCallId, details, input);
  useEffect(() => {
    let mounted = true;
    void request?.settled.then(() => { if (mounted) refresh(); });
    return () => { mounted = false; };
  }, [request]);
  return request?.view ?? undefined;
}
