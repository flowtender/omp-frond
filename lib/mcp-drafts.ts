/**
 * Keeps MCP server edits that are unsaved or invalid in this browser's localStorage, per scope and project folder, so closing Settings does not lose them.
 * Best-effort: privacy mode or quota errors leave drafts unheld. Values are stored as typed, including any secrets in them.
 */

export interface McpDraft {
  name: string;
  json: string;
  /** True for a server that is not in the config file yet. */
  added?: true;
}

export type McpDraftScope = "user" | "project";

interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

const STORAGE_PREFIX = "frond:mcp-drafts:v1:";
/** Entries beyond this many are not read back. */
const MAX_DRAFTS = 50;
const SAVED_PREFIX = "saved:";
const NEW_PREFIX = "new:";

function getBrowserStorage(): StorageLike | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

function storageKey(scope: McpDraftScope, cwd: string | null | undefined): string {
  return `${STORAGE_PREFIX}${scope}:${scope === "project" ? cwd ?? "" : ""}`;
}

/** The key of the draft that edits the saved server `name`. */
export function savedDraftKey(name: string): string {
  return `${SAVED_PREFIX}${name}`;
}

/** A key for a draft of a server that is not in the config file yet. */
export function newDraftKey(): string {
  return `${NEW_PREFIX}${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
}

function cleanDraft(key: string, value: unknown): McpDraft | null {
  if (key === "__proto__" || (!key.startsWith(SAVED_PREFIX) && !key.startsWith(NEW_PREFIX))) return null;
  if (!value || typeof value !== "object") return null;
  const { name, json, added } = value as Record<string, unknown>;
  if (typeof name !== "string" || typeof json !== "string") return null;
  if (key.startsWith(NEW_PREFIX) !== (added === true)) return null;
  return added === true ? { name, json, added: true } : { name, json };
}

/** The drafts held for a scope; a malformed save reads as none. */
export function loadMcpDrafts(
  scope: McpDraftScope,
  cwd: string | null | undefined,
  storage: StorageLike | null = getBrowserStorage(),
): Record<string, McpDraft> {
  if (!storage) return {};
  try {
    const raw = storage.getItem(storageKey(scope, cwd));
    const parsed: unknown = raw ? JSON.parse(raw) : null;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    const drafts: Record<string, McpDraft> = {};
    for (const [key, value] of Object.entries(parsed).slice(0, MAX_DRAFTS)) {
      const draft = cleanDraft(key, value);
      if (draft) drafts[key] = draft;
    }
    return drafts;
  } catch {
    return {};
  }
}

/** Replaces the drafts held for a scope; an empty set removes the entry. */
export function saveMcpDrafts(
  scope: McpDraftScope,
  cwd: string | null | undefined,
  drafts: Readonly<Record<string, McpDraft>>,
  storage: StorageLike | null = getBrowserStorage(),
): void {
  if (!storage) return;
  try {
    if (Object.keys(drafts).length === 0) storage.removeItem(storageKey(scope, cwd));
    else storage.setItem(storageKey(scope, cwd), JSON.stringify(drafts));
  } catch {
    // Held in memory for this session only.
  }
}

/** Why `json` cannot be one server's configuration, or null when it can. */
export function mcpDraftProblem(json: string): string | null {
  try {
    const value: unknown = JSON.parse(json);
    return value && typeof value === "object" && !Array.isArray(value) ? null : "it must be one JSON object";
  } catch (error) {
    return error instanceof Error ? error.message : "it is not valid JSON";
  }
}
