"use client";

/** Lists the open chat's MCP servers with status, tool count and masked error, and reconnects one server or all of them. */

import { useCallback, useEffect, useRef, useState } from "react";
import { usePromptCacheLossDialog } from "@/components/PromptCacheLossDialog";
import { useI18n } from "@/hooks/useI18n";
import { sendAgentCommand, sendConfirmingCacheLoss, type RuntimeSessionBinding } from "@/lib/agent-client";
import type { McpStatus } from "@/lib/mcp-status";

const REFRESH_WHILE_CONNECTING_MS = 1500;
const ALL_SERVERS = "*";

interface Props {
  sessionId: string | null | undefined;
  runtimeId?: string;
  openingId?: string;
  onRuntimeIdentity?: RuntimeSessionBinding["onIdentity"];
  onOpenSettings: () => void;
}

export function McpStatusPanel({ sessionId, runtimeId, openingId, onRuntimeIdentity, onOpenSettings }: Props) {
  const { t } = useI18n();
  const { confirm, dialog } = usePromptCacheLossDialog();
  const [status, setStatus] = useState<McpStatus | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [working, setWorking] = useState<string | null>(null);
  const binding = useRef<RuntimeSessionBinding>({ current: null });
  binding.current.current = runtimeId ?? binding.current.current;
  binding.current.openingId = openingId;
  binding.current.onIdentity = onRuntimeIdentity;

  const send = useCallback(<T,>(command: Record<string, unknown>) => sendAgentCommand<T>(sessionId!, command, binding.current), [sessionId]);

  const load = useCallback(async () => {
    if (!sessionId) return;
    try {
      setStatus(await send<McpStatus>({ type: "get_mcp_status" }));
      setError(null);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    }
  }, [send, sessionId]);

  useEffect(() => { void load(); }, [load]);

  const connecting = status?.servers.some((server) => server.status === "connecting") ?? false;
  useEffect(() => {
    if (!connecting) return;
    const timer = setTimeout(() => void load(), REFRESH_WHILE_CONNECTING_MS);
    return () => clearTimeout(timer);
  }, [connecting, status, load]);

  const reconnect = async (key: string, command: Record<string, unknown>) => {
    setWorking(key);
    setError(null);
    try {
      await sendConfirmingCacheLoss((confirmCacheLoss) => send(confirmCacheLoss ? { ...command, confirmCacheLoss } : command), confirm);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    } finally {
      setWorking(null);
      await load();
    }
  };

  const body = !sessionId ? <div className="mcp-status-empty">{t("mcp.noChat")}</div>
    : !status ? <div className="mcp-status-empty">{error ?? t("mcp.loading")}</div>
    : !status.available ? <div className="mcp-status-empty">{t("mcp.unavailable")}</div>
    : status.servers.length === 0 && status.dropped.length === 0 ? <div className="mcp-status-empty">{t("mcp.none")}</div>
    : (
      <ul className="mcp-status-list">
        {status.servers.map((server) => (
          <li key={server.name} className="mcp-status-row">
            <span className="mcp-status-dot" data-status={server.status} aria-hidden="true" />
            <div className="mcp-status-main">
              <div className="mcp-status-line">
                <strong>{server.name}</strong>
                <span className="mcp-status-meta">{server.transport} · {t(`mcp.status.${server.status}`)} · {t("mcp.toolCount", { count: server.tools.length })}</span>
              </div>
              {server.error && <div className="mcp-status-error">{server.error}</div>}
            </div>
            <button type="button" className="mcp-status-button" disabled={working !== null} onClick={() => void reconnect(server.name, { type: "restart_mcp_server", name: server.name })}>
              {working === server.name ? t("mcp.working") : t("mcp.reconnect")}
            </button>
          </li>
        ))}
        {status.dropped.map((server) => (
          <li key={`dropped:${server.name}`} className="mcp-status-row">
            <span className="mcp-status-dot" data-status="disconnected" aria-hidden="true" />
            <div className="mcp-status-main">{t("mcp.dropped", { name: server.name, reason: server.reason })}</div>
          </li>
        ))}
      </ul>
    );

  return (
    <div className="mcp-status-panel">
      {dialog}
      <header className="mcp-status-header">
        <h2>{t("mcp.title")}</h2>
        {status?.available && status.servers.length > 0 && (
          <button type="button" className="mcp-status-button" disabled={working !== null} onClick={() => void reconnect(ALL_SERVERS, { type: "reload_mcp" })}>
            {working === ALL_SERVERS ? t("mcp.working") : t("mcp.reconnectAll")}
          </button>
        )}
      </header>
      {body}
      {error && status && <div className="mcp-status-error mcp-status-footer">{error}</div>}
      <footer className="mcp-status-footer">
        <span>{t("mcp.settingsNote")}</span>
        <button type="button" className="mcp-status-button" onClick={onOpenSettings}>{t("mcp.openSettings")}</button>
      </footer>
      <style>{`
        .mcp-status-panel {
          display: flex;
          max-height: min(480px, 70dvh);
          flex-direction: column;
          overflow: auto;
          background: var(--bg-panel);
          border-bottom: 1px solid var(--border);
          font-size: 12px;
        }
        .mcp-status-header,
        .mcp-status-footer {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 12px;
          padding: 8px 12px;
          color: var(--text-muted);
        }
        .mcp-status-header h2 {
          margin: 0;
          color: var(--text);
          font-size: 12px;
          font-weight: 600;
        }
        .mcp-status-list {
          margin: 0;
          padding: 0;
          list-style: none;
        }
        .mcp-status-row {
          display: flex;
          align-items: flex-start;
          gap: 10px;
          padding: 8px 12px;
          border-top: 1px solid var(--border);
        }
        .mcp-status-dot {
          width: 8px;
          height: 8px;
          margin-top: 5px;
          flex-shrink: 0;
          border-radius: 50%;
          background: var(--text-dim);
        }
        .mcp-status-dot[data-status="connected"] { background: var(--accent); }
        .mcp-status-dot[data-status="connecting"] { background: var(--warning); }
        .mcp-status-main {
          min-width: 0;
          flex: 1;
          overflow-wrap: anywhere;
        }
        .mcp-status-line {
          display: flex;
          flex-wrap: wrap;
          gap: 4px 10px;
        }
        .mcp-status-meta { color: var(--text-muted); }
        .mcp-status-error {
          margin-top: 2px;
          color: var(--danger);
          overflow-wrap: anywhere;
        }
        .mcp-status-empty {
          padding: 14px 12px;
          color: var(--text-muted);
          font-style: italic;
        }
        .mcp-status-footer {
          border-top: 1px solid var(--border);
        }
        .mcp-status-button {
          flex-shrink: 0;
          padding: 3px 10px;
          border: 1px solid var(--border);
          border-radius: 4px;
          background: none;
          color: var(--text-muted);
          font-size: 11px;
          cursor: pointer;
        }
        .mcp-status-button:hover:not(:disabled) {
          background: var(--bg-hover);
          color: var(--text);
        }
        .mcp-status-button:disabled { cursor: not-allowed; opacity: 0.5; }
      `}</style>
    </div>
  );
}
