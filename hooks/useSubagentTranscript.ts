"use client";

/**
 * Follows one subagent's transcript: a running subagent through its event stream, with the reply in progress in a streaming store
 * and its running tools as live results; a finished one through a single transcript read.
 */

import { useEffect, useMemo, useState } from "react";
import { sendAgentCommand, type RuntimeSessionBinding } from "@/lib/agent-client";
import { applyToolExecutionEvent, transcriptToolResults, withoutLiveToolResult, type LiveToolResults } from "@/lib/live-tool-results";
import { carryMessageKeys, messageRenderKeys } from "@/lib/message-keys";
import { normalizeToolCalls } from "@/lib/normalize";
import { createStreamingStore, type ClientAssistantMessageEvent } from "@/lib/streaming-message";
import type { AgentMessage } from "@/lib/types";

type TranscriptEntry = { id: string; type: string; message?: AgentMessage };

interface Transcript {
  messages: AgentMessage[];
  entryIds: string[];
  aliases: ReadonlyMap<string, string>;
  epoch: number;
}

const EMPTY_TRANSCRIPT: Transcript = { messages: [], entryIds: [], aliases: new Map(), epoch: 0 };
const NO_LIVE_TOOLS: LiveToolResults = new Map();

/** The transcript read from `entries`; messages already shown keep their render keys. */
function readTranscript(previous: Transcript, entries: readonly TranscriptEntry[]): Transcript {
  const messages: AgentMessage[] = [];
  const entryIds: string[] = [];
  for (const entry of entries) {
    if (entry.type !== "message" || !entry.message) continue;
    messages.push(normalizeToolCalls(entry.message));
    entryIds.push(entry.id);
  }
  return { messages, entryIds, ...carryMessageKeys(previous, { messages, entryIds }) };
}

export function useSubagentTranscript({ sessionId, runtimeId, onRuntimeIdentity, subagentId, active }: {
  sessionId: string;
  runtimeId?: string;
  onRuntimeIdentity?: RuntimeSessionBinding["onIdentity"];
  subagentId: string;
  active: boolean;
}) {
  const [store] = useState(createStreamingStore);
  const [transcript, setTranscript] = useState(EMPTY_TRANSCRIPT);
  const [liveTools, setLiveTools] = useState(NO_LIVE_TOOLS);
  // Only the first transcript counts as loading: a later read (the run ended) replaces rows already on screen.
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  /** The subagent's own omp session id, which its row heights are stored under. */
  const [subagentSessionId, setSubagentSessionId] = useState<string | null>(null);

  useEffect(() => {
    let disposed = false;
    let stream: EventSource | null = null;
    setError(null);

    /** A finished subagent, or one whose stream the server refused, is read once from its session file. */
    const readFinished = async () => {
      try {
        const result = await sendAgentCommand<{ entries: TranscriptEntry[] }>(sessionId, {
          type: "get_subagent_messages",
          subagentId,
        }, { current: runtimeId ?? null, onIdentity: (identity, request) => {
          if (disposed) return false;
          return onRuntimeIdentity?.(identity, request);
        } });
        if (disposed) return;
        store.dispatch({ type: "end" });
        setLiveTools(NO_LIVE_TOOLS);
        setTranscript((previous) => readTranscript(previous, result.entries));
        // The file's header entry carries the session id.
        setSubagentSessionId(result.entries.find((entry) => entry.type === "session")?.id ?? null);
      } catch (failure) {
        if (!disposed) setError(failure instanceof Error ? failure.message : String(failure));
      } finally {
        if (!disposed) setLoading(false);
      }
    };

    const handleEvent = (event: { type: string; [key: string]: unknown }) => {
      switch (event.type) {
        case "connected":
          store.dispatch({ type: event.isStreaming === true ? "start" : "end" });
          setLiveTools(NO_LIVE_TOOLS);
          setTranscript((previous) => readTranscript(previous, event.entries as TranscriptEntry[]));
          setSubagentSessionId(event.subagentSessionId as string);
          setLoading(false);
          break;
        case "agent_start":
          store.dispatch({ type: "start" });
          break;
        case "agent_end":
          store.dispatch({ type: "end" });
          setLiveTools(NO_LIVE_TOOLS);
          break;
        case "message_start":
        case "message_update": {
          const blockEvent = event.assistantMessageEvent as ClientAssistantMessageEvent | undefined;
          if (blockEvent) store.dispatch({ type: "delta", event: blockEvent });
          else if ((event.message as AgentMessage | undefined)?.role === "assistant") store.dispatch({ type: "snapshot", message: event.message as AgentMessage });
          break;
        }
        case "message_end": {
          const completed = event.message as AgentMessage;
          setTranscript((previous) => ({ ...previous, messages: [...previous.messages, normalizeToolCalls(completed)] }));
          if (completed.role === "toolResult") setLiveTools((previous) => withoutLiveToolResult(previous, completed.toolCallId));
          if (completed.role === "assistant") store.dispatch({ type: "end" });
          break;
        }
        case "tool_execution_start":
        case "tool_execution_update":
        case "tool_execution_end":
          setLiveTools((previous) => applyToolExecutionEvent(previous, event));
          break;
      }
    };

    if (active) {
      const opened = new EventSource(`/api/agent/${encodeURIComponent(runtimeId ?? sessionId)}/subagents/${encodeURIComponent(subagentId)}/events`);
      stream = opened;
      opened.onmessage = (message) => handleEvent(JSON.parse(message.data as string));
      // A refused stream (the run ended, or the chat is no longer live) does not reconnect.
      opened.onerror = () => {
        if (opened.readyState !== EventSource.CLOSED) return;
        stream = null;
        void readFinished();
      };
    } else {
      void readFinished();
    }

    return () => {
      disposed = true;
      stream?.close();
    };
  }, [active, sessionId, runtimeId, onRuntimeIdentity, subagentId, store]);

  const { messages, entryIds, aliases, epoch } = transcript;
  const messageKeys = useMemo(() => messageRenderKeys(entryIds, messages.length, aliases, epoch), [entryIds, messages.length, aliases, epoch]);
  const toolResults = useMemo(() => transcriptToolResults(liveTools, messages), [liveTools, messages]);
  return { messages, entryIds, messageKeys, keyEpoch: epoch, toolResults, store, loading, error, subagentSessionId };
}
