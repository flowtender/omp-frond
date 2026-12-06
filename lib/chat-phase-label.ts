/** Produces the status line shown during an agent turn, choosing a translated label from the current phase and tool activity, with compaction taking precedence. */

import type { AgentPhase } from "@/hooks/useAgentSession";

/** The i18n translate function shape this module needs. */
export type Translate = (key: string, params?: Record<string, string | number>) => string;

/**
 * The status line shown while the agent is working.
 *
 * `isCompacting` takes precedence over the phase: auto-compaction can hold a turn for a
 * while before the next token arrives, and reporting the underlying "waiting for model"
 * phase in the meantime reads as a hang. Compaction is what the user needs to know.
 */
export function phaseLabel(phase: AgentPhase, t: Translate, isCompacting?: boolean): string | null {
  if (isCompacting) return t("chat.compacting");
  if (phase?.kind === "running_tools") {
    const latest = phase.tools[phase.tools.length - 1];
    if (latest?.progress) {
      return `${t("chat.runningNamedTool", { name: latest.name })} ${latest.progress}`;
    }
    const names = phase.tools.map((tool) => tool.name);
    if (names.length === 0) return t("chat.runningTool");
    if (names.length === 1) return t("chat.runningNamedTool", { name: names[0] });
    if (names.length <= 3) return t("chat.runningTools", { names: names.join(", ") });
    return t("chat.runningToolsMore", { names: names.slice(0, 2).join(", "), count: names.length - 2 });
  }
  if (phase?.kind === "waiting_model") return t("chat.waitingModel");
  if (phase?.kind === "running_command") return t("chat.runningCommand");
  return null;
}

/** Tools with a verb of their own for the status line; any other tool reads as "Running tool". */
const TOOL_GERUNDS: Record<string, string> = {
  read: "chat.toolGerund.read",
  edit: "chat.toolGerund.edit",
  write: "chat.toolGerund.write",
  grep: "chat.toolGerund.search",
  find: "chat.toolGerund.search",
  glob: "chat.toolGerund.search",
  ast_grep: "chat.toolGerund.search",
  ast_edit: "chat.toolGerund.edit",
  bash: "chat.runningCommand",
  eval: "chat.toolGerund.eval",
  todo: "chat.toolGerund.todo",
  ask: "chat.toolGerund.ask",
  wait: "chat.toolGerund.wait",
  debug: "chat.toolGerund.debug",
  task: "chat.toolGerund.task",
  web_search: "chat.toolGerund.search",
  lsp: "chat.toolGerund.lsp",
};

/** One label per queued tool, duplicates dropped, so the status line cycles through what the batch still has to do. */
export function queuedToolLabels(tools: readonly { name: string }[], t: Translate): string[] {
  return [...new Set(tools.map((tool) => t(TOOL_GERUNDS[tool.name] ?? "chat.runningTool")))];
}

/**
 * The status lines to show under the transcript, cycled when there are several, or null when there is nothing to say:
 * no run, output already streaming, or no phase and no compaction. A reply that so far holds only reasoning reads as thinking.
 */
export function phaseStatus(
  state: { agentRunning: boolean; hasStreamingContent: boolean; streamingOnlyThinking: boolean; agentPhase: AgentPhase; isCompacting: boolean },
  t: Translate,
): string[] | null {
  if (!state.agentRunning) return null;
  if (state.hasStreamingContent) return state.streamingOnlyThinking ? [t("chat.thinking")] : null;
  if (state.agentPhase?.kind === "queued_tools" && !state.isCompacting) return queuedToolLabels(state.agentPhase.tools, t);
  const label = phaseLabel(state.agentPhase, t, state.isCompacting);
  return label === null ? null : [label];
}
