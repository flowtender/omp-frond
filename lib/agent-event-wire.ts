/** Filters and reshapes agent session events into the slimmer payloads the Frond browser client receives over the wire. */

import type { AgentSessionEvent as JsonAgentSessionEvent } from "@oh-my-pi/pi-coding-agent";
import { getStreamingPartialJson } from "@oh-my-pi/pi-ai/utils/block-symbols";
import { withoutMessageSignatures } from "./message-signatures";

export interface AgentEventLike {
  type: string;
  [key: string]: unknown;
}

type JsonMessageUpdateEvent = Extract<
  JsonAgentSessionEvent,
  { type: "message_update" }
>;

type JsonAssistantMessageEvent = JsonMessageUpdateEvent["assistantMessageEvent"];
type JsonToolCallStartEvent = Extract<JsonAssistantMessageEvent, { type: "toolcall_start" }>;
type JsonToolCallDeltaEvent = Extract<JsonAssistantMessageEvent, { type: "toolcall_delta" }>;

export type ClientAssistantMessageEvent =
  | Exclude<JsonAssistantMessageEvent, { type: "toolcall_start" | "toolcall_delta" }>
  | (JsonToolCallStartEvent & { id?: string; toolName?: string })
  | (JsonToolCallDeltaEvent & { id?: string; toolName?: string });

const OMITTED_EVENT_TYPES = new Set([
  "turn_end",
  // Carries the whole appended entry (an extension's custom entry, such as a
  // codemode `store()` write, can be 1 MiB), and nothing in the browser reads it.
  "entry_appended",
]);

/**
 * How many nested calls a codemode progress snapshot keeps. The script
 * publishes every call made so far each time one starts or finishes, so the
 * bytes on the wire grow with the square of the call count.
 */
export const CODEMODE_SNAPSHOT_CALL_LIMIT = 200;

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * A `tool_execution_*` event for a call that another tool made while it ran
 * (`ctx.executeTool()`, which codemode scripts use). The SDK gives those
 * `parentToolCallId` and ids of the form `<parent>/<n>`; the model never sees
 * them as tool calls, and the parent's own updates already report them.
 */
export function isNestedToolExecutionEvent(event: AgentEventLike): boolean {
  return (
    event.type === "tool_execution_start"
    || event.type === "tool_execution_update"
    || event.type === "tool_execution_end"
  ) && typeof event.parentToolCallId === "string" && event.parentToolCallId !== "";
}

/** Keep the newest calls of a codemode snapshot (`details.calls`) and count the rest. */
function truncateCodemodeSnapshot(partialResult: unknown): unknown {
  if (!isObject(partialResult) || !isObject(partialResult.details)) return partialResult;
  const calls = partialResult.details.calls;
  if (!Array.isArray(calls) || calls.length <= CODEMODE_SNAPSHOT_CALL_LIMIT) return partialResult;
  return {
    ...partialResult,
    details: {
      ...partialResult.details,
      calls: calls.slice(-CODEMODE_SNAPSHOT_CALL_LIMIT),
      omittedCalls: calls.length - CODEMODE_SNAPSHOT_CALL_LIMIT,
    },
  };
}

/**
 * Nested calls travel as a slim start and end, and their progress updates are
 * dropped. A `tool_execution_end` carries only the result's `durationMs`: the
 * browser renders the tool result message that follows, while the raw result
 * can hold up to 1 MiB of bash output in `structuredContent`.
 */
function toClientToolExecutionEvent(event: AgentEventLike): AgentEventLike | null {
  const nested = isNestedToolExecutionEvent(event);
  if (event.type === "tool_execution_start") {
    if (!nested) return event;
    return {
      type: "tool_execution_start",
      toolCallId: event.toolCallId,
      toolName: event.toolName,
      parentToolCallId: event.parentToolCallId,
    };
  }
  if (event.type === "tool_execution_update") {
    if (nested) return null;
    return {
      type: "tool_execution_update",
      toolCallId: event.toolCallId,
      toolName: event.toolName,
      // The browser's running-tool timer starts from it.
      ...(typeof event.executionStartedAt === "number" ? { executionStartedAt: event.executionStartedAt } : {}),
      partialResult: event.toolName === "codemode"
        ? truncateCodemodeSnapshot(event.partialResult)
        : event.partialResult,
    };
  }
  const durationMs = isObject(event.result) ? event.result.durationMs : undefined;
  return {
    type: "tool_execution_end",
    toolCallId: event.toolCallId,
    toolName: event.toolName,
    isError: event.isError,
    ...(typeof durationMs === "number" ? { result: { durationMs } } : {}),
    ...(nested ? { parentToolCallId: event.parentToolCallId } : {}),
  };
}

/** The SDK's argument buffer of a tool call still streaming is symbol-keyed and would vanish in SSE JSON, so it travels as `rawInput`. */
function withStreamingToolInput(message: Record<string, unknown>): Record<string, unknown> {
  const blocks = message.content;
  if (message.role !== "assistant" || !Array.isArray(blocks)) return message;
  let content: unknown[] | undefined;
  blocks.forEach((block: unknown, index) => {
    if (!isObject(block) || block.type !== "toolCall") return;
    const rawInput = getStreamingPartialJson(block);
    if (rawInput === undefined) return;
    content ??= blocks.slice();
    content[index] = { ...block, rawInput };
  });
  return content ? { ...message, content } : message;
}

/** A `message_start` / `message_end` for a transcript system message (prompt and tool loadout). */
export function isSystemMessageEvent(event: AgentEventLike): boolean {
  return (event.type === "message_start" || event.type === "message_end")
    && isObject(event.message)
    && event.message.role === "system";
}

/**
 * Apply Frond's event filters: signatures stripped from messages, a reply update
 * as the whole message, tool progress slimmed, and `agent_end` reduced to the
 * flags the browser reads.
 */
export function toClientAgentEvent(event: AgentEventLike): AgentEventLike | null {
  if (OMITTED_EVENT_TYPES.has(event.type)) return null;
  // Pi >= 0.86 appends the prompt and tool loadout to the transcript as system
  // messages, which the agent loop announces like any message. They carry the
  // whole prompt plus every tool schema and are never rendered, so drop them
  // before they cost the browser bandwidth.
  if (isSystemMessageEvent(event)) return null;
  if (event.type === "message_start" || event.type === "message_end") {
    const message = withoutMessageSignatures(event.message);
    if (message !== event.message) return { ...event, message };
  }
  // The agent loop announces a finished message (a tool result, a delivered
  // user message) with `message_start` and `message_end` back to back. The
  // browser builds only an assistant reply from its start and reads nothing
  // but the role of the others, so their body (an image read's base64) went
  // out twice.
  if (event.type === "message_start" && isObject(event.message) && event.message.role !== "assistant") {
    return { type: "message_start", message: { role: event.message.role } };
  }

  if (event.type === "message_update") {
    // The browser reads `message`; the delta event repeats it and carries the cumulative partial.
    if (!isObject(event.message)) return null;
    const { assistantMessageEvent: _delta, ...update } = event;
    void _delta;
    return { ...update, message: withoutMessageSignatures(withStreamingToolInput(event.message)) };
  }

  if (
    event.type === "tool_execution_start"
    || event.type === "tool_execution_update"
    || event.type === "tool_execution_end"
  ) return toClientToolExecutionEvent(event);

  if (event.type === "agent_end") return {
    type: "agent_end",
    ...(typeof event.isTerminal === "boolean" ? { isTerminal: event.isTerminal } : {}),
    ...(typeof event.aborted === "boolean" ? { aborted: event.aborted } : {}),
  };
  return event;
}
