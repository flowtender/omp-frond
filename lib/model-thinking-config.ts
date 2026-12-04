/** Maps the `thinking` block of a models.yml model, as omp's schema names it, to the model editor's Thinking state and back. */

// omp's `ThinkingControlMode` and `THINKING_EFFORTS` (pi-catalog), kept here because the browser cannot
// bundle the SDK. model-thinking-config.test.mjs pins both lists to the SDK's schema.
export const THINKING_MODES = ["effort", "budget", "google-level", "anthropic-adaptive", "anthropic-budget-effort"] as const;
export const THINKING_EFFORT_LEVELS = ["minimal", "low", "medium", "high", "xhigh", "max"] as const;

export type ThinkingMode = (typeof THINKING_MODES)[number];
export type ThinkingEffortLevel = (typeof THINKING_EFFORT_LEVELS)[number];
export type ThinkingWireValues = Partial<Record<ThinkingEffortLevel, string>>;

/** A `thinking` block in the shape omp's schema normalizes to. */
export interface ThinkingBlock {
  mode: ThinkingMode;
  /** The supported levels, least to most intensive. */
  efforts: ThinkingEffortLevel[];
  defaultLevel?: ThinkingEffortLevel;
  /** The string sent in place of a level's name. */
  effortMap?: ThinkingWireValues;
  supportsDisplay?: boolean;
  requiresEffort?: boolean;
}

/** What the editor shows and edits; `mode: ""` is a block the user has not given a mode yet. */
export interface ThinkingEditorState {
  mode: ThinkingMode | "";
  levels: ThinkingEffortLevel[];
  wireValues: ThinkingWireValues;
  defaultLevel: ThinkingEffortLevel | "";
  /** Left undefined unless the user ticks it or the saved block already says so. */
  requiresEffort: boolean | undefined;
}

// Keys the editor owns; every other key of a saved block (`supportsDisplay`, keys a newer omp adds) survives an edit.
const MANAGED_KEYS: Record<string, true> = {
  mode: true, efforts: true, levels: true, minLevel: true, maxLevel: true, defaultLevel: true, effortMap: true, requiresEffort: true,
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function asLevel(value: unknown): ThinkingEffortLevel | undefined {
  return THINKING_EFFORT_LEVELS.find((level) => level === value);
}

function inCanonicalOrder(levels: Iterable<ThinkingEffortLevel>): ThinkingEffortLevel[] {
  const wanted = new Set(levels);
  return THINKING_EFFORT_LEVELS.filter((level) => wanted.has(level));
}

/** The levels a saved block supports: `efforts`, else omp's legacy `levels`, else the `minLevel`..`maxLevel` range. */
function levelsOf(block: Record<string, unknown>): ThinkingEffortLevel[] {
  const list = Array.isArray(block.efforts) ? block.efforts : Array.isArray(block.levels) ? block.levels : undefined;
  if (list) return inCanonicalOrder(list.flatMap((entry) => asLevel(entry) ?? []));
  const min = asLevel(block.minLevel);
  const max = asLevel(block.maxLevel);
  if (!min || !max) return [];
  const from = THINKING_EFFORT_LEVELS.indexOf(min);
  return THINKING_EFFORT_LEVELS.slice(from, Math.max(from, THINKING_EFFORT_LEVELS.indexOf(max)) + 1);
}

/** The editor state of a saved model's `thinking` value; an absent or unreadable block is an empty state. */
export function thinkingToEditor(block: unknown): ThinkingEditorState {
  if (!isRecord(block)) return { mode: "", levels: [], wireValues: {}, defaultLevel: "", requiresEffort: undefined };
  const wireValues: ThinkingWireValues = {};
  if (isRecord(block.effortMap)) {
    for (const level of THINKING_EFFORT_LEVELS) {
      const value = block.effortMap[level];
      if (typeof value === "string") wireValues[level] = value;
    }
  }
  return {
    mode: THINKING_MODES.find((mode) => mode === block.mode) ?? "",
    levels: levelsOf(block),
    wireValues,
    defaultLevel: asLevel(block.defaultLevel) ?? "",
    requiresEffort: typeof block.requiresEffort === "boolean" ? block.requiresEffort : undefined,
  };
}

/**
 * The block to save for `state`, or undefined while it is incomplete (no mode, or no level enabled):
 * omp's schema requires a mode, and a block without levels carries none of its own.
 * `saved` is the model's current block; its keys the editor does not own are kept.
 */
export function editorToThinking(state: ThinkingEditorState, saved?: unknown): ThinkingBlock | undefined {
  if (state.mode === "" || state.levels.length === 0) return undefined;
  const wireValues = Object.fromEntries(
    state.levels.flatMap((level) => {
      const value = state.wireValues[level]?.trim();
      return value ? [[level, value] as const] : [];
    }),
  ) as ThinkingWireValues;
  const kept = isRecord(saved) ? Object.fromEntries(Object.entries(saved).filter(([key]) => !Object.hasOwn(MANAGED_KEYS, key))) : {};
  return {
    ...kept,
    mode: state.mode,
    efforts: state.levels,
    ...(state.defaultLevel && state.levels.includes(state.defaultLevel) ? { defaultLevel: state.defaultLevel } : {}),
    ...(Object.keys(wireValues).length > 0 ? { effortMap: wireValues } : {}),
    ...(state.requiresEffort !== undefined ? { requiresEffort: state.requiresEffort } : {}),
  };
}

/** Turns `level` on or off; turning it off drops its custom string and, if it was the default, the default. */
export function toggleThinkingLevel(state: ThinkingEditorState, level: ThinkingEffortLevel, enabled: boolean): ThinkingEditorState {
  const levels = inCanonicalOrder(enabled ? [...state.levels, level] : state.levels.filter((entry) => entry !== level));
  if (enabled) return { ...state, levels };
  const wireValues = { ...state.wireValues };
  delete wireValues[level];
  return { ...state, levels, wireValues, defaultLevel: state.defaultLevel === level ? "" : state.defaultLevel };
}

/** The state a new block starts from: the mode and levels omp's catalog resolves for the model, if it resolves any. */
export function seedThinkingEditor(resolved: unknown): ThinkingEditorState {
  const { mode, levels } = thinkingToEditor(resolved);
  return { mode, levels, wireValues: {}, defaultLevel: "", requiresEffort: undefined };
}

/** The OpenAI-style thinking block a discovery row that advertises `levels` gets: the known levels, in order, in `effort` mode. */
export function discoveredThinking(advertised: readonly unknown[]): ThinkingBlock | undefined {
  const efforts = inCanonicalOrder(advertised.flatMap((entry) => asLevel(entry) ?? []));
  return efforts.length > 0 ? { mode: "effort", efforts } : undefined;
}
