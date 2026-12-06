"use client";

/** Renders the detail view for a single subagent, showing its live transcript, status, and progress metrics with a back-navigation control. */

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { BackgroundJob, SubagentSnapshot } from "@/lib/types";
import { ChatAnimationsContext, useEffectiveChatAnimationDuration } from "@/hooks/useChatAnimations";
import { useDisplaySettings } from "@/hooks/useDisplaySettings";
import { useI18n } from "@/hooks/useI18n";
import { useSessionEventNoticeSettings } from "@/hooks/useSessionEventNotices";
import { selectIsStreaming, useStreamingSelector } from "@/hooks/useStreamingSelector";
import { useSubagentTranscript } from "@/hooks/useSubagentTranscript";
import { useTokenDisplay } from "@/hooks/useTokenDisplay";
import { TranscriptRowHeightsProvider, useOwnTranscriptRowHeights } from "@/hooks/useTranscriptRowHeights";
import { FlowWidthContext, useObservedFlowWidth } from "@/hooks/useFlowWidth";
import type { RuntimeSessionBinding } from "@/lib/agent-client";
import { captureScrollDistance, getNextWindowCount, restoreScrollTop, TAIL_RENDER_WINDOW } from "@/lib/chat-lazy-load";
import { buildChatTranscript } from "@/lib/chat-transcript";
import { dockSourceProps } from "@/lib/dock-flight";
import { ExpansionScopeProvider } from "@/lib/expansion-preference";
import { displayOptionsFor } from "@/lib/message-display";
import { SUBAGENT_EXPANSION_KINDS, useSubagentExpansion, useToggleSubagentExpansion, type SubagentExpansionKind } from "@/lib/subagent-expansion";
import type { TranscriptNoticeVisibility } from "@/lib/transcript-notices";
import { StreamingTranscript } from "./StreamingTranscript";

const NO_MODEL_NAMES: Record<string, string> = {};

export function isSubagentActive(subagent: SubagentSnapshot): boolean {
  return subagent.status === "pending" || subagent.status === "running";
}

const EXPANSION_TOGGLES: Record<SubagentExpansionKind, { labelKey: string; glyph: ReactNode }> = {
  thinking: { labelKey: "subagents.expandThinking", glyph: <><path d="M8 2a4.5 4.5 0 0 0-2 8.5V12h4v-1.5A4.5 4.5 0 0 0 8 2z" /><path d="M6.5 14h3" /></> },
  tools: { labelKey: "subagents.expandTools", glyph: <><polyline points="3 5 6 8 3 11" /><line x1="8" y1="11" x2="13" y2="11" /></> },
  compaction: { labelKey: "subagents.expandCompaction", glyph: <><polyline points="4 3 8 6 12 3" /><polyline points="4 13 8 10 12 13" /></> },
};

/** Icons under a subagent's transcript that open or close its thinking, tool calls and compaction summaries without touching the main chat's settings. */
function SubagentExpansionToggles() {
  const { t } = useI18n();
  const { expanded } = useSubagentExpansion();
  const toggle = useToggleSubagentExpansion();
  return (
    <div role="toolbar" style={{ display: "flex", gap: 4, padding: "5px 8px", borderTop: "1px solid var(--border)", background: "var(--bg-panel)" }}>
      {SUBAGENT_EXPANSION_KINDS.map((kind) => {
        const { labelKey, glyph } = EXPANSION_TOGGLES[kind];
        return (
          <button
            key={kind}
            type="button"
            title={t(labelKey)}
            aria-label={t(labelKey)}
            aria-pressed={expanded[kind]}
            onClick={() => toggle(kind)}
            style={{ display: "grid", placeItems: "center", width: 24, height: 24, padding: 0, border: "1px solid var(--border)", borderRadius: 5, background: expanded[kind] ? "color-mix(in srgb, var(--accent) 16%, var(--bg))" : "var(--bg)", color: expanded[kind] ? "var(--accent)" : "var(--text-muted)", cursor: "pointer" }}
          >
            <svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{glyph}</svg>
          </button>
        );
      })}
    </div>
  );
}

function formatSubagentDuration(durationMs = 0): string {
  const totalSeconds = Math.max(0, Math.round(durationMs / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return minutes > 0 ? `${minutes}m ${seconds.toString().padStart(2, "0")}s` : `${seconds}s`;
}

function statusColor(subagent: SubagentSnapshot): string {
  if (subagent.progress?.retryState) return "var(--warning)";
  if (isSubagentActive(subagent)) return "var(--accent)";
  if (subagent.status === "failed") return "var(--danger)";
  if (subagent.status === "aborted") return "var(--warning)";
  return "var(--success)";
}

function SubagentStatusGlyph({ subagent }: { subagent: SubagentSnapshot }) {
  const color = statusColor(subagent);
  if (isSubagentActive(subagent)) {
    return (
      <svg width="15" height="15" viewBox="0 0 16 16" fill="none" aria-hidden="true" style={{ color }}>
        <circle cx="8" cy="8" r="5.5" stroke="currentColor" strokeWidth="1.8" strokeDasharray="22 13">
          <animateTransform attributeName="transform" type="rotate" from="0 8 8" to="360 8 8" dur="0.9s" repeatCount="indefinite" />
        </circle>
      </svg>
    );
  }
  return <span aria-hidden="true" style={{ width: 8, height: 8, borderRadius: "50%", background: color, boxShadow: `0 0 0 3px color-mix(in srgb, ${color} 12%, transparent)` }} />;
}

function subagentTitle(subagent: SubagentSnapshot, fallback: string): string {
  return subagent.task ?? subagent.assignment ?? subagent.description ?? fallback;
}

function subagentActivity(subagent: SubagentSnapshot, t: (key: string, params?: Record<string, string | number>) => string): string {
  const progress = subagent.progress;
  if (progress?.retryState) return t("subagents.retrying", { attempt: progress.retryState.attempt, max: progress.retryState.maxAttempts });
  if (isSubagentActive(subagent)) {
    if (progress?.currentTool) return t("subagents.usingTool", { tool: progress.currentTool });
    return progress?.lastIntent || t("subagents.running");
  }
  if (subagent.status === "failed") return t("subagents.failed");
  if (subagent.status === "aborted") return t("subagents.aborted");
  return t("subagents.finished");
}

function SubagentDetail({
  sessionId,
  runtimeId,
  onRuntimeIdentity,
  cwd,
  subagent,
  onBack,
}: {
  sessionId: string;
  runtimeId?: string;
  onRuntimeIdentity?: RuntimeSessionBinding["onIdentity"];
  cwd?: string;
  subagent: SubagentSnapshot;
  onBack: () => void;
}) {
  const { t } = useI18n();
  const active = isSubagentActive(subagent);
  const { messages, entryIds, messageKeys, keyEpoch, toolResults, store, loading: loadingTranscript, error: transcriptError, subagentSessionId } = useSubagentTranscript({
    sessionId, runtimeId, onRuntimeIdentity, subagentId: subagent.id, active,
  });
  const transcriptRef = useRef<HTMLDivElement>(null);
  const rowHeights = useOwnTranscriptRowHeights();
  const tokenDisplay = useTokenDisplay();
  const showTokenFlow = tokenDisplay === "flow" && !loadingTranscript;
  const flowWidth = useObservedFlowWidth(transcriptRef, showTokenFlow);
  const { scope: expansionScope } = useSubagentExpansion();
  const animationDuration = useEffectiveChatAnimationDuration();
  const { hideThinkingBlock, cacheMissMarker } = useDisplaySettings();
  const sessionEventNotices = useSessionEventNoticeSettings();
  const noticeVisibility = useMemo<TranscriptNoticeVisibility>(
    () => ({ cache_miss: cacheMissMarker, ...sessionEventNotices }),
    [cacheMissMarker, sessionEventNotices],
  );
  const displayOptions = useMemo(() => displayOptionsFor(hideThinkingBlock), [hideThinkingBlock]);
  const transcript = useMemo(() => buildChatTranscript(messages, displayOptions, noticeVisibility), [messages, displayOptions, noticeVisibility]);
  const isStreaming = useStreamingSelector(store, selectIsStreaming);

  // The view follows the newest message until the reader scrolls up; the render window then grows over every row.
  const [following, setFollowing] = useState(true);
  const followingRef = useRef(true);
  const scrollDistanceRef = useRef<number | null>(null);
  const [visibleCount, setVisibleCount] = useState(TAIL_RENDER_WINDOW);
  const windowCount = getNextWindowCount(visibleCount, transcript.rows.length, following);
  useEffect(() => {
    setVisibleCount((current) => getNextWindowCount(current, transcript.rows.length, following));
  }, [transcript.rows.length, following]);
  // The rows a grown window adds above the view leave it where the reader was.
  useLayoutEffect(() => {
    const element = transcriptRef.current;
    if (scrollDistanceRef.current === null || !element) return;
    element.scrollTop = restoreScrollTop(element.scrollHeight, scrollDistanceRef.current);
    scrollDistanceRef.current = null;
  }, [windowCount]);
  const followTail = useCallback(() => {
    const element = transcriptRef.current;
    if (followingRef.current && element) element.scrollTop = element.scrollHeight;
  }, []);

  useEffect(() => {
    const frame = requestAnimationFrame(followTail);
    return () => cancelAnimationFrame(frame);
  }, [messages.length, followTail]);

  useEffect(() => {
    if (subagentSessionId) rowHeights.cache.bindRowHeights(subagentSessionId, transcriptRef.current);
  }, [subagentSessionId, rowHeights]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onBack();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onBack]);

  const color = statusColor(subagent);
  const progress = subagent.progress;

  return (
    <div role="dialog" aria-label={t("subagents.details")} style={{ display: "flex", flexDirection: "column", minHeight: 0, height: "100%" }}>
      <div style={{ display: "flex", alignItems: "flex-start", gap: 9, padding: "11px 12px", borderBottom: "1px solid var(--border)", background: "var(--bg-panel)" }}>
        <button
          type="button"
          onClick={onBack}
          title={t("subagents.back")}
          aria-label={t("subagents.back")}
          style={{ display: "grid", placeItems: "center", width: 25, height: 25, padding: 0, border: "1px solid var(--border)", borderRadius: 6, background: "var(--bg)", color: "var(--text-muted)", cursor: "pointer", flexShrink: 0 }}
        >
          <svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M10.5 3 5.5 8l5 5" />
          </svg>
        </button>
        <span style={{ width: 8, height: 8, marginTop: 6, borderRadius: "50%", background: color, boxShadow: `0 0 0 3px color-mix(in srgb, ${color} 12%, transparent)`, flexShrink: 0 }} />
        <div style={{ minWidth: 0, flex: 1 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
            <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", color: "var(--text)", fontSize: 12, fontWeight: 700 }}>{subagent.id}</span>
            <span style={{ padding: "1px 5px", border: "1px solid var(--border)", borderRadius: 4, color: "var(--text-dim)", fontSize: 9 }}>{subagent.agent}</span>
          </div>
        </div>
      </div>

      <div style={{ display: "flex", flexWrap: "wrap", gap: "4px 11px", padding: "7px 12px", borderBottom: "1px solid var(--border)", color: "var(--text-dim)", fontFamily: "var(--font-mono)", fontSize: 9, fontVariantNumeric: "tabular-nums" }}>
        <span style={{ color }}>{active ? t("subagents.running") : subagentActivity(subagent, t)}</span>
        <span>{formatSubagentDuration(progress?.durationMs)}</span>
        <span>{t("subagents.tools", { count: progress?.toolCount ?? 0 })}</span>
        <span>{t("subagents.tokens", { count: progress?.tokens ?? 0 })}</span>
        {progress?.resolvedModel && <span>{progress.resolvedModel}</span>}
        {progress?.currentTool && <span style={{ color: "var(--text-muted)" }}>{t("subagents.usingTool", { tool: progress.currentTool })}</span>}
      </div>

      <div
        ref={transcriptRef}
        data-chat-transcript-scroll=""
        className={showTokenFlow ? "transcript-flow-layout" : undefined}
        onScroll={(event) => {
          const element = event.currentTarget;
          const atTail = element.scrollHeight - element.scrollTop - element.clientHeight < 80;
          if (atTail === followingRef.current) return;
          followingRef.current = atTail;
          if (!atTail && transcript.rows.length > windowCount) scrollDistanceRef.current = captureScrollDistance(element.scrollHeight, element.scrollTop);
          setFollowing(atTail);
        }}
        style={{ flex: 1, minHeight: 0, overflowY: "auto", padding: "10px 12px 16px" }}
      >
        <ChatAnimationsContext value={animationDuration}>
        <FlowWidthContext value={flowWidth}>
        {messages.length > 0 ? (
          <ExpansionScopeProvider value={expansionScope}>
            <TranscriptRowHeightsProvider value={rowHeights}>
              <StreamingTranscript
                store={store} onCommit={followTail} autoFollowPaused={!following} waitingForModel={false} model={null}
                displayOptions={displayOptions} keyEpoch={keyEpoch}
                transcript={transcript} messages={messages} entryIds={entryIds} messageKeys={messageKeys}
                toolResultsMap={toolResults} modelNames={NO_MODEL_NAMES} messageCwd={cwd} sessionId={subagentSessionId ?? undefined}
                tokenDisplay={tokenDisplay} showTokenFlow={showTokenFlow} noticeVisibility={noticeVisibility} hideCost={false}
                loading={loadingTranscript} restoringScroll={false} sessionBusy={active} isStreaming={isStreaming} isCompacting={false}
                visibleCount={windowCount} hasEarlierMessages={false} earlierTurnCount={0} noStickyPrompt
              />
            </TranscriptRowHeightsProvider>
          </ExpansionScopeProvider>
        ) : (
          <div style={{ padding: "24px 8px", color: "var(--text-muted)", fontSize: 10.5, lineHeight: 1.6, textAlign: "center" }}>
            {loadingTranscript
              ? t("subagents.loadingTranscript")
              : progress?.recentOutput?.length
                ? <pre style={{ margin: 0, textAlign: "left", whiteSpace: "pre-wrap", fontFamily: "var(--font-mono)", color: "var(--text-muted)" }}>{progress.recentOutput.join("\n")}</pre>
                : t("subagents.noTranscript")}
          </div>
        )}
        {transcriptError && (
          <div role="status" style={{ marginTop: 8, padding: "7px 9px", border: "1px solid color-mix(in srgb, var(--warning) 35%, var(--border))", borderRadius: 6, color: "var(--warning)", fontSize: 9.5, overflowWrap: "anywhere" }}>
            {t("subagents.transcriptUnavailable")}
          </div>
        )}
        </FlowWidthContext>
        </ChatAnimationsContext>
      </div>
      <SubagentExpansionToggles />
    </div>
  );
}

function SubagentRow({ subagent, selected, onSelect, onHover }: { subagent: SubagentSnapshot; selected: boolean; onSelect: () => void; onHover?: (row: HTMLElement | null) => void }) {
  const { t } = useI18n();
  const progress = subagent.progress;
  const active = isSubagentActive(subagent);
  const color = statusColor(subagent);
  const activity = subagentActivity(subagent, t);
  return (
    <button
      type="button"
      role="listitem"
      {...dockSourceProps(subagent.id)}
      onClick={onSelect}
      onMouseEnter={(event) => onHover?.(event.currentTarget)}
      onMouseLeave={() => onHover?.(null)}
      onFocus={(event) => onHover?.(event.currentTarget)}
      onBlur={() => onHover?.(null)}
      title={subagentTitle(subagent, subagent.id)}
      style={{
        display: "grid",
        gridTemplateColumns: "18px minmax(0, 1fr) auto",
        columnGap: 7,
        rowGap: 2,
        alignItems: "center",
        width: "100%",
        minHeight: 47,
        padding: "6px 7px",
        border: selected ? "1px solid color-mix(in srgb, var(--accent) 38%, var(--border))" : "1px solid transparent",
        borderRadius: 7,
        background: selected ? "color-mix(in srgb, var(--accent) 7%, var(--bg-hover))" : "transparent",
        color: "var(--text)",
        cursor: "pointer",
        textAlign: "left",
      }}
    >
      <span style={{ gridRow: "1 / span 2", display: "grid", placeItems: "center", width: 18, height: 18 }}><SubagentStatusGlyph subagent={subagent} /></span>
      <span style={{ minWidth: 0, display: "flex", alignItems: "center", gap: 6 }}>
        <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", fontSize: 11, fontWeight: 650 }}>{subagent.id}</span>
        <span style={{ padding: "1px 4px", border: "1px solid var(--border)", borderRadius: 4, color: "var(--text-dim)", fontSize: 8.5, lineHeight: 1.3 }}>{subagent.agent}</span>
      </span>
      <span style={{ color: "var(--text-dim)", fontSize: 9, fontVariantNumeric: "tabular-nums" }}>{formatSubagentDuration(progress?.durationMs)}</span>
      <span style={{ minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", color: progress?.retryState ? "var(--warning)" : active ? "var(--text-muted)" : color, fontSize: 9.5 }}>{activity}</span>
      <svg width="10" height="10" viewBox="0 0 10 10" fill="none" stroke="var(--text-dim)" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><polyline points="3 2 7 5 3 8" /></svg>
    </button>
  );
}

export function SubagentPanel({ sessionId, runtimeId, onRuntimeIdentity, cwd, subagents, backgroundJobs, onRowHover }: { sessionId: string | null; runtimeId?: string; onRuntimeIdentity?: RuntimeSessionBinding["onIdentity"]; cwd?: string; subagents: SubagentSnapshot[]; backgroundJobs: BackgroundJob[]; onRowHover?: (subagent: SubagentSnapshot | null, row: HTMLElement | null) => void }) {
  const { t } = useI18n();
  const [collapsed, setCollapsed] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const running = subagents.filter(isSubagentActive);
  const finished = subagents.filter((subagent) => !isSubagentActive(subagent));
  const selected = selectedId ? subagents.find((subagent) => subagent.id === selectedId) ?? null : null;
  const jobRunningCount = backgroundJobs.filter((job) => job.status === "running").length;
  const runningCount = running.length + jobRunningCount;
  const finishedCount = finished.length + backgroundJobs.length - jobRunningCount;
  const title = t(backgroundJobs.length === 0 ? "subagents.title" : subagents.length === 0 ? "backgroundJobs.title" : "backgroundJobs.activityTitle");

  useEffect(() => {
    setSelectedId(null);
    setCollapsed(false);
  }, [sessionId]);

  useEffect(() => {
    if (selectedId && !selected) setSelectedId(null);
  }, [selected, selectedId]);

  if (!sessionId || (subagents.length === 0 && backgroundJobs.length === 0)) return null;

  return (
    <aside
      className="subagent-panel"
      data-detail={selected ? "" : undefined}
      aria-label={title}
      style={{
        display: "flex",
        flex: "1 1 auto",
        flexDirection: "column",
        width: "100%",
        height: "100%",
        minWidth: 0,
        minHeight: 0,
        overflow: "hidden",
        background: "var(--bg-panel)",
      }}
    >
      {selected ? (
        <SubagentDetail key={selected.id} sessionId={sessionId} runtimeId={runtimeId} onRuntimeIdentity={onRuntimeIdentity} cwd={cwd} subagent={selected} onBack={() => setSelectedId(null)} />
      ) : (
        <>
          <button
            type="button"
            onClick={() => setCollapsed((current) => !current)}
            aria-expanded={!collapsed}
            style={{ display: "flex", alignItems: "center", gap: 7, width: "100%", minHeight: 42, padding: "0 11px", border: "none", borderBottom: collapsed ? "none" : "1px solid var(--border)", background: "transparent", color: "var(--text-muted)", cursor: "pointer", textAlign: "left" }}
          >
            <svg width="9" height="9" viewBox="0 0 10 10" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ transform: collapsed ? "none" : "rotate(90deg)", transition: "transform 0.15s" }}><polyline points="3 2 7 5 3 8" /></svg>
            <span style={{ fontSize: 10, fontWeight: 750, letterSpacing: "0.08em", textTransform: "uppercase" }}>{title}</span>
            <span style={{ marginLeft: "auto", display: "inline-flex", alignItems: "center", gap: 7, fontSize: 9.5, fontVariantNumeric: "tabular-nums" }}>
              <span style={{ color: runningCount > 0 ? "var(--accent)" : "var(--text-dim)" }}>{t("subagents.runningCount", { count: runningCount })}</span>
              <span style={{ color: "var(--text-dim)" }}>{t("subagents.finishedCount", { count: finishedCount })}</span>
            </span>
          </button>

          {!collapsed && (
            <div style={{ minHeight: 0, overflowY: "auto", padding: "7px 6px 8px" }}>
              {running.length > 0 && (
                <div role="list" aria-label={t("subagents.running")}>
                  <div style={{ padding: "0 7px 4px", color: "var(--accent)", fontSize: 9, fontWeight: 700, letterSpacing: "0.07em", textTransform: "uppercase" }}>{t("subagents.running")}</div>
                  {running.map((subagent) => <SubagentRow key={subagent.id} subagent={subagent} selected={false} onSelect={() => setSelectedId(subagent.id)} onHover={(row) => onRowHover?.(row && subagent, row)} />)}
                </div>
              )}
              {finished.length > 0 && (
                <div role="list" aria-label={t("subagents.history")} style={{ marginTop: running.length > 0 ? 8 : 0, paddingTop: running.length > 0 ? 8 : 0, borderTop: running.length > 0 ? "1px solid var(--border)" : "none" }}>
                  <div style={{ padding: "0 7px 4px", color: "var(--text-dim)", fontSize: 9, fontWeight: 700, letterSpacing: "0.07em", textTransform: "uppercase" }}>{t("subagents.history")}</div>
                  {finished.map((subagent) => <SubagentRow key={subagent.id} subagent={subagent} selected={false} onSelect={() => setSelectedId(subagent.id)} onHover={(row) => onRowHover?.(row && subagent, row)} />)}
                </div>
              )}
              {backgroundJobs.length > 0 && (
                <section aria-label={t("backgroundJobs.title")} style={{ marginTop: subagents.length > 0 ? 8 : 0, paddingTop: subagents.length > 0 ? 8 : 0, borderTop: subagents.length > 0 ? "1px solid var(--border)" : "none" }}>
                  {subagents.length > 0 && (
                    <div style={{ padding: "0 7px 4px", color: "var(--text-dim)", fontSize: 9, fontWeight: 700, letterSpacing: "0.07em", textTransform: "uppercase" }}>{t("backgroundJobs.title")}</div>
                  )}
                  <ul style={{ listStyle: "none", margin: 0, padding: 0 }}>
                    {backgroundJobs.map((job) => (
                      <li key={job.id} {...dockSourceProps(job.id)} style={{ padding: "6px 7px", fontSize: 11 }}>
                        <div title={job.label} style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{job.label || job.id}</div>
                        <div style={{ color: job.status === "running" ? "var(--accent)" : job.status === "failed" ? "var(--danger)" : "var(--text-muted)", fontSize: 9.5 }}>
                          {job.type} · {t(`backgroundJobs.${job.status}`)}
                        </div>
                      </li>
                    ))}
                  </ul>
                </section>
              )}
            </div>
          )}
        </>
      )}
    </aside>
  );
}
