/** Renders a draft system prompt through omp's own prompt builder, with an open chat's tools and skills or with default tools. */

import type { AgentTool } from "@oh-my-pi/pi-agent-core";
import type { Skill } from "@oh-my-pi/pi-coding-agent/extensibility/skills";
import {
  buildSystemPrompt,
  DEFAULT_SYSTEM_PROMPT_TOOL_NAMES,
  projectSystemPromptToolMetadata,
} from "@oh-my-pi/pi-coding-agent/system-prompt";
import type { PromptPreviewResult } from "./api-types";

/**
 * The preview approximates the chat's real prompt. It omits what the SDK keeps private to a session: rulebook
 * rules, always-apply rules, MCP server instructions, and anything an extension changes in `before_agent_start`.
 * It forces the draft in as the prompt, so it shows what the file would produce if it were the winner.
 */

/** The members of a live session the preview reads. */
export interface PromptPreviewSession {
  model?: { provider: string; id: string };
  getActiveToolNames(): string[];
  getToolByName(name: string): AgentTool | undefined;
  readonly promptSkills: readonly Skill[];
}

/** The live SDK session as the preview reads it; `undefined` for a stand-in that lacks the members. */
export function previewSessionOf(session: object): PromptPreviewSession | undefined {
  if (!("getActiveToolNames" in session && "getToolByName" in session && "promptSkills" in session)) return undefined;
  // `AgentSessionLike` types these members loosely; the object behind it is the SDK's `AgentSession`.
  const live = session as PromptPreviewSession;
  return live;
}

export interface PromptPreviewRequest {
  cwd: string;
  /** `text` is a literal prompt; `template` is rendered with the live context. */
  kind: "text" | "template";
  draft: string;
  session?: PromptPreviewSession;
}

interface TemplateErrorShape {
  message?: string;
  line?: number;
  column?: number;
}

function sessionInputs(session: PromptPreviewSession) {
  const toolNames = session.getActiveToolNames();
  const tools = new Map<string, AgentTool>();
  for (const name of toolNames) {
    const tool = session.getToolByName(name);
    if (tool) tools.set(name, tool);
  }
  return {
    toolNames,
    tools: projectSystemPromptToolMetadata(tools, { mode: "compact", toolNames }),
    skills: session.promptSkills,
    model: session.model ? `${session.model.provider}/${session.model.id}` : undefined,
  };
}

export async function renderPromptPreview({ cwd, kind, draft, session }: PromptPreviewRequest): Promise<PromptPreviewResult> {
  const inputs = session ? sessionInputs(session) : { toolNames: [...DEFAULT_SYSTEM_PROMPT_TOOL_NAMES] };
  try {
    const built = await buildSystemPrompt({
      cwd,
      ...inputs,
      ...(kind === "template" ? { systemPromptTemplate: draft } : { resolvedCustomPrompt: draft }),
    });
    return { ok: true, basis: session ? "chat" : "generic", blocks: built.systemPrompt };
  } catch (error) {
    // omp wraps a bad template in a plain Error whose cause carries the parser's line and column.
    const cause: unknown = error instanceof Error ? error.cause : undefined;
    const parsed: TemplateErrorShape = cause && typeof cause === "object" ? cause : {};
    return {
      ok: false,
      error: typeof parsed.message === "string" ? parsed.message : error instanceof Error ? error.message : String(error),
      ...(typeof parsed.line === "number" ? { line: parsed.line } : {}),
      ...(typeof parsed.column === "number" ? { column: parsed.column } : {}),
    };
  }
}
