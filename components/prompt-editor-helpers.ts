/** Decides the Prompts editor's tab order, tab states, new-tab candidates and save confirmations from the block lists the server returns. */

import type { PromptBaseSource, PromptBlockView, PromptCandidate, PromptCandidateState, PromptTemplateEntry } from "@/lib/api-types";

/** The directory names omp reads `SYSTEM.md` and `SYSTEM_TEMPLATE.md` from besides the agent directory. */
const BASE_CONFIG_DIR_NAMES: Record<string, true> = { ".omp": true, ".agent": true, ".agents": true };

const NEW_FILE_OF_BLOCK = { append: "APPEND_SYSTEM.md", title: "TITLE_SYSTEM.md" } as const;

export type PromptNewFile = "SYSTEM.md" | "SYSTEM_TEMPLATE.md";

/**
 * What the editor shows and saves for one tab: the server's candidate, a file nobody has written yet, a
 * model template, or omp's bundled prompt. `pattern` marks a template tab and `editable: false` one the editor
 * must not write. `matchesModel` marks the template whose pattern the open chat's model matches in the global
 * map, whether or not the chat uses it. `bundled` marks omp's own prompt, which is read-only.
 */
export type PromptTab = PromptCandidate & { pattern?: string; editable?: boolean; matchesModel?: boolean; bundled?: true };

/** Selection identity of a tab: a template's pattern, because two patterns can name one file; otherwise its path. */
export function tabKeyOf(tab: Pick<PromptTab, "path" | "pattern">): string {
  return tab.pattern ?? tab.path;
}

/** The text typed into a tab, with the hash the file had when typing began, which the save sends so a change made meanwhile is caught. */
export interface PromptDraft {
  content: string;
  baseHash: string | null;
}

/** Drafts by file path, so two template tabs that name one file share their text. */
export type PromptDrafts = Record<string, PromptDraft>;

/** `drafts` once the tab's text became `value`; a draft equal to the loaded text is dropped. */
export function draftsAfterEdit(drafts: PromptDrafts, tab: Pick<PromptTab, "path" | "content" | "hash">, value: string): PromptDrafts {
  const next = { ...drafts };
  const held = drafts[tab.path];
  if (value === tab.content) delete next[tab.path];
  // A draft begun on a missing file holds `null`, which the save still has to send as the hash to check against.
  else next[tab.path] = { content: value, baseHash: held ? held.baseHash : tab.hash };
  return next;
}

/**
 * `drafts` once the server stored `submitted` for `path` with `savedHash`. Text typed while the request was
 * pending stays a draft, now based on the saved version; a draft equal to what was saved is dropped.
 */
export function draftsAfterSave(drafts: PromptDrafts, path: string, submitted: string, savedHash: string): PromptDrafts {
  const held = drafts[path];
  if (!held) return drafts;
  const next = { ...drafts };
  if (held.content === submitted) delete next[path];
  else next[path] = { ...held, baseHash: savedHash };
  return next;
}

/** Paths come from a Windows or a POSIX worker, so both separators count. */
function segments(filePath: string): string[] {
  return filePath.split(/[\\/]+/).filter(Boolean);
}

function isAbsolute(filePath: string): boolean {
  return filePath.startsWith("/") || filePath.startsWith("\\\\") || /^[a-zA-Z]:[\\/]/.test(filePath);
}

function sameLocation(a: string, b: string): boolean {
  const left = segments(a);
  const right = segments(b);
  return left.length === right.length && left.every((part, index) => part === right[index]);
}

export function fileNameOf(filePath: string): string {
  return segments(filePath).at(-1) ?? "";
}

function directoryNameOf(filePath: string): string {
  return fileNameOf(filePath.replace(/[\\/]+$/, ""));
}

function joinPath(directory: string, file: string): string {
  const separator = directory.includes("\\") && !directory.includes("/") ? "\\" : "/";
  return `${directory.replace(/[\\/]+$/, "")}${separator}${file}`;
}

function parentOf(filePath: string): string {
  return filePath.replace(/[\\/]+$/, "").replace(/[\\/][^\\/]*$/, "");
}

/** The tab a block opens on: the one in effect, else the first. */
export function initialTabKey(tabs: readonly PromptTab[]): string | undefined {
  const opening = tabs.find((tab) => tab.state === "winner") ?? tabs[0];
  return opening && tabKeyOf(opening);
}

/** Stands in for a file path in tab selection and drafts: no real file has this name. */
export const BUNDLED_TAB_PATH = "omp:bundled";

/**
 * Whether omp's own prompt is in effect. A file that wins replaces it. Otherwise it is in effect, unless a model
 * template could replace it: the open chat says whether one did, and without a chat the answer is `open`.
 */
export function bundledState(winnerPath: string | null, hasModelTemplates: boolean, chatBase?: PromptBaseSource): PromptCandidateState {
  if (winnerPath) return "superseded";
  if (chatBase) return chatBase.kind === "bundled" ? "winner" : "superseded";
  return hasModelTemplates ? "open" : "winner";
}

/** The read-only tab that shows omp's own prompt. */
export function bundledTab(content: string, state: PromptCandidateState): PromptTab {
  return { path: BUNDLED_TAB_PATH, level: "user", kind: "text", providerId: "native", providerName: "OMP", exists: true, content, hash: null, state, editable: false, bundled: true };
}

/** Tab colours: highlight for the file in effect, grey for one another file overrides, white for an empty candidate. */
export function tabTone(state: PromptCandidateState): "highlight" | "grey" | "white" {
  return state === "winner" ? "highlight" : state === "superseded" ? "grey" : "white";
}

/** A template draft is rendered with live context; every other file is literal text. */
export function previewKindOf(filePath: string): "text" | "template" {
  return fileNameOf(filePath) === "SYSTEM_TEMPLATE.md" ? "template" : "text";
}

/** omp sends a blank system prompt for a whitespace-only `SYSTEM.md`; every other empty or blank file is skipped or harmless. */
export function needsBlankPromptConfirmation(filePath: string, content: string): boolean {
  return fileNameOf(filePath) === "SYSTEM.md" && content.length > 0 && content.trim().length === 0;
}

/** Why a typed directory cannot hold this block's file, or `null`: the rule `PUT /api/prompt-files` enforces. */
export function typedDirectoryProblem(block: PromptBlockView, directory: string): "relative" | "unread" | null {
  if (!isAbsolute(directory)) return "relative";
  if (block.scopes.some((scope) => sameLocation(scope.dir, directory))) return null;
  return block.id === "base" && BASE_CONFIG_DIR_NAMES[directoryNameOf(directory)] ? null : "unread";
}

/** The file a "+" tab for `directory` writes: the block's own file, or for the base block the chosen kind. */
export function newFilePath(block: PromptBlockView, directory: string, baseFile: PromptNewFile): string {
  return joinPath(directory, block.id === "base" ? baseFile : NEW_FILE_OF_BLOCK[block.id]);
}

/** The block's tab for `filePath`: the existing candidate, or an empty one when nobody has written the file yet. */
export function tabForFile(block: PromptBlockView, filePath: string): PromptTab {
  const existing = block.candidates.find((candidate) => sameLocation(candidate.path, filePath));
  if (existing) return existing;
  const scope = block.scopes.find((item) => sameLocation(item.dir, parentOf(filePath)));
  return {
    path: filePath,
    level: scope?.level ?? "project",
    kind: previewKindOf(filePath),
    providerId: "native",
    providerName: "OMP",
    exists: false,
    content: "",
    hash: null,
    state: "open",
  };
}

/**
 * The pattern omp applies to `modelString` (`provider/id`): the longest one the name contains, compared
 * case-insensitively, the first listed of equal length.
 */
export function matchingTemplatePattern(patterns: readonly string[], modelString: string | undefined): string | undefined {
  if (!modelString) return undefined;
  const lower = modelString.toLowerCase();
  let best: string | undefined;
  for (const pattern of patterns) {
    if (lower.includes(pattern.toLowerCase()) && (best === undefined || pattern.length > best.length)) best = pattern;
  }
  return best;
}

/**
 * One tab per template entry. The entry is `winner` only when the open chat's base prompt was built from that
 * pattern and file (`base`); a pattern that merely matches the chat's model in the global map is `matchesModel`.
 */
export function templateTabs(entries: readonly PromptTemplateEntry[], matchingPattern: string | undefined, base: PromptBaseSource | undefined): PromptTab[] {
  return entries.map((entry) => ({
    path: entry.path,
    level: "user",
    kind: "template",
    providerId: "native",
    providerName: "OMP",
    exists: entry.exists,
    content: entry.content,
    hash: entry.hash,
    state: base?.kind === "model-template" && base.pattern === entry.pattern && sameLocation(base.path, entry.path) ? "winner" : "open",
    pattern: entry.pattern,
    editable: entry.editable,
    matchesModel: entry.pattern === matchingPattern,
  }));
}

/** Describes where a chat's base prompt came from, for the inspector and the templates view. */
export function baseSourceText(base: PromptBaseSource, translate: (key: string, params?: Record<string, string | number>) => string): string {
  if (base.kind === "file") return translate("system.baseFile", { file: base.path });
  if (base.kind === "model-template") return translate("system.baseModelTemplate", { file: base.path, pattern: base.pattern });
  if (base.fallback) return translate(`system.baseFallback.${base.fallback.reason}`, { file: base.fallback.path });
  return translate("system.baseBundled");
}

/** Why omp ignores a template file, or `null` when it applies. */
export function templateFileProblem(tab: Pick<PromptTab, "exists" | "content">): "missing" | "empty" | null {
  if (!tab.exists) return "missing";
  return tab.content.trim() === "" ? "empty" : null;
}

/** The file name the add form proposes for a pattern: lowercase, with every other character run replaced by `-`. */
export function suggestedTemplateFileName(pattern: string): string {
  const stem = pattern.toLowerCase().replace(/[^a-z0-9._-]+/g, "-").replace(/^[-.]+|-+$/g, "");
  return `${stem || "template"}.md`;
}
