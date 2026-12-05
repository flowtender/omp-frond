/** Structural view of omp's AgentSession. */

import type { EffectiveExtensionRoots } from "@oh-my-pi/pi-coding-agent/capability/types";
import type {
  AgentSessionEvent,
  ExtensionUISelectItem,
  SessionManager,
  Settings,
  SlashCommandInfo as OmpSlashCommandInfo,
} from "@oh-my-pi/pi-coding-agent";
import type { ExtensionTheme } from "@oh-my-pi/pi-coding-agent/extensibility/extensions/render-types";
import type { AsyncJobManagerApi } from "@oh-my-pi/pi-coding-agent/async";
import type { AsyncJobSnapshot } from "@oh-my-pi/pi-coding-agent/session/agent-session-types";
import type { CompactOptions } from "@oh-my-pi/pi-coding-agent/extensibility/extensions/types";
import type { GoalModeState } from "@oh-my-pi/pi-coding-agent/goals/state";
import type { FormDialogAnswer } from "./form-dialog";
import type { Goal } from "@oh-my-pi/pi-coding-agent/tools/details/goal";
import type { PromptCacheStatus } from "@oh-my-pi/pi-coding-agent/modes/view-model/status-line/host";
import type { ExtensionAskDialogQuestion, ExtensionAskDialogResult, TodoPhase } from "./types";


export interface ContextUsage {
  percent: number | null;
  contextWindow: number;
  tokens: number | null;
}

export type SlashCommandSource = "builtin" | "extension" | "prompt" | "skill" | "custom" | "mcp_prompt" | "file";

export interface SlashCommandInfo {
  name: string;
  aliases?: string[];
  description?: string;
  input?: { hint: string };
  subcommands?: Array<{ name: string; description?: string; usage?: string }>;
  source: SlashCommandSource;
  /** Whether the command takes text after its name; unset means it may. */
  allowArgs?: boolean;
  location?: "user" | "project" | "path";
  path?: string;
  /**
   * Builtin palette entries only: Enter submits them while a run is active.
   * Extension- and file-sourced commands never set it, so they keep needing a
   * second Enter mid-stream.
   */
  availableWhileStreaming?: boolean;
  /**
   * Builtin palette entries only: omp implements the command in its TUI alone,
   * so typing it is refused (lib/slash-dispositions.ts).
   */
  notImplemented?: true;
}

export interface ModelLike {
  id: string;
  provider: string;
  name?: string;
}

export interface ToolInfo {
  name: string;
  description: string;
}

export interface ToolEntry {
  name: string;
  description: string;
  active: boolean;
  /** Enabled but not declared at the top level (bash commands or eval/codemode tools). */
  declarationHidden?: boolean;
  parameters?: Record<string, unknown>;
  promptGuidelines?: string[];
}

export interface NavigateTreeResult {
  editorText?: string;
  cancelled: boolean;
  aborted?: boolean;
}

/** A label and value omp formats for its `/session` panel, in English. */
export interface SessionInfoRow {
  label: string;
  value: string;
  /** Draws the value in the warning colour, as omp does. */
  tone?: "warning";
}

/** The panel rows of omp's `/session` that the stats lack (lib/session-info.ts). */
export interface SessionInfoDetails {
  /** Folder behind the session's `local://` URLs. */
  localRoot: string;
  /** Builds that wrote the session, numbered from 1; omp leaves out the middle ones of a long history. */
  builds: Array<{ n: number; label: string }>;
  /** The build running now, when it is not the newest one recorded. */
  runningBuild?: string;
  modes: SessionInfoRow[];
  /** Empty without a model. */
  provider: SessionInfoRow[];
  /** Empty without a prompt-cache report. */
  promptCache: SessionInfoRow[];
}

export interface SessionStatsInfo {
  sessionFile?: string;
  sessionId: string;
  sessionName?: string;
  userMessages: number;
  assistantMessages: number;
  toolCalls: number;
  toolResults: number;
  totalMessages: number;
  tokens: {
    input: number;
    output: number;
    cacheRead: number;
    cacheWrite: number;
    total: number;
  };
  cost: number;
  contextUsage?: ContextUsage;
  /** Estimated active time across all entries in the session file. */
  totalActiveMs?: number;
  premiumRequests?: number;
  credits?: { cost: number; committedCost: number; acuCost: number };
  /** Server-reported AI credits in nano-AIU (1e9 = 1 credit); `unknownCalls` makes it a lower bound. */
  aiu?: { nano: number; unknownCalls: number };
  /** Concrete model ids that served the replies, with turn counts. */
  routedModels?: Record<string, number>;
  /** Failed edits by omp's `errorKind`. */
  editRejections?: Record<string, number>;
  /** Present on a worker answer; the client's own estimate has none. */
  details?: SessionInfoDetails;
}

/** Where a slash command came from, in the shape the browser consumes. */
export type SlashCommandOrigin = Pick<OmpSlashCommandInfo, "location" | "path">;

interface PromptTemplateLike {
  name: string;
  description?: string;
  source?: string;
}

interface SkillLike {
  name: string;
  description?: string;
  source?: string;
  filePath?: string;
}

interface ExtensionRunnerLike {
  getRegisteredCommands(reserved?: ReadonlySet<string>): Array<{
    name: string;
    description?: string;
  }>;
  getExtensionPaths?(): string[];
  emit?(event: { type: "session_shutdown"; reason: "quit" }): Promise<unknown>;
  setUIContext?(uiContext?: unknown, mode?: "tui" | "rpc" | "json" | "print"): void;
  /** Present on SDK runners whose host wires actions through the shared initializer. */
  initialize?: unknown;
  getCommand?(name: string): { handler: (ctx: unknown) => unknown } | undefined;
  createCommandContext?(): unknown;
  emitError?(error: { extensionPath?: string; event?: string; error: string; stack?: string }): void;
}

type DialogOptionsLike = {
  signal?: AbortSignal;
  timeout?: number;
};

type WidgetOptionsLike = {
  placement?: "aboveEditor" | "belowEditor";
};

export interface ExtensionUiContextLike {
  readonly timeoutStartsOnPresentation?: boolean;
  askDialog?(questions: ExtensionAskDialogQuestion[], opts?: DialogOptionsLike): Promise<ExtensionAskDialogResult | undefined>;
  formDialog?(html: string, opts?: DialogOptionsLike): Promise<FormDialogAnswer | undefined>;
  select(title: string, options: ExtensionUISelectItem[], opts?: DialogOptionsLike): Promise<string | undefined>;
  confirm(title: string, message: string, opts?: DialogOptionsLike): Promise<boolean>;
  input(title: string, placeholder?: string, opts?: DialogOptionsLike): Promise<string | undefined>;
  editor(title: string, prefill?: string, opts?: DialogOptionsLike): Promise<string | undefined>;
  notify(message: string, type?: "info" | "warning" | "error"): void;
  onTerminalInput(): () => void;
  setStatus(key: string, text: string | undefined): void;
  setWorkingMessage(message?: string): void;
  setWorkingVisible(visible: boolean): void;
  setWorkingIndicator(options?: { frames?: string[]; intervalMs?: number }): void;
  setHiddenThinkingLabel(label?: string): void;
  setWidget(key: string, content: string[] | ((...args: never[]) => unknown) | undefined, options?: WidgetOptionsLike): void;
  setFooter(factory: unknown): void;
  setHeader(factory: unknown): void;
  setTitle(title: string): void;
  custom<T = unknown>(...args: unknown[]): Promise<T>;
  pasteToEditor(text: string): void;
  setEditorText(text: string): void;
  getEditorText(): string;
  addAutocompleteProvider(): void;
  readonly theme: ExtensionTheme;
  getAllThemes(): unknown[];
  getTheme(name: string): undefined;
  setTheme(theme: unknown): { success: boolean; error?: string };
  getToolsExpanded(): boolean;
  setToolsExpanded(expanded: boolean): void;
}

/** What omp-frond reads of an MCP server's config to find the values an error message may quote. */
export interface McpServerConfigLike {
  command?: string;
  args?: readonly string[];
  url?: string;
  env?: Readonly<Record<string, string>>;
  headers?: Readonly<Record<string, string>>;
  oauth?: { clientSecret?: string };
}

export interface McpServerSummaryLike {
  name: string;
  transport: "stdio" | "http" | "sse";
  status: "connected" | "connecting" | "disconnected";
  /** Registry names of the server's tools, sorted. */
  tools: string[];
  /** Newest connect failure, unmasked. */
  error?: string;
}

/** Structural view of the `MCPManager` that `createAgentSession()` returns for a session that owns its MCP connections. */
export interface McpManagerLike {
  listServers(): McpServerSummaryLike[];
  getServerConfig(name: string): McpServerConfigLike | undefined;
  getBuiltinDrops(): ReadonlyMap<string, { reason: string }>;
  restartServer(name: string): Promise<McpServerSummaryLike>;
}

/**
 * Structural view of omp's `AgentSession`, narrowed to what omp-frond drives.
 *
 * Keeping this structural (rather than importing the class) means an SDK bump
 * that widens an unrelated signature does not ripple through the app; only the
 * members listed here are contractual.
 */
export interface AgentSessionLike {
  readonly sessionId: string;
  readonly sessionFile: string | undefined;
  readonly isStreaming: boolean;
  readonly isCompacting: boolean;
  readonly autoCompactionEnabled: boolean;
  readonly autoRetryEnabled: boolean;
  readonly model: ModelLike | undefined;
  readonly modelRegistry: {
    find: (provider: string, modelId: string) => ModelLike | undefined;
    getAll: () => ModelLike[];
    getAvailable: () => ModelLike[];
    refresh: (strategy?: string) => Promise<unknown>;
  };
  readonly sessionManager: SessionManager;
  readonly settings: Settings;
  readonly agent: { state?: { systemPrompt?: string | string[]; thinkingLevel?: string; tools?: ReadonlyArray<{ name: string; description: string }> } };
  /** The session-level system prompt the SDK renders from its current options. */
  readonly systemPrompt?: string;
  /** Shell/project settings the SDK exposes to its host. */
  readonly settingsManager?: {
    getShellPath?: () => string | undefined;
    setProjectTrusted?: (trusted: boolean) => void;
  };
  readonly extensionRunner: ExtensionRunnerLike | undefined;
  readonly promptTemplates: readonly PromptTemplateLike[];
  readonly skills: readonly SkillLike[];

  readonly bindExtensions?: unknown;
  reload(options?: { beforeSessionStart?: () => void | Promise<void> }): Promise<void>;
  refreshSkills?(): Promise<void>;
  /** Rediscovers skills and file slash commands, rebuilds the system prompt and notifies command-metadata listeners; what omp's `/reload-plugins` runs. */
  refreshSkillsAndCommands?(): Promise<void>;
  /** The extension roots the session's discovery runs against; task-agent discovery takes the same value. */
  readonly effectiveExtensionRoots?: EffectiveExtensionRoots;
  /** Reconnects the session's own MCP servers against the current config files and rebinds their tools; undefined when the session shares or disables MCP. */
  reloadMCPServers?(): Promise<{ errors: ReadonlyMap<string, string> } | undefined>;
  refreshBaseSystemPrompt?(): Promise<void>;
  /** Replaces the title-generation prompt the session was created with; `undefined` returns it to omp's bundled one. */
  setTitleSystemPrompt?(prompt: string | undefined): void;
  /** The context files and skills omp built into the system prompt; absent before the first build. */
  readonly systemPromptSources?: { readonly sources: ReadonlyArray<{ kind: "instruction-files" | "skills"; label: string; path?: string }> };
  subscribe(listener: (event: AgentSessionEvent) => void): () => void;
  prompt(text: string, options?: {
    images?: Array<{ type: "image"; data: string; mimeType: string }>;
    streamingBehavior?: "steer" | "followUp";
    userInitiated?: boolean;
    source?: string;
    /** pi SDK: called once the submission passes synchronous preflight. */
    preflightResult?: (disposition?: unknown) => void;
    /** omp SDK: called once the submission is admitted (turn setup or command route). */
    onPromptAdmitted?: () => void;
  }): Promise<boolean>;
  abort(options?: { reason?: string }): Promise<void>;
  executeBash(
    command: string,
    onChunk?: (chunk: string) => void,
    options?: { excludeFromContext?: boolean; operations?: unknown },
  ): Promise<{ output: string; exitCode?: number; cancelled?: boolean; truncated?: boolean; fullOutputPath?: string }>;
  abortBash(): void;
  readonly isBashRunning: boolean;
  readonly asyncJobManager?: Pick<AsyncJobManagerApi, "getRunningJobs" | "onJobsChanged">;
  getAsyncJobSnapshot?(): AsyncJobSnapshot | null;
  /** omp's live todo list; absent on SDKs without a todo tracker. */
  getTodoPhases?(): TodoPhase[];
  setModel(model: ModelLike, role?: string, options?: { selector?: string; thinkingLevel?: string; persist?: boolean }): Promise<{ switched: boolean }>;
  resolveRoleModel(role: string): ModelLike | undefined;
  resolveRoleModelWithThinking(role: string): { model: ModelLike | undefined; thinkingLevel?: string; explicitThinkingLevel: boolean };
  navigateTree(targetId: string, options?: { summarize?: boolean; requireIdle?: boolean }): Promise<NavigateTreeResult>;
  branch(entryId: string): Promise<{ cancelled: boolean }>;
  setThinkingLevel(level: string | undefined, persist?: boolean): void;
  configuredThinkingLevel(): string | undefined;
  compact(customInstructions?: string, options?: CompactOptions): Promise<unknown>;
  getSessionStats(): Omit<SessionStatsInfo, "sessionName">;
  getLastAssistantText(): string | undefined;
  setAutoCompactionEnabled(enabled: boolean): void;
  setAutoRetryEnabled(enabled: boolean): void;
  steer(text: string, images?: Array<{ type: "image"; data: string; mimeType: string }>): Promise<void>;
  followUp(text: string, images?: Array<{ type: "image"; data: string; mimeType: string }>): Promise<void>;
  readonly queuedMessageCount: number;
  getQueuedMessages(): { steering: readonly string[]; followUp: readonly string[] };
  clearQueue(): { steering: unknown[]; followUp: unknown[] };
  getAllToolNames(): string[];
  /** Every registered tool with the file or MCP server it came from. */
  getAllToolInfos?(): Array<{ name: string; sourceInfo?: { path?: string }; mcpServerName?: string }>;
  getToolByName(name: string): { name: string; description?: string } | undefined;
  getActiveToolNames(): string[];
  /** Entries of tools mounted as bash commands, listed after the active set by `/tools`. */
  getToolCommandEntries?(): ReadonlyArray<{ name: string; summary: string }>;
  getEnabledToolNames(): string[];
  setActiveToolsByName(names: string[]): Promise<void>;
  abortCompaction(): void;
  getPlanModeState?(): {
    enabled: boolean;
    planFilePath: string;
    workflow?: "parallel" | "sequential";
    reentry?: boolean;
  } | undefined;
  setPlanModeState?(state: {
    enabled: boolean;
    planFilePath: string;
    workflow?: "parallel" | "sequential";
    reentry?: boolean;
  } | undefined): void;
  setPlanProposalHandler?(handler: ((title: string) => Promise<{
    content: Array<{ type: "text"; text: string }>;
    details?: unknown;
  }>) | null): void;
  preparePlanForReview?(title: string): Promise<{
    content: Array<{ type: "text"; text: string }>;
    details?: { planFilePath?: string; title?: string; planExists?: boolean };
  }>;
  setPlanReferencePath?(path: string): void;
  getContextUsage(): { tokens: number; contextWindow: number; percent: number } | undefined;
  /** What the next request finds in the prompt cache; undefined without a warmer or a cached reply. */
  getPromptCacheStatus?(nowMs?: number, nextTokens?: number): PromptCacheStatus | undefined;
  dispose?(options?: { keepAlive?: boolean }): Promise<void>;

  // Goal mode. omp drives these from the TUI only, so omp-frond reproduces that
  // half itself (see lib/goal-mode.ts) on top of the same GoalRuntime.
  readonly goalRuntime: GoalRuntimeLike;
  getGoalModeState?(): GoalModeState | undefined;
  setGoalModeState?(state: GoalModeState | undefined): void;
  sendGoalModeContext(options?: { deliverAs?: "steer" | "followUp" | "nextTurn" }): Promise<void>;
  promptCustomMessage(
    message: { customType: string; content: string; display?: boolean; attribution?: "user" | "agent" },
    options?: { streamingBehavior?: "steer" | "followUp" },
  ): Promise<void>;
}

/** The subset of omp's `GoalRuntime` omp-frond drives. */
export interface GoalRuntimeLike {
  createGoal(input: { objective: string; tokenBudget?: number }): Promise<GoalModeState>;
  replaceGoal(input: { objective: string; tokenBudget?: number }): Promise<GoalModeState>;
  resumeGoal(): Promise<GoalModeState>;
  pauseGoal(): Promise<GoalModeState | undefined>;
  dropGoal(): Promise<Goal | undefined>;
  onThreadResumed(options?: { preserveActiveGoal?: boolean }): Promise<GoalModeState | undefined>;
  onBudgetMutated(newBudget: number | undefined): Promise<GoalModeState | undefined>;
  buildContinuationPrompt(): string | undefined;
  clearAccounting(): void;
}

/** What `GoalModeController` needs from a session; `AgentSessionLike` satisfies it. */
export type GoalModeSession = Pick<
  AgentSessionLike,
  | "isStreaming"
  | "sessionManager"
  | "settings"
  | "goalRuntime"
  | "getGoalModeState"
  | "setGoalModeState"
  | "sendGoalModeContext"
  | "getEnabledToolNames"
  | "setActiveToolsByName"
  | "getPlanModeState"
>;

/** Goal state as the browser sees it. */
export interface GoalStatusInfo {
  objective: string;
  status: string;
  enabled: boolean;
  tokensUsed: number;
  tokenBudget?: number;
  timeUsedSeconds: number;
}
