/**
 * Follows one running subagent's live omp session for an SSE stream: reads its transcript, reply in progress and running tools in one step,
 * then forwards its events without repeating what that read showed. Mirrors omp's `SessionFocusController` attach.
 */

import type { AgentMessage } from "@oh-my-pi/pi-agent-core";
import type { RpcOwnedSubagent } from "@oh-my-pi/pi-coding-agent/modes/rpc/rpc-subagents";
import { AgentRegistry, type AgentRef } from "@oh-my-pi/pi-coding-agent/registry/agent-registry";
import { isAgentViewSession, type AgentViewSession } from "@oh-my-pi/pi-coding-agent/session/agent-session-handle";
import { toWireEvent } from "@oh-my-pi/pi-coding-agent/session/loop-end-wire";
import type { SessionEntry } from "@oh-my-pi/pi-coding-agent/session/session-entries";
import { sameMessageContent, sessionMessagePersistenceKey } from "@oh-my-pi/pi-coding-agent/session/turn-persistence";
import type { AgentEventLike } from "./agent-event-wire";

export interface SubagentEventSource {
  /** The subagent's own omp session id. */
  readonly sessionId: string;
  /** Every entry of the subagent's transcript when it was read. */
  readonly entries: readonly SessionEntry[];
  /** The subagent's run was under way when it was read, streaming or waiting between loops. */
  readonly running: boolean;
  isAlive(): boolean;
  /** Takes the one listener: the events held since the read, the reply in progress and running tools, then live events. */
  onEvent(listener: (event: AgentEventLike) => void): () => void;
  close(): void;
}

/**
 * A message's identity in both the rebuilt transcript and live events, as omp's focus attach keys it.
 * The key can collide for distinct messages minted in the same millisecond, so a hit is confirmed by content.
 */
function transcriptKey(message: AgentMessage): unknown {
  if (message.role === "custom" || message.role === "hookMessage") return `custom:${message.customType}:${message.timestamp}`;
  return sessionMessagePersistenceKey(message) ?? message;
}

/** Ends the source once the registry reports the subagent's ref no longer running, replaced or gone. */
function watchSubagentRun(ref: AgentRef): (end: () => void) => () => void {
  return (end) => AgentRegistry.global().onChange((event) => {
    if (event.ref.id !== ref.id) return;
    if (event.type === "removed" || event.ref.generation !== ref.generation || event.ref.status !== "running") end();
  });
}

/** Follows a running subagent until its run ends or `signal` aborts; undefined for a subagent without a live session here. */
export function followSubagent(owned: RpcOwnedSubagent | undefined, signal: AbortSignal): Promise<SubagentEventSource> | undefined {
  if (!owned || !isAgentViewSession(owned.session)) return undefined;
  return openSubagentEventSource(owned.session, { watchEnd: watchSubagentRun(owned.ref), signal });
}

/**
 * Subscribes before reading so nothing emitted meanwhile is lost; the events that arrived before the read
 * and that it already shows are dropped. Closes itself when `watchEnd` fires or `signal` aborts.
 */
export async function openSubagentEventSource(
  session: AgentViewSession,
  { watchEnd, signal }: { watchEnd: (end: () => void) => () => void; signal?: AbortSignal },
): Promise<SubagentEventSource> {
  const held: { event: AgentEventLike; arrival: number }[] = [];
  let arrivals = 0;
  let listener: ((event: AgentEventLike) => void) | null = null;
  let closed = false;
  const deliver = (event: AgentEventLike) => {
    if (listener) listener(event);
    else held.push({ event, arrival: ++arrivals });
  };
  const unsubscribe = session.subscribe((event) => deliver(toWireEvent(event) as unknown as AgentEventLike));
  const close = () => {
    if (closed) return;
    closed = true;
    listener = null;
    held.length = 0;
    unsubscribe();
    stopWatching();
    signal?.removeEventListener("abort", close);
  };
  // Before a listener attaches, `isAlive()` turning false is what tells the stream the run is over.
  const stopWatching = watchEnd(() => {
    listener?.({ type: "session_shutdown" });
    close();
  });
  signal?.addEventListener("abort", close, { once: true });
  if (signal?.aborted) close();

  // A tool result emitted just before the subscription must be in the transcript read below.
  await session.settleInFlightMessagePersistence();

  // Read in one tick: every held event up to `liveRead` came before these reads.
  const liveRead = arrivals;
  const entries = [...session.sessionManager.getEntries()];
  const replayed = new Map<unknown, AgentMessage[]>();
  const resultTools = new Set<string>();
  for (const message of session.buildTranscriptSessionContext().messages) {
    const key = transcriptKey(message);
    const colliding = replayed.get(key);
    if (colliding) colliding.push(message);
    else replayed.set(key, [message]);
    if (message.role === "toolResult") resultTools.add(message.toolCallId);
  }
  const live = session.agent.state.streamMessage;
  const runningTools = session.activeToolExecutionUpdates();
  const running = session.isStreaming || session.runStartedAt !== undefined;

  /** Whether the read above already shows an event that arrived before it. */
  const shownByRead = (event: AgentEventLike) => {
    switch (event.type) {
      case "agent_start":
      case "agent_end":
        return true;
      case "tool_execution_start":
        return resultTools.has(event.toolCallId as string);
      case "tool_execution_update":
        return true;
      case "message_start":
      case "message_update":
      case "message_end": {
        const message = event.message as AgentMessage;
        if (replayed.get(transcriptKey(message))?.some((candidate) => sameMessageContent(candidate, message))) return true;
        // A reply still streaming at the read is `live`; one that ended by then is drawn by its own end.
        return message.role === "assistant" && event.type !== "message_end";
      }
      default:
        return false;
    }
  };

  return {
    sessionId: session.sessionManager.getSessionId(),
    entries,
    running,
    isAlive: () => !closed,
    onEvent(next) {
      for (const { event, arrival } of held) if (arrival <= liveRead && !shownByRead(event)) next(event);
      if (live?.role === "assistant") next({ type: "message_update", message: live });
      for (const update of runningTools) next(toWireEvent(update) as unknown as AgentEventLike);
      for (const { event, arrival } of held) if (arrival > liveRead) next(event);
      held.length = 0;
      listener = next;
      return close;
    },
    close,
  };
}
