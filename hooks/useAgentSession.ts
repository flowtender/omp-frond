"use client";

/** Messages + streaming + SSE + fork/navigate/reconciliation logic. */

import { useState, useCallback, useRef, useEffect, useLayoutEffect, useMemo, useReducer } from "react";
import type {
  AgentMessage,
  BackgroundJob,
  BlockingExtensionUiRequest,
  CustomMessage,
  ExtensionStatusItem,
  ExtensionUiRequest,
  ExtensionWidgetItem,
  SessionInfo,
  SessionTreeNode,
  SubagentSnapshot,
  TodoPhase,
  ToolResultMessage,
  UserMessage,
} from "@/lib/types";
import { isBlockingExtensionUiRequest } from "@/lib/browser-notifications";
import { closeCustomView, hiddenCustomViewCount, pushCustomView, retainCustomViews, topCustomView } from "@/lib/custom-view-stack";
import { mergeSubagentSnapshots } from "@/lib/subagent-snapshots";
import { compactCommand, parseCompactSlashCommand, type CompactRequest } from "@/lib/compact-modes";
import { sessionSlashAction } from "@/lib/session-slash-command";
import { normalizeToolCalls } from "@/lib/normalize";
import { TRANSCRIPT_NOTICES_KEY, withTranscriptNotices, type TranscriptNotice } from "@/lib/transcript-notices";
import { stripAnsi } from "@/lib/ansi";
import { agentStatusUrl, canApplySessionIdentity, isPromptRejectedError, sendAgentCommand, sendConfirmingCacheLoss, type RuntimeSessionBinding } from "@/lib/agent-client";
import { WORKER_UNAVAILABLE_CODE, WORKER_UNAVAILABLE_MESSAGE } from "@/worker/protocol";
import { rememberSessionContinuation, clearSessionContinuation } from "@/lib/workspace-memory";
import { getDraft, holdStoredDraft, restoreDraftSubmission } from "@/lib/draft-store";
import { carryMessageKeys, messageRenderKeys } from "@/lib/message-keys";
import { userMessageKey } from "@/lib/prompt-recovery";
import { getLiveFollowAttached, isScrollAtTail, shouldShowScrollToLatest } from "@/lib/chat-lazy-load";
import { createScrollFollower } from "@/lib/scroll-follow";
import { useScrollDebug } from "./useScrollDebug";
import { isNestedToolExecutionEvent } from "@/lib/tool-execution-events";
import { getToolExecutionProgress } from "@/lib/tool-execution-progress";
import { CODEMODE_TOOL_NAME, getCodemodeProgress } from "@/lib/codemode-view";
import {
  INITIAL_STREAMING_STATE,
  createStreamingStore,
  streamReducer,
  type ClientAssistantMessageEvent,
  type StreamAction,
  type StreamingStore,
} from "@/lib/streaming-message";
import type { ContextUsage, GoalStatusInfo, SessionStatsInfo, SlashCommandInfo, ToolEntry } from "@/lib/omp-types";
import type { ModelPresetView, ModelRoleAssignment } from "@/lib/api-types";
import { chatModelRolesOf } from "@/lib/model-preset-client";
import { nextChatChoiceOf, roleApplicationCommand, type ChatRolesSnapshot, type RoleApplication } from "@/lib/model-role-edits";
import { useChatRoleViews } from "./useChatRoleViews";
import { getNextChatRoles, setNextChatRoles, useNextChatRoles } from "./useNextChatRoles";
import { getNextChatDisabledSkills, useNextChatDisabledSkills } from "./useNextChatSkills";
import { bareMcpOpensSettings, isMcpReconnectCommand, isMcpSettingsCommand } from "@/lib/mcp-command";
import { slashSettingsSection, type OmpSettingsShortcut } from "@/lib/settings-navigation";
import type { RunHint } from "@/lib/session-run-hint";
import { runHintAction } from "@/lib/session-run-hint";
import { useChatScrollMode } from "@/hooks/useChatScrollMode";
import type { SessionComposerSnapshot } from "@/lib/session-composer";
import type { WebSessionAccent } from "@/lib/omp-theme";
import type { PromptCacheLossWarning, PromptCacheReport } from "@/lib/prompt-cache-shared";
import { findRefusedSlashCommand, slashRefusalMessage } from "@/lib/slash-dispositions";

export interface SessionData {
  runtimeId?: string;
  sessionId: string;
  filePath: string;
  totalActiveMs: number;
  tree: SessionTreeNode[];
  leafId: string | null;
  contextUsage?: ContextUsage;
  promptCache?: PromptCacheReport | null;
  sessionAccent?: WebSessionAccent;
  context: SessionHistoryContext & SessionComposerSnapshot;
}

type SessionHistoryContext = {
  messages: AgentMessage[];
  entryIds: string[];
  thinkingLevel: string | null;
  configuredThinkingLevel: string | null;
  model: { provider: string; modelId: string } | null;
  modelRole: string | null;
  /** The roles the chat's latest `model-roles` entry pins. */
  chatModelRoles?: ChatRolesSnapshot | null;
  /** Cursor for paging upward: the oldest entry currently loaded. */
  oldestEntryId?: string | null;
  /** Whether the session has entries older than the loaded window. */
  hasMore?: boolean;
  /** Whole turns above the loaded window. */
  turnsBefore?: number;
};

interface AgentEvent {
  type: string;
  [key: string]: unknown;
}

interface CompactCommandResult {
  tokensBefore?: number;
  estimatedTokensAfter?: number;
}

interface LastAssistantTextResponse {
  text?: string;
}

type AgentStateResponse = {
  runtimeId?: string;
  sessionId?: string;
  model?: { provider: string; id: string };
  contextUsage?: { percent: number | null; contextWindow: number; tokens: number | null } | null;
  promptCache?: PromptCacheReport | null;
  systemPrompt?: string;
  thinkingLevel?: string;
  configuredThinkingLevel?: string;
  isStreaming?: boolean;
  isPromptRunning?: boolean;
  isBashRunning?: boolean;
  isCompacting?: boolean;
  isHandoffRunning?: boolean;
  autoCompactionEnabled?: boolean;
  extensionStatuses?: ExtensionStatusItem[];
  extensionWidgets?: ExtensionWidgetItem[];
  queuedMessages?: { steering?: string[]; followUp?: string[] } | null;
  subagents?: SubagentSnapshot[];
  backgroundJobs?: BackgroundJob[];
  todoPhases?: TodoPhase[];
  goal?: GoalStatusInfo | null;
};

interface GoalCommandResponse {
  message?: string;
  error?: string;
  prompt?: string;
  status?: GoalStatusInfo | null;
}

export interface QueuedMessages {
  steering: string[];
  followUp: string[];
}

function normalizeQueuedMessages(q?: { steering?: string[]; followUp?: string[] } | null): QueuedMessages {
  return { steering: q?.steering ?? [], followUp: q?.followUp ?? [] };
}

type ExtensionUiDialogRequest = Extract<
  ExtensionUiRequest,
  { method: "select" | "confirm" | "input" | "editor" | "ask" | "form" | "plan_review" }
>;
type ExtensionUiCustomRequest = Extract<ExtensionUiRequest, { method: "custom" }>;
export type NoticeType = "info" | "success" | "warning" | "error";

export type NoticeItem = {
  id: string;
  message: string;
  type: NoticeType;
  exiting?: boolean;
};

type NoticeState = {
  visible: NoticeItem[];
  pending: NoticeItem[];
};

type NoticeAction =
  | { type: "add"; notice: NoticeItem }
  | { type: "mark_oldest_exiting" }
  | { type: "remove"; id: string };

export type AgentPhase =
  | { kind: "waiting_model" }
  | { kind: "running_command" }
  | { kind: "running_tools"; tools: { id: string; name: string; progress?: string }[] }
  | null;

export interface CompactResultInfo {
  reason: "manual" | "threshold" | "overflow" | "auto" | string;
  tokensBefore: number;
  estimatedTokensAfter: number;
}


export type BuiltinSlashCommandResult =
  | { handled: false }
  | { handled: true; message?: string; error?: string; prompt?: string; followUp?: string; action?: "openSessionStats" | "confirmSessionDelete" | "openSettings" | "openModelWidget" | "openBranchNavigator" | "startNewChat" };

/** A run ended; `aborted` when it was stopped rather than finished. */
export interface AgentEndInfo {
  aborted: boolean;
  /** omp: the session whose run settled, for callers that tag completion notices per session. */
  sessionId?: string;
}

/** What the composer of a fresh session carries across a project switch. */
export interface NewSessionChoices {
  model: { provider: string; modelId: string } | null;
  thinkingLevel: string | null;
}

export interface UseAgentSessionOptions {
  session: SessionInfo | null;
  openingId?: string;
  newSessionCwd: string | null;
  /** Reserved hint from the sidebar's running state; the event stream keeps authority. */
  sessionRunning?: boolean;
  /** The shell's draft key for the fresh composer (`new:<id>:<cwd>`). */
  newSessionDraftKey?: string | null;
  /** The fresh composer's choices carried over from the last new session. */
  initialNewSessionChoices?: NewSessionChoices | null;
  /** Reports the fresh composer's model/thinking so the shell can carry them. */
  onNewSessionChoicesChange?: (choices: NewSessionChoices) => void;
  onAgentEnd?: (end: AgentEndInfo) => void;
  /** A top-level tool call finished; the files it touched may have changed. */
  onToolEnd?: (toolName: string) => void;
  onAttentionNeeded?: (request: BlockingExtensionUiRequest) => void;
  onSessionCreated?: (session: SessionInfo, sourceDraftKey: string) => void;
  onSessionForked?: (newSessionId: string, runtimeId?: string | null) => void;
  modelsRefreshKey?: number;
  /** omp's model presets: the preset the next new chat starts with is pinned from this list. */
  modelPresets?: ModelPresetView[];
  /** Opens a section of the omp config browser from a composer shortcut. */
  onOpenSettings?: (section: OmpSettingsShortcut) => void;
  /** Opens the branch navigator; false when the chat has no branches to show. */
  onOpenBranchNavigator?: () => boolean;
  /** Starts a new chat in the active project; false when there is no project to start it in. */
  onStartNewChat?: () => boolean;
  chatInputRef?: React.RefObject<ChatInputHandle | null>;
  onBranchDataChange?: (tree: SessionTreeNode[], activeLeafId: string | null, onLeafChange: (leafId: string | null) => void, locked: boolean) => void;
  onSystemPromptChange?: (prompt: string | null) => void;
  /** Reports the session's live tool list for the System panel. */
  onSystemToolsChange?: (tools: ToolEntry[] | null) => void;
  /** Registers an action that lazily starts the session and loads its prompt and tools. */
  onSystemInfoLoaderChange?: (loader: (() => Promise<void>) | null) => void;
  onSessionStatsPanelOpen?: () => void;
  /** Asks the shell to confirm deleting a session on its sidebar row, then runs `proceed`; false when no row could ask. */
  onConfirmSessionDelete?: (sessionId: string, proceed: () => void) => boolean;
  onToolsReport?: (markdown: string) => void;
  /** Holds the initial chat scroll until an external anchor resolves. */
  deferInitialScroll?: boolean;
  /**
   * Asked before a model, thinking-level or reload change the server holds
   * back because it would discard the chat's warm prompt cache; true goes ahead.
   */
  confirmPromptCacheLoss?: (warning: PromptCacheLossWarning) => Promise<boolean>;
  /** Translates UI strings; the hook words its slash-command refusals with it. */
  translate: (key: string, params?: Record<string, string | number>) => string;
}

export type ThinkingLevelOption = "auto" | "off" | "minimal" | "low" | "medium" | "high" | "xhigh" | "max";

/** The levels a model role can be starred with; `auto` is derived, never saved. */
export type ConcreteThinkingLevel = Exclude<ThinkingLevelOption, "auto">;

const THINKING_LEVEL_OPTIONS: readonly ThinkingLevelOption[] = ["off", "minimal", "low", "medium", "high", "xhigh", "max"];

/** A carried thinking level is a plain string on the wire; accept only the concrete options. */
function asCarriedThinkingLevel(value: string | null | undefined): ThinkingLevelOption | null {
  if (!value) return null;
  return (THINKING_LEVEL_OPTIONS as readonly string[]).includes(value) ? value as ThinkingLevelOption : null;
}

/** A setting is a plain string on the wire; accept only the concrete options. */
function asConcreteThinkingLevel(value: unknown): ConcreteThinkingLevel | null {
  return typeof value === "string" && (THINKING_LEVEL_OPTIONS as readonly string[]).includes(value)
    ? value as ConcreteThinkingLevel
    : null;
}

const USER_SCROLL_INTENT_MS = 1200;
// Momentum scrolling keeps firing scroll events after the finger lifts; this idle gap ends it.
const TOUCH_MOMENTUM_IDLE_MS = 150;
const PROMPT_SETTLE_INITIAL_DELAY_MS = 800;
const PROMPT_SETTLE_POLL_MS = 600;
const PROMPT_SETTLE_MAX_MS = 20_000;
const EVENT_STREAM_IDLE_GRACE_MS = 30_000;
const AGENT_STATE_RECONCILE_MS = 15_000;
const CONTEXT_USAGE_REFRESH_MS = 1000;
/** How long after a scheduled cache refresh, or during one, the composer asks for its outcome. */
const PROMPT_CACHE_RECHECK_MS = 5_000;
const BASH_STATE_RECONCILE_MS = 1_000;
const EVENT_STREAM_CONNECT_TIMEOUT_MS = 5_000;
// A failed connect for a run still reported as running is retried this often.
const FOLLOW_RETRY_MS = 2_500;
const MAX_NOTICES = 5;
const NOTICE_VISIBLE_MS = 5000;
const NOTICE_EXIT_ANIMATION_MS = 180;
const MODELS_RETRY_DELAYS_MS = [2_000, 5_000, 10_000];

// Session id -> user entry being edited. ChatWindow remounts per session, so a
// pending edit lives here as long as that session's in-memory draft does.
const pendingHistoryEdits = new Map<string, string>();
const historyEditDraftHolds = new Map<string, () => void>();

function setPendingHistoryEdit(sessionId: string, entryId: string | null): void {
  if (entryId) {
    pendingHistoryEdits.set(sessionId, entryId);
    if (!historyEditDraftHolds.has(sessionId)) historyEditDraftHolds.set(sessionId, holdStoredDraft(sessionId));
  } else {
    pendingHistoryEdits.delete(sessionId);
    historyEditDraftHolds.get(sessionId)?.();
    historyEditDraftHolds.delete(sessionId);
  }
}

const SCROLL_KEYS = new Set(["ArrowUp", "ArrowDown", "PageUp", "PageDown", "Home", "End", " ", "Space", "Spacebar"]);

type EventStreamConnectionStatus = "connected" | "timeout" | "closed";

type EventStreamConnectionResult = {
  status: EventStreamConnectionStatus;
  source: EventSource;
};

type EventStreamConnectionAttempt = {
  source: EventSource;
  promise: Promise<EventStreamConnectionResult>;
  pending: boolean;
  connected: boolean;
  cancel: () => void;
};

class EventStreamConnectionError extends Error {
  constructor(public readonly status: Exclude<EventStreamConnectionStatus, "connected">) {
    super(status === "timeout"
      ? "Timed out connecting to the agent event stream. Please try again."
      : "Failed to connect to the agent event stream. Please try again.");
    this.name = "EventStreamConnectionError";
  }
}

function createNoticeId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function markOldestNoticeExiting(notices: NoticeItem[]): NoticeItem[] {
  const index = notices.findIndex((notice) => !notice.exiting);
  if (index === -1) return notices;
  return notices.map((notice, i) => (
    i === index ? { ...notice, exiting: true } : notice
  ));
}

function fillPendingNotices(visible: NoticeItem[], pending: NoticeItem[]): NoticeState {
  let nextVisible = visible;
  let nextPending = pending;
  while (nextPending.length > 0 && nextVisible.length < MAX_NOTICES) {
    const [next, ...rest] = nextPending;
    nextVisible = [...nextVisible, next];
    nextPending = rest;
  }
  if (nextPending.length > 0 && !nextVisible.some((notice) => notice.exiting)) {
    nextVisible = markOldestNoticeExiting(nextVisible);
  }
  return { visible: nextVisible, pending: nextPending };
}

function noticeReducer(state: NoticeState, action: NoticeAction): NoticeState {
  switch (action.type) {
    case "add": {
      if (state.visible.some((notice) => notice.exiting) || state.visible.length >= MAX_NOTICES) {
        return {
          visible: state.visible.some((notice) => notice.exiting)
            ? state.visible
            : markOldestNoticeExiting(state.visible),
          pending: [...state.pending, action.notice],
        };
      }
      return { ...state, visible: [...state.visible, action.notice] };
    }
    case "mark_oldest_exiting":
      return { ...state, visible: markOldestNoticeExiting(state.visible) };
    case "remove": {
      const visible = state.visible.filter((notice) => notice.id !== action.id);
      return fillPendingNotices(visible, state.pending);
    }
    default:
      return state;
  }
}

function readCompactResult(result: unknown, reason: string): CompactResultInfo | null {
  if (!result || typeof result !== "object") return null;
  const r = result as CompactCommandResult;
  if (typeof r.tokensBefore !== "number" || typeof r.estimatedTokensAfter !== "number") return null;
  return { reason, tokensBefore: r.tokensBefore, estimatedTokensAfter: r.estimatedTokensAfter };
}

export interface ChatInputHandle {
  insertText: (text: string) => void;
  insertIfEmpty: (content: string) => void;
  prependText: (text: string) => void;
  addImages: (files: File[]) => void;
  restoreSubmission: (text: string, images?: Array<{ data: string; mimeType: string }>, targetDraftKey?: string) => void;
  replaceMessage: (message: UserMessage) => void;
  rekeyDraft?: (previousKey: string, nextKey: string) => void;
  openModelWidget: () => boolean;
}

export interface AttachedImage {
  data: string;
  mimeType: string;
  previewUrl: string;
}

type SelectedModel = { provider: string; modelId: string };
type ModelEntry = { id: string; name: string; provider: string };
type ModelsResponse = {
  models: Record<string, string>;
  modelList?: ModelEntry[];
  defaultModel?: SelectedModel | null;
  /** Thinking level a new session starts with when the user has not picked one. */
  defaultThinkingLevel?: string | null;
  /** `defaultThinkingLevel` as saved in settings; starred in the reasoning menu. */
  savedDefaultThinkingLevel?: string | null;
  thinkingLevels?: Record<string, string[]>;
  thinkingLevelPins?: Record<string, string>;
  roles?: ModelRoleAssignment[];
  modelError?: string;
  modelScopeWarnings?: string[];
};

type SlashCommandsResponse = {
  commands?: SlashCommandInfo[];
};

export function useAgentSession(opts: UseAgentSessionOptions) {
  const {
    session, newSessionCwd, newSessionDraftKey, onAgentEnd, onToolEnd, onAttentionNeeded, onSessionCreated, onSessionForked,
    modelsRefreshKey, onBranchDataChange, onSystemPromptChange, onSystemToolsChange, onSystemInfoLoaderChange,
    onSessionStatsPanelOpen, onConfirmSessionDelete, onOpenSettings, onOpenBranchNavigator, onStartNewChat, onToolsReport, translate,
  } = opts;
  const deferInitialScroll = opts.deferInitialScroll ?? false;
  const sessionRunning = opts.sessionRunning === true;
  const confirmPromptCacheLossRef = useRef(opts.confirmPromptCacheLoss);
  confirmPromptCacheLossRef.current = opts.confirmPromptCacheLoss;
  /** Sends a cache-breaking command, asking first while the chat's cache is warm; false when the user kept it. */
  const sendAskingCacheLoss = useCallback((sid: string, command: Record<string, unknown>, onResult?: (result: unknown) => void) => sendConfirmingCacheLoss(
    async (confirmCacheLoss) => {
      const result = await sendAgentCommand(sid, confirmCacheLoss ? { ...command, confirmCacheLoss } : command, runtimeIdRef);
      onResult?.(result);
    },
    (warning) => confirmPromptCacheLossRef.current?.(warning) ?? Promise.resolve(true),
  ), []);
  const chatScrollMode = useChatScrollMode();

  const isNew = session === null && newSessionCwd !== null;

  const [data, setData] = useState<SessionData | null>(null);
  const [loading, setLoading] = useState(!isNew);
  const [error, setError] = useState<string | null>(null);
  const [activeLeafId, setActiveLeafId] = useState<string | null>(null);
  const [messages, setMessages] = useState<AgentMessage[]>([]);
  const [entryIds, setEntryIds] = useState<string[]>([]);
  // React keys carried across history reloads so paging does not remount
  // (and re-animate) rows that stay visible.
  const [messageKeyState, setMessageKeyState] = useState<{ aliases: Map<string, string>; epoch: number }>(() => ({ aliases: new Map(), epoch: 0 }));
  // Streaming text lives outside React so a chunk re-renders only the rows
  // subscribed to it; this mirror only exists to recompute the live region's
  // size, which decides whether older rows lazy-load their bodies.
  const streamingStoreRef = useRef<StreamingStore | null>(null);
  streamingStoreRef.current ??= createStreamingStore();
  const streamingStore = streamingStoreRef.current;
  // The latest render, read by history loads so they can carry React keys
  // across reloads without re-creating on every message change.
  const messagesRef = useRef<AgentMessage[]>(messages);
  messagesRef.current = messages;
  const entryIdsRef = useRef<string[]>(entryIds);
  entryIdsRef.current = entryIds;
  const [historyCursor, setHistoryCursor] = useState<string | null>(null);
  const [hasEarlierMessages, setHasEarlierMessages] = useState(false);
  const [earlierTurnCount, setEarlierTurnCount] = useState(0);
  // In-flight tool calls, by toolCallId, so a tool card can show live output
  // before the tool_execution_end event lands with the final result.
  const [activeToolResults, setActiveToolResults] = useState<Map<string, ToolResultMessage>>(() => new Map());
  // The history entry the composer is rewriting (edit-and-resend). A pending
  // edit lives with the session's draft, so it survives a remount.
  const [editEntryId, setEditEntryId] = useState(() => {
    const sid = session?.id;
    if (sid && !getDraft(sid)) setPendingHistoryEdit(sid, null);
    return (sid && pendingHistoryEdits.get(sid)) || null;
  });
  const [streamState, dispatchStreamReducer] = useReducer(streamReducer, INITIAL_STREAMING_STATE);
  // The reducer keeps `streamState` for logic that reacts to streaming
  // transitions; the store is what message rows actually subscribe to.
  const dispatch = useCallback((action: StreamAction) => {
    dispatchStreamReducer(action);
    streamingStore.dispatch(action);
  }, [streamingStore]);
  const [agentRunning, setAgentRunning] = useState(false);
  const [bashRunning, setBashRunning] = useState(false);
  const [pendingBash, setPendingBash] = useState<{ command: string; excludeFromContext: boolean } | null>(null);
  const [modelNames, setModelNames] = useState<Record<string, string>>({});
  const [modelList, setModelList] = useState<ModelEntry[]>([]);
  const [modelError, setModelError] = useState<string | null>(null);
  const [modelScopeWarnings, setModelScopeWarnings] = useState<string[]>([]);
  const [modelThinkingLevels, setModelThinkingLevels] = useState<Record<string, string[]>>({});
  const [modelRoles, setModelRoles] = useState<ModelRoleAssignment[]>([]);
  const [newSessionModel, setNewSessionModel] = useState<SelectedModel | null>(null);
  const [newSessionDefaultModel, setNewSessionDefaultModel] = useState<SelectedModel | null>(null);
  // The level saved as `defaultThinkingLevel`, starred in the reasoning menu.
  const [savedDefaultThinkingLevel, setSavedDefaultThinkingLevel] = useState<ConcreteThinkingLevel | null>(null);
  const [thinkingLevel, setThinkingLevel] = useState<ThinkingLevelOption>("auto");
  const [effectiveThinkingLevel, setEffectiveThinkingLevel] = useState<string | undefined>();
  const [composerStatus, setComposerStatus] = useState<Pick<SessionComposerSnapshot, "source" | "shimmer" | "modelRole">>();
  const composerEventRevisionRef = useRef(0);
  const [retryInfo, setRetryInfo] = useState<{ attempt: number; maxAttempts: number; errorMessage?: string } | null>(null);
  const [autoCompactionEnabled, setAutoCompactionEnabled] = useState(false);
  const [contextUsage, setContextUsage] = useState<{ percent: number | null; contextWindow: number; tokens: number | null } | null>(null);
  const [promptCache, setPromptCache] = useState<PromptCacheReport | null>(null);
  const [systemPrompt, setSystemPrompt] = useState<string | null>(null);
  const [forkingEntryId, setForkingEntryId] = useState<string | null>(null);
  const [currentModelOverride, setCurrentModelOverride] = useState<{ provider: string; modelId: string } | null>(null);
  const [pendingModel, setPendingModel] = useState<{ provider: string; modelId: string } | null>(null);
  const [modelSwitching, setModelSwitching] = useState(false);
  const [isCompacting, setIsCompacting] = useState(false);
  const [compactError, setCompactError] = useState<string | null>(null);
  const [compactResult, setCompactResult] = useState<CompactResultInfo | null>(null);
  const [agentPhase, setAgentPhase] = useState<AgentPhase>(null);
  // Captured on submission; retained after completion until the next prompt.
  const [promptAnchorActive, setPromptAnchorActive] = useState(false);
  const [showScrollToBottom, setShowScrollToBottom] = useState(false);
  const [slashCommands, setSlashCommands] = useState<SlashCommandInfo[]>([]);
  const [slashCommandsLoading, setSlashCommandsLoading] = useState(false);
  const slashCommandsRef = useRef<SlashCommandInfo[]>([]);
  const slashCommandsGenerationRef = useRef(0);
  const slashCommandsLoadRef = useRef<Promise<SlashCommandInfo[] | null> | null>(null);
  const [noticeState, dispatchNotice] = useReducer(noticeReducer, { visible: [], pending: [] });
  const [extensionDialog, setExtensionDialog] = useState<ExtensionUiDialogRequest | null>(null);
  // Every open ctx.ui.custom() view, oldest first; the newest takes the screen and the input.
  const [extensionCustomUis, setExtensionCustomUis] = useState<ExtensionUiCustomRequest[]>([]);
  const extensionCustomUi = topCustomView(extensionCustomUis);
  const hiddenCustomViews = hiddenCustomViewCount(extensionCustomUis);
  // Blocking dialogs the server holds back behind the one in extensionDialog; the browser never receives them.
  const [queuedExtensionDialogs, setQueuedExtensionDialogs] = useState(0);
  const [extensionStatuses, setExtensionStatuses] = useState<ExtensionStatusItem[]>([]);
  const [extensionWidgets, setExtensionWidgets] = useState<ExtensionWidgetItem[]>([]);
  const [queuedMessages, setQueuedMessages] = useState<QueuedMessages>({ steering: [], followUp: [] });
  const [subagents, setSubagents] = useState<SubagentSnapshot[]>([]);
  const [backgroundJobs, setBackgroundJobs] = useState<BackgroundJob[]>([]);
  const [todoPhases, setTodoPhases] = useState<TodoPhase[]>([]);

  const eventSourceRef = useRef<EventSource | null>(null);
  const eventSourceSessionIdRef = useRef<string | null>(null);
  const eventSourceRuntimeIdRef = useRef<string | null>(null);
  const eventConnectionAttemptRef = useRef<EventStreamConnectionAttempt | null>(null);
  // The runtime's message count as of the last connected frame or message_end. A connected frame reporting more means a message ended while no stream reached this tab.
  const messageEndSeqRef = useRef<{ runtimeId: string; seq: number } | null>(null);
  const eventStreamGraceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const eventStreamGraceGenerationRef = useRef(0);
  const eventStreamGraceActiveRef = useRef(false);
  const sessionIdRef = useRef<string | null>(session?.id ?? null);
  const runtimeIdRef: RuntimeSessionBinding = useRef(session?.runtimeId ?? null);
  runtimeIdRef.openingId = opts.openingId;
  const historyRequestRef = useRef(0);
  const contextRequestRef = useRef(0);
  const mountedRef = useRef(false);
  const identityDraftKeyRef = useRef<string | undefined>(undefined);
  const sessionId = session?.id;
  const sessionRuntimeId = session?.runtimeId;
  useLayoutEffect(() => {
    mountedRef.current = true;
    if (sessionId) {
      sessionIdRef.current = sessionId;
      runtimeIdRef.current = sessionRuntimeId ?? null;
    }
    identityDraftKeyRef.current = sessionId ?? newSessionDraftKey ?? (newSessionCwd ? `new:${newSessionCwd}` : undefined);
    return () => { mountedRef.current = false; };
  }, [sessionId, sessionRuntimeId, newSessionDraftKey, newSessionCwd]);

  // Carried from the previous fresh session (a project switch): preselect the same
  // model and thinking level so the next composer starts where the last one was.
  useEffect(() => {
    const carried = opts.initialNewSessionChoices;
    if (!isNew || !carried) return;
    if (carried.model) setNewSessionModel(carried.model);
    const carriedLevel = asCarriedThinkingLevel(carried.thinkingLevel);
    if (carriedLevel) setThinkingLevel(carriedLevel);
  }, [isNew, opts.initialNewSessionChoices]);

  // Report the fresh composer's choices so the shell can carry them to the next new session.
  const onNewSessionChoicesChange = opts.onNewSessionChoicesChange;
  useEffect(() => {
    if (!isNew) return;
    onNewSessionChoicesChange?.({
      model: newSessionModel ? { provider: newSessionModel.provider, modelId: newSessionModel.modelId } : null,
      thinkingLevel: thinkingLevel === "auto" ? null : thinkingLevel,
    });
  }, [isNew, newSessionModel, thinkingLevel, onNewSessionChoicesChange]);

  const agentRunningRef = useRef(false);
  const sdkAgentActiveRef = useRef(false);
  const rpcPromptPendingRef = useRef(false);
  const notifiedPromptRunIdRef = useRef(-1);
  const bashRunningRef = useRef(false);
  const bashRecoveryIdRef = useRef(0);
  const handleAgentEventRef = useRef<((event: AgentEvent) => void) | null>(null);
  const initialScrollDoneRef = useRef(deferInitialScroll);
  const lastUserMsgRef = useRef<HTMLDivElement | null>(null);
  const pendingScrollToUserRef = useRef(false);
  const handleNavigateRef = useRef<((leafId: string) => Promise<boolean>) | null>(null);
  // Auto-follow authority: false once the user scrolls away mid-run.
  const completionScrollAllowedRef = useRef(true);
  // `enabledModels` `:level` pins and the resolved settings default, applied
  // to a fresh session's starting reasoning level.
  const thinkingLevelPinsRef = useRef<Record<string, string>>({});
  const defaultThinkingLevelRef = useRef<ConcreteThinkingLevel | null>(null);
  const [autoFollowPaused, setAutoFollowPaused] = useState(false);
  const [goalStatus, setGoalStatus] = useState<GoalStatusInfo | null>(null);
  const executeBashRef = useRef<(command: string, excludeFromContext: boolean) => Promise<void> | undefined>(undefined);
  const userScrollIntentUntilRef = useRef(0);
  const lastScrollTopRef = useRef(0);
  const touchMomentumRef = useRef(false);
  const touchMomentumTimerRef = useRef<number | null>(null);
  // Whether content growth keeps the log pinned to its tail: set by the initial
  // jump, cleared when the user scrolls away or a jump targets a message.
  const stickToTailRef = useRef(false);
  // Forward reference: handleSend/executeBash are declared above setAutoFollow.
  const setAutoFollowRef = useRef<(following: boolean) => void>(() => {});
  // Spring-follows the tail while content streams; every other scroll command cancels it. Reaching the top of a
  // streaming final reply (`data-follow-stop`) ends the follow there, leaving the reader at the reply's start.
  const [tailFollower] = useState(() => createScrollFollower({
    onStop() {
      stickToTailRef.current = false;
      setAutoFollowRef.current(false);
    },
  }));
  useEffect(() => () => tailFollower.cancel(), [tailFollower]);
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const ensuringNewSessionRef = useRef<Promise<string | null> | null>(null);
  const newSessionPromotedRef = useRef(false);
  const newSessionModelOverrideRef = useRef<SelectedModel | null>(null);
  const thinkingLevelOverrideRef = useRef<ThinkingLevelOption | null>(null);
  const promptRunIdRef = useRef(0);
  const contextUsageRequestIdRef = useRef(0);
  const contextUsageAppliedIdRef = useRef(0);
  const sessionHookMountedRef = useRef(true);
  const optimisticUserMessageRef = useRef<UserMessage | null>(null);
  const stopFirstPromptRef = useRef<(() => boolean) | null>(null);
  const landedPromptRunIdRef = useRef<number | null>(null);
  const pendingRecoveryRef = useRef<{
    runId: number;
    sid: string;
    text: string;
    images?: AttachedImage[];
    draftKey?: string;
    bubble: UserMessage;
    lastEntryId: string | null;
    previousCount: number;
  } | null>(null);
  const recoveryReadRef = useRef<{ requestId: number; data: SessionData } | null>(null);
  const modelSwitchPendingRef = useRef(false);

  const applyComposer = useCallback((snapshot: SessionComposerSnapshot, connected = false) => {
    setComposerStatus({ source: snapshot.source, shimmer: snapshot.shimmer, modelRole: snapshot.modelRole });
    setCurrentModelOverride((current) => modelSwitchPendingRef.current ? current : connected ? snapshot.model : null);
    setThinkingLevel(snapshot.configuredThinkingLevel === "auto" ? "auto" : asConcreteThinkingLevel(snapshot.configuredThinkingLevel) ?? "off");
    setEffectiveThinkingLevel(snapshot.thinkingLevel);
  }, []);

  const modelPresets = opts.modelPresets;
  const modelPresetsRef = useRef(modelPresets);
  modelPresetsRef.current = modelPresets;
  const nextChat = useNextChatRoles();
  const sentDisabledSkillsRef = useRef("[]");
  // Tells a runtime that already exists which skills the new chat starts without, when they differ from what it was started with.
  const syncDisabledSkills = useCallback(async (sid: string) => {
    const disabledSkills = getNextChatDisabledSkills();
    const key = JSON.stringify(disabledSkills);
    if (key === sentDisabledSkillsRef.current) return;
    sentDisabledSkillsRef.current = key;
    await sendAgentCommand(sid, { type: "set_chat_disabled_skills", disabledSkills }, runtimeIdRef);
  }, []);
  // The roles a fresh composer will pin to its chat: a hand-edited set, or the chosen preset (one removed or broken since it was chosen is ignored).
  const nextChatPreset = isNew && nextChat?.presetName ? modelPresets?.find((preset) => preset.name === nextChat.presetName && !preset.invalid) : undefined;
  const pinnedRoles: ChatRolesSnapshot | null = isNew
    ? nextChat?.roles ?? (nextChatPreset ? chatModelRolesOf(nextChatPreset) : null)
    : data?.context.chatModelRoles ?? null;
  // The role table the composer shows: the chat's pinned roles resolved, else the global roles.
  const pinnedRoleViews = useChatRoleViews(session?.cwd ?? newSessionCwd, pinnedRoles, opts.modelsRefreshKey);
  const roleViews = pinnedRoleViews ?? modelRoles;
  const activeModelRole = isNew ? nextChat?.activeRole ?? "default" : composerStatus?.modelRole ?? "default";
  const nextChatModel = isNew && nextChat ? roleViews.find((view) => view.role === activeModelRole)?.resolved : undefined;
  const nextChatModelProvider = nextChatModel?.provider;
  const nextChatModelId = nextChatModel?.modelId;
  const nextChatSelectedModel = useMemo(
    () => nextChatModelProvider && nextChatModelId ? { provider: nextChatModelProvider, modelId: nextChatModelId } : null,
    [nextChatModelProvider, nextChatModelId],
  );
  // A fresh composer shows the level its role pins until the user picks another. It re-runs when the
  // level changes underneath it, because loading the models resets the level to the global default.
  const newChatRoleLevel = isNew ? roleViews.find((view) => view.role === activeModelRole)?.resolved?.thinkingLevel : undefined;
  useEffect(() => {
    if (!isNew || sessionIdRef.current || thinkingLevelOverrideRef.current !== null) return;
    const level = asConcreteThinkingLevel(newChatRoleLevel);
    if (level && level !== thinkingLevel) setThinkingLevel(level);
  }, [isNew, newChatRoleLevel, thinkingLevel]);

  const currentModel = currentModelOverride ?? data?.context.model ?? pendingModel ?? null;
  const displayModel = isNew
    ? (newSessionModel ?? nextChatSelectedModel ?? newSessionDefaultModel)
    : currentModel;

  const sessionStats = useMemo(() => {
    const tokens = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 };
    let cost = 0;
    let userMessages = 0;
    let assistantMessages = 0;
    let toolResults = 0;
    let toolCalls = 0;
    for (const msg of messages) {
      if (msg.role === "user") userMessages += 1;
      if (msg.role === "toolResult") toolResults += 1;
      if (msg.role !== "assistant") continue;
      assistantMessages += 1;
      const u = (msg as import("@/lib/types").AssistantMessage).usage;
      toolCalls += (msg as import("@/lib/types").AssistantMessage).content.filter((c) => c.type === "toolCall").length;
      if (!u) continue;
      tokens.input += u.input ?? 0;
      tokens.output += u.output ?? 0;
      tokens.cacheRead += u.cacheRead ?? 0;
      tokens.cacheWrite += u.cacheWrite ?? 0;
      cost += u.cost?.total ?? 0;
    }
    tokens.total = tokens.input + tokens.output + tokens.cacheRead + tokens.cacheWrite;
    if (tokens.total === 0 && messages.length === 0) return null;
    return {
      sessionFile: data?.filePath || undefined,
      sessionId: sessionIdRef.current ?? session?.id ?? "",
      sessionName: session?.name,
      userMessages,
      assistantMessages,
      toolCalls,
      toolResults,
      totalMessages: messages.length,
      tokens,
      cost,
      totalActiveMs: data?.totalActiveMs,
      ...(contextUsage ? { contextUsage } : {}),
    } satisfies SessionStatsInfo;
  }, [messages, contextUsage, data?.filePath, data?.totalActiveMs, session?.id, session?.name]);

  const closeEvents = useCallback(() => {
    const source = eventSourceRef.current;
    const attempt = eventConnectionAttemptRef.current;
    eventSourceRef.current = null;
    eventSourceSessionIdRef.current = null;
    eventSourceRuntimeIdRef.current = null;
    eventConnectionAttemptRef.current = null;
    attempt?.cancel();
    source?.close();
  }, []);

  const followSessionIdentity = useCallback((nextId: string, runtimeId?: string | null) => {
    if (!mountedRef.current) return;
    const previousRuntimeId = runtimeIdRef.current;
    const handleChanged = runtimeId !== undefined && runtimeId !== previousRuntimeId;
    // A source belongs to one live wrapper, not merely its transcript ID. An
    // expired wrapper can keep heartbeating, so OPEN alone cannot prove reuse is
    // safe. Same-runtime relocations retain their source and pending handshake.
    if (runtimeId !== undefined && eventSourceRef.current
      && eventSourceRuntimeIdRef.current !== runtimeId) {
      const attempt = eventConnectionAttemptRef.current;
      // State polling can discover a canonical connection's new wrapper before
      // its first frame arrives. Adopt that expected binding without declaring
      // the handshake ready; known/expired or unrelated sources still retire.
      if (runtimeId !== null && previousRuntimeId === null && eventSourceRuntimeIdRef.current === null
        && nextId === sessionIdRef.current && eventSourceSessionIdRef.current === nextId
        && attempt?.source === eventSourceRef.current && attempt.pending) {
        eventSourceRuntimeIdRef.current = runtimeId;
      } else {
        closeEvents();
      }
    }
    if (runtimeId !== undefined) runtimeIdRef.current = runtimeId;
    if (runtimeId === null && previousRuntimeId) clearSessionContinuation(undefined, previousRuntimeId);
    if (runtimeIdRef.current) rememberSessionContinuation(nextId, runtimeIdRef.current);
    if (nextId === sessionIdRef.current) {
      if (handleChanged || runtimeId === null) onSessionForked?.(nextId, runtimeId);
      return;
    }
    // Async sends awaiting the SSE handshake must use the new ID immediately;
    // React state alone leaves pending callbacks pointing at historical IDs.
    if (identityDraftKeyRef.current) {
      opts.chatInputRef?.current?.rekeyDraft?.(identityDraftKeyRef.current, nextId);
    }
    contextRequestRef.current += 1;
    identityDraftKeyRef.current = nextId;
    sessionIdRef.current = nextId;
    if (eventSourceRef.current) eventSourceSessionIdRef.current = nextId;
    onSessionForked?.(nextId, runtimeId === null ? null : runtimeIdRef.current ?? undefined);
  }, [closeEvents, onSessionForked, opts.chatInputRef]);

  runtimeIdRef.onIdentity = (identity, request) => {
    if (!mountedRef.current || !sessionIdRef.current) return false;
    const current = { sessionId: sessionIdRef.current, runtimeId: runtimeIdRef.current };
    if (!canApplySessionIdentity(current, identity, request)) return false;
    followSessionIdentity(identity.sessionId, identity.runtimeId);
    return true;
  };

  const followRuntimeState = useCallback((state: AgentStateResponse | undefined, requestedId: string, requestedRuntimeId: string | null) => {
    // A response from an expired handle can arrive after another request has
    // installed its replacement for the same transcript. Drop all stale state,
    // including idle flags, rather than clearing or settling that newer runtime.
    if (!mountedRef.current || sessionIdRef.current !== requestedId
      || runtimeIdRef.current !== requestedRuntimeId) return true;
    if (state?.sessionId) {
      followSessionIdentity(state.sessionId, state.runtimeId ?? null);
    }
    return false;
  }, [followSessionIdentity]);

  const loadSession = useCallback(async (sid: string, showLoading = false, includeState = false) => {
    const requestId = ++historyRequestRef.current;
    const composerEventRevision = composerEventRevisionRef.current;
    const ownsHistory = () => mountedRef.current && sessionIdRef.current === sid && historyRequestRef.current === requestId;
    let messagesLoaded = false;
    try {
      if (showLoading) setLoading(true);
      const params = new URLSearchParams({ deferThinking: "1", deferMedia: "1" });
      const res = await fetch(`/api/sessions/${encodeURIComponent(sid)}?${params}`);
      if (res.status === 404) {
        if (showLoading && ownsHistory()) {
          setData(null);
          setActiveLeafId(null);
          setMessages([]);
          setEntryIds([]);
          setHistoryCursor(null);
          setHasEarlierMessages(false);
          setEarlierTurnCount(0);
          setError(null);
        }
        return null;
      }
      if (!res.ok) {
        const failure = res.status === 503 ? await res.json().catch(() => null) : null;
        throw new Error(failure?.code === WORKER_UNAVAILABLE_CODE ? WORKER_UNAVAILABLE_MESSAGE : `HTTP ${res.status}`);
      }
      const d = await res.json() as SessionData;
      if (!ownsHistory()) return null;
      recoveryReadRef.current = { requestId, data: d };
      if (d.runtimeId || d.sessionId !== sid) {
        followSessionIdentity(d.sessionId, d.runtimeId);
        sid = d.sessionId;
      }
      setData(d);
      setActiveLeafId(d.leafId);
      const nextEntryIds = d.context.entryIds ?? [];
      setMessages(d.context.messages);
      setEntryIds(nextEntryIds);
      // Paged history answers carry the branch cursor; only then do the
      // cursor and the render-key carry (which keeps reloaded rows mounted
      // across paging) have anything to track.
      if ("oldestEntryId" in d.context) {
        setMessageKeyState((keyState) => carryMessageKeys(
          { messages: messagesRef.current, entryIds: entryIdsRef.current, ...keyState },
          { messages: d.context.messages, entryIds: nextEntryIds },
        ));
        setHistoryCursor(d.context.oldestEntryId ?? null);
        setHasEarlierMessages(d.context.hasMore ?? false);
        setEarlierTurnCount(d.context.turnsBefore ?? 0);
      }
      setContextUsage(d.contextUsage ?? null);
      setPromptCache(d.promptCache ?? null);
      if (composerEventRevisionRef.current === composerEventRevision) applyComposer(d.context);
      setError(null);

      messagesLoaded = true;
      if (showLoading) setLoading(false);
      if (!includeState) return null;

      try {
        const requestedRuntimeId = runtimeIdRef.current;
        const stateRes = await fetch(requestedRuntimeId
          ? `/api/agent/${encodeURIComponent(requestedRuntimeId)}`
          : `/api/sessions/${encodeURIComponent(sid)}/state`);
        if (!stateRes.ok) throw new Error(`HTTP ${stateRes.status}`);
        const agentState = await stateRes.json() as { running: boolean; state?: AgentStateResponse };
        if (!mountedRef.current || sessionIdRef.current !== sid) return null;

        const liveState = agentState.state;
        if (followRuntimeState(liveState, sid, requestedRuntimeId)) return null;
        if (!agentState.running && liveState?.sessionId) runtimeIdRef.current = null;
        setBackgroundJobs(liveState?.backgroundJobs ?? []);
        setTodoPhases(liveState?.todoPhases ?? []);
        if (liveState) {
          if (liveState.contextUsage !== undefined) setContextUsage(liveState.contextUsage ?? null);
          if (liveState.promptCache !== undefined) setPromptCache(liveState.promptCache ?? null);
          if (liveState.systemPrompt !== undefined) setSystemPrompt(liveState.systemPrompt ?? null);
          if (liveState.extensionStatuses !== undefined) setExtensionStatuses(liveState.extensionStatuses ?? []);
          if (liveState.extensionWidgets !== undefined) setExtensionWidgets(liveState.extensionWidgets ?? []);
          if (liveState.queuedMessages !== undefined) setQueuedMessages(normalizeQueuedMessages(liveState.queuedMessages));
          if (liveState.autoCompactionEnabled !== undefined) setAutoCompactionEnabled(liveState.autoCompactionEnabled ?? true);
          if (liveState.subagents !== undefined) setSubagents((current) => mergeSubagentSnapshots(current, liveState.subagents ?? []));
        } else if (!agentState.running) {
          setQueuedMessages({ steering: [], followUp: [] });
        }
        return agentState;
      } catch (e) {
        console.error("Failed to load agent state:", e);
        return null;
      }
    } catch (e) {
      if (ownsHistory()) setError(String(e));
      return null;
    } finally {
      if (ownsHistory() && (showLoading || messagesLoaded)) setLoading(false);
    }
  }, [applyComposer, followSessionIdentity, followRuntimeState]);

  const loadContext = useCallback(async (
    sid: string,
    leafId: string | null,
    before?: string | null,
    options?: { tail?: number; signal?: AbortSignal },
  ): Promise<boolean | SessionHistoryContext> => {
    const requestId = ++contextRequestRef.current;
    const requestedRuntimeId = runtimeIdRef.current;
    const ownsContext = () => mountedRef.current && sessionIdRef.current === sid
      && contextRequestRef.current === requestId && runtimeIdRef.current === requestedRuntimeId;
    try {
      const params = new URLSearchParams({ deferThinking: "1", deferMedia: "1" });
      if (leafId) params.set("leafId", leafId);
      // Page upward: ask the server for the `tail` ancestors preceding `before`,
      // then prepend them. Omitting `before` fetches the most-recent `tail`.
      if (before) params.set("before", before);
      if (options?.tail) params.set("tail", String(options.tail));
      const url = `/api/sessions/${encodeURIComponent(requestedRuntimeId ?? sid)}/context?${params}`;
      const res = await fetch(url, options?.signal ? { signal: options.signal } : undefined);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const d = await res.json() as {
        sessionId?: string;
        runtimeId?: string | null;
        context: SessionHistoryContext;
        contextUsage?: ContextUsage;
      };
      if (!ownsContext() || options?.signal?.aborted) return false;
      if (d.sessionId) followSessionIdentity(d.sessionId, d.runtimeId ?? null);
      if (before) {
        // Older page: prepend so scroll position stays anchored.
        setHistoryCursor(d.context.oldestEntryId ?? null);
        setHasEarlierMessages(d.context.hasMore ?? false);
        setEarlierTurnCount(d.context.turnsBefore ?? 0);
        setData((prev) => prev && prev.sessionId === sid ? {
          ...prev,
          context: {
            ...prev.context,
            messages: [...d.context.messages, ...prev.context.messages],
            entryIds: [...(d.context.entryIds ?? []), ...prev.context.entryIds],
            oldestEntryId: d.context.oldestEntryId,
            hasMore: d.context.hasMore,
            turnsBefore: d.context.turnsBefore,
          },
        } : prev);
        setMessages((prev) => [...d.context.messages, ...prev]);
        setEntryIds((prev) => [...(d.context.entryIds ?? []), ...prev]);
        return d.context;
      }
      setMessages(d.context.messages);
      setEntryIds(d.context.entryIds ?? []);
      setContextUsage(d.contextUsage ?? null);
      // A branch switch re-baselines the paging cursor when the response
      // carries paged-view metadata; a legacy payload has nothing to track.
      if ("oldestEntryId" in d.context) {
        setData((prev) => prev && prev.sessionId === sid ? {
          ...prev,
          context: {
            ...prev.context,
            ...d.context,
            thinkingLevel: d.context.thinkingLevel ?? prev.context.thinkingLevel,
            configuredThinkingLevel: d.context.configuredThinkingLevel ?? prev.context.configuredThinkingLevel,
          },
        } : prev);
        setHistoryCursor(d.context.oldestEntryId ?? null);
        setHasEarlierMessages(d.context.hasMore ?? false);
        setEarlierTurnCount(d.context.turnsBefore ?? 0);
      }
      return true;
    } catch (e) {
      if (ownsContext() && !options?.signal?.aborted) console.error("Failed to load context:", e);
      return false;
    }
  }, [followSessionIdentity]);

  const loadTools = useCallback(async (sid: string) => {
    try {
      const tools = await sendAgentCommand<ToolEntry[]>(sid, { type: "get_tools" }, runtimeIdRef);
      if (!tools || !sessionHookMountedRef.current || sessionIdRef.current !== sid) return null;
      onSystemToolsChange?.(tools);
      return tools;
    } catch (e) {
      console.error("Failed to load tools:", e);
      return null;
    }
  }, [onSystemToolsChange]);

  const promoteNewSession = useCallback((messageCount = 0, firstMessage = "(no messages)") => {
    const sid = sessionIdRef.current;
    if (!isNew || !newSessionCwd || !sid || newSessionPromotedRef.current) return;
    newSessionPromotedRef.current = true;
    // The provisional composer draft (the shell's `new:<id>:<cwd>` key) belongs to
    // this session from here on: rekey it before the next mount reads drafts.
    const provisionalDraftKey = identityDraftKeyRef.current;
    if (provisionalDraftKey && provisionalDraftKey !== sid) {
      opts.chatInputRef?.current?.rekeyDraft?.(provisionalDraftKey, sid);
    }
    onSessionCreated?.({
      id: sid,
      runtimeId: runtimeIdRef.current ?? undefined,
      path: "",
      cwd: newSessionCwd,
      name: undefined,
      created: new Date().toISOString(),
      modified: new Date().toISOString(),
      messageCount,
      firstMessage,
      transient: true,
    }, provisionalDraftKey ?? sid);
  }, [isNew, newSessionCwd, onSessionCreated, opts.chatInputRef]);

  const ensureNewSession = useCallback(async () => {
    if (sessionIdRef.current) return sessionIdRef.current;
    if (!isNew || !newSessionCwd) return sessionIdRef.current;
    if (ensuringNewSessionRef.current) return ensuringNewSessionRef.current;

    const promise = (async () => {
      // Only send explicit user overrides. The server resolves the current
      // enabledModels scope atomically with AgentSession construction.
      const selectedModel = newSessionModelOverrideRef.current;
      const selectedThinkingLevel = thinkingLevelOverrideRef.current;
      const choice = getNextChatRoles();
      const disabledSkills = getNextChatDisabledSkills();
      sentDisabledSkillsRef.current = JSON.stringify(disabledSkills);
      const nextPreset = choice?.presetName ? modelPresetsRef.current?.find((preset) => preset.name === choice.presetName && !preset.invalid) : undefined;
      const pinnedChatRoles = choice?.roles ?? (nextPreset ? chatModelRolesOf(nextPreset) : undefined);
      if (selectedModel) setPendingModel(selectedModel);
      const res = await fetch("/api/agent/new", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...(runtimeIdRef.openingId ? { "X-OMP-Project-Opening": runtimeIdRef.openingId } : {}) },
        body: JSON.stringify({
          cwd: newSessionCwd,
          type: "ensure_session",
          ...(selectedModel ? { provider: selectedModel.provider, modelId: selectedModel.modelId } : {}),
          ...(selectedThinkingLevel
            ? { thinkingLevel: selectedThinkingLevel }
            : {}),
          ...(pinnedChatRoles ? { modelRoles: pinnedChatRoles } : {}),
          ...(disabledSkills.length > 0 ? { disabledSkills } : {}),
        }),
      });
      if (!res.ok) {
        if (res.status === 428 && runtimeIdRef.openingId) {
          window.dispatchEvent(new CustomEvent("omp-project-approval-required", { detail: runtimeIdRef.openingId }));
        }
        // Prefer the server's reason (such as a missing project folder) to a bare status.
        const body = await res.json().catch(() => null) as { error?: unknown } | null;
        throw new Error(typeof body?.error === "string" ? body.error : `HTTP ${res.status}`);
      }
      const result = await res.json() as {
        sessionId: string;
        runtimeId?: string;
        model?: SelectedModel | null;
        thinkingLevel?: ThinkingLevelOption;
        configuredThinkingLevel?: ThinkingLevelOption;
      };
      const realId = result.sessionId;
      sessionIdRef.current = realId;
      runtimeIdRef.current = result.runtimeId ?? null;
      if (result.runtimeId) rememberSessionContinuation(realId, result.runtimeId);
      await syncDisabledSkills(realId);
      if (result.model && newSessionModelOverrideRef.current === selectedModel) {
        setPendingModel(result.model);
        if (!selectedModel) setNewSessionDefaultModel(result.model);
      }
      // The chat starts on its default role; a choice of another role switches it now, before any prompt, so no cache is lost.
      const chosenRole = choice?.activeRole && choice.activeRole !== "default" ? choice.activeRole : null;
      if (chosenRole) {
        const switched = await sendAgentCommand<{ provider: string; modelId: string }>(realId, {
          type: "set_chat_model_roles",
          activeRole: chosenRole,
          ...(selectedThinkingLevel ? { activeThinkingLevel: selectedThinkingLevel } : {}),
        }, runtimeIdRef);
        if (switched) setPendingModel({ provider: switched.provider, modelId: switched.modelId });
        setComposerStatus((current) => ({ source: "live", shimmer: current?.shimmer ?? "disabled", modelRole: chosenRole }));
        if (selectedThinkingLevel && thinkingLevelOverrideRef.current === selectedThinkingLevel) {
          setThinkingLevel(selectedThinkingLevel);
          setEffectiveThinkingLevel(undefined);
        }
      } else if (
        result.thinkingLevel
        && thinkingLevelOverrideRef.current === selectedThinkingLevel
      ) {
        setThinkingLevel(result.configuredThinkingLevel ?? result.thinkingLevel);
        setEffectiveThinkingLevel(result.thinkingLevel);
      }
      return realId;
    })();

    ensuringNewSessionRef.current = promise;
    try {
      return await promise;
    } finally {
      ensuringNewSessionRef.current = null;
    }
  }, [isNew, newSessionCwd, syncDisabledSkills]);

  // Opening the System or Tools panel may initialize an otherwise dormant
  // session. This is deliberately a non-prompt command: it creates no message
  // or model run, but lets users inspect the exact prompt before sending one.
  const loadSystemInfo = useCallback(async () => {
    const sid = sessionIdRef.current ?? await ensureNewSession();
    if (!sid) return;
    const [state] = await Promise.all([
      sendAgentCommand<AgentStateResponse>(sid, { type: "get_state" }, runtimeIdRef),
      loadTools(sid),
    ]);
    if (!sessionHookMountedRef.current || sessionIdRef.current !== sid) return;
    if (state?.systemPrompt !== undefined) setSystemPrompt(state.systemPrompt ?? null);
  }, [ensureNewSession, loadTools]);

  const composerDraftKey = session?.id ?? newSessionDraftKey ?? undefined;

  // Returns a rejected submission's text to the composer. Once the fresh
  // composer's hook is gone (the user switched away) and the session was never
  // promoted, nothing on screen can show it — dropping it beats leaking text
  // into the session the user moved to.
  const restoreSubmission = useCallback((
    text: string,
    images: AttachedImage[] | undefined,
    targetDraftKey: string | undefined,
  ) => {
    const draftImages = images?.map(({ data, mimeType }) => ({ data, mimeType }));
    if (
      !sessionHookMountedRef.current
      && !newSessionPromotedRef.current
      && targetDraftKey === newSessionDraftKey
    ) return;
    const input = opts.chatInputRef?.current;
    if (input) {
      input.restoreSubmission(text, draftImages, targetDraftKey);
    } else if (targetDraftKey) {
      restoreDraftSubmission(targetDraftKey, text, draftImages);
    }
  }, [newSessionDraftKey, opts.chatInputRef]);

  // Editing a past message only prefills the composer; the branch moves when it is sent,
  // so cancelling or reloading never hides the rest of the conversation.
  const setEdit = useCallback((entryId: string | null) => {
    if (!session?.id) return;
    setPendingHistoryEdit(session.id, entryId);
    setEditEntryId(entryId);
  }, [session?.id]);
  const handleEditContent = useCallback((message: UserMessage, entryId: string) => {
    if (!session?.id) return;
    opts.chatInputRef?.current?.replaceMessage(message);
    setEdit(entryId);
  }, [opts.chatInputRef, session?.id, setEdit]);
  const cancelEdit = useCallback(() => setEdit(null), [setEdit]);

  const replaceSlashCommands = useCallback((commands: SlashCommandInfo[]) => {
    slashCommandsRef.current = commands;
    setSlashCommands(commands);
  }, []);

  // A failed get_commands returns null, not an empty list.
  const requestSlashCommands = useCallback((): Promise<SlashCommandInfo[] | null> => {
    const generation = ++slashCommandsGenerationRef.current;
    const current = () => slashCommandsGenerationRef.current === generation;
    const load = (async () => {
      const sid = sessionIdRef.current ?? await ensureNewSession();
      if (!sid) {
        if (current()) replaceSlashCommands([]);
        return [] as SlashCommandInfo[];
      }
      setSlashCommandsLoading(true);
      try {
        const data = await sendAgentCommand<SlashCommandsResponse>(sid, { type: "get_commands" }, runtimeIdRef);
        const commands = data?.commands ?? [];
        if (current()) replaceSlashCommands(commands);
        return commands;
      } catch (e) {
        console.error("Failed to load slash commands:", e);
        if (current()) replaceSlashCommands([]);
        return null;
      } finally {
        // A newer request under way keeps the palette's "Loading" until it answers.
        if (current() || !slashCommandsLoadRef.current) setSlashCommandsLoading(false);
      }
    })();
    slashCommandsLoadRef.current = load;
    const settle = () => {
      if (slashCommandsLoadRef.current === load) slashCommandsLoadRef.current = null;
    };
    load.then(settle, settle);
    return load;
  }, [ensureNewSession, replaceSlashCommands]);

  const slashCommandsForMcp = useCallback(async (): Promise<SlashCommandInfo[] | null> => {
    const pending = slashCommandsLoadRef.current;
    const known = slashCommandsRef.current;
    if (!pending && known.length > 0) return known;
    const loaded = await (pending ?? requestSlashCommands()).catch(() => null);
    return loaded ?? (known.length > 0 ? known : null);
  }, [requestSlashCommands]);

  const loadSlashCommands = useCallback(async () => (await requestSlashCommands()) ?? [], [requestSlashCommands]);

  const cancelEventStreamGrace = useCallback(() => {
    eventStreamGraceGenerationRef.current += 1;
    eventStreamGraceActiveRef.current = false;
    if (eventStreamGraceTimerRef.current) {
      clearTimeout(eventStreamGraceTimerRef.current);
      eventStreamGraceTimerRef.current = null;
    }
  }, []);

  const connectEvents = useCallback((sid: string): Promise<EventStreamConnectionResult> => {
    if (!mountedRef.current) return Promise.reject(new Error("Session is no longer active"));
    closeEvents();
    const openingQuery = runtimeIdRef.openingId ? `?openingId=${encodeURIComponent(runtimeIdRef.openingId)}` : "";
    const es = new EventSource(`/api/agent/${encodeURIComponent(runtimeIdRef.current ?? sid)}/events${openingQuery}`);
    eventSourceRef.current = es;
    eventSourceSessionIdRef.current = sid;
    eventSourceRuntimeIdRef.current = runtimeIdRef.current;

    let cancel = () => {};
    const promise = new Promise<EventStreamConnectionResult>((resolve) => {
      let settled = false;
      let receivedConnected = false;
      const settle = (status: EventStreamConnectionStatus) => {
        if (settled) return;
        settled = true;
        clearTimeout(timeout);
        if (eventConnectionAttemptRef.current?.source === es) {
          eventConnectionAttemptRef.current.pending = false;
        }
        resolve({ status, source: es });
      };
      const timeout = setTimeout(() => settle("timeout"), EVENT_STREAM_CONNECT_TIMEOUT_MS);
      cancel = () => settle("closed");

      es.onmessage = (e) => {
        if (!mountedRef.current || eventSourceRef.current !== es) return;
        try {
          const event = JSON.parse(e.data) as AgentEvent;
          // A canonical-ID connection may create a new runtime. Bind its first
          // frame before following identity so we do not close that fresh source.
          if (event.type === "connected" && typeof event.runtimeId === "string") {
            // A poll may have adopted an expected runtime while this source was
            // unbound. Reject a contradictory first frame, even after timeout,
            // instead of rolling the selected runtime back to another wrapper.
            const expectedRuntimeId = eventSourceRuntimeIdRef.current;
            if (!receivedConnected && expectedRuntimeId !== null && event.runtimeId !== expectedRuntimeId) {
              closeEvents();
              return;
            }
            eventSourceRuntimeIdRef.current = event.runtimeId;
          }
          if (event.type === "connected") receivedConnected = true;
          if (event.type === "connected" && eventConnectionAttemptRef.current?.source === es) {
            eventConnectionAttemptRef.current.connected = true;
          }
          handleAgentEventRef.current?.(event);
          if (event.type === "connected") settle("connected");
        } catch {
          // ignore
        }
      };
      es.onerror = () => {
        if (!mountedRef.current || eventSourceRef.current !== es) return;
        if (eventConnectionAttemptRef.current?.source === es) eventConnectionAttemptRef.current.connected = false;
        if (es.readyState === EventSource.CLOSED) {
          // Fatal error (404/500/content-type mismatch): browser won't
          // auto-reconnect. Settle the Promise and manually reconnect for
          // already-running sessions or an active idle grace window.
          settle("closed");
          if (eventSourceRef.current === es && (agentRunningRef.current || eventStreamGraceActiveRef.current)) {
            eventSourceRef.current = null;
            eventSourceSessionIdRef.current = null;
            eventSourceRuntimeIdRef.current = null;
            eventConnectionAttemptRef.current = null;
            const reconnectGeneration = eventStreamGraceGenerationRef.current;
            setTimeout(() => {
              if (
                mountedRef.current
                && reconnectGeneration === eventStreamGraceGenerationRef.current
                && !eventSourceRef.current
                && (agentRunningRef.current || eventStreamGraceActiveRef.current)
              ) {
                void connectEvents(sid);
              }
            }, 1000);
          }
        }
        // Recoverable errors (CONNECTING): let EventSource auto-reconnect.
        // The timeout above resolves only to let callers decide whether this
        // connection must be ready before they continue.
      };
    });
    eventConnectionAttemptRef.current = { source: es, promise, pending: true, connected: false, cancel };
    return promise;
  }, [closeEvents]);

  const resolveCommandSession = useCallback(async (sid: string) => {
    if (!mountedRef.current) throw new Error("Session is no longer active");
    const requestedRuntimeId = runtimeIdRef.current;
    if (requestedRuntimeId) {
      const stateRes = await fetch(agentStatusUrl(requestedRuntimeId));
      if (stateRes.ok) {
        const state = await stateRes.json() as { running?: boolean; state?: AgentStateResponse };
        if (!mountedRef.current || sessionIdRef.current !== sid) throw new Error("Session is no longer active");
        const stale = followRuntimeState(state.state, sid, requestedRuntimeId);
        if (!stale && state.running === false && !state.state?.sessionId) {
          // A restart also loses the runtime-to-transcript map. Reopen only the
          // saved conversation still selected in this tab, before sending any command.
          const savedRes = await fetch(`/api/sessions/${encodeURIComponent(sid)}/state`);
          const saved = savedRes.ok
            ? await savedRes.json() as { running?: boolean; state?: AgentStateResponse }
            : null;
          if (!mountedRef.current || sessionIdRef.current !== sid) throw new Error("Session is no longer active");
          if (runtimeIdRef.current === requestedRuntimeId) {
            if (saved?.running === false) followSessionIdentity(sid, null);
            else if (saved?.state?.sessionId === sid && saved.state.runtimeId) {
              followSessionIdentity(sid, saved.state.runtimeId);
            } else {
              throw new Error("Runtime identity expired; reopen the intended session");
            }
          }
        }
        sid = sessionIdRef.current ?? sid;
      }
    }
    return sid;
  }, [followRuntimeState, followSessionIdentity]);

  const ensureEventsConnected = useCallback(async (sid: string) => {
    if (!mountedRef.current) throw new Error("Session is no longer active");
    if (runtimeIdRef.current) sid = await resolveCommandSession(sid);
    if (!mountedRef.current) throw new Error("Session is no longer active");
    const current = eventSourceRef.current;
    if (current && eventSourceSessionIdRef.current === sid
      && eventSourceRuntimeIdRef.current === runtimeIdRef.current) {
      const attempt = eventConnectionAttemptRef.current;
      if (attempt?.source === current && attempt.pending) {
        const result = await attempt.promise;
        if (!mountedRef.current) throw new Error("Session is no longer active");
        if (result.status === "connected" && eventSourceRef.current === current
          && eventSourceRuntimeIdRef.current === runtimeIdRef.current
          && current.readyState === EventSource.OPEN) return;
      } else if (attempt?.source === current && attempt.connected && current.readyState === EventSource.OPEN) {
        return;
      }
    }

    const result = await connectEvents(sessionIdRef.current ?? sid);
    if (!mountedRef.current || eventSourceRef.current !== result.source) {
      result.source.close();
      throw new Error("Session is no longer active");
    }
    if (result.status === "connected") return;
    if (eventSourceRef.current === result.source) eventSourceRef.current = null;
    if (eventSourceSessionIdRef.current === sid) eventSourceSessionIdRef.current = null;
    eventSourceRuntimeIdRef.current = null;
    if (eventConnectionAttemptRef.current?.source === result.source) eventConnectionAttemptRef.current = null;
    result.source.close();
    throw new EventStreamConnectionError(result.status);
  }, [connectEvents, resolveCommandSession]);

  // The retry counter re-runs the discovery effect after a failed attempt, so a
  // run still reported as running is followed again.
  const [followRetry, setFollowRetry] = useState(0);
  const runHintRef = useRef<RunHint | null>(null);
  // Opens the stream for a run in progress; ensureEventsConnected dedups concurrent callers.
  const followRun = useCallback((sid: string) => {
    ensureEventsConnected(sid).catch(() => {
      if (!mountedRef.current) return;
      window.setTimeout(() => {
        if (mountedRef.current) setFollowRetry((count) => count + 1);
      }, FOLLOW_RETRY_MS);
    });
  }, [ensureEventsConnected]);

  const respondToExtensionUi = useCallback(async (
    request: ExtensionUiDialogRequest,
    response: { value: string } | { confirmed: boolean } | { cancelled: true },
  ) => {
    const sid = sessionIdRef.current;
    setExtensionDialog((current) => current?.id === request.id ? null : current);
    if (!sid) return;
    try {
      await sendAgentCommand(sid, {
        type: "extension_ui_response",
        id: request.id,
        ...response,
      }, runtimeIdRef);
    } catch (e) {
      console.error("Failed to send extension UI response:", e);
    }
  }, []);

  const sendExtensionCustomInput = useCallback(async (request: ExtensionUiCustomRequest, data: string) => {
    const sid = sessionIdRef.current;
    if (!sid) return;
    try {
      await sendAgentCommand(sid, {
        type: "extension_ui_input",
        id: request.id,
        data,
      }, runtimeIdRef);
    } catch (e) {
      console.error("Failed to send extension custom UI input:", e);
    }
  }, []);

  const addNotice = useCallback((notice: { id?: string; message: string; type?: NoticeType }) => {
    const message = notice.message.trim();
    if (!message) return;
    dispatchNotice({
      type: "add",
      notice: {
        id: notice.id ?? createNoticeId(),
        message,
        type: notice.type ?? "info",
      },
    });
  }, []);
  // A skill toggled after ensureNewSession built the empty runtime reaches it through the same command.
  const nextChatDisabledSkills = useNextChatDisabledSkills();
  useEffect(() => {
    const sid = sessionIdRef.current;
    if (!isNew || !sid) return;
    syncDisabledSkills(sid).catch((error) => addNotice({ type: "error", message: error instanceof Error ? error.message : String(error) }));
  }, [addNotice, isNew, nextChatDisabledSkills, syncDisabledSkills]);
  // A slash command only omp's TUI implements is refused here: omp's text mode skips it,
  // so sending it would put the text in front of the model. Returns the notice shown, or null.
  const refuseNotImplementedSlashCommand = useCallback((text: string): string | null => {
    const refused = findRefusedSlashCommand(text, slashCommandsRef.current);
    if (!refused) return null;
    const message = slashRefusalMessage(refused, translate);
    addNotice({ type: "error", message });
    return message;
  }, [addNotice, translate]);
  const appendCommandOutput = useCallback((text: string) => {
    const content = stripAnsi(text).trim();
    const message: CustomMessage = {
      role: "custom",
      customType: "command",
      content,
      display: true,
      timestamp: Date.now(),
    };
    setMessages((previous) => [...previous, message]);
  }, []);

  const handleExtensionUiRequest = useCallback((request: ExtensionUiRequest) => {
    if (isBlockingExtensionUiRequest(request)) onAttentionNeeded?.(request);

    switch (request.method) {
      case "select":
      case "confirm":
      case "input":
      case "editor":
      case "ask":
      case "form":
      case "plan_review":
        setExtensionDialog(request);
        break;
      case "notify": {
        addNotice({
          id: request.id,
          message: request.message,
          type: request.notifyType ?? "info",
        });
        break;
      }
      case "setStatus":
        setExtensionStatuses((prev) => {
          const rest = prev.filter((item) => item.key !== request.statusKey);
          return request.statusText !== undefined
            ? [...rest, { key: request.statusKey, text: request.statusText }]
            : rest;
        });
        break;
      case "setWidget":
        setExtensionWidgets((prev) => {
          const rest = prev.filter((item) => item.key !== request.widgetKey);
          return request.widgetLines
            ? [...rest, {
                key: request.widgetKey,
                lines: request.widgetLines,
                placement: request.widgetPlacement ?? "aboveEditor",
              }]
            : rest;
        });
        break;
      case "setTitle":
        if (request.title) document.title = request.title;
        break;
      case "set_editor_text":
        opts.chatInputRef?.current?.insertText(request.text);
        break;
      case "custom":
        setExtensionCustomUis((stack) => (
          request.closed ? closeCustomView(stack, request.id) : pushCustomView(stack, request)
        ));
        break;
    }
  }, [addNotice, onAttentionNeeded, opts.chatInputRef]);

  const settleUiStage = useCallback(() => {
    const wasRunning = agentRunningRef.current;
    agentRunningRef.current = false;
    setAgentRunning(false);
    setAgentPhase(null);
    setActiveToolResults((prev) => prev.size ? new Map() : prev);
    setRetryInfo(null);
    dispatch({ type: "end" });
    return wasRunning;
  }, [dispatch]);

  const notifyPromptStage = useCallback((runId: number, aborted = false) => {
    if (!mountedRef.current || notifiedPromptRunIdRef.current === runId) return false;
    notifiedPromptRunIdRef.current = runId;
    onAgentEnd?.({ aborted, sessionId: sessionIdRef.current ?? undefined });
    return true;
  }, [onAgentEnd]);

  const scheduleEventStreamClose = useCallback((sid: string) => {
    cancelEventStreamGrace();
    eventStreamGraceActiveRef.current = true;
    const generation = eventStreamGraceGenerationRef.current;

    const checkServerIdle = async () => {
      if (
        generation !== eventStreamGraceGenerationRef.current
        || sessionIdRef.current !== sid
        || !eventStreamGraceActiveRef.current
      ) return;

      try {
        const requestedRuntimeId = runtimeIdRef.current;
        const res = await fetch(agentStatusUrl(requestedRuntimeId ?? sid));
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = await res.json() as { running?: boolean; state?: AgentStateResponse };
        if (
          generation !== eventStreamGraceGenerationRef.current
          || sessionIdRef.current !== sid
          || !eventStreamGraceActiveRef.current
        ) return;

        const state = data.state;
        if (followRuntimeState(state, sid, requestedRuntimeId)) {
          if (mountedRef.current) {
            eventStreamGraceTimerRef.current = setTimeout(() => void checkServerIdle(), PROMPT_SETTLE_POLL_MS);
          }
          return;
        }
        sid = sessionIdRef.current ?? sid;
        setSubagents((current) => mergeSubagentSnapshots(current, state?.subagents ?? []));
        setBackgroundJobs(state?.backgroundJobs ?? []);
        setTodoPhases(state?.todoPhases ?? []);
        const promptActive = Boolean(
          data.running
          && state
          && (state.isStreaming || state.isPromptRunning || state.isHandoffRunning)
        );
        if (promptActive) {
          eventStreamGraceActiveRef.current = false;
          eventStreamGraceTimerRef.current = null;
          sdkAgentActiveRef.current = Boolean(state?.isStreaming);
          rpcPromptPendingRef.current = Boolean(state?.isPromptRunning);
          agentRunningRef.current = true;
          setAgentRunning(true);
          setAgentPhase(state?.isStreaming ? { kind: "waiting_model" } : { kind: "running_command" });
          return;
        }

        if (data.running && state?.isCompacting) {
          setIsCompacting(true);
          eventStreamGraceTimerRef.current = setTimeout(() => void checkServerIdle(), PROMPT_SETTLE_POLL_MS);
          return;
        }
        if (data.running && ((state?.subagents?.length ?? 0) > 0 || state?.backgroundJobs?.some((job) => job.status === "running"))) {
          eventStreamGraceTimerRef.current = setTimeout(
            () => void checkServerIdle(),
            CONTEXT_USAGE_REFRESH_MS,
          );
          return;
        }


        eventStreamGraceActiveRef.current = false;
        eventStreamGraceTimerRef.current = null;
        closeEvents();
      } catch {
        // Keep the stream alive while state cannot be verified.
        if (
          generation !== eventStreamGraceGenerationRef.current
          || sessionIdRef.current !== sid
          || !eventStreamGraceActiveRef.current
        ) return;
        eventStreamGraceTimerRef.current = setTimeout(() => void checkServerIdle(), PROMPT_SETTLE_POLL_MS);
      }
    };

    eventStreamGraceTimerRef.current = setTimeout(() => void checkServerIdle(), EVENT_STREAM_IDLE_GRACE_MS);
  }, [cancelEventStreamGrace, closeEvents, followRuntimeState]);

  const loadSettledPrompt = useCallback(async (sid: string, runId: number) => {
    // Bail out before loadSession too: a stale finish for a previous run
    // must not overwrite the messages of the run currently streaming.
    if (!mountedRef.current || promptRunIdRef.current !== runId) return;
    const readBefore = historyRequestRef.current;
    try {
      await loadSession(sid);
    } finally {
      if (!mountedRef.current || promptRunIdRef.current !== runId) return;
      const pending = pendingRecoveryRef.current;
      if (pending?.runId === runId) {
        pendingRecoveryRef.current = null;
        const read = recoveryReadRef.current;
        const context = read && read.requestId > readBefore ? read.data.context : null;
        const ids = context?.entryIds ?? [];
        const start = pending.lastEntryId === null ? 0 : ids.indexOf(pending.lastEntryId) + 1;
        const found = context && (pending.lastEntryId === null || start > 0)
          && context.messages.slice(start).filter((item) => item.role === "user" && userMessageKey(item) === userMessageKey(pending.bubble)).length > pending.previousCount;
        if (!found) {
          restoreSubmission(pending.text, pending.images, pending.draftKey);
          setMessages((prev) => prev.filter((item) => item !== pending.bubble));
          addNotice({ type: "warning", message: "Delivery could not be confirmed. The message was returned to your draft; check the conversation before sending again." });
        }
      }
    }
  }, [addNotice, loadSession, restoreSubmission]);

  const finishPromptWithoutStream = useCallback(async (sid: string | null = sessionIdRef.current, runId = promptRunIdRef.current) => {
    if (!mountedRef.current || promptRunIdRef.current !== runId) return;
    sid = sessionIdRef.current ?? sid;
    try {
      if (sid) await loadSettledPrompt(sid, runId);
    } finally {
      if (!mountedRef.current || promptRunIdRef.current !== runId) return;
      const promptWasPending = rpcPromptPendingRef.current;
      const agentWasActive = sdkAgentActiveRef.current;
      rpcPromptPendingRef.current = false;
      sdkAgentActiveRef.current = false;
      optimisticUserMessageRef.current = null;
      stopFirstPromptRef.current = null;
      const wasRunning = settleUiStage();
      if (promptWasPending) {
        notifyPromptStage(runId);
      } else if (agentWasActive && wasRunning) {
        onAgentEnd?.({ aborted: false, sessionId: sessionIdRef.current ?? undefined });
      }
      if (sid) scheduleEventStreamClose(sid);
    }
  }, [loadSettledPrompt, notifyPromptStage, onAgentEnd, scheduleEventStreamClose, settleUiStage]);

  const waitForPromptSettlement = useCallback(async (sid: string, runId?: number) => {
    await delay(PROMPT_SETTLE_INITIAL_DELAY_MS);
    const startedAt = Date.now();

    while (agentRunningRef.current && Date.now() - startedAt < PROMPT_SETTLE_MAX_MS) {
      if (!mountedRef.current || sessionIdRef.current !== sid) {
        const pending = pendingRecoveryRef.current;
        if (pending && (runId === undefined || pending.runId === runId)) {
          pendingRecoveryRef.current = null;
          restoreSubmission(pending.text, pending.images, pending.draftKey);
        }
        return;
      }
      if (runId !== undefined && promptRunIdRef.current !== runId) return;
      try {
        const requestedRuntimeId = runtimeIdRef.current;
        const res = await fetch(agentStatusUrl(requestedRuntimeId ?? sid));
        if (res.ok) {
          const data = await res.json() as { running?: boolean; state?: AgentStateResponse };
          if (!agentRunningRef.current || (runId !== undefined && promptRunIdRef.current !== runId)) return;
          const state = data.state;
          if (followRuntimeState(state, sid, requestedRuntimeId)) {
            await delay(PROMPT_SETTLE_POLL_MS);
            continue;
          }
          sid = sessionIdRef.current ?? sid;
          if (!data.running || !state || (!state.isStreaming && !state.isPromptRunning)) {
            await finishPromptWithoutStream(sid, runId);
            return;
          }
        }
      } catch {
        // SSE remains the primary completion path.
      }
      await delay(PROMPT_SETTLE_POLL_MS);
    }
    // The deadline ends fast polling, not the run. SSE and the regular
    // reconciliation poll still own completion and transcript recovery.
  }, [finishPromptWithoutStream, followRuntimeState, restoreSubmission]);

  const waitForBashSettlement = useCallback(async (sid: string) => {
    const recoveryId = bashRecoveryIdRef.current + 1;
    bashRecoveryIdRef.current = recoveryId;

    while (
      mountedRef.current
      && bashRunningRef.current
      && bashRecoveryIdRef.current === recoveryId
      && sessionIdRef.current === sid
    ) {
      await delay(BASH_STATE_RECONCILE_MS);
      try {
        const requestedRuntimeId = runtimeIdRef.current;
        const res = await fetch(agentStatusUrl(requestedRuntimeId ?? sid));
        if (!res.ok) continue;
        const data = await res.json() as { state?: AgentStateResponse };
        if (bashRecoveryIdRef.current !== recoveryId) return;
        if (followRuntimeState(data.state, sid, requestedRuntimeId)) continue;
        sid = sessionIdRef.current ?? sid;
        if (data.state?.isBashRunning) continue;

        await loadSession(sid);
        if (bashRecoveryIdRef.current !== recoveryId || sessionIdRef.current !== sid) return;
        bashRunningRef.current = false;
        setBashRunning(false);
        setPendingBash(null);
        return;
      } catch {
        // Keep polling while the page is mounted; network recovery is transparent.
      }
    }
  }, [loadSession, followRuntimeState]);

  // Reconcile client streaming state with the server. When SSE events are
  // missed (network drop, mobile tab backgrounded, half-open connection),
  // agent_end never arrives and the UI stays in streaming state forever.
  // If the server reports idle while we still think it's running, finish
  // through the same settlement path used by non-streaming prompts.
  const applyContextUsage = useCallback((state: AgentStateResponse | undefined, sid: string, runId: number, requestId: number) => {
    if (!sessionHookMountedRef.current || sessionIdRef.current !== sid
      || promptRunIdRef.current !== runId || requestId <= contextUsageAppliedIdRef.current) return;
    contextUsageAppliedIdRef.current = requestId;
    if (state?.contextUsage !== undefined) setContextUsage(state.contextUsage ?? null);
    if (state?.promptCache !== undefined) setPromptCache(state.promptCache ?? null);
  }, []);

  const reconcileAgentState = useCallback(async (sid: string) => {
    if (!agentRunningRef.current) return;
    const runId = promptRunIdRef.current;
    const usageRequestId = ++contextUsageRequestIdRef.current;
    try {
      const requestedRuntimeId = runtimeIdRef.current;
      const res = await fetch(agentStatusUrl(requestedRuntimeId ?? sid));
      if (!res.ok) {
        if (res.status === 503) {
          const failure = await res.json().catch(() => null);
          if (failure?.code === WORKER_UNAVAILABLE_CODE && promptRunIdRef.current === runId
            && !followRuntimeState(undefined, sid, requestedRuntimeId)) {
            setError(WORKER_UNAVAILABLE_MESSAGE);
          }
        }
        return;
      }
      const data = await res.json() as { running?: boolean; state?: AgentStateResponse };
      // A slow response can straddle a run boundary (previous run finished
      // and the user already started the next one while this request was in
      // flight) — everything in it is stale, drop it.
      if (promptRunIdRef.current !== runId) return;
      const state = data.state;
      if (followRuntimeState(state, sid, requestedRuntimeId)) return;
      setError((current) => current === WORKER_UNAVAILABLE_MESSAGE ? null : current);
      sid = sessionIdRef.current ?? sid;
      // Mirror compaction state unconditionally: a missed compaction_end
      // would otherwise leave the "Stop compaction" UI stuck. No state
      // (wrapper destroyed) means nothing is compacting.
      setIsCompacting(state?.isCompacting ?? false);
      setQueuedMessages(normalizeQueuedMessages(state?.queuedMessages));
      applyContextUsage(state, sid, runId, usageRequestId);
      setSubagents((current) => mergeSubagentSnapshots(current, state?.subagents ?? []));
      const busy = data.running && state
        && (state.isStreaming || state.isPromptRunning || state.isCompacting || state.isHandoffRunning);
      if (busy || !agentRunningRef.current) return;
      if (state) {
        if (state.systemPrompt !== undefined) setSystemPrompt(state.systemPrompt ?? null);
        if (state.extensionStatuses !== undefined) setExtensionStatuses(state.extensionStatuses ?? []);
        if (state.extensionWidgets !== undefined) setExtensionWidgets(state.extensionWidgets ?? []);
      }
      await finishPromptWithoutStream(sid, runId);
    } catch {
      // Network still down — the next poll / visibility / online tick retries.
    }
  }, [applyContextUsage, finishPromptWithoutStream, followRuntimeState]);
  const refreshContextUsage = useCallback(async (sid: string, runId = promptRunIdRef.current) => {
    const requestId = ++contextUsageRequestIdRef.current;
    try {
      const requestedRuntimeId = runtimeIdRef.current;
      const res = await fetch(agentStatusUrl(requestedRuntimeId ?? sid));
      if (!res.ok) return;
      const data = await res.json() as { state?: AgentStateResponse };
      if (followRuntimeState(data.state, sid, requestedRuntimeId)) return;
      applyContextUsage(data.state, sid, runId, requestId);
      // The model may have changed server-side (a /model run elsewhere); keep
      // the override in step unless a local switch is still in flight.
      if (sessionIdRef.current === sid && promptRunIdRef.current === runId
        && data.state?.model && !modelSwitchPendingRef.current) {
        setCurrentModelOverride({ provider: data.state.model.provider, modelId: data.state.model.id });
      }
    } catch {
      // The next refresh retries; state reconciliation owns error recovery.
    }
  }, [applyContextUsage, followRuntimeState]);

  // Context usage changes after each model/tool turn, not only when the prompt
  // settles. Poll the lightweight state endpoint while the session is active
  // so the meter follows those changes even if an SSE event is missed.
  useEffect(() => {
    if (!agentRunning && !isCompacting) return;
    const refresh = () => {
      const sid = sessionIdRef.current;
      if (sid) void refreshContextUsage(sid);
    };
    refresh();
    const interval = setInterval(refresh, CONTEXT_USAGE_REFRESH_MS);
    return () => clearInterval(interval);
  }, [agentRunning, isCompacting, refreshContextUsage]);

  // An idle live session's warmer refreshes its cache entry with no stream open
  // to say so: ask again once the scheduled refresh has had time to land, and at
  // expiry, so the marker never shows a lapse the warmer prevented.
  useEffect(() => {
    if (!promptCache?.live || agentRunning) return;
    const { info } = promptCache;
    const checks = [
      info.warming?.state === "refreshing" ? Date.now() + PROMPT_CACHE_RECHECK_MS : undefined,
      info.warming?.nextWarmAt === undefined ? undefined : info.warming.nextWarmAt + PROMPT_CACHE_RECHECK_MS,
      info.ttlMs === undefined ? undefined : info.touchedAt + info.ttlMs,
    ].filter((at): at is number => at !== undefined && at > Date.now());
    if (checks.length === 0) return;
    const timer = setTimeout(() => {
      const sid = sessionIdRef.current;
      if (sid) void refreshContextUsage(sid);
    }, Math.min(...checks) - Date.now());
    return () => clearTimeout(timer);
  }, [agentRunning, promptCache, refreshContextUsage]);

  // Recovery net for missed SSE events: while the agent is running, verify
  // against the server periodically and whenever the tab returns to the
  // foreground or the network comes back.
  useEffect(() => {
    if (!agentRunning) return;
    const reconcile = () => {
      // Read the ref on every tick: for brand-new sessions the id is
      // assigned only after ensure_session returns.
      const sid = sessionIdRef.current;
      if (sid) void reconcileAgentState(sid);
    };
    const onVisible = () => {
      if (document.visibilityState === "visible") reconcile();
    };
    const interval = setInterval(reconcile, AGENT_STATE_RECONCILE_MS);
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("online", reconcile);
    return () => {
      clearInterval(interval);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("online", reconcile);
    };
  }, [agentRunning, reconcileAgentState]);

  useEffect(() => {
    agentRunningRef.current = agentRunning;
  }, [agentRunning]);

  // Strict Mode runs effects, cleans them up, then runs them again. The flag
  // must be restored on that second run, or every gated path (the prompt's
  // stream attach, tool and context loads, usage updates) drops its result.
  useEffect(() => {
    sessionHookMountedRef.current = true;
    return () => {
      sessionHookMountedRef.current = false;
      if (newSessionPromotedRef.current && mountedRef.current) return;
      const pending = pendingRecoveryRef.current;
      pendingRecoveryRef.current = null;
      if (pending?.draftKey) {
        const key = isNew && newSessionCwd && !newSessionPromotedRef.current
          ? `parked-new:${newSessionCwd}` : pending.draftKey;
        restoreDraftSubmission(key, pending.text, pending.images?.map(({ data, mimeType }) => ({ data, mimeType })));
      }
    };
  }, [isNew, newSessionCwd]);

  const handleAgentEvent = useCallback((event: AgentEvent) => {
    switch (event.type) {
      case "session_changed":
      case "connected": {
        if (typeof event.sessionId === "string") {
          followSessionIdentity(event.sessionId, typeof event.runtimeId === "string" ? event.runtimeId : undefined);
        }
        if (event.composer && !isNew) {
          composerEventRevisionRef.current++;
          applyComposer(event.composer as SessionComposerSnapshot, true);
        }
        dispatch({ type: "end" });
        if (Array.isArray(event.pendingExtensionUiIds)) {
          // The server replays the requests it still holds right after this
          // event; anything it no longer owns must leave the screen.
          const pending = new Set<string>(event.pendingExtensionUiIds as string[]);
          setExtensionDialog((current) => current && !pending.has(current.id) ? null : current);
          setExtensionCustomUis((stack) => retainCustomViews(stack, pending));
        }
        // The count the server held at this moment replaces whatever the last stream said.
        if (typeof event.queuedExtensionUiCount === "number") {
          setQueuedExtensionDialogs(Math.max(0, event.queuedExtensionUiCount));
        }
        if (event.isStreaming === true) {
          // Connecting the stream is what resumes an idle-reaped session; a run
          // that survived the reap must look running again at once.
          cancelEventStreamGrace();
          sdkAgentActiveRef.current = true;
          agentRunningRef.current = true;
          setAgentRunning(true);
          setAgentPhase({ kind: "waiting_model" });
        }
        // The mount's state read may have found no runtime and no usage to show.
        if (sessionIdRef.current) void refreshContextUsage(sessionIdRef.current);
        if (typeof event.messageEndSeq === "number" && typeof event.runtimeId === "string") {
          const seen = messageEndSeqRef.current;
          messageEndSeqRef.current = { runtimeId: event.runtimeId, seq: event.messageEndSeq };
          // A message that ended while no stream reached this tab exists only in the saved history.
          if (seen?.runtimeId === event.runtimeId && seen.seq < event.messageEndSeq && sessionIdRef.current) {
            void loadSession(sessionIdRef.current);
          }
        }
        break;
      }
      case "agent_start":
        cancelEventStreamGrace();
        sdkAgentActiveRef.current = true;
        agentRunningRef.current = true;
        setAgentRunning(true);
        setAgentPhase({ kind: "waiting_model" });
        // A retry's wait is over once its run starts, as pi's TUI shows it: the
        // successful auto_retry_end comes only with the retry's first complete
        // reply, which can stream for minutes.
        setRetryInfo(null);
        dispatch({ type: "start" });
        break;
      case "agent_end": {
        // Non-terminal ends precede retries, compaction, or queued continuations.
        if (!agentRunningRef.current) break;
        setAgentPhase(null);
        setActiveToolResults((prev) => prev.size ? new Map() : prev);
        setRetryInfo(null);
        dispatch({ type: "end" });
        if (sessionIdRef.current) {
          const sid = sessionIdRef.current;
          loadSession(sid);
          const requestedRuntimeId = runtimeIdRef.current;
          fetch(agentStatusUrl(requestedRuntimeId ?? sid))
            .then((r) => r.json())
            .then((d: { state?: AgentStateResponse }) => {
              if (followRuntimeState(d.state, sid, requestedRuntimeId)) return;
              if (d.state?.contextUsage !== undefined) setContextUsage(d.state.contextUsage ?? null);
              if (d.state?.promptCache !== undefined) setPromptCache(d.state.promptCache ?? null);
              if (d.state?.systemPrompt !== undefined) setSystemPrompt(d.state.systemPrompt ?? null);
              if (d.state?.extensionStatuses !== undefined) setExtensionStatuses(d.state.extensionStatuses ?? []);
              if (d.state?.extensionWidgets !== undefined) setExtensionWidgets(d.state.extensionWidgets ?? []);
              if (d.state?.subagents !== undefined) setSubagents((current) => mergeSubagentSnapshots(current, d.state?.subagents ?? []));
              if (d.state?.goal !== undefined) setGoalStatus(d.state.goal ?? null);
              // Aborted turns can leave messages queued in pi (delivered with the
              // next turn); dead wrapper (no state) means the queue is gone.
              setQueuedMessages(normalizeQueuedMessages(d.state?.queuedMessages));
            })
            .catch(() => {});
        }
        if (event.isTerminal !== false) {
          const agentWasActive = sdkAgentActiveRef.current;
          sdkAgentActiveRef.current = false;
          if (agentWasActive && !rpcPromptPendingRef.current) {
            const sid = sessionIdRef.current;
            const wasRunning = settleUiStage();
            setIsCompacting(false);
            if (sid) scheduleEventStreamClose(sid);
            if (wasRunning) onAgentEnd?.({ aborted: event.aborted === true, sessionId: sid ?? undefined });
          }
        }
        break;
      }
      case "goal_status":
        setGoalStatus((event.status as GoalStatusInfo | null | undefined) ?? null);
        break;
      case "prompt_done":
        {
          const runId = promptRunIdRef.current;
          const promptWasPending = rpcPromptPendingRef.current;
          rpcPromptPendingRef.current = false;
          optimisticUserMessageRef.current = null;
          stopFirstPromptRef.current = null;
          const firstNotification = notifyPromptStage(runId, event.aborted === true);
          if (!promptWasPending && !firstNotification) break;

          const sid = sessionIdRef.current;
          if (sid && pendingRecoveryRef.current?.runId === runId) void loadSettledPrompt(sid, runId);
          else if (sid) void loadSession(sid);
          // A newer continuation may have started before this prompt_done.
          // Its terminal agent_end owns the next completion transition.
          if (!sdkAgentActiveRef.current) {
            settleUiStage();
            if (sid) scheduleEventStreamClose(sid);
          }
        }
        break;
      case "prompt_error":
        addNotice({ type: "error", message: (event.errorMessage as string | undefined) ?? "Command failed" });
        break;
      case "extension_error":
        addNotice({
          type: "error",
          message: (event.error as string | undefined) ?? "Extension command failed",
        });
        break;
      case "turn_start":
        if (agentRunningRef.current) setAgentPhase({ kind: "waiting_model" });
        break;
      case "message_start":
      case "message_update": {
        // Ignore streaming events arriving after this run already finished
        // (e.g. SSE data buffered while the tab was frozen, flushed after
        // reconcile) — they would resurrect a ghost streaming bubble.
        if (!agentRunningRef.current) break;
        // A live update is one block event to apply to the reply so far; a
        // start, or the replay for a client that joins mid-reply, is the
        // reply itself.
        const blockEvent = event.assistantMessageEvent as ClientAssistantMessageEvent | undefined;
        if (blockEvent) {
          dispatch({ type: "delta", event: blockEvent });
          setAgentPhase(null);
          break;
        }
        const msg = event.message as AgentMessage | undefined;
        if (msg?.role !== "assistant") break;
        dispatch({ type: "snapshot", message: msg });
        setAgentPhase(null);
        break;
      }
      case "message_end": {
        // The count moves with every announced message, whether or not this run still shows it.
        if (typeof event.messageEndSeq === "number" && messageEndSeqRef.current) {
          messageEndSeqRef.current = { ...messageEndSeqRef.current, seq: event.messageEndSeq };
        }
        // Same late-event guard: after reconcile finished this run,
        // loadSession already loaded this message from the session file —
        // appending it again would duplicate it.
        if (!agentRunningRef.current) break;
        const completed = event.message as AgentMessage | undefined;
        if (completed && completed.role === "user") {
          const optimistic = optimisticUserMessageRef.current;
          if (optimistic && userMessageKey(optimistic) === userMessageKey(completed)) {
            landedPromptRunIdRef.current = promptRunIdRef.current;
            pendingRecoveryRef.current = null;
          }
          setMessages((prev) => {
            // A history read can install the saved user message before its SSE
            // event arrives. Match the SDK's timestamp and attribution as well
            // as content; the browser-created placeholder has its own identity.
            const alreadyLoaded = completed.timestamp !== undefined && prev.some((message) =>
              message !== optimistic
              && message.role === "user"
              && message.timestamp === completed.timestamp
              && ("attribution" in message ? message.attribution : undefined)
                === ("attribution" in completed ? completed.attribution : undefined)
              && userMessageKey(message) === userMessageKey(completed)
            );
            if (alreadyLoaded) return prev;
            return optimistic && prev.includes(optimistic)
              ? prev.map((message) => message === optimistic ? completed : message)
              : [...prev, completed];
          });
        } else if (completed) {
          // An assistant reply's cache-miss marker comes beside it (lib/cache-miss-markers.ts).
          const appended = withTranscriptNotices(normalizeToolCalls(completed), event[TRANSCRIPT_NOTICES_KEY] as TranscriptNotice[] | undefined);
          setMessages((prev) => [...prev, appended]);
          if (completed.role === "toolResult") {
            setActiveToolResults((prev) => {
              if (!prev.has(completed.toolCallId)) return prev;
              const next = new Map(prev);
              next.delete(completed.toolCallId);
              return next;
            });
          }
        }
        if (completed?.role === "assistant") {
          dispatch({ type: "end" });
          setAgentPhase(null);
          const sid = sessionIdRef.current;
          if (sid) void refreshContextUsage(sid);
        }
        break;
      }
      case "tool_execution_start": {
        // A call a tool made itself (a codemode script's) belongs to its
        // parent's card; listed here it would show as a top-level running tool,
        // and a call cut off by its script can end after the parent did.
        if (isNestedToolExecutionEvent(event)) break;
        const id = event.toolCallId as string;
        const name = event.toolName as string;
        const startedAt = typeof event.executionStartedAt === "number" ? event.executionStartedAt : Date.now();
        const pendingShellToolName = typeof event.pendingShellToolName === "string" ? event.pendingShellToolName : undefined;
        setActiveToolResults((prev) => {
          if (prev.has(id)) return prev;
          return new Map(prev).set(id, { role: "toolResult", toolCallId: id, toolName: name, content: [], liveTiming: { startedAt }, pendingShellToolName });
        });
        setAgentPhase((prev) => {
          const tools = prev?.kind === "running_tools" ? [...prev.tools] : [];
          if (!tools.some((t) => t.id === id)) tools.push({ id, name: pendingShellToolName ?? name });
          return { kind: "running_tools", tools };
        });
        break;
      }
      case "tool_execution_update": {
        if (isNestedToolExecutionEvent(event)) break;
        const id = event.toolCallId as string;
        const name = event.toolName as string;
        const pendingShellToolName = typeof event.pendingShellToolName === "string" ? event.pendingShellToolName : undefined;
        const partialResult = event.partialResult as Partial<ToolResultMessage> | undefined;
        const content = name === "bash" || name === CODEMODE_TOOL_NAME ? partialResult?.content : undefined;
        // Live output for shells; for codemode, the calls its script has made so far.
        const startedAt = event.executionStartedAt;
        if (Array.isArray(content) || typeof startedAt === "number") {
          setActiveToolResults((prev) => {
            const existing = prev.get(id);
            const liveTiming = existing?.liveTiming ?? (typeof startedAt === "number" ? { startedAt } : undefined);
            if (liveTiming?.endedAt !== undefined || (!Array.isArray(content) && existing)) return prev;
            const next = new Map(prev);
            next.set(id, {
              role: "toolResult",
              toolCallId: id,
              toolName: name,
              content: Array.isArray(content) ? content : [],
              isError: Array.isArray(content) ? partialResult?.isError : undefined,
              details: Array.isArray(content) ? partialResult?.details : undefined,
              liveTiming,
              pendingShellToolName: pendingShellToolName ?? existing?.pendingShellToolName,
            });
            return next;
          });
        }
        const progress = name === CODEMODE_TOOL_NAME
          ? getCodemodeProgress(event.partialResult)
          : getToolExecutionProgress(event.partialResult);
        setAgentPhase((prev) => {
          const tools = prev?.kind === "running_tools" ? [...prev.tools] : [];
          const existing = tools.find((tool) => tool.id === id);
          const updated = {
            id,
            name: pendingShellToolName ?? (name || existing?.name || "tool"),
            progress: progress ?? existing?.progress,
          };
          return {
            kind: "running_tools",
            tools: [...tools.filter((tool) => tool.id !== id), updated],
          };
        });
        break;
      }
      case "tool_execution_end": {
        if (isNestedToolExecutionEvent(event)) break;
        if (typeof event.toolName === "string") onToolEnd?.(event.toolName);
        const id = event.toolCallId as string;
        const endedAt = Date.now();
        const result = event.result as Partial<ToolResultMessage> | undefined;
        setActiveToolResults((prev) => {
          const existing = prev.get(id);
          if (!existing) return prev;
          const next = new Map(prev);
          next.set(id, {
            ...existing,
            content: result?.content ?? existing.content,
            details: result?.details ?? existing.details,
            isError: event.isError === true,
            durationMs: result?.durationMs,
            liveTiming: existing.liveTiming && { ...existing.liveTiming, endedAt },
          });
          return next;
        });
        setAgentPhase((prev) => {
          if (prev?.kind !== "running_tools") return prev;
          const tools = prev.tools.filter((t) => t.id !== id);
          if (tools.length === 0) return { kind: "waiting_model" };
          return { kind: "running_tools", tools };
        });
        break;
      }
      case "background_jobs":
        setBackgroundJobs(event.jobs as BackgroundJob[]);
        break;
      case "todo_phases":
        setTodoPhases(event.phases as TodoPhase[]);
        break;
      case "subagent_lifecycle": {
        const payload = event.payload as {
          id?: string;
          index?: number;
          agent?: string;
          agentSource?: SubagentSnapshot["agentSource"];
          description?: string;
          status?: "started" | "completed" | "failed" | "aborted";
          sessionFile?: string;
          parentToolCallId?: string;
        } | undefined;
        if (!payload?.id) break;
        if (payload.status !== "started") {
          const terminalStatus: SubagentSnapshot["status"] = payload.status === "failed"
            ? "failed"
            : payload.status === "aborted"
              ? "aborted"
              : "completed";
          setSubagents((current) => {
            const previous = current.find((subagent) => subagent.id === payload.id);
            const finished: SubagentSnapshot = {
              id: payload.id!,
              index: payload.index ?? previous?.index ?? 0,
              agent: payload.agent ?? previous?.agent ?? payload.id!,
              agentSource: payload.agentSource ?? previous?.agentSource ?? "bundled",
              description: payload.description ?? previous?.description,
              status: terminalStatus,
              task: previous?.task,
              assignment: previous?.assignment,
              sessionFile: payload.sessionFile ?? previous?.sessionFile,
              parentToolCallId: payload.parentToolCallId ?? previous?.parentToolCallId,
              lastUpdate: Date.now(),
              progress: previous?.progress ? { ...previous.progress, status: terminalStatus } : undefined,
            };
            return mergeSubagentSnapshots(current, [finished]);
          });
          break;
        }
        const started: SubagentSnapshot = {
          id: payload.id,
          index: payload.index ?? 0,
          agent: payload.agent ?? payload.id,
          agentSource: payload.agentSource ?? "bundled",
          description: payload.description,
          status: "running",
          sessionFile: payload.sessionFile,
          parentToolCallId: payload.parentToolCallId,
          lastUpdate: Date.now(),
        };
        setSubagents((previous) => mergeSubagentSnapshots(previous, [started]));
        break;
      }
      case "subagent_progress": {
        const payload = event.payload as {
          index?: number;
          agent?: string;
          agentSource?: SubagentSnapshot["agentSource"];
          task?: string;
          assignment?: string;
          sessionFile?: string;
          parentToolCallId?: string;
          progress?: SubagentSnapshot["progress"];
        } | undefined;
        if (!payload?.progress) break;
        const progress = payload.progress;
        const snapshot: SubagentSnapshot = {
          id: progress.id,
          index: payload.index ?? progress.index,
          agent: payload.agent ?? progress.agent,
          agentSource: payload.agentSource ?? "bundled",
          description: progress.description,
          status: progress.status,
          task: payload.task ?? progress.task,
          assignment: payload.assignment ?? progress.assignment,
          sessionFile: payload.sessionFile,
          parentToolCallId: payload.parentToolCallId,
          lastUpdate: Date.now(),
          progress,
        };
        setSubagents((previous) => mergeSubagentSnapshots(previous, [snapshot]));
        break;
      }
      case "queue_update":
        setQueuedMessages({
          steering: [...((event.steering as string[] | undefined) ?? [])],
          followUp: [...((event.followUp as string[] | undefined) ?? [])],
        });
        break;
      case "auto_retry_start":
        setRetryInfo({ attempt: event.attempt as number, maxAttempts: event.maxAttempts as number, errorMessage: event.errorMessage as string | undefined });
        break;
      case "auto_retry_end":
        setRetryInfo(null);
        break;
      case "auto_compaction_start":
      case "compaction_start":
        setIsCompacting(true);
        setCompactError(null);
        setCompactResult(null);
        break;
      case "auto_compaction_end":
      case "compaction_end":
        setIsCompacting(false);
        if (event.errorMessage) {
          setCompactError(event.errorMessage as string);
          setCompactResult(null);
        } else if (!event.aborted) {
          setCompactResult(readCompactResult(event.result, (event.reason as string | undefined) ?? "auto"));
          const sid = sessionIdRef.current;
          if (sid) {
            void loadSession(sid);
            void refreshContextUsage(sid);
          }
        }
        break;
      case "cache_warming_end": {
        // A refresh moved (or lost) the cache entry the composer's marker shows.
        const sid = sessionIdRef.current;
        if (sid) void refreshContextUsage(sid);
        break;
      }
      case "extension_ui_request":
        handleExtensionUiRequest(event as ExtensionUiRequest);
        break;
      case "extension_ui_closed":
        setExtensionDialog((current) => current?.id === event.id ? null : current);
        break;
      case "extension_ui_queue":
        setQueuedExtensionDialogs(typeof event.queued === "number" ? Math.max(0, event.queued) : 0);
        break;
    }
  }, [addNotice, applyComposer, cancelEventStreamGrace, dispatch, handleExtensionUiRequest, isNew, loadSession, loadSettledPrompt, notifyPromptStage, onAgentEnd, onToolEnd, followSessionIdentity, followRuntimeState, refreshContextUsage, scheduleEventStreamClose, settleUiStage]);
  handleAgentEventRef.current = handleAgentEvent;

  const handleSend = useCallback(async (message: string, images?: AttachedImage[]) => {
    const trimmedMessage = message.trim();
    if (!trimmedMessage && !images?.length) return;
    if (refuseNotImplementedSlashCommand(trimmedMessage)) {
      restoreSubmission(message, images, composerDraftKey);
      return;
    }
    if (agentRunningRef.current || bashRunningRef.current) {
      restoreSubmission(message, images, composerDraftKey);
      return;
    }
    if (editEntryId) {
      // Navigate and prompt are two RPCs: a prompt rejected after navigating
      // keeps the new leaf until the server can apply both atomically.
      const entryId = editEntryId;
      setEdit(null);
      if (!(await handleNavigateRef.current?.(entryId))) {
        setEdit(entryId);
        restoreSubmission(message, images, composerDraftKey);
        return;
      }
    }
    const isSlashCommandPrompt = !images?.length && trimmedMessage.startsWith("/");

    const isBashCommand = !images?.length && trimmedMessage.startsWith("!");
    if (isBashCommand) {
      const isExcluded = trimmedMessage.startsWith("!!");
      const bashCmd = (isExcluded ? trimmedMessage.slice(2) : trimmedMessage.slice(1)).trim();
      if (!bashCmd) {
        restoreSubmission(message, images, composerDraftKey);
        return;
      }
      await executeBashRef.current?.(bashCmd, isExcluded);
      return;
    }

    const promptRunId = promptRunIdRef.current + 1;
    cancelEventStreamGrace();
    rpcPromptPendingRef.current = true;

    const imageBlocks = images?.map((img) => ({ type: "image" as const, source: { type: "base64" as const, media_type: img.mimeType, data: img.data } }));
    const userMsg: UserMessage = {
      role: "user",
      content: imageBlocks?.length
        ? [...(message.trim() ? [{ type: "text" as const, text: message }] : []), ...imageBlocks]
        : message,
      timestamp: Date.now(),
    };
    const lastEntryId = entryIdsRef.current.at(-1) ?? null;
    const previousCount = lastEntryId === null
      ? messagesRef.current.filter((item) => item.role === "user" && userMessageKey(item) === userMessageKey(userMsg)).length
      : 0;
    setMessages((prev) => [...prev, userMsg]);
    optimisticUserMessageRef.current = userMsg;
    promptRunIdRef.current = promptRunId;
    agentRunningRef.current = true;
    setAgentRunning(true);
    setAgentPhase(isSlashCommandPrompt ? { kind: "running_command" } : { kind: "waiting_model" });
    dispatch({ type: "start" });
    setAutoFollowRef.current(true);
    pendingScrollToUserRef.current = chatScrollMode === "anchor";
    setPromptAnchorActive(chatScrollMode === "anchor");

    const piImages = images?.map((img) => ({ type: "image" as const, data: img.data, mimeType: img.mimeType }));
    let sentSessionId: string | null = null;
    let promptRequestStarted = false;
    let cancelled = false;
    if (isNew) {
      stopFirstPromptRef.current = () => {
        if (promptRunIdRef.current !== promptRunId || !agentRunningRef.current) return false;
        if (promptRequestStarted) {
          if (sentSessionId && !isSlashCommandPrompt && landedPromptRunIdRef.current !== promptRunId) {
            pendingRecoveryRef.current = {
              runId: promptRunId, sid: sentSessionId, text: message, images, bubble: userMsg,
              draftKey: newSessionPromotedRef.current ? sentSessionId : composerDraftKey, lastEntryId, previousCount,
            };
          }
          return false;
        }
        cancelled = true;
        stopFirstPromptRef.current = null;
        rpcPromptPendingRef.current = false;
        optimisticUserMessageRef.current = null;
        setMessages((prev) => prev.filter((item) => item !== userMsg));
        restoreSubmission(message, images, composerDraftKey);
        closeEvents();
        settleUiStage();
        return true;
      };
    }

    try {
      if (isNew && newSessionCwd) {
        const selectedModel = newSessionModel;
        const existingSid = sessionIdRef.current ?? await ensuringNewSessionRef.current;
        const sid = existingSid ?? await ensureNewSession();
        if (cancelled) return;

        if (!sid) throw new Error("Unable to create a session for the prompt");
        sentSessionId = sid;
        if (selectedModel) {
          setPendingModel(selectedModel);
          if (existingSid) {
            await sendAgentCommand(sid, { type: "set_model", provider: selectedModel.provider, modelId: selectedModel.modelId }, runtimeIdRef);
          }
        }
        // Switching sessions unmounts this composer and closes its stream. The
        // prompt still goes out, so the new session runs and gets its sidebar
        // row instead of losing the submitted text.
        if (cancelled) return;
        if (sessionHookMountedRef.current) {
          await ensureEventsConnected(sid).catch((error) => {
            if (sessionHookMountedRef.current) throw error;
          });
        }
        if (cancelled) return;
        promptRequestStarted = true;
        await sendAgentCommand(sid, {
          type: "prompt",
          message,
          ...(piImages?.length ? { images: piImages } : {}),
        }, runtimeIdRef);
        if (pendingRecoveryRef.current?.runId === promptRunId) pendingRecoveryRef.current.draftKey = sid;
        promoteNewSession(1, message);
      } else if (session) {
        sentSessionId = session.id;
        await ensureEventsConnected(sessionIdRef.current ?? session.id);
        promptRequestStarted = true;
        await sendAgentCommand(sentSessionId, {
          type: "prompt",
          message,
          ...(piImages?.length ? { images: piImages } : {}),
        }, runtimeIdRef);
      } else {
        throw new Error("No active session for the prompt");
      }
      if (isSlashCommandPrompt && sentSessionId) {
        void waitForPromptSettlement(sentSessionId, promptRunId);
      }
    } catch (e) {
      if (cancelled) return;
      console.error("Failed to send message:", e);
      const definitivelyRejected = !promptRequestStarted || isPromptRejectedError(e);
      // A transport/proxy failure after dispatch is ambiguous: the server may
      // have accepted the prompt before the response was lost. Keep SSE alive
      // until server state confirms the run is idle.
      if (!definitivelyRejected && sentSessionId) {
        if (landedPromptRunIdRef.current !== promptRunId && !isSlashCommandPrompt) {
          const draftKey = isNew && newSessionCwd && !newSessionPromotedRef.current
            ? (sessionHookMountedRef.current ? composerDraftKey : `parked-new:${newSessionCwd}`)
            : (sentSessionId ?? composerDraftKey);
          pendingRecoveryRef.current = { runId: promptRunId, sid: sentSessionId, text: message, images, draftKey, bubble: userMsg, lastEntryId, previousCount };
          if (!sessionHookMountedRef.current && draftKey) {
            pendingRecoveryRef.current = null;
            restoreDraftSubmission(draftKey, message, images?.map(({ data, mimeType }) => ({ data, mimeType })));
          } else if (!agentRunningRef.current) {
            // Completion can arrive before the POST reports its transport error.
            await loadSettledPrompt(sentSessionId, promptRunId);
          }
        } else if (isSlashCommandPrompt && landedPromptRunIdRef.current !== promptRunId && sessionHookMountedRef.current) {
          addNotice({ type: "warning", message: "Command delivery could not be confirmed. Check the conversation before issuing it again." });
        }
        void waitForPromptSettlement(sentSessionId, promptRunId);
        return;
      }
      rpcPromptPendingRef.current = false;
      const optimistic = optimisticUserMessageRef.current;
      if (optimistic) setMessages((prev) => prev.filter((message) => message !== optimistic));
      addNotice({ type: "error", message: e instanceof Error ? e.message : String(e) });
      // The prompt never reached the agent, so restore the user's text (and
      // any attached images) into the input instead of losing it. Mirrors the
      // shell-command recovery in executeBash; restoreSubmission avoids
      // clobbering anything typed since.
      if (isNew) {
        pendingRecoveryRef.current = null;
        stopFirstPromptRef.current = null;
      }
      restoreSubmission(message, images, isNew && !newSessionPromotedRef.current ? composerDraftKey : sentSessionId ?? composerDraftKey);
      optimisticUserMessageRef.current = null;
      // Rejection only describes this submission. Another tab or an event we
      // missed may still have a real run active for the same session, so keep
      // its SSE connection until server state says the wrapper is idle.
      if (sentSessionId) {
        void reconcileAgentState(sentSessionId);
        return;
      }
      agentRunningRef.current = false;
      closeEvents();
      setAgentRunning(false);
      setAgentPhase(null);
      dispatch({ type: "end" });
    }
  }, [isNew, newSessionCwd, newSessionModel, session, ensureNewSession, ensureEventsConnected, promoteNewSession, loadSettledPrompt, waitForPromptSettlement, addNotice, cancelEventStreamGrace, closeEvents, composerDraftKey, reconcileAgentState, dispatch, refuseNotImplementedSlashCommand, restoreSubmission, settleUiStage, editEntryId, setEdit, chatScrollMode]);

  const executeBash = useCallback(async (command: string, excludeFromContext: boolean) => {
    if (agentRunningRef.current || bashRunningRef.current) return;
    const inputText = `${excludeFromContext ? "!!" : "!"}${command}`;
    bashRunningRef.current = true;
    setAutoFollowRef.current(true);
    setPendingBash({ command, excludeFromContext });
    setBashRunning(true);
    let commandStarted = false;
    let sentSessionId: string | null = null;
    try {
      const sid = sessionIdRef.current ?? session?.id ?? await ensureNewSession();
      if (!sid) throw new Error("Unable to create a session for the shell command");
      sentSessionId = sid;
      commandStarted = true;
      await sendAgentCommand(sid, {
        type: "bash",
        command,
        excludeFromContext,
      }, runtimeIdRef);
      await loadSession(sid);
      promoteNewSession(1, inputText);
    } catch (e) {
      console.error("Failed to execute shell command:", e);
      if (commandStarted && !isPromptRejectedError(e)) {
        addNotice({ type: "warning", message: "Command delivery could not be confirmed. Check the conversation before issuing it again." });
      } else {
        addNotice({ type: "error", message: e instanceof Error ? e.message : String(e) });
        restoreSubmission(inputText, undefined, sentSessionId ?? composerDraftKey);
      }
    } finally {
      bashRunningRef.current = false;
      setPendingBash(null);
      setBashRunning(false);
    }
  }, [addNotice, composerDraftKey, ensureNewSession, loadSession, promoteNewSession, restoreSubmission, session]);
  executeBashRef.current = executeBash;

  const handleAbort = useCallback(async () => {
    if (stopFirstPromptRef.current?.()) return;
    const sid = sessionIdRef.current;
    if (!sid) return;
    if (bashRunningRef.current) {
      try {
        await sendAgentCommand(sid, { type: "abort_bash" }, runtimeIdRef);
      } catch (e) {
        console.error("Failed to abort bash:", e);
      }
      return;
    }
    try {
      await sendAgentCommand(sid, { type: "abort" }, runtimeIdRef);
    } catch (e) {
      console.error("Failed to abort:", e);
    }
  }, []);

  /**
   * Fork a new session from an explicit transcript entry, or from the latest
   * persisted user entry when invoked through `/fork`.
   */
  const handleFork = useCallback(async (
    entryId?: string,
  ): Promise<{ forked: boolean; error?: string }> => {
    if (bashRunningRef.current) return { forked: false, error: "Cannot fork while a shell command is running" };
    const sid = sessionIdRef.current;
    if (!sid) return { forked: false, error: "No active session to fork" };
    setForkingEntryId(entryId ?? null);
    try {
      const result = await sendAgentCommand<{ cancelled?: boolean; newSessionId?: string }>(sid, {
        type: "fork",
        ...(entryId ? { entryId } : {}),
      }, runtimeIdRef);
      const { cancelled, newSessionId } = result ?? {};
      if (!cancelled && newSessionId) {
        if (mountedRef.current) onSessionForked?.(newSessionId);
        return { forked: true };
      }
      return { forked: false, error: "Fork was cancelled" };
    } catch (e) {
      console.error("Fork failed:", e);
      return { forked: false, error: e instanceof Error ? e.message : String(e) };
    } finally {
      setForkingEntryId(null);
    }
  }, [onSessionForked]);

  const handleNavigate = useCallback(async (entryId: string): Promise<boolean> => {
    const sid = sessionIdRef.current;
    if (!sid || bashRunningRef.current) return false;
    try {
      const result = await sendAgentCommand<{ cancelled?: boolean }>(sid, { type: "navigate_tree", targetId: entryId }, runtimeIdRef);
      if (result?.cancelled || !mountedRef.current || sessionIdRef.current !== sid) return false;
      // For a user turn, omp moves the leaf to its parent, not to entryId.
      await loadSession(sid);
      return mountedRef.current && sessionIdRef.current === sid;
    } catch (error) {
      console.error("Failed to navigate:", error);
      addNotice({ type: "error", message: error instanceof Error ? error.message : String(error) });
      return false;
    }
  }, [addNotice, loadSession]);
  handleNavigateRef.current = handleNavigate;

  const handleLeafChange = useCallback(async (leafId: string | null) => {
    if (bashRunningRef.current) return;
    const sid = sessionIdRef.current;
    if (!sid) return;
    // The server moves its leaf first: a refusal leaves the view on the branch the session is on.
    if (leafId) {
      try {
        await sendAgentCommand(sid, { type: "navigate_tree", targetId: leafId }, runtimeIdRef);
      } catch (error) {
        addNotice({ type: "error", message: error instanceof Error ? error.message : String(error) });
        return;
      }
      if (!mountedRef.current || sessionIdRef.current !== sid) return;
    }
    setActiveLeafId(leafId);
    await loadContext(sid, leafId);
  }, [addNotice, loadContext]);

  /**
   * Apply the composer widget's pending role changes: pin the chat to the new
   * roles (when they changed) and switch it to the chosen role, in one command
   * with at most one prompt-cache-loss question. A fresh composer only remembers
   * the choice for the chat it is about to create (its model, role and level then
   * start from it); once its session exists the command runs like an open chat's.
   * Resolves false when nothing was applied: the question was declined or the
   * switch failed, so the widget keeps its pending changes.
   */
  const handleApplyModelRoles = useCallback(async (application: RoleApplication): Promise<boolean> => {
    if (isNew) {
      setNextChatRoles(nextChatChoiceOf(application, getNextChatRoles()));
      // The roles decide the first model; the level the user sees in the table is explicit.
      newSessionModelOverrideRef.current = null;
      setNewSessionModel(null);
      if (application.activeCell) {
        thinkingLevelOverrideRef.current = application.activeCell.level;
        setThinkingLevel(application.activeCell.level);
        setEffectiveThinkingLevel(undefined);
      }
    }
    const sid = sessionIdRef.current ?? (isNew ? await ensuringNewSessionRef.current : null);
    if (!sid) return true;
    if (modelSwitchPendingRef.current) return false;
    const previousOverride = currentModelOverride;
    const target = application.activeCell ? { provider: application.activeCell.provider, modelId: application.activeCell.modelId } : null;
    modelSwitchPendingRef.current = true;
    if (target && !isNew) setCurrentModelOverride(target);
    setModelSwitching(true);
    try {
      const sent = await sendAskingCacheLoss(sid, roleApplicationCommand(application), (result) => {
        const switched = result as { provider?: string; modelId?: string } | null;
        if (isNew && switched?.provider && switched.modelId) {
          const selected = { provider: switched.provider, modelId: switched.modelId };
          newSessionModelOverrideRef.current = selected;
          setNewSessionModel(selected);
          setPendingModel(selected);
        }
      });
      if (!sent) {
        setCurrentModelOverride(previousOverride);
        return false;
      }
      // Pi persists model_change synchronously. Reload the canonical session so
      // the model, thinking level, and active leaf all advance together.
      modelSwitchPendingRef.current = false;
      if (!isNew) await loadSession(sessionIdRef.current ?? sid);
      return true;
    } catch (e) {
      modelSwitchPendingRef.current = false;
      setCurrentModelOverride(previousOverride);
      addNotice({
        type: "error",
        message: `Failed to switch model roles: ${e instanceof Error ? e.message : String(e)}`,
      });
      // A failed response can still follow a server-side write (for example, a
      // dropped connection), so let the session file settle the displayed model.
      if (!isNew) await loadSession(sessionIdRef.current ?? sid);
      return false;
    } finally {
      modelSwitchPendingRef.current = false;
      setModelSwitching(false);
    }
  }, [addNotice, currentModelOverride, isNew, loadSession, sendAskingCacheLoss, setNewSessionModel]);

  /**
   * Handoff compaction keeps the composer busy through the existing agent-running
   * state: the summary is one long generation, and a prompt must not race the
   * compaction entry it commits.
   */
  const runHandoff = useCallback(async (sid: string, focus?: string): Promise<{ error: string } | { message: string }> => {
    if (agentRunningRef.current || bashRunningRef.current) {
      return { error: "Cannot hand off while the session is busy" };
    }
    agentRunningRef.current = true;
    setAgentRunning(true);
    setAgentPhase({ kind: "running_command" });
    try {
      await ensureEventsConnected(sessionIdRef.current ?? sid);
      const currentSid = sessionIdRef.current ?? sid;
      const result = await sendAgentCommand<{ cancelled?: boolean }>(
        currentSid,
        compactCommand({ mode: "handoff", focus }),
        runtimeIdRef,
      );
      if (!result || result.cancelled) return { error: "Handoff cancelled" };
      // omp hands off in place, so the session keeps its id and gains a handoff
      // compaction entry: reload this transcript rather than navigating away.
      if (mountedRef.current && await loadSession(sessionIdRef.current ?? currentSid, true)) promoteNewSession();
      return { message: "Context handed off and compacted in place" };
    } finally {
      if (mountedRef.current) {
        agentRunningRef.current = false;
        setAgentRunning(false);
        setAgentPhase(null);
        const finalSid = sessionIdRef.current;
        if (finalSid) scheduleEventStreamClose(finalSid);
      }
    }
  }, [ensureEventsConnected, loadSession, promoteNewSession, scheduleEventStreamClose]);

  const handleCompact = useCallback(async (request: CompactRequest = {}) => {
    const sid = sessionIdRef.current;
    if (!sid || isCompacting) return;
    if (request.mode === "handoff") {
      try {
        const outcome = await runHandoff(sid, request.focus);
        addNotice("error" in outcome ? { type: "error", message: outcome.error } : { type: "success", message: outcome.message });
      } catch (e) {
        addNotice({ type: "error", message: e instanceof Error ? e.message : String(e) });
      }
      return;
    }
    setIsCompacting(true);
    setCompactError(null);
    setCompactResult(null);
    try {
      const result = await sendAgentCommand<CompactCommandResult>(sid, compactCommand(request), runtimeIdRef);
      setCompactResult(readCompactResult(result, "manual"));
      await loadSession(sid, true);
    } catch (e) {
      setCompactError(e instanceof Error ? e.message : String(e));
      setCompactResult(null);
    } finally {
      setIsCompacting(false);
    }
  }, [addNotice, isCompacting, loadSession, runHandoff]);

  const loadModels = useCallback(async (signal?: AbortSignal) => {
    const modelCwd = newSessionCwd ?? session?.cwd ?? "";
    const modelsUrl = modelCwd ? `/api/models?cwd=${encodeURIComponent(modelCwd)}` : "/api/models";
    let d: ModelsResponse;
    try {
      const res = await fetch(modelsUrl, signal ? { signal } : undefined);
      if (!res.ok) {
        let detail = "";
        try {
          const body: unknown = await res.json();
          if (body && typeof body === "object" && "error" in body && typeof body.error === "string") {
            detail = body.error;
          }
        } catch (e) {
          if (e instanceof DOMException && e.name === "AbortError") throw e;
          // Non-JSON error responses fall back to the HTTP status.
        }
        throw new Error(detail || `Failed to load models (HTTP ${res.status})`);
      }
      d = await res.json() as ModelsResponse;
      signal?.throwIfAborted();
    } catch (e) {
      if (!signal?.aborted && !(e instanceof DOMException && e.name === "AbortError")) {
        setModelError(e instanceof Error ? e.message : String(e));
      }
      throw e;
    }
    setModelNames(d.models);
    setModelError(d.modelError ?? null);
    setModelScopeWarnings(d.modelScopeWarnings ?? []);
    setModelThinkingLevels(d.thinkingLevels ?? {});
    setModelRoles(d.roles ?? []);
    const nextModelList = d.modelList ?? [];
    setModelList(nextModelList);
    const displayDefaultModel = d.defaultModel
      ? nextModelList.find((m) => m.id === d.defaultModel?.modelId && m.provider === d.defaultModel?.provider)
      : undefined;
    setNewSessionDefaultModel(displayDefaultModel
      ? { provider: displayDefaultModel.provider, modelId: displayDefaultModel.id }
      : null);
    thinkingLevelPinsRef.current = d.thinkingLevelPins ?? {};
    defaultThinkingLevelRef.current = asConcreteThinkingLevel(d.defaultThinkingLevel);
    setSavedDefaultThinkingLevel(asConcreteThinkingLevel(d.savedDefaultThinkingLevel));
    if (isNew && !sessionIdRef.current) {
      // A picked model this folder does not offer (one carried over from the
      // composer this one replaced, or since scoped out) goes back to automatic.
      // An empty list offers nothing to compare with (a failed load answers
      // with one): the pick stays.
      const picked = newSessionModelOverrideRef.current;
      const kept = picked && (nextModelList.length === 0
        || nextModelList.some((m) => m.provider === picked.provider && m.id === picked.modelId));
      if (picked && !kept) {
        newSessionModelOverrideRef.current = null;
        setNewSessionModel(null);
      }
      // The first listed model is not necessarily the runtime's automatic choice.
      // An `enabledModels` pattern may pin a thinking level (`anthropic/*:high`).
      // Like pi, apply it to the model a new session starts with.
      const startModel = kept ? picked : displayDefaultModel && { provider: displayDefaultModel.provider, modelId: displayDefaultModel.id };
      const pinned = startModel && d.thinkingLevelPins?.[`${startModel.provider}/${startModel.modelId}`];
      if (thinkingLevelOverrideRef.current === null) {
        // A fresh composer mirrors the selector for a brand-new session: the
        // pin (or the resolved settings default) is what the first prompt
        // would actually run with.
        setThinkingLevel((pinned ? asConcreteThinkingLevel(pinned) : null)
          ?? defaultThinkingLevelRef.current ?? "auto");
      }
    }
  }, [isNew, newSessionCwd, session?.cwd]);

  const handleBuiltinSlashCommand = useCallback(async (text: string): Promise<BuiltinSlashCommandResult> => {
    if (!text.startsWith("/")) return { handled: false };
    const match = text.match(/^\/([^\s]+)(?:\s+([\s\S]*))?$/);
    if (!match) return { handled: false };
    const refusal = refuseNotImplementedSlashCommand(text);
    if (refusal) return { handled: true, error: refusal };

    const compact = parseCompactSlashCommand(text);
    if (compact && "error" in compact) {
      addNotice({ type: "error", message: compact.error });
      return { handled: true, error: compact.error };
    }

    const [, commandName, rawArgs = ""] = match;
    const args = rawArgs.trim();
    // omp's bare /model opens its model hub, where roles are assigned; the composer's preset widget is the equivalent here.
    // With arguments omp's text handler runs below, as for any other built-in.
    if ((commandName === "model" || commandName === "models") && !args) {
      if (!opts.chatInputRef?.current?.openModelWidget()) {
        const message = translate("slash.modelWidgetLocked");
        addNotice({ type: "error", message });
        return { handled: true, error: message };
      }
      return { handled: true, action: "openModelWidget" };
    }
    if (commandName === "tools") {
      if (args || !onToolsReport) return { handled: false };
      try {
        const sid = sessionIdRef.current ?? await ensureNewSession();
        if (!sid) throw new Error("No active session");
        const targetId = await resolveCommandSession(sid);
        const result = await sendAgentCommand<{ output: string[] }>(targetId, {
          type: "execute_slash_command",
          message: "/tools",
        }, runtimeIdRef);
        if (mountedRef.current) onToolsReport(result.output.join("\n\n"));
        return { handled: true };
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        addNotice({ type: "error", message });
        return { handled: true, error: message };
      }
    }
    // Commands omp answers with a TUI screen open the frond panel that does the same job, without a session; arguments are ignored.
    const settingsSection = slashSettingsSection(commandName);
    if (settingsSection && onOpenSettings) {
      onOpenSettings(settingsSection);
      return { handled: true, action: "openSettings" };
    }
    if (commandName === "tree") {
      if (onOpenBranchNavigator?.()) return { handled: true, action: "openBranchNavigator" };
      const message = "This chat has no branches to navigate";
      addNotice({ type: "error", message });
      return { handled: true, error: message };
    }
    if (commandName === "new") {
      if (onStartNewChat?.()) return { handled: true, action: "startNewChat" };
      const message = "Open a project to start a new chat";
      addNotice({ type: "error", message });
      return { handled: true, error: message };
    }
    // omp's /queue holds the message until the agent yields: a follow-up while a run streams, a plain send otherwise.
    if (commandName === "queue") {
      if (!args) {
        const message = "Usage: /queue <message>";
        addNotice({ type: "error", message });
        return { handled: true, error: message };
      }
      return agentRunningRef.current ? { handled: true, followUp: args } : { handled: true, prompt: args };
    }
    // omp deletes the session and starts a new one in the same runtime; the sidebar row asks first, as its own Delete does.
    // `/delete` is omp's `/session delete`.
    if (commandName === "delete" || (commandName === "session" && sessionSlashAction(args) === "delete")) {
      const sessionId = sessionIdRef.current;
      const deleteSession = (id: string) => {
        sendAgentCommand<{ output?: string[] }>(id, { type: "execute_slash_command", message: "/session delete" }, runtimeIdRef)
          .then((result) => addNotice({
            type: sessionIdRef.current === id ? "error" : "success",
            message: result?.output?.join("\n") || "Command completed",
          }))
          .catch((error) => addNotice({ type: "error", message: error instanceof Error ? error.message : String(error) }));
      };
      const message = agentRunningRef.current
        ? translate("slash.notWhileStreaming", { name: "session delete" })
        : sessionId && onConfirmSessionDelete?.(sessionId, () => deleteSession(sessionId)) ? null : "No session file to delete (in-memory session).";
      if (message) {
        addNotice({ type: "error", message });
        return { handled: true, error: message };
      }
      return { handled: true, action: "confirmSessionDelete" };
    }
    const sid = sessionIdRef.current ?? await ensureNewSession();
    const complete = (result: BuiltinSlashCommandResult): BuiltinSlashCommandResult => {
      if (!result.handled) return result;
      if (result.error) {
        addNotice({ type: "error", message: result.error });
      } else if (result.action !== "openSessionStats" && result.action !== "openSettings") {
        addNotice({ type: "success", message: result.message ?? "Command completed" });
      }
      return result;
    };
    // A text command that reloads resources or reconnects servers discards a warm prompt cache, so the worker asks first.
    const runAskingCacheLoss = async (commandSid: string): Promise<BuiltinSlashCommandResult> => {
      let result: { handled?: boolean; output?: string[] } | undefined;
      if (!await sendAskingCacheLoss(commandSid, { type: "execute_slash_command", message: text }, (value) => { result = value as typeof result; })) {
        return { handled: true };
      }
      if (!result?.handled) return { handled: false };
      const output = result.output?.filter((line) => line.trim()).join("\n\n") ?? "";
      if (output) appendCommandOutput(output);
      return output ? { handled: true } : complete({ handled: true, message: "Command completed" });
    };
    // omp's text handler runs the command; its output joins the transcript, and a returned prompt goes to the composer.
    const runOmpCommand = async (): Promise<BuiltinSlashCommandResult> => {
      if (!sid) return complete({ handled: true, error: "No active session" });
      const result = await sendAgentCommand<{
        handled: boolean;
        output?: string[];
        prompt?: string;
      }>(sid, {
        type: "execute_slash_command",
        message: text,
      }, runtimeIdRef);
      if (!result?.handled) return { handled: false };
      const output = result.output?.filter((line) => line.trim()).join("\n\n") ?? "";
      if (output) appendCommandOutput(output);
      if (result.prompt) return { handled: true, prompt: result.prompt };
      if (output) return { handled: true };
      return complete({ handled: true, message: "Command completed" });
    };

    try {
      if (compact) {
        if (!sid) return complete({ handled: true, error: "No active session to compact" });
        if (isCompacting) return complete({ handled: true, error: "Compaction already in progress" });
        if (compact.mode === "handoff") return complete({ handled: true, ...await runHandoff(sid, compact.focus) });
        setIsCompacting(true);
        setCompactError(null);
        setCompactResult(null);
        try {
          const result = await sendAgentCommand<CompactCommandResult>(sid, compactCommand(compact), runtimeIdRef);
          setCompactResult(readCompactResult(result, "manual"));
          if (await loadSession(sid, true)) promoteNewSession();
          return complete({ handled: true, message: "Compacted context" });
        } finally {
          setIsCompacting(false);
        }
      }

      switch (commandName) {
        case "reload": {
          if (!sid) return complete({ handled: true, error: "No active session to reload" });
          if (!await sendAskingCacheLoss(sid, { type: "reload" })) return { handled: true };
          await Promise.all([
            loadSession(sid, false, true),
            loadTools(sid),
            loadSlashCommands(),
            loadModels(),
          ]);
          return complete({ handled: true, message: "Reloaded session resources" });
        }

        case "session": {
          // Bare /session and `info` open the stats panel; delete and pin run in omp's text handler.
          if (sessionSlashAction(args) !== "panel") return await runOmpCommand();
          if (!sid) return complete({ handled: true, error: "No active session" });
          if (!mountedRef.current) return { handled: true };
          onSessionStatsPanelOpen?.();
          return complete({ handled: true, action: "openSessionStats" });
        }

        case "mcp": {
          // The built-in's add/remove/rm/enable/disable/reload run on the worker so the
          // session reconnects once they succeed, after asking while the cache is warm.
          // reauth/unauth/reconnect need a browser sign-in that omp's text mode cannot
          // run for this page, so they open Settings › MCP, where the buttons do it. Any
          // other subcommand (`login`, `logout`) is sent as before, as is a command
          // another extension owns (lib/mcp-command.ts). A bare /mcp opens Settings.
          // Returning unhandled before onSend leaves no "/mcp" bubble and no sidebar row
          // for a new chat; a streaming run is not touched.
          const reconnects = isMcpReconnectCommand(args);
          const settingsCommand = isMcpSettingsCommand(args);
          const opensSettings = !args || settingsCommand;
          if ((args && !reconnects && !settingsCommand) || (opensSettings && !onOpenSettings)) return { handled: false };
          const commands = await slashCommandsForMcp();
          if (!commands || !bareMcpOpensSettings(commands)) return { handled: false };
          if (opensSettings) {
            onOpenSettings?.("mcp");
            if (settingsCommand) addNotice({ type: "warning", message: "Sign in and sign out for MCP servers are in Settings › MCP. Reconnect is in the MCP panel on the chat toolbar." });
            return complete({ handled: true, action: "openSettings" });
          }
          if (!sid) return complete({ handled: true, error: "No active session" });
          return await runAskingCacheLoss(sid);
        }

        case "reload-plugins": {
          if (!sid) return complete({ handled: true, error: "No active session" });
          return await runAskingCacheLoss(sid);
        }

        case "copy": {
          if (!sid) return complete({ handled: true, error: "No active session" });
          const data = await sendAgentCommand<LastAssistantTextResponse>(sid, { type: "get_last_assistant_text" }, runtimeIdRef);
          const textToCopy = data?.text ?? "";
          if (!textToCopy) return complete({ handled: true, error: "No assistant message to copy" });
          await navigator.clipboard.writeText(textToCopy);
          return complete({ handled: true, message: "Copied last assistant message" });
        }

        case "fork": {
          if (!sid) return complete({ handled: true, error: "No active session to fork" });
          const result = await handleFork();
          if (!result.forked) {
            return complete({ handled: true, error: result.error ?? "Fork failed" });
          }
          return complete({ handled: true, message: "Forked a new session" });
        }

        case "goal": {
          if (!sid) return complete({ handled: true, error: "No active session" });
          const result = await sendAgentCommand<GoalCommandResponse>(sid, { type: "goal", args }, runtimeIdRef);
          setGoalStatus(result?.status ?? null);
          if (result?.error) return complete({ handled: true, error: result.error });
          // `/goal show` output belongs in the transcript, not a toast that
          // disappears before it can be read.
          if (result?.message && result.message.includes("\n")) {
            appendCommandOutput(result.message);
            if (result.prompt) return { handled: true, prompt: result.prompt };
            return { handled: true };
          }
          if (result?.prompt) {
            if (result.message) addNotice({ type: "success", message: result.message });
            return { handled: true, prompt: result.prompt };
          }
          return complete({ handled: true, message: result?.message ?? "Command completed" });
        }

        default:
          return await runOmpCommand();
      }
    } catch (e) {
      return complete({ handled: true, error: e instanceof Error ? e.message : String(e) });
    }
  }, [addNotice, appendCommandOutput, ensureNewSession, handleFork, isCompacting, loadModels, loadSession, loadSlashCommands, loadTools, onConfirmSessionDelete, onOpenBranchNavigator, onOpenSettings, onSessionStatsPanelOpen, onStartNewChat, onToolsReport, opts.chatInputRef, promoteNewSession, refuseNotImplementedSlashCommand, resolveCommandSession, runHandoff, sendAskingCacheLoss, slashCommandsForMcp, translate]);

  // Queued (undelivered) messages live in the queue panel only; the chat gets
  // the real user message when pi delivers it (user message_end event). An
  // optimistic chat bubble here would duplicate the queue panel and turn into
  // a ghost message if the queue is recalled.
  const sendStreamingPrompt = useCallback(async (
    message: string,
    behavior: "steer" | "followUp",
    images?: AttachedImage[],
    asPrompt = false,
  ) => {
    const sid = sessionIdRef.current;
    const draftKey = composerDraftKey ?? sid ?? undefined;
    if (refuseNotImplementedSlashCommand(message)) {
      restoreSubmission(message, images, draftKey);
      return;
    }
    const compact = parseCompactSlashCommand(message);
    if (compact) {
      const name = "mode" in compact && compact.mode === "handoff" ? "handoff" : "compact";
      addNotice({ type: "error", message: translate("slash.notWhileStreaming", { name }) });
      restoreSubmission(message, images, draftKey);
      return;
    }
    if (!sid) {
      restoreSubmission(message, images, draftKey);
      return;
    }
    const runtimeId = runtimeIdRef.current;
    const lastEntryId = entryIdsRef.current.at(-1) ?? null;
    const baselineQueue = (behavior === "steer" ? queuedMessages.steering : queuedMessages.followUp)
      .filter((item) => item === message).length;
    const key = userMessageKey({
      role: "user",
      content: images?.length
        ? [...(message.trim() ? [{ type: "text" as const, text: message }] : []),
          ...images.map((image) => ({ type: "image" as const, source: { type: "base64" as const, media_type: image.mimeType, data: image.data } }))]
        : message,
    });
    const baselineMessages = messagesRef.current.filter((item) => item.role === "user" && userMessageKey(item) === key).length;
    const piImages = images?.map((img) => ({ type: "image" as const, data: img.data, mimeType: img.mimeType }));
    try {
      await sendAgentCommand(sid, {
        type: asPrompt ? "prompt" : behavior === "steer" ? "steer" : "follow_up",
        message,
        ...(asPrompt ? { streamingBehavior: behavior } : {}),
        ...(piImages?.length ? { images: piImages } : {}),
      }, runtimeIdRef);
    } catch (error) {
      let confirmed = false;
      if (!isPromptRejectedError(error)) {
        try {
          const [statusResponse, historyResponse] = await Promise.all([
            fetch(agentStatusUrl(runtimeId ?? sid)),
            fetch(`/api/sessions/${encodeURIComponent(sid)}?deferThinking=1&deferMedia=1`),
          ]);
          if (statusResponse.ok) {
            const status = await statusResponse.json() as { state?: AgentStateResponse };
            const queue = normalizeQueuedMessages(status.state?.queuedMessages);
            confirmed = !images?.length && (behavior === "steer" ? queue.steering : queue.followUp)
              .filter((item) => item === message).length > baselineQueue;
          }
          if (!confirmed && historyResponse.ok) {
            const history = await historyResponse.json() as SessionData;
            const ids = history.context.entryIds ?? [];
            const start = lastEntryId === null ? 0 : ids.indexOf(lastEntryId) + 1;
            confirmed = (lastEntryId === null || start > 0)
              && history.context.messages.slice(start).filter((item) => item.role === "user" && userMessageKey(item) === key).length
                > (lastEntryId === null ? baselineMessages : 0);
          }
        } catch {
          // An unavailable read cannot prove either delivery or rejection.
        }
      }
      if (confirmed) return;
      restoreSubmission(message, images, draftKey);
      if (sessionHookMountedRef.current && sessionIdRef.current === sid) {
        addNotice(isPromptRejectedError(error)
          ? { type: "error", message: error.message }
          : { type: "warning", message: "Delivery could not be confirmed. The message was returned to your draft; check the conversation before sending again." });
      }
    }
  }, [addNotice, composerDraftKey, queuedMessages, refuseNotImplementedSlashCommand, restoreSubmission, translate]);

  const handleSteer = useCallback((message: string, images?: AttachedImage[]) =>
    sendStreamingPrompt(message, "steer", images), [sendStreamingPrompt]);
  const handlePromptWithStreamingBehavior = useCallback((message: string, behavior: "steer" | "followUp", images?: AttachedImage[]) =>
    sendStreamingPrompt(message, behavior, images, true), [sendStreamingPrompt]);
  const handleFollowUp = useCallback((message: string, images?: AttachedImage[]) =>
    sendStreamingPrompt(message, "followUp", images), [sendStreamingPrompt]);

  const handleAbortCompaction = useCallback(async () => {
    const sid = sessionIdRef.current;
    if (!sid) return;
    try {
      await sendAgentCommand(sid, { type: "abort_compaction" }, runtimeIdRef);
    } catch (e) {
      console.error("Failed to abort compaction:", e);
    }
  }, []);

  const handleRecallQueue = useCallback(async () => {
    const sid = sessionIdRef.current;
    if (!sid) return;
    try {
      const result = await sendAgentCommand<{ steering?: string[]; followUp?: string[] }>(sid, { type: "clear_queue" }, runtimeIdRef);
      // clearQueue also emits an empty queue_update, but that only reaches us
      // while SSE is connected — clear locally so idle recalls update the UI.
      setQueuedMessages({ steering: [], followUp: [] });
      const texts = [...(result?.steering ?? []), ...(result?.followUp ?? [])];
      if (mountedRef.current && texts.length > 0) {
        opts.chatInputRef?.current?.prependText(texts.join("\n\n"));
      }
    } catch (e) {
      console.error("Failed to recall queued messages:", e);
      addNotice({ type: "error", message: "Failed to recall queued messages" });
    }
  }, [opts.chatInputRef, addNotice]);

  const reloadModelsQuietly = useCallback(() => {
    // The star already updated the marker; a failed refresh keeps the old list.
    loadModels().catch(() => {});
  }, [loadModels]);

  // The model list's star saves the global `default` role as `provider/modelId`,
  // keeping the `:level` suffix the role already carries. It changes no chat:
  // the widget selects the starred model for the role it is editing.
  const handleSetDefaultModel = useCallback(async (provider: string, modelId: string) => {
    const cwd = newSessionCwd ?? session?.cwd;
    const selector = `${provider}/${modelId}${savedDefaultThinkingLevel ? `:${savedDefaultThinkingLevel}` : ""}`;
    try {
      const res = await fetch("/api/model-roles", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...(cwd ? { cwd } : {}), role: "default", selector, scope: "global" }),
      });
      if (!res.ok) {
        const body: unknown = await res.json().catch(() => null);
        const detail = body && typeof body === "object" && "error" in body && typeof body.error === "string" ? body.error : "";
        throw new Error(detail || `HTTP ${res.status}`);
      }
    } catch (e) {
      addNotice({ type: "error", message: `Failed to save default model: ${e instanceof Error ? e.message : String(e)}` });
      return;
    }
    addNotice({ type: "success", message: `Default model: ${provider}/${modelId}` });
    setNewSessionDefaultModel({ provider, modelId });
    reloadModelsQuietly();
  }, [addNotice, newSessionCwd, reloadModelsQuietly, savedDefaultThinkingLevel, session?.cwd]);

  const dismissCompactError = useCallback(() => setCompactError(null), []);

  // Single writer for the follow flag so the ref (read by the scroll effects)
  // and the state (read by the jump-to-bottom button) never drift apart.
  const setAutoFollow = useCallback((following: boolean) => {
    completionScrollAllowedRef.current = following;
    setAutoFollowPaused((paused) => (paused === !following ? paused : !following));
  }, []);
  setAutoFollowRef.current = setAutoFollow;

  const scrollToBottom = useCallback((behavior: ScrollBehavior | "follow" = "smooth") => {
    // Callers gate on a render-time copy of the follow state; the ref is current.
    if (behavior === "follow" && !completionScrollAllowedRef.current) return;
    stickToTailRef.current = true;
    const container = scrollContainerRef.current;
    if (!container) return;
    if (behavior === "follow") {
      tailFollower.follow(container);
      return;
    }
    tailFollower.cancel();
    container.scrollTo({ top: container.scrollHeight, behavior });
  }, [tailFollower]);

  // Jump to a search hit or branch row: the clicked message becomes the top
  // of the viewport, and follow stays paused until the user resumes it.
  const scrollToMessage = useCallback((element: Pick<Element, "getBoundingClientRect">, viewportOffset = 16) => {
    stickToTailRef.current = false;
    tailFollower.cancel();
    const container = scrollContainerRef.current;
    if (!container) return;
    initialScrollDoneRef.current = true;
    pendingScrollToUserRef.current = false;
    setAutoFollowRef.current(false);
    container.scrollTo({
      top: element.getBoundingClientRect().top
        - container.getBoundingClientRect().top
        + container.scrollTop
        - viewportOffset,
      behavior: "instant",
    });
  }, [tailFollower]);

  // A freshly sent prompt opens at the top of the viewport instead of the
  // usual bottom-anchored follow.
  const scrollUserMsgToTop = useCallback(() => {
    stickToTailRef.current = false;
    tailFollower.cancel();
    const container = scrollContainerRef.current;
    const el = lastUserMsgRef.current;
    if (!container || !el) return;
    const elAbsTop = el.getBoundingClientRect().top - container.getBoundingClientRect().top + container.scrollTop;
    const maxScrollTop = Math.max(0, container.scrollHeight - container.clientHeight);
    const targetTop = Math.min(Math.max(0, elAbsTop - 16), maxScrollTop);
    container.scrollTo({ top: targetTop, behavior: "auto" });
  }, [tailFollower]);

  const resumeAutoFollow = useCallback(() => {
    // Clear any lingering intent window so the smooth scroll we are about to
    // start is not mistaken for the user scrolling away again.
    userScrollIntentUntilRef.current = 0;
    setAutoFollow(true);
    scrollToBottom("smooth");
  }, [scrollToBottom, setAutoFollow]);

  const markUserScrollIntent = useCallback((event: Event) => {
    if (event instanceof KeyboardEvent) {
      if (!SCROLL_KEYS.has(event.key)) return;
      if (event.target instanceof Element && event.target.closest("input, textarea, [contenteditable='true']")) return;
    }
    userScrollIntentUntilRef.current = Date.now() + USER_SCROLL_INTENT_MS;
    tailFollower.cancel();
  }, [tailFollower]);

  const armTouchMomentumIdle = useCallback(() => {
    clearTimeout(touchMomentumTimerRef.current ?? undefined);
    touchMomentumTimerRef.current = window.setTimeout(() => {
      touchMomentumRef.current = false;
      touchMomentumTimerRef.current = null;
    }, TOUCH_MOMENTUM_IDLE_MS);
  }, []);

  const markTouchEnd = useCallback(() => {
    touchMomentumRef.current = true;
    armTouchMomentumIdle();
  }, [armTouchMomentumIdle]);

  const handleScrollPositionChange = useCallback(() => {
    const watched = scrollContainerRef.current;
    if (!watched) return;
    const { scrollTop, clientHeight, scrollHeight } = watched;
    const previousScrollTop = lastScrollTopRef.current;
    lastScrollTopRef.current = scrollTop;
    setShowScrollToBottom(shouldShowScrollToLatest(scrollTop, clientHeight, scrollHeight));
    // The tail glide's own writes are not the user scrolling, even inside the intent window a wheel event opened.
    if (tailFollower.claimScroll(scrollTop)) return;
    // Momentum after a touch is still the user scrolling, however long it outlasts the intent window.
    if (touchMomentumRef.current) {
      userScrollIntentUntilRef.current = Date.now() + USER_SCROLL_INTENT_MS;
      armTouchMomentumIdle();
    }
    if (Date.now() > userScrollIntentUntilRef.current) return;
    // Only scrolling up leaves the tail; scrolling down toward it keeps follow, and near the bottom resumes it.
    const attached = getLiveFollowAttached(completionScrollAllowedRef.current, previousScrollTop, scrollTop, clientHeight, scrollHeight);
    stickToTailRef.current = attached;
    setAutoFollow(attached);
  }, [armTouchMomentumIdle, setAutoFollow, tailFollower]);

  const displayedSessionIdRef = useRef(session?.id);
  useEffect(() => {
    if (session?.id && session.id !== displayedSessionIdRef.current) {
      const promoting = !displayedSessionIdRef.current && newSessionPromotedRef.current;
      displayedSessionIdRef.current = session.id;
      // Promotion keeps this hook and its stream. History may not contain
      // the first user entry yet; completion will reload it.
      if (promoting && rpcPromptPendingRef.current) return;
      void loadSession(session.id);
    }
  }, [session?.id, loadSession]);

  // Load session on mount
  useEffect(() => {
    if (session) {
      sessionIdRef.current = session.id;
      loadSession(session.id, true, true).then((agentState) => {
        const sid = sessionIdRef.current;
        if (!mountedRef.current || !sid) return;
        if (agentState?.running) {
          loadTools(sid);
          if (
            agentState.state?.isStreaming
            || agentState.state?.isPromptRunning
            || agentState.state?.isHandoffRunning
          ) {
            sdkAgentActiveRef.current = Boolean(agentState.state.isStreaming);
            rpcPromptPendingRef.current = Boolean(agentState.state.isPromptRunning);
            agentRunningRef.current = true;
            setAgentRunning(true);
            setAgentPhase(agentState.state.isStreaming ? { kind: "waiting_model" } : { kind: "running_command" });
            dispatch({ type: "start" });
            followRun(sid);
            if (!agentState.state.isStreaming && agentState.state.isPromptRunning) {
              void waitForPromptSettlement(sid);
            }
          }
          if (agentState.state?.isBashRunning) {
            bashRunningRef.current = true;
            setBashRunning(true);
            void waitForBashSettlement(sid);
          }
          if ((agentState.state?.subagents?.length ?? 0) > 0) {
            followRun(sid);
          }
          if (agentState.state?.backgroundJobs?.some((job) => job.status === "running")) {
            followRun(sid);
            if (!agentRunningRef.current) scheduleEventStreamClose(sid);
          }
        }
        const state = agentState?.state;
        if (state) {
          if (state.isCompacting !== undefined) setIsCompacting(state.isCompacting);
          if (state.contextUsage !== undefined) setContextUsage(state.contextUsage ?? null);
          if (state.promptCache !== undefined) setPromptCache(state.promptCache ?? null);
          if (state.systemPrompt !== undefined) setSystemPrompt(state.systemPrompt ?? null);
          if (state.extensionStatuses !== undefined) setExtensionStatuses(state.extensionStatuses ?? []);
          if (state.extensionWidgets !== undefined) setExtensionWidgets(state.extensionWidgets ?? []);
          if (state.queuedMessages !== undefined) setQueuedMessages(normalizeQueuedMessages(state.queuedMessages));
          if (state.subagents !== undefined) setSubagents((current) => mergeSubagentSnapshots(current, state.subagents ?? []));
          if (state.goal !== undefined) setGoalStatus(state.goal ?? null);
        }
      });
    }
    return () => {
      bashRecoveryIdRef.current += 1;
      cancelEventStreamGrace();
      closeEvents();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // A run another device started appears only in the sidebar's running state
  // (`sessionRunning`). An idle view opens no stream, because that would start a
  // wrapper; the running ids cover only sessions that already have one, so following
  // them is safe. A run that starts and ends between two frames leaves no running
  // state, but it changes the selected row's modified time and message count,
  // which the sidebar's refresh merges into `session`. The decision lives in runHintAction.
  useEffect(() => {
    if (!session) return;
    const sid = session.id;
    const previous = runHintRef.current;
    const current: RunHint = {
      sessionId: sid,
      running: sessionRunning,
      activity: session.detailsPending ? null : `${session.modified}|${session.messageCount}`,
    };
    runHintRef.current = current;
    const action = runHintAction(previous, current, {
      attached: eventSourceRef.current !== null && eventSourceSessionIdRef.current === sid,
      localRunning: agentRunningRef.current,
      promptPending: rpcPromptPendingRef.current,
    });
    if (action === "none") return;
    const reload = action === "reload" || action === "reload-and-follow";
    const follow = action === "follow" || action === "reload-and-follow";
    void (async () => {
      if (reload) await loadSession(sid);
      if (follow && mountedRef.current && sessionIdRef.current === sid) followRun(sid);
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session?.id, session?.modified, session?.messageCount, session?.detailsPending, sessionRunning, followRetry]);

  useEffect(() => {
    onSystemPromptChange?.(systemPrompt);
  }, [systemPrompt, onSystemPromptChange]);

  useEffect(() => {
    onSystemInfoLoaderChange?.(loadSystemInfo);
    return () => onSystemInfoLoaderChange?.(null);
  }, [loadSystemInfo, onSystemInfoLoaderChange]);

  const branchSwitchLocked = agentRunning || bashRunning || isCompacting;
  useEffect(() => {
    if (!onBranchDataChange) return;
    onBranchDataChange(data?.tree ?? [], activeLeafId, handleLeafChange, branchSwitchLocked);
  }, [data?.tree, activeLeafId, handleLeafChange, branchSwitchLocked, onBranchDataChange]);

  useEffect(() => {
    window.addEventListener("keydown", markUserScrollIntent);
    return () => {
      window.removeEventListener("keydown", markUserScrollIntent);
    };
  }, [markUserScrollIntent]);

  useEffect(() => {
    const container = scrollContainerRef.current;
    if (!container) return;
    container.addEventListener("pointerdown", markUserScrollIntent, { passive: true });
    container.addEventListener("wheel", markUserScrollIntent, { passive: true });
    container.addEventListener("touchstart", markUserScrollIntent, { passive: true });
    container.addEventListener("touchmove", markUserScrollIntent, { passive: true });
    container.addEventListener("touchend", markTouchEnd, { passive: true });
    container.addEventListener("touchcancel", markTouchEnd, { passive: true });
    container.addEventListener("scroll", handleScrollPositionChange, { passive: true });
    return () => {
      container.removeEventListener("pointerdown", markUserScrollIntent);
      container.removeEventListener("wheel", markUserScrollIntent);
      container.removeEventListener("touchstart", markUserScrollIntent);
      container.removeEventListener("touchmove", markUserScrollIntent);
      container.removeEventListener("touchend", markTouchEnd);
      container.removeEventListener("touchcancel", markTouchEnd);
      container.removeEventListener("scroll", handleScrollPositionChange);
    };
  }, [messages.length, loading, handleScrollPositionChange, markUserScrollIntent, markTouchEnd]);

  useEffect(() => {
    if (promptAnchorActive || (!agentRunning && !bashRunning) || !completionScrollAllowedRef.current) return;
    const container = scrollContainerRef.current;
    if (!container) return;
    const frame = requestAnimationFrame(() => {
      if (!completionScrollAllowedRef.current) return;
      tailFollower.follow(container);
    });
    return () => cancelAnimationFrame(frame);
  }, [agentRunning, bashRunning, messages.length, streamState.streamingMessage, agentPhase, pendingBash, promptAnchorActive, tailFollower]);

  useLayoutEffect(() => {
    if (messages.length === 0) return;
    if (pendingScrollToUserRef.current) {
      pendingScrollToUserRef.current = false;
      initialScrollDoneRef.current = true;
      scrollUserMsgToTop();
      return;
    }
    if (!initialScrollDoneRef.current) {
      initialScrollDoneRef.current = true;
      tailFollower.snapNextFollow();
      scrollToBottom("instant");
      return;
    }
    if (!promptAnchorActive && completionScrollAllowedRef.current) {
      scrollToBottom("follow");
    }
  }, [messages.length, agentRunning, bashRunning, scrollToBottom, scrollUserMsgToTop, promptAnchorActive, tailFollower]);

  // Content growth follows the live tail. A shrinking viewport also keeps
  // the last line visible if it was already there, without resuming follow.
  useEffect(() => {
    const container = scrollContainerRef.current;
    const content = container?.firstElementChild;
    if (!container || !content) return;
    let previousClientHeight = container.clientHeight;
    let previousScrollHeight = container.scrollHeight;
    const observer = new ResizeObserver(() => {
      const { clientHeight, scrollHeight, scrollTop } = container;
      // Content growth moves no scroll event, so the jump button would otherwise stay hidden.
      setShowScrollToBottom(shouldShowScrollToLatest(scrollTop, clientHeight, scrollHeight));
      const wasAtBottomBeforeShrink = clientHeight < previousClientHeight
        && isScrollAtTail(scrollTop, previousClientHeight, previousScrollHeight, 1);
      previousClientHeight = clientHeight;
      previousScrollHeight = scrollHeight;
      if (stickToTailRef.current) {
        tailFollower.follow(container);
      } else if (wasAtBottomBeforeShrink) container.scrollTo({ top: scrollHeight, behavior: "instant" });
    });
    observer.observe(content);
    observer.observe(container);
    return () => observer.disconnect();
  }, [messages.length, loading, tailFollower]);

  useScrollDebug(scrollContainerRef, () => ({
    following: stickToTailRef.current && completionScrollAllowedRef.current,
    userIntent: Date.now() <= userScrollIntentUntilRef.current,
    context: {
      stickToTail: stickToTailRef.current,
      completionScrollAllowed: completionScrollAllowedRef.current,
      promptAnchorActive,
      agentRunning,
      bashRunning,
    },
  }));

  // Load the model list with bounded retries; loadModels exposes each failure.
  useEffect(() => {
    const controller = new AbortController();
    (async () => {
      for (let attempt = 0; ; attempt++) {
        try {
          await loadModels(controller.signal);
          return;
        } catch (e) {
          if (controller.signal.aborted) return;
          if (e instanceof DOMException && e.name === "AbortError") return;
          if (attempt >= MODELS_RETRY_DELAYS_MS.length) return;
          await delay(MODELS_RETRY_DELAYS_MS[attempt]);
          if (controller.signal.aborted) return;
        }
      }
    })();
    return () => controller.abort();
  }, [loadModels, modelsRefreshKey]);

  useEffect(() => {
    if (!compactResult) return;
    const t = setTimeout(() => setCompactResult(null), 6000);
    return () => clearTimeout(t);
  }, [compactResult]);

  // Pause notice expiry while hovered or focused.
  // The remainingMs/startedAt/oldestId refs implement a true pause-and-resume instead of resetting the 5s timer.
  const [pausedNoticeId, setPausedNoticeId] = useState<string | null>(null);
  const noticeRemainingMsRef = useRef(NOTICE_VISIBLE_MS);
  const noticeTimerStartedAtRef = useRef<number | null>(null);
  const noticeOldestIdRef = useRef<string | null>(null);

  useEffect(() => {
    if (noticeState.visible.length === 0) {
      noticeOldestIdRef.current = null;
      return;
    }
    const exiting = noticeState.visible.find((notice) => notice.exiting);
    if (exiting) {
      const t = setTimeout(() => {
        dispatchNotice({ type: "remove", id: exiting.id });
      }, NOTICE_EXIT_ANIMATION_MS);
      return () => clearTimeout(t);
    }
    const oldest = noticeState.visible[0];
    if (!oldest) return;
    // Oldest visible notice changed; restart the countdown
    if (noticeOldestIdRef.current !== oldest.id) {
      noticeOldestIdRef.current = oldest.id;
      noticeRemainingMsRef.current = NOTICE_VISIBLE_MS;
    }
    if (noticeState.visible.some((notice) => notice.id === pausedNoticeId)) return;
    noticeTimerStartedAtRef.current = Date.now();
    const t = setTimeout(() => {
      dispatchNotice({ type: "mark_oldest_exiting" });
    }, noticeRemainingMsRef.current);
    return () => {
      clearTimeout(t);
      // Accrue the elapsed time so the countdown resumes from the remaining time
      if (noticeTimerStartedAtRef.current !== null) {
        noticeRemainingMsRef.current = Math.max(
          0,
          noticeRemainingMsRef.current - (Date.now() - noticeTimerStartedAtRef.current),
        );
        noticeTimerStartedAtRef.current = null;
      }
    };
  }, [noticeState.visible, pausedNoticeId]);

  const messageKeys = useMemo(
    () => messageRenderKeys(entryIds, messages.length, messageKeyState.aliases, messageKeyState.epoch),
    [entryIds, messages.length, messageKeyState],
  );

  return {
    // State
    data, loading, error, activeLeafId, messages, activeToolResults, entryIds, messageKeys, keyEpoch: messageKeyState.epoch, historyCursor, hasEarlierMessages, earlierTurnCount, streamingStore,
    agentRunning, modelNames, modelList, modelError, modelScopeWarnings, modelThinkingLevels, modelRoles: roleViews, pinnedRoles, activeModelRole, newSessionModel, thinkingLevel,
    effectiveThinkingLevel,
    retryInfo, contextUsage, promptCache, systemPrompt, forkingEntryId,
    isCompacting, compactError, compactResult, currentModel, displayModel, modelSwitching, sessionStats, autoCompactionEnabled,
    slashCommands, slashCommandsLoading, queuedMessages, subagents,
    backgroundJobs, todoPhases,
    notices: noticeState.visible, extensionDialog, queuedExtensionDialogs, extensionCustomUi, hiddenCustomViews, extensionStatuses, extensionWidgets, respondToExtensionUi, sendExtensionCustomInput,
    addNotice,
    setNoticePaused: setPausedNoticeId,
    composerStatus,
    sessionAccent: data?.sessionAccent,
    defaultModel: newSessionDefaultModel,
    agentPhase,
    isNew,
    editEntryId,
    promptAnchorActive,
    showScrollToBottom,
    autoFollowPaused, resumeAutoFollow,
    goalStatus,
    // Refs
    sessionIdRef, eventSourceRef, scrollContainerRef,
    lastUserMsgRef,
    // Actions
    handleSend, handleAbort, handleFork, handleNavigate, handleApplyModelRoles,
    handleCompact, handleSteer, handleFollowUp, handlePromptWithStreamingBehavior, handleAbortCompaction,
    dismissCompactError,
    handleRecallQueue,
    handleBuiltinSlashCommand,
    handleEditContent,
    // Present only while a history edit is pending.
    cancelEdit: editEntryId ? cancelEdit : undefined,
    handleSetDefaultModel, loadTools, loadSlashCommands, setActiveLeafId, setData, setMessages, loadContext,
    scrollToBottom, scrollUserMsgToTop, scrollToMessage,
    dispatch, setAgentRunning, setForkingEntryId,
    bashRunning, pendingBash,
    // Subscriptions
    handleAgentEventRef,
  };
}
