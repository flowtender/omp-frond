/** Places omp settings that carry no SDK UI metadata on frond's settings pages, and lists the ones it leaves out and why. */

import type { SettingTab } from "@oh-my-pi/pi-coding-agent/config/settings-defs";

/** An omp settings page, or frond's own page for namespaces no omp page shows. */
export type CataloguePage = SettingTab | "advanced";

/** Why a setting is written at global scope only: picks the warning shown at its field. */
export type GlobalOnlyKind = "credential" | "path" | "endpoint" | "credentialStore" | "accountSelection" | "privacy" | "unattended";

interface CatalogueGroup {
  page: CataloguePage;
  /** Hides the group unless that condition holds; the names are those `SettingsConfig` evaluates for omp's own fields. */
  condition?: string;
  ids: readonly string[];
}

/**
 * Groups keyed by id. A group sits on the page that already shows its namespace's SDK-documented settings,
 * or on the Advanced page when no omp page does. Its English name and one-sentence description are the
 * `settingsHidden.group.<id>` and `settingsHidden.groupDescription.<id>` messages.
 */
export const CATALOGUE_GROUPS: Record<string, CatalogueGroup> = {
  retryTuning: { page: "model", ids: ["retry.enabled", "retry.baseDelayMs"] },
  anthropicSlowMode: { page: "model", ids: ["providers.anthropic.slowMode"] },
  thinkingBudgets: {
    page: "model",
    ids: ["thinkingBudgets.minimal", "thinkingBudgets.low", "thinkingBudgets.medium", "thinkingBudgets.high", "thinkingBudgets.xhigh", "thinkingBudgets.max"],
  },
  sessionCost: { page: "interaction", ids: ["session.warnCost", "session.maxCost"] },
  compactionTuning: {
    page: "context",
    ids: [
      "compaction.reserveTokens",
      "compaction.summaryMaxTokens",
      "compaction.keepRecentTokens",
      "compaction.autoContinue",
      "compaction.remoteEndpoint",
      "compaction.v2RetainedMessageBudget",
    ],
  },
  branchSummary: { page: "context", ids: ["branchSummary.reserveTokens"] },
  memoriesPipeline: {
    page: "memory",
    ids: [
      "memories.maxRolloutsPerStartup",
      "memories.maxRolloutAgeDays",
      "memories.minRolloutIdleHours",
      "memories.threadScanLimit",
      "memories.maxRawMemoriesForGlobal",
      "memories.stage1Concurrency",
      "memories.stage1LeaseSeconds",
      "memories.stage1RetryDelaySeconds",
      "memories.phase2LeaseSeconds",
      "memories.phase2RetryDelaySeconds",
      "memories.phase2HeartbeatSeconds",
      "memories.rolloutPayloadPercent",
      "memories.phase1InputTokenLimit",
      "memories.fallbackTokenLimit",
      "memories.summaryInjectionTokenLimit",
    ],
  },
  sharpshooter: {
    page: "memory",
    ids: ["sharpshooter.minPromptLength", "sharpshooter.intervalMinutes", "sharpshooter.injectionTokenLimit"],
  },
  autolearn: { page: "memory", condition: "autolearnActive", ids: ["autolearn.minToolCalls"] },
  mnemopi: {
    page: "memory",
    condition: "mnemopiActive",
    ids: [
      "mnemopi.retainEveryNTurns",
      "mnemopi.recallLimit",
      "mnemopi.recallContextTurns",
      "mnemopi.recallMaxQueryChars",
      "mnemopi.injectionTokenLimit",
      "mnemopi.debug",
    ],
  },
  hindsight: {
    page: "memory",
    condition: "hindsightActive",
    ids: [
      "hindsight.bankIdPrefix",
      "hindsight.bankMission",
      "hindsight.retainMission",
      "hindsight.retainEveryNTurns",
      "hindsight.retainOverlapTurns",
      "hindsight.retainContext",
      "hindsight.recallBudget",
      "hindsight.recallMaxTokens",
      "hindsight.recallContextTurns",
      "hindsight.recallMaxQueryChars",
      "hindsight.recallTypes",
      "hindsight.debug",
      "hindsight.requestTimeoutMs",
      "hindsight.reflectTimeoutMs",
      "hindsight.recallTimeoutMs",
      "hindsight.retainTimeoutMs",
      "hindsight.mentalModelMaxRenderChars",
    ],
  },
  findTuning: { page: "tools", ids: ["find.hitThreshold"] },
  launchServices: { page: "tools", ids: ["launch.persist"] },
  backgroundJobs: { page: "tools", ids: ["async.maxJobs"] },
  toolIssueReports: { page: "tools", ids: ["dev.autoqaPush.token", "dev.autoqaConsent"] },
  commitCommand: {
    page: "tools",
    ids: [
      "commit.mapReduceEnabled",
      "commit.mapReduceThreshold",
      "commit.mapBatchTokenBudget",
      "commit.cacheEnabled",
      "commit.cacheTtlDays",
      "commit.changelogMaxDiffChars",
    ],
  },
  spotlightExperiment: {
    page: "tools",
    ids: ["spotlight.experiment.holdout", "spotlight.experiment.scoreFree", "spotlight.experiment.tools"],
  },
  shellExecutable: { page: "shell", ids: ["shellPath"] },
  shellMinimizerTuning: {
    page: "shell",
    ids: [
      "shellMinimizer.settingsPath",
      "shellMinimizer.only",
      "shellMinimizer.except",
      "shellMinimizer.maxCaptureBytes",
      "shellMinimizer.legacyFilters",
    ],
  },
  autoBackground: { page: "shell", ids: ["bash.autoBackground.thresholdMs", "eval.autoBackground.thresholdMs"] },
  searxng: {
    page: "providers",
    ids: [
      "searxng.token",
      "searxng.basicUsername",
      "searxng.basicPassword",
      "searxng.categories",
      "searxng.engines",
      "searxng.language",
      "searxng.safesearch",
    ],
  },
  credentialStore: { page: "providers", ids: ["auth.broker.url", "auth.broker.token", "auth.encrypt"] },
  accountPolicies: { page: "providers", ids: ["auth.accountPolicies"] },
  modelTags: { page: "model", ids: ["modelTags"] },
  imageUrlDestinations: { page: "model", ids: ["images.urls.options", "images.urls.credentials"] },
  editModelVariants: { page: "files", ids: ["edit.modelVariants"] },
  bashInterceptorRules: { page: "shell", ids: ["bashInterceptor.patterns"] },
  judgment: { page: "advanced", ids: ["judgment.attemptTimeoutMs"] },
  auxiliaryModels: { page: "advanced", ids: ["models.noJudge", "models.noSpotlight", "models.offline"] },
  spotlight: {
    page: "advanced",
    ids: ["spotlight.url", "spotlight.model", "spotlight.thinking", "spotlight.timeoutMs"],
  },
  gc: {
    page: "advanced",
    ids: [
      "gc.blobs",
      "gc.archive",
      "gc.wal",
      "gc.coldArchiveAfterDays",
      "gc.retainNewestGlobal",
      "gc.retainNewestPerCwd",
      "gc.stale",
      "gc.staleRetainNewest",
      "gc.staleRetainDays",
      "gc.compress",
      "gc.compressAfterDays",
      "gc.strip",
      "gc.stripAfterDays",
      "gc.autoCompress",
    ],
  },
};

/**
 * Settings that only the global config may hold: a repository's own config must not choose credentials,
 * executables, files, endpoints or consent. The route refuses them at project scope.
 */
export const GLOBAL_ONLY: Record<string, GlobalOnlyKind> = {
  shellPath: "path",
  "shellMinimizer.settingsPath": "path",
  "auth.broker.url": "endpoint",
  "compaction.remoteEndpoint": "endpoint",
  "spotlight.url": "endpoint",
  "auth.broker.token": "credential",
  "dev.autoqaPush.token": "credential",
  "searxng.token": "credential",
  "searxng.basicUsername": "credential",
  "searxng.basicPassword": "credential",
  "auth.encrypt": "credentialStore",
  "images.urls.credentials": "credential",
  "auth.accountPolicies": "accountSelection",
  "dev.autoqaConsent": "privacy",
  "gc.autoCompress": "unattended",
};

/** Settings the SDK registers without UI metadata that frond does not expose, with the reason. */
export const NOT_EXPOSED: Record<string, string> = {
  "statusLine.leftSegments": "terminal-only: segments of the terminal status line",
  "statusLine.rightSegments": "terminal-only: segments of the terminal status line",
  "statusLine.segmentOptions": "terminal-only: options of the terminal status line segments",
  "tui.maxInlineImageColumns": "terminal-only: caps inline images drawn in the terminal",
  "tui.maxInlineImageRows": "terminal-only: caps inline images drawn in the terminal",
  "tui.maxInlineImages": "terminal-only: caps inline images drawn in the terminal",
  "stt.language": "terminal-only: language hint for the terminal's speech-to-text input",
  setupVersion: "bookkeeping: marks omp's first-run setup wizard as completed",
  "compaction.modelThresholdsEnabled": "bookkeeping: omp switches it off for a subagent whose per-agent compaction limit applies",
  shellCommandPrefix: "no reader: forwarded to legacy Pi extensions only; omp's native shell ignores it",
  "memories.enabled": "no reader: legacy flag migrated to `memory.backend`",
};

/**
 * Settings a dedicated editor owns, keyed by editor. The editor supplies its own labels. The Skills editor reads and
 * writes its settings through `GET /api/settings?editor=<id>` and the settings route's PATCH and DELETE, which validate
 * as for any setting; the Agents editor edits one agent's entry at a time through `/api/agents`.
 */
export const EDITOR_SETTINGS: Record<string, readonly string[]> = {
  skills: [
    "skills.enabled",
    "skills.enableClaudeProject",
    "skills.enablePiUser",
    "skills.enablePiProject",
    "skills.enableAgentsUser",
    "skills.enableAgentsProject",
    "skills.customDirectories",
    "skills.ignoredSkills",
    "skills.manualSkills",
    "skills.includeSkills",
  ],
  agents: [
    "task.disabledAgents",
    "task.agentModelOverrides",
    "task.agentPrewalk",
    "task.agentPrewalkAuto",
    "task.agentAdvisor",
    "task.agentSoftRequestBudget",
    "task.agentServiceTierOverrides",
    "task.agentCompactionThresholdOverrides",
    "task.agentAccountPools",
  ],
};

const editorSettings = new Set(Object.values(EDITOR_SETTINGS).flat());

/** Whether a dedicated editor owns `id` and the settings route serves it through `?editor=`. */
export function isEditorSetting(id: string): boolean {
  return editorSettings.has(id);
}

/** Settings with a structured value that another panel edits with its own controls, keyed to that panel. */
export const ASSIGNED_ELSEWHERE: Record<string, string> = {
  "compaction.modelThresholds": "Compaction limits editor in the Model roles panel",
  cycleOrder: "role order control in the Model roles panel",
  disabledProviders: "provider switch in the Models panel",
  modelProviderOrder: "provider order control in the Models panel",
  extensions: "Plugins panel",
  enabledModels: "Models panel (EnabledModelsSection)",
  modelRoles: "Model roles panel",
  modelPresets: "Model roles panel (presets)",
  systemPromptTemplates: "Prompts panel",
  disabledExtensions: "Plugins and Skills panels",
};

export interface CatalogueEntry {
  group: string;
  page: CataloguePage;
  condition?: string;
  globalOnly?: GlobalOnlyKind;
}

const entries = new Map<string, CatalogueEntry>();
for (const [group, { page, condition, ids }] of Object.entries(CATALOGUE_GROUPS)) {
  for (const id of ids) entries.set(id, { group, page, condition, globalOnly: GLOBAL_ONLY[id] });
}

/** Where `id` appears on the settings pages, or `undefined` when the catalogue does not carry it. */
export function catalogueEntry(id: string): CatalogueEntry | undefined {
  return entries.get(id);
}

/** Catalogue ids in page order, the order their fields are listed. */
export function catalogueIds(): IterableIterator<string> {
  return entries.keys();
}

/** The i18n keys for the label and description of catalogue setting `id`. */
export function catalogueKeys(id: string) {
  return { label: `settingsHidden.${id}.label`, description: `settingsHidden.${id}.description` };
}
