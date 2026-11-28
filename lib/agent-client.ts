/** Typed fetch helper for /api/agent commands. */

import { PROMPT_CACHE_WARM_CODE, type PromptCacheLossWarning } from "./prompt-cache-shared";
import { clearSessionContinuation } from "./workspace-memory";

// Client-side helper for POST /api/agent/[id].
//
// Every /api/agent/[id] route returns one of:
//   { success: true, data: <result> }
//   { error: string }              (non-2xx)
//
// Call sites previously repeated the same 5-line fetch block 13× in
// hooks/useAgentSession.ts. This helper collapses that down to one line.

export class AgentCommandError extends Error {
  constructor(
    message: string,
    public readonly status: number,
    public readonly code?: string,
    public readonly accepted?: boolean,
    /** Set when the command was held back because it would discard a warm prompt cache. */
    public readonly cacheLoss?: PromptCacheLossWarning,
  ) {
    super(message);
    this.name = "AgentCommandError";
  }
}

/** The warning of a command held back because it would discard a warm prompt cache. */
export function promptCacheLossOf(error: unknown): PromptCacheLossWarning | undefined {
  return error instanceof AgentCommandError && error.code === PROMPT_CACHE_WARM_CODE ? error.cacheLoss : undefined;
}

/**
 * Run `send` unconfirmed; when the server holds it back for a warm prompt
 * cache, ask `confirm` and run it again confirmed. Resolves false when the
 * user kept the cache, so nothing ran.
 */
export async function sendConfirmingCacheLoss(
  send: (confirmCacheLoss: boolean) => Promise<unknown>,
  confirm: (warning: PromptCacheLossWarning) => Promise<boolean>,
): Promise<boolean> {
  try {
    await send(false);
    return true;
  } catch (error) {
    const warning = promptCacheLossOf(error);
    if (!warning) throw error;
    if (!await confirm(warning)) return false;
    await send(true);
    return true;
  }
}

export function isPromptRejectedError(error: unknown): error is AgentCommandError {
  return error instanceof AgentCommandError
    && (error.code === "prompt_rejected" || error.code === "runtime_expired")
    && error.accepted === false;
}

export interface SessionIdentity {
  sessionId: string;
  runtimeId: string | null;
}

export interface RuntimeSessionBinding {
  current: string | null;
  openingId?: string;
  onIdentity?: (identity: SessionIdentity, request: SessionIdentity) => boolean | void;
}

/** Accept a response only while its request still owns the selected identity. */
export function canApplySessionIdentity(current: SessionIdentity, identity: SessionIdentity, request: SessionIdentity): boolean {
  return (current.sessionId === identity.sessionId && current.runtimeId === identity.runtimeId)
    || (current.runtimeId === request.runtimeId
      && (current.sessionId === request.sessionId || current.sessionId === identity.sessionId));
}

/**
 * GET /api/agent/[id] without the system prompt, for status reads: the usage read after each
 * reply and on every stream connect, the settle and reconcile polls. None of them shows the
 * prompt, and it is nearly all of the reply (context files, skills, tool notes: hundreds of KB
 * in a large project), fetched again after every model call (#1302).
 */
export function agentStatusUrl(sessionId: string): string {
  return `/api/agent/${encodeURIComponent(sessionId)}?systemPrompt=0`;
}

export async function sendAgentCommand<T = unknown>(
  sessionId: string,
  command: Record<string, unknown>,
  runtime?: RuntimeSessionBinding,
): Promise<T> {
  const runtimeId = runtime?.current ?? null;
  const request = { sessionId, runtimeId };
  const res = await fetch(`/api/agent/${encodeURIComponent(runtimeId ?? sessionId)}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...(runtime?.openingId ? { "X-OMP-Project-Opening": runtime.openingId } : {}) },
    body: JSON.stringify(command),
  });
  const body = (await res.json().catch(() => ({}))) as {
    success?: boolean;
    data?: T;
    error?: string;
    code?: string;
    accepted?: boolean;
    cacheLoss?: PromptCacheLossWarning;
    sessionId?: string;
    runtimeId?: string;
  };
  if (!res.ok || body.error) {
    if (res.status === 428 && runtime?.openingId && typeof window !== "undefined") {
      window.dispatchEvent(new CustomEvent("omp-project-approval-required", { detail: runtime.openingId }));
    }
    // Retry only when the server guarantees that the expired handle executed nothing.
    if (runtimeId && runtime?.current === runtimeId && res.status === 404
      && body.code === "runtime_expired" && body.accepted === false && body.sessionId) {
      if (runtime.onIdentity?.({ sessionId: body.sessionId, runtimeId: null }, request) !== false) {
        runtime.current = null;
        clearSessionContinuation(undefined, runtimeId);
        return sendAgentCommand<T>(body.sessionId, command, runtime);
      }
    }
    throw new AgentCommandError(
      body.error ?? `HTTP ${res.status}`,
      res.status,
      body.code,
      body.accepted,
      body.cacheLoss,
    );
  }
  if (runtime && runtime.current === runtimeId && body.sessionId && body.runtimeId) {
    const identity = { sessionId: body.sessionId, runtimeId: body.runtimeId };
    if (runtime.onIdentity?.(identity, request) !== false) runtime.current = body.runtimeId;
  }
  return body.data as T;
}
