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

import { parseUnifiedPatch, type SplitDiffCell, type SplitDiffFile, type SplitDiffRow } from "./patch";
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
  /** `rightNo` defaults to `lineNo`; pass null where the new file's number is not known. */
  context(text: string, lineNo: number | null, rightNo?: number | null): void;
  removed(text: string, lineNo: number | null): void;
  added(text: string, lineNo: number | null): void;
  /** A context line whose text is not known. */
  unloaded(lineNo: number, rightNo?: number | null): void;
  /** `count` removed lines starting at `lineNo` whose text is not known, as one row. */
  removedSpan(lineNo: number, count: number): void;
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
    context(text, lineNo, rightNo = lineNo) {
      flushChanges();
      rows.push({
        type: "line",
        left: { lineNo, text, type: "context" },
        right: { lineNo: rightNo, text, type: "context" },
      });
    },
    removed(text, lineNo) {
      pendingRemoved.push({ lineNo, text, type: "removed" });
    },
    added(text, lineNo) {
      pendingAdded.push({ lineNo, text, type: "added" });
    },
    unloaded(lineNo, rightNo = lineNo) {
      flushChanges();
      const cell: SplitDiffCell = { lineNo, text: "", type: "context", unloaded: true };
      rows.push({ type: "line", left: cell, right: { ...cell, lineNo: rightNo } });
    },
    removedSpan(lineNo, count) {
      pendingRemoved.push({ lineNo, text: "", type: "removed", unloaded: true, span: count });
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
/** Removed lines the snapshot never showed are kept as blank rows up to this many; a longer stretch is one row, so a claimed range cannot size the preview. */
const UNVERIFIED_ROWS_MAX = 50;
const ANCHORED_SECTION = /^\[(.+)#([\da-f]{4})\]$/i;

interface AnchoredOp {
  /** The operation lands after this line of the snapshot; null when its place cannot be read from its header. */
  after: number | null;
  /** First and last snapshot line it replaces or deletes. */
  removed: [number, number] | null;
  body: string[];
}

function lineNumber(digits: string): number | null {
  const value = Number(digits);
  return Number.isSafeInteger(value) ? value : null;
}

/** `"invalid"` for an operation whose line numbers cannot be real (zero, reversed or beyond safe integers); null for a line that is no operation. */
function parseAnchoredOp(line: string): Omit<AnchoredOp, "body"> | "invalid" | null {
  const replace = /^PUT (\d+)\.=(\d+):$/.exec(line) ?? /^CUT (\d+)\.=(\d+)(?: @\S+)?$/.exec(line);
  if (replace) {
    const start = lineNumber(replace[1]);
    const end = lineNumber(replace[2]);
    return start === null || end === null || start < 1 || end < start ? "invalid" : { after: start - 1, removed: [start, end] };
  }
  const before = /^PUT <(\d+):$/.exec(line);
  if (before) {
    const target = lineNumber(before[1]);
    return target === null || target < 1 ? "invalid" : { after: target - 1, removed: null };
  }
  const insertAfter = /^PUT >(\d+):$/.exec(line);
  if (insertAfter) {
    const target = lineNumber(insertAfter[1]);
    return target === null ? "invalid" : { after: target, removed: null };
  }
  // A block (`N*`) or register paste: where it lands depends on the file's structure.
  return /^(?:PUT|CUT) /.test(line) ? { after: null, removed: null } : null;
}

/** Index of the first element of the ascending `sorted` that is at least `value`. */
function lowerBound(sorted: readonly number[], value: number): number {
  let low = 0;
  let high = sorted.length;
  while (low < high) {
    const mid = (low + high) >> 1;
    if (sorted[mid] < value) low = mid + 1;
    else high = mid;
  }
  return low;
}

function anchoredRows(ops: AnchoredOp[], lines: ReadonlyMap<number, string> | undefined): SplitDiffRow[] {
  const sink = createRowSink();
  const placed = ops.filter((op) => op.after !== null).sort((a, b) => a.after! - b.after!);
  const firstLine = (op: AnchoredOp) => op.removed?.[0] ?? op.after! + 1;
  const lastLine = (op: AnchoredOp) => op.removed?.[1] ?? op.after!;
  // Right-hand numbers are the left ones shifted by the lines earlier operations added or removed. That needs every
  // operation's place and no two overlapping; otherwise the new file's numbering is not known.
  const projectable = placed.length === ops.length && placed.every((op, index) => index === 0 || firstLine(op) > lastLine(placed[index - 1]));
  const knownLines = lines ? [...lines.keys()].sort((a, b) => a - b) : [];
  // Added lines so far minus removed ones: what to add to a snapshot line number to get its number in the edited file.
  let shift = 0;
  const showLine = (lineNo: number) => {
    const rightNo = projectable ? lineNo + shift : null;
    const text = lines?.get(lineNo);
    if (text === undefined) sink.unloaded(lineNo, rightNo);
    else sink.context(text, lineNo, rightNo);
  };
  // Walks the lines the snapshot knows and the stretches between them, never the claimed range itself.
  const showRemoved = ([start, end]: [number, number]) => {
    let lineNo = start;
    let next = lowerBound(knownLines, start);
    while (lineNo <= end) {
      if (knownLines[next] === lineNo) {
        sink.removed(lines!.get(lineNo)!, lineNo);
        lineNo++;
        next++;
        continue;
      }
      const stop = Math.min(end, (knownLines[next] ?? Infinity) - 1);
      if (stop - lineNo + 1 > UNVERIFIED_ROWS_MAX) sink.removedSpan(lineNo, stop - lineNo + 1);
      else for (let unknown = lineNo; unknown <= stop; unknown++) sink.removed("", unknown);
      lineNo = stop + 1;
    }
  };
  // The last snapshot line shown so far.
  let shown = 0;
  placed.forEach((op, index) => {
    const first = firstLine(op);
    const from = Math.max(shown + 1, first - ANCHORED_CONTEXT_LINES);
    if (shown > 0 && from > shown + 1) sink.gap(from - shown - 1);
    for (let lineNo = from; lineNo < first; lineNo++) showLine(lineNo);
    if (op.removed) showRemoved(op.removed);
    op.body.forEach((text, offset) => sink.added(text, projectable ? first + shift + offset : null));
    shift += op.body.length - (op.removed ? op.removed[1] - op.removed[0] + 1 : 0);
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
      if (parsed === "invalid") {
        op = null;
      } else if (parsed) {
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

/**
 * The files of an edit result's numbered diff, each named by the path the result reports: `details.path` for one
 * file, one `details.perFileResults` entry per file otherwise. Null when a diff cannot be read or names no path.
 */
export function editResultDiffFiles(details: unknown): SplitDiffFile[] | null {
  if (!isRecord(details)) return null;
  const entries = Array.isArray(details.perFileResults) ? details.perFileResults : [details];
  const files: SplitDiffFile[] = [];
  for (const entry of entries) {
    if (!isRecord(entry) || typeof entry.diff !== "string" || entry.diff === "") continue;
    if (typeof entry.path !== "string") return null;
    const parsed = parseUnifiedPatch(entry.diff) ?? parseNumberedDiff(entry.diff);
    if (!parsed) return null;
    const oldPath = typeof entry.sourcePath === "string" ? entry.sourcePath : entry.path;
    for (const file of parsed) files.push({ ...file, oldPath: file.oldPath ?? oldPath, newPath: file.newPath ?? entry.path });
  }
  return files.length > 0 ? files : null;
}
