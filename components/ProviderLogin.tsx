"use client";

/** Runs a provider's browser login over `/api/auth/login/[provider]` and renders the step it is waiting on. */

import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import { useI18n } from "@/hooks/useI18n";
import { openExternal } from "@/lib/open-external";
import { OAuthPastePanel } from "./OAuthPastePanel";

export type ProviderLoginState =
  | { phase: "idle" }
  | { phase: "connecting" }
  | { phase: "auth"; url: string; instructions: string | null; token: string }
  | { phase: "device_code"; userCode: string; verificationUri: string; intervalSeconds: number | null; expiresInSeconds: number | null }
  | { phase: "prompt"; message: string; placeholder: string | null; token: string }
  | { phase: "select"; message: string; options: { id: string; label: string }[]; token: string }
  | { phase: "progress"; message: string }
  | { phase: "success" }
  | { phase: "error"; message: string };

export interface ProviderLogin {
  state: ProviderLoginState;
  /** True from the click until the flow succeeds, fails or is cancelled. */
  working: boolean;
  inputValue: string;
  setInputValue: (value: string) => void;
  inputRef: RefObject<HTMLInputElement | null>;
  start: () => void;
  /** Closes the stream and returns to idle. */
  reset: () => void;
  submitCode: (token: string, code: string) => Promise<void>;
  submitSelection: (token: string, value: string) => Promise<void>;
}

/** `onSuccess` runs once the server has stored the credential and refreshed the runtime. */
export function useProviderLogin(providerId: string, onSuccess: () => void): ProviderLogin {
  const [state, setState] = useState<ProviderLoginState>({ phase: "idle" });
  const [inputValue, setInputValue] = useState("");
  const eventSourceRef = useRef<EventSource | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (state.phase === "auth" || state.phase === "prompt") {
      setTimeout(() => inputRef.current?.focus(), 50);
    }
  }, [state.phase]);

  const reset = useCallback(() => {
    eventSourceRef.current?.close();
    eventSourceRef.current = null;
    setState({ phase: "idle" });
    setInputValue("");
  }, []);

  // A login in flight belongs to the provider it started for.
  useEffect(() => {
    reset();
    return () => { eventSourceRef.current?.close(); };
  }, [providerId, reset]);

  const start = useCallback(() => {
    eventSourceRef.current?.close();
    setState({ phase: "connecting" });
    setInputValue("");

    const es = new EventSource(`/api/auth/login/${encodeURIComponent(providerId)}`);
    eventSourceRef.current = es;

    es.onmessage = (e) => {
      const data = JSON.parse(e.data) as {
        type: string; url?: string; instructions?: string | null;
        token?: string; message?: string; placeholder?: string | null;
        userCode?: string; verificationUri?: string; intervalSeconds?: number | null; expiresInSeconds?: number | null;
        options?: { id: string; label: string }[];
      };
      if (data.type === "auth") {
        setState({ phase: "auth", url: data.url!, instructions: data.instructions ?? null, token: data.token! });
        openExternal(data.url!);
      } else if (data.type === "device_code") {
        setState({
          phase: "device_code",
          userCode: data.userCode!,
          verificationUri: data.verificationUri!,
          intervalSeconds: data.intervalSeconds ?? null,
          expiresInSeconds: data.expiresInSeconds ?? null,
        });
        openExternal(data.verificationUri!);
      } else if (data.type === "prompt_request") {
        setState({ phase: "prompt", message: data.message!, placeholder: data.placeholder ?? null, token: data.token! });
      } else if (data.type === "select_request") {
        setState({ phase: "select", message: data.message!, options: data.options ?? [], token: data.token! });
      } else if (data.type === "progress") {
        setState({ phase: "progress", message: data.message! });
      } else if (data.type === "success") {
        es.close();
        setState({ phase: "success" });
        onSuccess();
      } else if (data.type === "error") {
        es.close();
        setState({ phase: "error", message: data.message! });
      } else if (data.type === "cancelled") {
        es.close();
        setState({ phase: "idle" });
      }
    };
    es.onerror = () => {
      es.close();
      setState((prev) => prev.phase === "success" ? prev : { phase: "error", message: "Connection lost" });
    };
  }, [providerId, onSuccess]);

  const postInput = useCallback(async (token: string, code: string, pending: string) => {
    setState({ phase: "progress", message: pending });
    try {
      const res = await fetch(`/api/auth/login/${encodeURIComponent(providerId)}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token, code }),
      });
      if (!res.ok) {
        const d = await res.json().catch(() => ({})) as { error?: string };
        setState({ phase: "error", message: d.error ?? `Server error ${res.status}` });
        return;
      }
      setInputValue("");
      // The SSE stream emits the next step or "success".
    } catch (e) {
      setState({ phase: "error", message: e instanceof Error ? e.message : "Network error" });
    }
  }, [providerId]);

  const submitCode = useCallback(async (token: string, code: string) => {
    if (!code.trim()) return;
    await postInput(token, code.trim(), "Verifying…");
  }, [postInput]);

  const submitSelection = useCallback((token: string, value: string) => postInput(token, value, "Continuing…"), [postInput]);

  return {
    state,
    working: state.phase === "connecting" || state.phase === "progress" || state.phase === "auth"
      || state.phase === "device_code" || state.phase === "prompt" || state.phase === "select",
    inputValue,
    setInputValue,
    inputRef,
    start,
    reset,
    submitCode,
    submitSelection,
  };
}

/** The step a running login waits on; renders nothing while idle. */
export function ProviderLoginStatus({ login }: { login: ProviderLogin }) {
  const { t } = useI18n();
  const { state } = login;
  switch (state.phase) {
    case "idle":
      return null;
    case "connecting":
      return <p style={{ margin: 0, fontSize: 12, color: "var(--text-muted)" }}>{t("i18n.openingBrowser")}</p>;
    case "select":
      return (
        <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          <p style={{ margin: 0, fontSize: 12, color: "var(--text-muted)", lineHeight: 1.5 }}>{state.message}</p>
          <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            {state.options.map((option) => (
              <button
                key={option.id}
                onClick={() => void login.submitSelection(state.token, option.id)}
                style={{ padding: "6px 9px", background: "var(--bg)", border: "1px solid var(--border)", borderRadius: 5, color: "var(--text)", cursor: "pointer", fontSize: 12, textAlign: "left" }}
              >
                {option.label}
              </button>
            ))}
          </div>
        </div>
      );
    case "auth":
    case "prompt":
      return (
        <OAuthPastePanel
          message={state.phase === "auth"
            ? "Complete sign-in in the browser, then copy the redirect URL from the address bar and paste it below."
            : state.message}
          hint={state.phase === "auth" ? (
            <>
              If the browser window did not open,{" "}
              <a href={state.url} target="_blank" rel="noopener noreferrer">
                click here to open the login page
              </a>
              .
            </>
          ) : undefined}
          value={login.inputValue}
          placeholder={state.phase === "auth" ? "http://localhost:1455/auth/callback?code=…" : (state.placeholder ?? "Enter value…")}
          submitLabel={t("i18n.submit")}
          inputRef={login.inputRef}
          onValueChange={login.setInputValue}
          onSubmit={() => void login.submitCode(state.token, login.inputValue)}
        />
      );
    case "device_code":
      return (
        <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          <p style={{ margin: 0, fontSize: 12, color: "var(--text-muted)", lineHeight: 1.5 }}>
            Open the verification page and enter this code:
          </p>
          <div style={{ padding: "8px 10px", background: "var(--bg)", border: "1px solid var(--border)", borderRadius: 5, color: "var(--text)", fontSize: 16, fontWeight: 700, fontFamily: "var(--font-mono)", letterSpacing: 0 }}>
            {state.userCode}
          </div>
          <p style={{ margin: 0, fontSize: 11, color: "var(--text-dim)", lineHeight: 1.5 }}>
            <a href={state.verificationUri} target="_blank" rel="noopener noreferrer" style={{ color: "var(--accent)", wordBreak: "break-all" }}>
              {state.verificationUri}
            </a>
            {state.expiresInSeconds ? ` Expires in ${Math.ceil(state.expiresInSeconds / 60)} minutes.` : ""}
          </p>
        </div>
      );
    case "progress":
      return <p style={{ margin: 0, fontSize: 12, color: "var(--text-muted)" }}>{state.message}</p>;
    case "success":
      return <p style={{ margin: 0, fontSize: 12, color: "#4ade80" }}>{t("i18n.connectedSuccessfully")}</p>;
    case "error":
      return <p style={{ margin: 0, fontSize: 12, color: "#f87171" }}>{state.message}</p>;
  }
}
