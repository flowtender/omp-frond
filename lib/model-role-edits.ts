/** Pure logic of the composer's preset widget: the role table's cells, the pending edits over them, and the command that applies them. */

import type { ModelPresetView, ModelRoleAssignment, ModelRoleModelRef } from "./api-types";

export const THINKING_CHOICES = ["auto", "off", "minimal", "low", "medium", "high", "xhigh", "max"] as const;
export type ThinkingChoice = (typeof THINKING_CHOICES)[number];

/** The levels a role selector's `:level` suffix can carry; `auto` is the absence of a suffix. */
const SUFFIX_LEVELS: ReadonlySet<string> = new Set(THINKING_CHOICES.filter((level) => level !== "auto"));

export function asThinkingChoice(value: unknown): ThinkingChoice | null {
  return typeof value === "string" && (THINKING_CHOICES as readonly string[]).includes(value) ? value as ThinkingChoice : null;
}

/** The role snapshot a chat pins: what a `model-roles` session entry holds. */
export interface ChatRolesSnapshot {
  /** The preset the roles were copied from; absent for a hand-edited ("custom") set. */
  presetName?: string;
  modelRoles: Record<string, string>;
  defaultThinkingLevel?: string;
}

/** What a role runs: a model and its thinking level. `auto` leaves the level to the chat's default. */
export interface RoleCell {
  provider: string;
  modelId: string;
  level: ThinkingChoice;
}

/** One line of the widget's table: a visible role and what it runs now. */
export interface RoleRow {
  role: string;
  tag: string;
  name: string;
  /** omp's theme token for the role, e.g. `warning`. */
  color?: string;
  current: RoleCell;
  /** Set when the role has no selector and runs its fallback; `role` names the role it falls back to, when known. */
  inherited?: { role?: string };
}

/** The role's `:level` suffix, or `auto` when its selector carries none. */
export function levelOfSelector(selector: string | undefined): ThinkingChoice {
  const colon = selector?.lastIndexOf(":") ?? -1;
  const suffix = colon >= 0 ? selector!.slice(colon + 1) : "";
  return SUFFIX_LEVELS.has(suffix) ? suffix as ThinkingChoice : "auto";
}

/** `provider/modelId`, with `:level` unless the level is `auto`. */
export function formatCellSelector(cell: RoleCell): string {
  return `${cell.provider}/${cell.modelId}${cell.level === "auto" ? "" : `:${cell.level}`}`;
}

export function sameCell(a: RoleCell | null | undefined, b: RoleCell | null | undefined): boolean {
  if (!a || !b) return !a && !b;
  return a.provider === b.provider && a.modelId === b.modelId && a.level === b.level;
}

function cellOfRef(ref: ModelRoleModelRef | undefined): RoleCell | null {
  return ref ? { provider: ref.provider, modelId: ref.modelId, level: asThinkingChoice(ref.thinkingLevel) ?? "auto" } : null;
}

function cellOfPreset(preset: ModelPresetView, role: string): RoleCell | null {
  const resolved = preset.resolved[role];
  const slash = resolved?.indexOf("/") ?? -1;
  if (!resolved || slash <= 0) return null;
  return { provider: resolved.slice(0, slash), modelId: resolved.slice(slash + 1), level: levelOfSelector(preset.modelRoles[role]) };
}

/**
 * The widget's rows: omp's chat roles in omp's order, minus the hidden ones and
 * those with no model to show. An unset role shows the model its fallback runs.
 * `live` is what the chat runs on now, which is the truth for its active role
 * whatever the role's own selector resolves to.
 */
export function buildRoleRows(views: readonly ModelRoleAssignment[], live?: { role: string | null; cell: RoleCell | null }): RoleRow[] {
  const rows: RoleRow[] = [];
  for (const view of views) {
    if (view.hidden || view.section !== "chat") continue;
    const inherited = !view.selector;
    const resolved = cellOfRef(inherited ? view.fallback?.model : view.resolved);
    const current = live?.cell && view.role === live.role ? live.cell : resolved;
    if (!current) continue;
    rows.push({
      role: view.role, tag: view.tag ?? view.role.toUpperCase(), name: view.name, ...(view.color ? { color: view.color } : {}), current,
      ...(inherited ? { inherited: view.fallback?.role ? { role: view.fallback.role } : {} } : {}),
    });
  }
  return rows;
}

/** Every configured role's selector, as the chat resolves them now. */
export function selectorsOfViews(views: readonly ModelRoleAssignment[]): Record<string, string> {
  const selectors: Record<string, string> = {};
  for (const view of views) if (view.selector) selectors[view.role] = view.selector;
  return selectors;
}

/**
 * The changes waiting for Apply. `preset` fills every role's selected cell from
 * that preset; `edits` are hand changes over it (or over the chat's own roles,
 * with no preset), `null` clearing the role; `activeRole` is the role to switch to.
 */
export interface PendingRoles {
  preset: string | null;
  edits: Readonly<Record<string, RoleCell | null>>;
  activeRole: string | null;
}

export const NO_PENDING: PendingRoles = { preset: null, edits: {}, activeRole: null };

/** What the widget's table reads to resolve the selected column. */
export interface RoleEditContext {
  views: readonly ModelRoleAssignment[];
  rows: readonly RoleRow[];
  snapshot: ChatRolesSnapshot | null;
  presets: readonly ModelPresetView[];
  /** The role the chat runs on now. */
  activeRole: string;
}

function pendingPreset(ctx: Pick<RoleEditContext, "presets">, pending: PendingRoles): ModelPresetView | undefined {
  return pending.preset ? ctx.presets.find((preset) => preset.name === pending.preset && !preset.invalid) : undefined;
}

/**
 * The role's pending cell: `undefined` when nothing is pending for it, `null`
 * when the pending change clears it. A preset that leaves out a role the chat
 * does not set changes nothing for it: the role keeps running its fallback.
 */
export function selectedCell(ctx: Pick<RoleEditContext, "presets" | "rows">, pending: PendingRoles, role: string): RoleCell | null | undefined {
  if (Object.hasOwn(pending.edits, role)) return pending.edits[role];
  const preset = pendingPreset(ctx, pending);
  if (!preset) return undefined;
  const cell = cellOfPreset(preset, role);
  return cell === null && ctx.rows.find((row) => row.role === role)?.inherited ? undefined : cell;
}

/** The selected cell when it differs from what the role runs now, else `undefined`. */
export function changedCell(ctx: Pick<RoleEditContext, "presets" | "rows">, pending: PendingRoles, row: RoleRow): RoleCell | null | undefined {
  const selected = selectedCell(ctx, pending, row.role);
  return selected === undefined || sameCell(selected, row.current) ? undefined : selected;
}

/** Fills the selected column from `name`; choosing the preset already pending drops it. */
export function choosePreset(pending: PendingRoles, name: string): PendingRoles {
  return { ...pending, preset: pending.preset === name ? null : name, edits: {} };
}

/** Sets a role's pending cell; one equal to what the role would be without the edit leaves no edit. */
export function editRole(ctx: RoleEditContext, pending: PendingRoles, role: string, cell: RoleCell): PendingRoles {
  const without = selectedCell(ctx, { ...pending, edits: {} }, role);
  const base = without === undefined ? ctx.rows.find((row) => row.role === role)?.current ?? null : without;
  const edits = { ...pending.edits };
  if (sameCell(cell, base)) delete edits[role];
  else edits[role] = cell;
  return { ...pending, edits };
}

/** Makes `role` the pending active role; the role the chat already runs on is no change. */
export function chooseActiveRole(ctx: Pick<RoleEditContext, "activeRole">, pending: PendingRoles, role: string): PendingRoles {
  return { ...pending, activeRole: role === ctx.activeRole ? null : role };
}

/** What Apply sends. */
export interface RoleApplication {
  /** The snapshot to pin. Absent when only the active role or its level changes. */
  chatRoles?: ChatRolesSnapshot;
  /** `preset`: the preset as it is; `custom`: hand edits (with or without a preset under them). */
  source: "preset" | "custom" | null;
  activeRole: string;
  /** What the active role will run, or null when the pending change leaves it nothing. */
  activeCell: RoleCell | null;
}

function sameSnapshot(a: ChatRolesSnapshot, b: ChatRolesSnapshot): boolean {
  const aRoles = Object.entries(a.modelRoles);
  return a.presetName === b.presetName
    && a.defaultThinkingLevel === b.defaultThinkingLevel
    && aRoles.length === Object.keys(b.modelRoles).length
    && aRoles.every(([role, selector]) => b.modelRoles[role] === selector);
}

/**
 * The command that turns `pending` into the chat's roles, or null when it changes
 * nothing. A preset on its own is pinned whole, as its own name; edits make the
 * result a custom set (no preset name) over the preset's roles, or over the chat's.
 */
export function buildApplication(ctx: RoleEditContext, pending: PendingRoles): RoleApplication | null {
  const preset = pendingPreset(ctx, pending);
  const edited = Object.keys(pending.edits).length > 0;
  let chatRoles: ChatRolesSnapshot | undefined;
  if (preset || edited) {
    const modelRoles = preset ? { ...preset.modelRoles } : { ...(ctx.snapshot?.modelRoles ?? selectorsOfViews(ctx.views)) };
    for (const [role, cell] of Object.entries(pending.edits)) {
      if (cell) modelRoles[role] = formatCellSelector(cell);
      else delete modelRoles[role];
    }
    const defaultThinkingLevel = preset ? preset.defaultThinkingLevel : ctx.snapshot?.defaultThinkingLevel;
    chatRoles = {
      ...(!edited && preset ? { presetName: preset.name } : {}),
      modelRoles,
      ...(defaultThinkingLevel ? { defaultThinkingLevel } : {}),
    };
    if (ctx.snapshot && sameSnapshot(chatRoles, ctx.snapshot)) chatRoles = undefined;
  }
  const activeRole = pending.activeRole ?? ctx.activeRole;
  const row = ctx.rows.find((candidate) => candidate.role === activeRole);
  const selected = selectedCell(ctx, pending, activeRole);
  const activeCell = selected === undefined ? row?.current ?? null : selected;
  const activeChanged = activeRole !== ctx.activeRole || (selected !== undefined && !sameCell(selected, row?.current));
  if (!chatRoles && !activeChanged) return null;
  return { ...(chatRoles ? { chatRoles } : {}), source: !chatRoles ? null : edited ? "custom" : "preset", activeRole, activeCell };
}

/** The `set_chat_model_roles` command for an application. */
export function roleApplicationCommand(application: RoleApplication): Record<string, unknown> {
  return {
    type: "set_chat_model_roles",
    ...(application.chatRoles ? { modelRoles: application.chatRoles } : {}),
    activeRole: application.activeRole,
    ...(application.activeCell ? { activeThinkingLevel: application.activeCell.level } : {}),
  };
}

/** The roles and active role the next new chat starts with, kept in the browser. */
export interface NextChatChoice {
  /** A saved preset the chat starts on, read from the preset when the chat starts. */
  presetName?: string;
  /** A hand-edited role set. */
  roles?: ChatRolesSnapshot;
  /** The role the chat starts on; absent for `default`. */
  activeRole?: string;
}

/** The choice after `application`: roles it leaves alone stay as `previous` had them. */
export function nextChatChoiceOf(application: RoleApplication, previous: NextChatChoice | null): NextChatChoice {
  const activeRole = application.activeRole === "default" ? undefined : application.activeRole;
  const roles: Pick<NextChatChoice, "presetName" | "roles"> = !application.chatRoles
    ? { ...(previous?.presetName ? { presetName: previous.presetName } : {}), ...(previous?.roles ? { roles: previous.roles } : {}) }
    : application.source === "preset" ? { presetName: application.chatRoles.presetName } : { roles: application.chatRoles };
  return { ...roles, ...(activeRole ? { activeRole } : {}) };
}

/** The levels the role's cycle visits for a model: `auto` and the ones the model offers (all of them when the model's list is unknown). */
export function cycleLevels(available: readonly string[] | null | undefined): ThinkingChoice[] {
  return THINKING_CHOICES.filter((level) => level === "auto" || !available || available.includes(level));
}

/** The next level in the cycle; a level the model does not offer starts it over at `auto`. */
export function nextLevel(level: ThinkingChoice, available: readonly string[] | null | undefined): ThinkingChoice {
  const levels = cycleLevels(available);
  const index = levels.indexOf(level);
  return levels[(index + 1) % levels.length];
}

/** `level` when the model offers it, else `auto`. */
export function clampLevel(level: ThinkingChoice, available: readonly string[] | null | undefined): ThinkingChoice {
  return cycleLevels(available).includes(level) ? level : "auto";
}
