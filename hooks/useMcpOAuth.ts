"use client";

/** Runs an MCP server's OAuth sign-in and sign-out over `/api/mcp/oauth` and exposes the step the sign-in waits on. */

import { useCallback, useEffect, useRef, useState } from "react";
import { openExternal } from "@/lib/open-external";

export interface McpOAuthTarget {
  name: string;
  scope: "user" | "project";
  cwd?: string | null;
  sessionId?: string | null;
  openingId?: string;
}

export type McpOAuthState =
  | { phase: "idle" }
  | { phase: "starting" }
  /** `pasted` is true once an address was sent and the flow has not moved on, so a mismatching address leaves the box usable. */
  | { phase: "auth"; url: string; instructions: string | null; pasted: boolean }
  | { phase: "progress"; message: string }
  | { phase: "success" }
  | { phase: "error"; message: string };

export interface McpOAuth {
  state: McpOAuthState;
  /** True from the click until the sign-in succeeds, fails or is cancelled. */
  working: boolean;
  start: () => void;
  /** Closes the stream, which cancels the sign-in on the server. */
  cancel: () => void;
  submit: (address: string) => Promise<void>;
  /** Resolves a message for the user: whether a stored sign-in was removed, or why it could not be. */
  signOut: () => Promise<{ ok: boolean; message: string }>;
}

function query(target: McpOAuthTarget): string {
  const params = new URLSearchParams({ name: target.name, scope: target.scope });
  if (target.cwd) params.set("cwd", target.cwd);
  if (target.sessionId) params.set("sessionId", target.sessionId);
  if (target.openingId) params.set("openingId", target.openingId);
  return `/api/mcp/oauth?${params}`;
}

/** `onSuccess` runs once the server has stored the credential. A sign-in in flight belongs to the server it started for. */
export function useMcpOAuth(target: McpOAuthTarget, onSuccess: () => void): McpOAuth {
  const [state, setState] = useState<McpOAuthState>({ phase: "idle" });
  const eventSourceRef = useRef<EventSource | null>(null);
  const tokenRef = useRef<string | null>(null);
  const url = query(target);

  const cancel = useCallback(() => {
    eventSourceRef.current?.close();
    eventSourceRef.current = null;
    tokenRef.current = null;
    setState({ phase: "idle" });
  }, []);

  useEffect(() => {
    cancel();
    return () => { eventSourceRef.current?.close(); };
  }, [url, cancel]);

  const start = useCallback(() => {
    eventSourceRef.current?.close();
    setState({ phase: "starting" });
    const source = new EventSource(url);
    eventSourceRef.current = source;
    const finish = (next: McpOAuthState) => {
      source.close();
      tokenRef.current = null;
      setState(next);
    };
    source.onmessage = (event) => {
      const data = JSON.parse(event.data) as { type: string; token?: string; url?: string; instructions?: string | null; message?: string };
      if (data.type === "started") {
        tokenRef.current = data.token ?? null;
      } else if (data.type === "auth") {
        setState({ phase: "auth", url: data.url!, instructions: data.instructions ?? null, pasted: false });
        openExternal(data.url!);
      } else if (data.type === "progress") {
        setState((current) => current.phase === "auth" ? current : { phase: "progress", message: data.message! });
      } else if (data.type === "success") {
        finish({ phase: "success" });
        onSuccess();
      } else if (data.type === "error") {
        finish({ phase: "error", message: data.message! });
      } else if (data.type === "cancelled") {
        finish({ phase: "idle" });
      }
    };
    // The server closes the stream after its last event, so an error after success or failure is that close.
    source.onerror = () => {
      source.close();
      setState((current) => current.phase === "success" || current.phase === "error" || current.phase === "idle"
        ? current
        : { phase: "error", message: "Connection lost" });
    };
  }, [onSuccess, url]);

  const submit = useCallback(async (address: string) => {
    const token = tokenRef.current;
    if (!token || !address.trim()) return;
    try {
      const response = await fetch("/api/mcp/oauth", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token, code: address.trim() }),
      });
      if (!response.ok) {
        const body = await response.json().catch(() => ({})) as { error?: string };
        setState({ phase: "error", message: body.error ?? `Server error ${response.status}` });
        return;
      }
      setState((current) => current.phase === "auth" ? { ...current, pasted: true } : current);
    } catch (caught) {
      setState({ phase: "error", message: caught instanceof Error ? caught.message : "Network error" });
    }
  }, []);

  const signOut = useCallback(async () => {
    try {
      const response = await fetch(url, { method: "DELETE" });
      const body = await response.json().catch(() => ({})) as { cleared?: boolean; error?: string };
      if (!response.ok) return { ok: false, message: body.error ?? `Server error ${response.status}` };
      setState({ phase: "idle" });
      return { ok: true, message: body.cleared ? `Signed ${target.name} out.` : `${target.name} had no stored sign-in.` };
    } catch (caught) {
      return { ok: false, message: caught instanceof Error ? caught.message : "Network error" };
    }
  }, [target.name, url]);

  return { state, working: state.phase === "starting" || state.phase === "auth" || state.phase === "progress", start, cancel, submit, signOut };
}
