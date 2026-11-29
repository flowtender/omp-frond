/**
 * Rendering support for Codex-style `apply_patch` tools (e.g. the
 * pi-apply-patch extension).
 *
 * Two data sources describe what such a call changed, and neither is a
 * standard unified diff:
 *
 * 1. The tool call input — a freeform V4A patch document that may contain
 *    several file operations in one call:
 *
 *    *** Begin Patch
 *    *** Add File: new.ts
 *    +line
 *    *** Update File: old.ts
 *    *** Move to: renamed.ts
 *    @@ optional context marker
 *     context
 *    -removed
 *    +added
 *    *** Delete File: gone.ts
 *    *** End Patch
 *
 * 2. The tool result `details.preview` — per-file applied diffs whose lines
 *    embed their line number after the +/-/space marker
 *    (`+12 text`, `-3 text`, ` 7 text`), produced by the extension.
 *
 * Both convert into the shared `SplitDiffFile[]` model from ./patch so they
 * render through the same split diff view as the built-in edit tool.
 */

import type { SplitDiffCell, SplitDiffFile, SplitDiffRow } from "./patch";
import type { SnapshotLines } from "./snapshot-lines";

export interface ApplyPatchPreviewFile {
  filePath?: string;
  movePath?: string;
  operation?: string;
  diff?: string;
}

/** Extract the file paths targeted by a V4A patch document, in order. */
export function extractApplyPatchPaths(patchText: string): string[] {
  const paths: string[] = [];
  for (const match of patchText.matchAll(/^\*\*\* (?:Add|Delete|Update) File: (.+)$/gm)) {
    const filePath = (match[1] ?? "").trim();
    if (filePath && !paths.includes(filePath)) paths.push(filePath);
  }
  return paths;
}

/** Paths named by the `[path#HASH]` section headers of an edit tool's hashline input, in order. */
export function extractEditInputPaths(editText: string): string[] {
  const paths = Array.from(editText.matchAll(/^\[(.+)#[\da-f]{4}\]$/gim), (match) => match[1]);
  return paths.filter((filePath, index) => paths.indexOf(filePath) === index);
}

/** Pull the patch document out of an apply_patch tool call's input. */
export function getApplyPatchInputText(input: unknown, rawInput?: string): string {
  if (input && typeof input === "object" && !Array.isArray(input)) {
    const value = (input as Record<string, unknown>).input;
    if (typeof value === "string" && value.length > 0) return value;
  }
  return typeof rawInput === "string" ? rawInput : "";
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * pi-apply-patch reports per-file failures on a normal tool result
 * (`details.result.failures`) instead of setting `isError`.
 */
export function applyPatchResultHasFailures(details: unknown): boolean {
  if (!isRecord(details) || !isRecord(details.result)) return false;
  const failures = details.result.failures;
  return Array.isArray(failures) && failures.length > 0;
}

/**
 * Paths the extension says actually landed. `null` when the field is absent
 * so callers can fall back to preview / input parsing.
 */
export function getApplyPatchAppliedFiles(details: unknown): string[] | null {
  if (!isRecord(details) || !isRecord(details.result)) return null;
  const applied = details.result.appliedFiles;
  if (!Array.isArray(applied)) return null;
  return applied.filter((filePath): filePath is string => typeof filePath === "string" && filePath.length > 0);
}

// ── Shared row building ──────────────────────────────────────────────────────

interface RowSink {
  rows: SplitDiffRow[];
  context(text: string, lineNo: number | null): void;
  removed(text: string, lineNo: number | null): void;
  added(text: string, lineNo: number | null): void;
  /** A context line whose text is not known. */
  unloaded(lineNo: number): void;
  gap(count?: number): void;
  finish(): void;
}

function createRowSink(): RowSink {
  const rows: SplitDiffRow[] = [];
  let pendingRemoved: SplitDiffCell[] = [];
  let pendingAdded: SplitDiffCell[] = [];

  const emptyCell = (): SplitDiffCell => ({ lineNo: null, text: "", type: "empty" });

  const flushChanges = () => {
    const count = Math.max(pendingRemoved.length, pendingAdded.length);
    for (let i = 0; i < count; i++) {
      rows.push({
        type: "line",
        left: pendingRemoved[i] ?? emptyCell(),
        right: pendingAdded[i] ?? emptyCell(),
      });
    }
    pendingRemoved = [];
    pendingAdded = [];
  };

  return {
    rows,
    context(text, lineNo) {
      flushChanges();
      rows.push({
        type: "line",
        left: { lineNo, text, type: "context" },
        right: { lineNo, text, type: "context" },
      });
    },
    removed(text, lineNo) {
      pendingRemoved.push({ lineNo, text, type: "removed" });
    },
    added(text, lineNo) {
      pendingAdded.push({ lineNo, text, type: "added" });
    },
    unloaded(lineNo) {
      flushChanges();
      const cell: SplitDiffCell = { lineNo, text: "", type: "context", unloaded: true };
      rows.push({ type: "line", left: cell, right: { ...cell } });
    },
    gap(count) {
      flushChanges();
      // Only between lines: never before the first one or twice in a row.
      if (rows.length > 0 && rows[rows.length - 1].type !== "gap") rows.push({ type: "gap", count: count ?? null });
    },
    finish() {
      flushChanges();
      // A gap with no line after it (a trailing or still-streaming @@) marks
      // nothing. Mutate in place, callers already hold a reference to this
      // array; a file left with no rows is dropped by its caller.
      if (rows.length > 0 && rows[rows.length - 1].type === "gap") rows.pop();
    },
  };
}

function appendPatchLine(sink: RowSink, line: string) {
  switch (line[0]) {
    case "@": if (line.startsWith("@@")) { sink.gap(); return; } break;
    case "+": sink.added(line.slice(1), null); return;
    case "-": sink.removed(line.slice(1), null); return;
    case " ": sink.context(line.slice(1), null); return;
  }
  if (line) sink.context(line, null);
}

function fileLines(text: string): string[] {
  const lines = text.split(/\r?\n/);
  if (lines.at(-1) === "") lines.pop();
  return lines;
}

/** Preview supplied changes. A line-anchored edit shows the lines it replaces and their surroundings as far as `snapshotLines` knows them. */
export function previewEditInput(args: Record<string, unknown>, patch: string, snapshotLines?: SnapshotLines): SplitDiffFile[] | null {
  if (patch) {
    const v4a = parseApplyPatchInput(patch);
    if (v4a) return v4a;
    const anchored = previewAnchoredEdit(patch, snapshotLines);
    if (anchored) return anchored;
  }

  const path = typeof args.path === "string" ? args.path : typeof args.file_path === "string" ? args.file_path : undefined;
  const sink = createRowSink();
  for (const edit of Array.isArray(args.edits) ? args.edits : [args]) {
    if (!isRecord(edit)) continue;
    if (typeof edit.diff === "string") {
      for (const line of fileLines(edit.diff)) {
        if (edit.op === "create") sink.added(line, null);
        else appendPatchLine(sink, line);
      }
    } else {
      const oldText = edit.old_string ?? edit.oldText;
      const newText = edit.new_string ?? edit.newText;
      if (typeof oldText === "string") for (const line of fileLines(oldText)) sink.removed(line, null);
      if (typeof newText === "string") for (const line of fileLines(newText)) sink.added(line, null);
    }
    sink.gap();
  }
  sink.finish();
  return sink.rows.length ? [{ oldPath: path, newPath: path, rows: sink.rows }] : null;
}

// ── Line-anchored edit input (`[path#TAG]` sections of `PUT 5.=9:` / `CUT 5.=9` operations) ──

/** Unchanged lines shown on each side of a changed range. */
const ANCHORED_CONTEXT_LINES = 3;
const ANCHORED_SECTION = /^\[(.+)#([\da-f]{4})\]$/i;

interface AnchoredOp {
  /** The operation lands after this line of the snapshot; null when its place cannot be read from its header. */
  after: number | null;
  /** First and last snapshot line it replaces or deletes. */
  removed: [number, number] | null;
  body: string[];
}

function parseAnchoredOp(line: string): Omit<AnchoredOp, "body"> | null {
  const replace = /^PUT (\d+)\.=(\d+):$/.exec(line) ?? /^CUT (\d+)\.=(\d+)(?: @\S+)?$/.exec(line);
  if (replace) {
    const start = Number(replace[1]);
    return { after: start - 1, removed: [start, Math.max(start, Number(replace[2]))] };
  }
  const before = /^PUT <(\d+):$/.exec(line);
  if (before) return { after: Number(before[1]) - 1, removed: null };
  const insertAfter = /^PUT >(\d+):$/.exec(line);
  if (insertAfter) return { after: Number(insertAfter[1]), removed: null };
  // A block (`N*`) or register paste: where it lands depends on the file's structure.
  return /^(?:PUT|CUT) /.test(line) ? { after: null, removed: null } : null;
}

function anchoredRows(ops: AnchoredOp[], lines: ReadonlyMap<number, string> | undefined): SplitDiffRow[] {
  const sink = createRowSink();
  const placed = ops.filter((op) => op.after !== null).sort((a, b) => a.after! - b.after!);
  const showLine = (lineNo: number) => {
    const text = lines?.get(lineNo);
    if (text === undefined) sink.unloaded(lineNo);
    else sink.context(text, lineNo);
  };
  const firstLine = (op: AnchoredOp) => op.removed?.[0] ?? op.after! + 1;
  // The last snapshot line shown so far.
  let shown = 0;
  placed.forEach((op, index) => {
    const first = firstLine(op);
    const from = Math.max(shown + 1, first - ANCHORED_CONTEXT_LINES);
    if (shown > 0 && from > shown + 1) sink.gap(from - shown - 1);
    for (let lineNo = from; lineNo < first; lineNo++) showLine(lineNo);
    if (op.removed) for (let lineNo = op.removed[0]; lineNo <= op.removed[1]; lineNo++) sink.removed(lines?.get(lineNo) ?? "", lineNo);
    for (const text of op.body) sink.added(text, null);
    shown = Math.max(shown, op.removed ? op.removed[1] : first - 1);
    const next = placed[index + 1];
    const end = Math.min(shown + ANCHORED_CONTEXT_LINES, next ? firstLine(next) - 1 : Infinity);
    for (let lineNo = shown + 1; lineNo <= end; lineNo++) showLine(lineNo);
    shown = Math.max(shown, end);
  });
  const unplaced = ops.filter((op) => op.after === null && op.body.length > 0);
  if (unplaced.length) sink.gap();
  for (const op of unplaced) for (const text of op.body) sink.added(text, null);
  sink.finish();
  return sink.rows;
}

/**
 * The sections of a line-anchored edit, each as the lines it replaces (red, empty where the snapshot is unknown),
 * what replaces them (green) and three unchanged lines around them. Context the browser never saw is marked unloaded,
 * so the space is kept for it. Null when `patch` has no `[path#TAG]` section.
 */
function previewAnchoredEdit(patch: string, snapshotLines?: SnapshotLines): SplitDiffFile[] | null {
  const sections: { path: string; tag: string; ops: AnchoredOp[] }[] = [];
  let op: AnchoredOp | null = null;
  const lines = patch.split(/\r?\n/);
  lines.forEach((line, index) => {
    const header = ANCHORED_SECTION.exec(line);
    const section = sections.at(-1);
    if (header) {
      sections.push({ path: header[1], tag: header[2], ops: [] });
      op = null;
    } else if (!section) {
      return;
    } else if (line.startsWith("+")) {
      op?.body.push(line.slice(1));
    } else if (index < lines.length - 1) {
      // The last line may still be arriving: `CUT 5.=7` could become `CUT 5.=70`.
      const parsed = parseAnchoredOp(line.trim());
      if (parsed) {
        op = { ...parsed, body: [] };
        section.ops.push(op);
      }
    }
  });
  if (!sections.length) return null;
  const files = sections
    .map(({ path, tag, ops }) => ({ newPath: path, rows: anchoredRows(ops, snapshotLines?.(path, tag)) }))
    .filter((file) => file.rows.length > 0);
  return files.length ? files : null;
}

// ── Source 1: V4A patch document (tool call input) ───────────────────────────

/**
 * Parse a V4A patch document into split diff files. Tolerant of truncated
 * input (streaming) — complete operations parsed so far are returned.
 */
export function parseApplyPatchInput(patchText: string): SplitDiffFile[] | null {
  if (!patchText.includes("*** Begin Patch") && !/\*\*\* (?:Add|Delete|Update) File: /.test(patchText)) {
    return null;
  }

  const files: SplitDiffFile[] = [];
  let sink: RowSink | null = null;
  let current: SplitDiffFile | null = null;
  // "add" / "delete" bodies carry bare content lines; "update" bodies carry
  // prefixed ones. Tracked so unprefixed lines land on the correct side.
  let operation: "add" | "delete" | "update" | null = null;

  for (const rawLine of patchText.split(/\r?\n/)) {
    const header = rawLine.match(/^\*\*\* (Add|Delete|Update) File: (.+)$/);
    if (header) {
      const op = (header[1]?.toLowerCase() ?? "update") as "add" | "delete" | "update";
      const filePath = (header[2] ?? "").trim();
      sink?.finish();
      operation = op;
      sink = createRowSink();
      current = {
        oldPath: op === "add" ? undefined : filePath,
        newPath: op === "delete" ? undefined : filePath,
        rows: sink.rows,
      };
      files.push(current);
      continue;
    }

    if (/^\*\*\* Move to: /.test(rawLine)) {
      const movePath = rawLine.replace(/^\*\*\* Move to: /, "").trim();
      if (current && operation === "update") current.newPath = movePath;
      continue;
    }

    if (!sink || !current) continue;
    if (rawLine.startsWith("*** ")) continue; // Begin/End Patch markers
    if (operation === "update") {
      appendPatchLine(sink, rawLine);
    } else if (rawLine !== "") {
      if (operation === "add") sink.added(rawLine.startsWith("+") ? rawLine.slice(1) : rawLine, null);
      else if (operation === "delete") sink.removed(rawLine.startsWith("-") ? rawLine.slice(1) : rawLine, null);
    }
  }
  sink?.finish();

  const parsed = files.filter((file) => file.rows.length > 0);
  return parsed.length > 0 ? parsed : null;
}

// ── Source 2: applied result preview (details.preview) ───────────────────────

/**
 * Convert the extension's applied-result preview into split diff files.
 * Its per-file `diff` lines look like `+12 text` / `-3 text` / `␣7 text`
 * with real line numbers, so those are preserved.
 */
export function applyPatchPreviewToFiles(preview: unknown): SplitDiffFile[] | null {
  if (!preview || typeof preview !== "object" || Array.isArray(preview)) return null;
  const rawFiles = (preview as Record<string, unknown>).files;
  if (!Array.isArray(rawFiles)) return null;

  const files: SplitDiffFile[] = [];
  for (const rawFile of rawFiles) {
    if (!rawFile || typeof rawFile !== "object" || Array.isArray(rawFile)) continue;
    const entry = rawFile as ApplyPatchPreviewFile;
    if (typeof entry.filePath !== "string" || typeof entry.diff !== "string") continue;

    const sink = createRowSink();
    for (const line of entry.diff.split(/\r?\n/)) {
      const match = line.match(/^([+\- ])\s*(\d+) (.*)$/);
      if (!match) continue;
      const [, marker, num, text] = match;
      const lineNo = Number(num);
      if (marker === "+") sink.added(text, lineNo);
      else if (marker === "-") sink.removed(text, lineNo);
      else sink.context(text, lineNo);
    }
    sink.finish();

    const isAdd = entry.operation === "add";
    const isDelete = entry.operation === "delete";
    files.push({
      oldPath: isAdd ? undefined : entry.filePath,
      newPath: isDelete ? undefined : (entry.movePath ?? entry.filePath),
      rows: sink.rows,
    });
  }

  const parsed = files.filter((file) => file.rows.length > 0);
  return parsed.length > 0 ? parsed : null;
}

// ── Source 3: a built-in edit result's `details.diff` ────────────────────────

/**
 * Convert omp's own numbered diff (` 1|kept`, `-2|old`, `+2|new`, a blank line
 * between hunks) into one split diff file.
 */
export function parseNumberedDiff(text: string): SplitDiffFile[] | null {
  const sink = createRowSink();
  for (const line of text.split(/\r?\n/)) {
    const match = line.match(/^([+\- ])\s*(\d+)\|(.*)$/);
    if (!match) {
      if (line === "") sink.gap();
      continue;
    }
    const [, marker, num, content] = match;
    const lineNo = Number(num);
    if (marker === "+") sink.added(content, lineNo);
    else if (marker === "-") sink.removed(content, lineNo);
    else sink.context(content, lineNo);
  }
  sink.finish();
  return sink.rows.length > 0 ? [{ rows: sink.rows }] : null;
}
