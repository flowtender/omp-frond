// omp's one-off compaction modes (`session/compact-modes.ts` in the SDK), kept here
// because the browser cannot bundle the SDK. compact-modes.test.mjs pins this table
// to the SDK's, so a mode omp adds or a focus rule it changes fails there.

export const COMPACT_MODES = ["soft", "remote", "snapcompact", "handoff"] as const;

export type CompactMode = (typeof COMPACT_MODES)[number];

/** What one compaction was asked for: omp's configured method order when `mode` is absent. */
export interface CompactRequest {
  mode?: CompactMode;
  /** Focus instructions for the summary. */
  focus?: string;
}

/** snapcompact archives history as images with no model-written summary, so omp rejects focus text for it. */
export function compactModeTakesFocus(mode: CompactMode | undefined): boolean {
  return mode !== "snapcompact";
}

function findCompactMode(token: string): CompactMode | undefined {
  const key = token.trim().toLowerCase();
  return COMPACT_MODES.find((mode) => mode === key);
}

/** Splits `/compact` arguments like omp's `parseCompactArgs`: a leading mode name, else everything is focus; snapcompact with focus is an error. */
export function parseCompactArgs(args: string): CompactRequest | { error: string } {
  const trimmed = args.trim();
  if (!trimmed) return {};
  const spaceIndex = trimmed.search(/\s/);
  const firstToken = spaceIndex === -1 ? trimmed : trimmed.slice(0, spaceIndex);
  const mode = findCompactMode(firstToken);
  if (!mode) return { focus: trimmed };
  const focus = spaceIndex === -1 ? "" : trimmed.slice(spaceIndex + 1).trim();
  if (focus && !compactModeTakesFocus(mode)) {
    return { error: `/compact ${mode} does not take focus instructions (it archives history without an LLM summary).` };
  }
  return { mode, ...(focus ? { focus } : {}) };
}

/**
 * The compaction a typed `/compact` or `/handoff` asks for, or null for any other text.
 * The command name ends at the first whitespace or `:` like omp's `parseSlashCommand`.
 * `/handoff` takes its whole argument as focus, so a mode word there is focus.
 */
export function parseCompactSlashCommand(text: string): CompactRequest | { error: string } | null {
  if (!text.startsWith("/")) return null;
  const body = text.slice(1);
  const separator = body.search(/[\s:]/);
  const name = separator === -1 ? body : body.slice(0, separator);
  if (name !== "compact" && name !== "handoff") return null;
  const args = separator === -1 ? "" : body.slice(separator + 1).trim();
  if (name === "compact") return parseCompactArgs(args);
  return { mode: "handoff", ...(args ? { focus: args } : {}) };
}

/** The agent command that runs a compaction request. */
export function compactCommand({ mode, focus }: CompactRequest): Record<string, unknown> {
  return {
    type: "compact",
    ...(mode ? { mode } : {}),
    ...(focus ? { customInstructions: focus } : {}),
  };
}
