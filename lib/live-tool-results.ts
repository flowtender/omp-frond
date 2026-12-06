/** Folds a run's tool execution events into the live results of its running tools, keyed by tool call id, for the main chat and the subagent peek. */

import type { AgentEventLike } from "./agent-event-wire";
import { CODEMODE_TOOL_NAME } from "./codemode-view";
import { attachDeferredTaskResults } from "./task-tool-display";
import { isNestedToolExecutionEvent } from "./tool-execution-events";
import type { AgentMessage, ToolResultMessage } from "./types";

export type LiveToolResults = Map<string, ToolResultMessage>;

/**
 * The live results after one `tool_execution_*` event, or `results` itself when it changes nothing.
 * A call another tool made (a codemode script's) belongs to its parent's card and is skipped.
 */
export function applyToolExecutionEvent(results: LiveToolResults, event: AgentEventLike, now = Date.now()): LiveToolResults {
  if (isNestedToolExecutionEvent(event)) return results;
  const id = event.toolCallId as string;
  const name = event.toolName as string;
  const pendingShellToolName = typeof event.pendingShellToolName === "string" ? event.pendingShellToolName : undefined;
  const existing = results.get(id);
  switch (event.type) {
    case "tool_execution_start": {
      if (existing) return results;
      const startedAt = typeof event.executionStartedAt === "number" ? event.executionStartedAt : now;
      return new Map(results).set(id, { role: "toolResult", toolCallId: id, toolName: name, content: [], liveTiming: { startedAt }, pendingShellToolName });
    }
    case "tool_execution_update": {
      const partialResult = event.partialResult as Partial<ToolResultMessage> | undefined;
      // Live output for shells; for codemode, the calls its script has made so far.
      const content = name === "bash" || name === CODEMODE_TOOL_NAME ? partialResult?.content : undefined;
      const startedAt = event.executionStartedAt;
      if (!Array.isArray(content) && typeof startedAt !== "number") return results;
      const liveTiming = existing?.liveTiming ?? (typeof startedAt === "number" ? { startedAt } : undefined);
      if (liveTiming?.endedAt !== undefined || (!Array.isArray(content) && existing)) return results;
      return new Map(results).set(id, {
        role: "toolResult",
        toolCallId: id,
        toolName: name,
        content: Array.isArray(content) ? content : [],
        isError: Array.isArray(content) ? partialResult?.isError : undefined,
        details: Array.isArray(content) ? partialResult?.details : undefined,
        liveTiming,
        pendingShellToolName: pendingShellToolName ?? existing?.pendingShellToolName,
      });
    }
    case "tool_execution_end": {
      if (!existing) return results;
      const result = event.result as Partial<ToolResultMessage> | undefined;
      return new Map(results).set(id, {
        ...existing,
        content: result?.content ?? existing.content,
        details: result?.details ?? existing.details,
        isError: event.isError === true,
        durationMs: result?.durationMs,
        liveTiming: existing.liveTiming && { ...existing.liveTiming, endedAt: now },
      });
    }
    default:
      return results;
  }
}

/** The live results once a tool's result message has joined the transcript. */
export function withoutLiveToolResult(results: LiveToolResults, toolCallId: string): LiveToolResults {
  if (!results.has(toolCallId)) return results;
  const next = new Map(results);
  next.delete(toolCallId);
  return next;
}

/** Every tool result a transcript shows by call id: the committed result messages over the live ones, with deferred task results attached. */
export function transcriptToolResults(live: LiveToolResults, messages: readonly AgentMessage[]): Map<string, ToolResultMessage> {
  const results = new Map(live);
  for (const message of messages) {
    if (message.role === "toolResult") results.set(message.toolCallId, message);
  }
  attachDeferredTaskResults(results, messages);
  return results;
}
