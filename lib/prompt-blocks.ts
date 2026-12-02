/** Splits a Jinja prompt template into heading blocks and moves, turns off and describes them without altering untouched text. An untouched template round-trips byte for byte. */

/** XML-style tags that open a block besides `⁂`, `#` and `##` headings. */
const BLOCK_TAGS = ["critical"];

const HEADING = new RegExp(`^(⁂ |#{1,6} |${BLOCK_TAGS.map((tag) => `<${tag}>`).join("|")})`);

/** Statements that open a nested scope and need an `end…` of the same name. */
const SCOPE_KEYWORDS: Record<string, true> = { if: true, for: true, filter: true, block: true };

/** The text a turned-off block is wrapped in: omp's template engine drops comments, and the marker tells the editor which comments it wrote. */
const DISABLED_OPEN = "{# disabled\n";
const DISABLED_CLOSE = "\n#}";
const DISABLED_BLOCK = /^\{# disabled\n([\s\S]*)\n#\}(\s*)$/;

const TOKEN = /\{#[\s\S]*?#\}|\{%-?\s*raw\s*-?%\}[\s\S]*?\{%-?\s*endraw\s*-?%\}|\{%-?([\s\S]*?)-?%\}|\{\{-?([\s\S]*?)-?\}\}/g;
const LEADING_TAG = /^\s*(?:\{%-?\s*(\w+)\s*([\s\S]*?)\s*-?%\}|\{#[\s\S]*?#\})/;
const TAGS_AND_COMMENTS = /\{%[\s\S]*?%\}|\{#[\s\S]*?#\}/g;
const STRING_LITERAL = /"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'/g;
/** A name, or a name a `.` or `|` introduces (a property or a filter), which is not a variable. */
const NAME = /\.\s*[A-Za-z_]\w*|\|\s*[A-Za-z_]\w*|[A-Za-z_]\w*/g;
const EXPRESSION_WORDS: Record<string, true> = { in: true, not: true, and: true, or: true, is: true, if: true, else: true, true: true, false: true, none: true, null: true, True: true, False: true, None: true, sep: true, defined: true };
const SUMMARY_LENGTH = 140;

export interface PromptBlock {
  /** Offsets into the template; the blocks tile it. */
  start: number;
  end: number;
  /** 0 for text before the first heading, 1 for a `⁂` group, 2 for `#`, 3 for `##` and for a block tag. A block owns the blocks after it with a higher level. */
  level: number;
  /** The heading text, or the tag; empty for text before the first heading. */
  title: string;
  /** The first line of text under the heading, tags removed. */
  summary: string;
  /** The `{% if %}` conditions the block opens with, joined by " and "; `null` for an unconditional block. */
  guard: string | null;
  /** The block is wrapped in the comment that turns it off. */
  disabled: boolean;
  /** Template variables the block reads, loop variables excluded, in order of first use. */
  variables: string[];
  canMoveUp: boolean;
  canMoveDown: boolean;
  /** Every block under this one, itself included, is turned off. */
  subtreeDisabled: boolean;
  /** `toggleBlock` would change something: a block under this one can be turned off, or all are off. */
  toggleable: boolean;
}

export type PromptBlocksParse =
  | { ok: true; blocks: PromptBlock[] }
  | { ok: false; reason: "unclosed" | "unexpected"; line: number };

interface Token {
  kind: "comment" | "raw" | "tag" | "expr";
  start: number;
  end: number;
  keyword: string;
  expr: string;
}

interface Opener {
  level: number;
  title: string;
  guard: string | null;
  /** The text starts with a heading or block tag, not only a comment. */
  heading: boolean;
}

interface Boundary {
  offset: number;
  opener: Opener;
}

function tokenize(text: string): Token[] {
  const tokens: Token[] = [];
  for (const match of text.matchAll(TOKEN)) {
    const start = match.index ?? 0;
    const end = start + match[0].length;
    if (match[0].startsWith("{#")) tokens.push({ kind: "comment", start, end, keyword: "", expr: "" });
    else if (match[0].startsWith("{{")) tokens.push({ kind: "expr", start, end, keyword: "", expr: (match[2] ?? "").trim() });
    else if (match[1] === undefined) tokens.push({ kind: "raw", start, end, keyword: "raw", expr: "" });
    else {
      const body = match[1].trim();
      const keyword = /^\w*/.exec(body)?.[0] ?? "";
      tokens.push({ kind: "tag", start, end, keyword, expr: body.slice(keyword.length).trim() });
    }
  }
  return tokens;
}

function lineOf(text: string, offset: number): number {
  let line = 1;
  for (let index = text.indexOf("\n"); index !== -1 && index < offset; index = text.indexOf("\n", index + 1)) line++;
  return line;
}

/** The depth-0 `{% if %}`, `{% for %}`, `{% filter %}` and `{% block %}` spans, or where the tags stop pairing up. */
function scopeSpans(text: string, tokens: readonly Token[]): { ok: true; spans: Array<{ start: number; end: number }> } | { ok: false; reason: "unclosed" | "unexpected"; line: number } {
  const open: Token[] = [];
  const spans: Array<{ start: number; end: number }> = [];
  for (const token of tokens) {
    if (token.kind !== "tag") continue;
    if (Object.hasOwn(SCOPE_KEYWORDS, token.keyword)) {
      open.push(token);
    } else if (token.keyword.startsWith("end") && Object.hasOwn(SCOPE_KEYWORDS, token.keyword.slice(3))) {
      const opener = open.pop();
      if (opener === undefined || opener.keyword !== token.keyword.slice(3)) return { ok: false, reason: "unexpected", line: lineOf(text, token.start) };
      if (open.length === 0) spans.push({ start: opener.start, end: token.end });
    }
  }
  const unclosed = open.at(-1);
  if (unclosed !== undefined) return { ok: false, reason: "unclosed", line: lineOf(text, unclosed.start) };
  return { ok: true, spans };
}

/** What `source` opens with: its leading tags are skipped, collecting the `{% if %}` conditions, and the first text must be a heading or block tag. */
function openerOf(source: string): Opener | null {
  let rest = source;
  const guards: string[] = [];
  for (let match = LEADING_TAG.exec(rest); match !== null; match = LEADING_TAG.exec(rest)) {
    const keyword = match[1];
    if (keyword?.startsWith("end")) break;
    if (keyword === "if") guards.push(match[2] ?? "");
    rest = rest.slice(match[0].length);
  }
  const firstLine = rest.trimStart().split("\n", 1)[0] ?? "";
  const marker = HEADING.exec(firstLine);
  if (marker === null) return null;
  const markerText = marker[1] ?? "";
  const level = markerText === "⁂ " ? 1 : markerText.startsWith("#") ? 1 + markerText.trimEnd().length : 3;
  const heading = firstLine.replace(TAGS_AND_COMMENTS, "").trim();
  return { level, title: markerText.startsWith("<") ? markerText : heading.slice(markerText.length).trim(), guard: guards.length > 0 ? guards.join(" and ") : null, heading: true };
}

/** A hand-made `{# disabled … #}` with no heading still forms a block, at the `#` level. */
function disabledOpener(inner: string): Opener {
  return openerOf(inner) ?? { level: 2, title: "", guard: null, heading: false };
}

function summarize(source: string, hasHeading: boolean): string {
  const lines = source.replace(TAGS_AND_COMMENTS, "").split("\n").map((line) => line.trim()).filter((line) => line !== "");
  return (lines[hasHeading ? 1 : 0] ?? "").slice(0, SUMMARY_LENGTH);
}

/** The variables `source` reads, in order of first use; loop and `set` variables are local and left out. */
function variablesOf(source: string): string[] {
  const locals = new Set<string>();
  const expressions: string[] = [];
  for (const token of tokenize(source)) {
    if (token.kind === "expr") {
      expressions.push(token.expr);
    } else if (token.kind === "tag" && token.keyword === "for") {
      const loop = /^([\w\s,]+?)\s+in\s+([\s\S]*)$/.exec(token.expr);
      if (loop) {
        for (const name of (loop[1] ?? "").split(",")) locals.add(name.trim());
        expressions.push(loop[2] ?? "");
      }
    } else if (token.kind === "tag" && token.keyword === "set") {
      const assignment = /^(\w+)\s*=([\s\S]*)$/.exec(token.expr);
      if (assignment) {
        locals.add(assignment[1] ?? "");
        expressions.push(assignment[2] ?? "");
      }
    } else if (token.kind === "tag" && (token.keyword === "if" || token.keyword === "elif" || token.keyword === "filter")) {
      expressions.push(token.expr);
    }
  }
  const names: string[] = [];
  for (const expression of expressions) {
    for (const match of expression.replace(STRING_LITERAL, " ").matchAll(NAME)) {
      const word = match[0];
      if (word.startsWith(".") || word.startsWith("|") || Object.hasOwn(EXPRESSION_WORDS, word) || locals.has(word) || names.includes(word)) continue;
      names.push(word);
    }
  }
  return names;
}

/** Where a block starts: a heading or block tag at the start of a line outside every scope, a scope that opens with one, or a turned-off block. */
function findBoundaries(text: string, tokens: readonly Token[], spans: ReadonlyArray<{ start: number; end: number }>): Boundary[] {
  const starts = [0];
  for (let index = text.indexOf("\n"); index !== -1; index = text.indexOf("\n", index + 1)) starts.push(index + 1);
  const boundaries: Boundary[] = [];
  let fence: string | null = null;
  let spanCursor = 0;
  let tokenCursor = 0;
  for (const [row, lineStart] of starts.entries()) {
    const lineEnd = row + 1 < starts.length ? (starts[row + 1] ?? text.length) - 1 : text.length;
    while (spanCursor < spans.length && (spans[spanCursor]?.end ?? 0) <= lineStart) spanCursor++;
    const span = spans[spanCursor];
    if (span !== undefined && span.start < lineStart) continue;
    while (tokenCursor < tokens.length && (tokens[tokenCursor]?.end ?? 0) <= lineStart) tokenCursor++;
    const token = tokens[tokenCursor];
    if (token !== undefined && token.start < lineStart) continue;

    const line = text.slice(lineStart, lineEnd);
    const fenceMarker = /^(`{3,}|~{3,})/.exec(line)?.[1];
    if (fence !== null) {
      if (fenceMarker !== undefined && fenceMarker.startsWith(fence[0] ?? "") && fenceMarker.length >= fence.length) fence = null;
      continue;
    }
    if (fenceMarker !== undefined) {
      fence = fenceMarker;
      continue;
    }

    const startsOnLine = (offset: number) => offset >= lineStart && offset <= lineEnd && text.slice(lineStart, offset).trim() === "";
    if (span !== undefined && startsOnLine(span.start)) {
      const opener = openerOf(text.slice(span.start, span.end));
      if (opener !== null) boundaries.push({ offset: lineStart, opener });
    } else if (token !== undefined && token.kind === "comment" && startsOnLine(token.start)) {
      const disabled = DISABLED_BLOCK.exec(text.slice(token.start, token.end));
      if (disabled !== null) boundaries.push({ offset: lineStart, opener: disabledOpener(disabled[1] ?? "") });
    } else if (HEADING.test(line)) {
      const opener = openerOf(line);
      if (opener !== null) boundaries.push({ offset: lineStart, opener });
    }
  }
  return boundaries;
}

/** One past the last block `index` owns: the blocks after it with a higher level. The text before the first heading owns nothing. */
function subtreeEnd(blocks: ReadonlyArray<Pick<PromptBlock, "level">>, index: number): number {
  const level = blocks[index]?.level ?? 0;
  let end = index + 1;
  while (level > 0 && end < blocks.length && (blocks[end]?.level ?? 0) > level) end++;
  return end;
}

function previousSibling(blocks: ReadonlyArray<Pick<PromptBlock, "level">>, index: number): number {
  const level = blocks[index]?.level ?? 0;
  if (level === 0) return -1;
  for (let before = index - 1; before >= 0; before--) {
    const other = blocks[before]?.level ?? 0;
    if (other < level) return -1;
    if (other === level) return before;
  }
  return -1;
}

function nextSibling(blocks: ReadonlyArray<Pick<PromptBlock, "level">>, index: number): number {
  const level = blocks[index]?.level ?? 0;
  if (level === 0) return -1;
  const end = subtreeEnd(blocks, index);
  return end < blocks.length && blocks[end]?.level === level ? end : -1;
}

/** A block is wrapped in a comment, which ends at the first `#}`, so one that holds a comment of its own cannot be wrapped. */
function canWrap(blockText: string): boolean {
  const body = blockText.trimEnd();
  return body !== "" && !body.includes("#}");
}

/**
 * `offset` is added to every position, so a slice of a larger template can be described in place. A template whose
 * `{% if %}`, `{% for %}`, `{% filter %}` or `{% block %}` tags do not pair up has no blocks; the tag that breaks it is
 * reported by line. Blocks start only where no scope is open, so every block is balanced and a template can be cut
 * and rejoined at block starts without breaking a tag.
 */
export function parsePromptBlocks(text: string, offset = 0): PromptBlocksParse {
  const tokens = tokenize(text);
  const scopes = scopeSpans(text, tokens);
  if (!scopes.ok) return scopes;
  const boundaries = findBoundaries(text, tokens, scopes.spans);

  const ranges: Array<{ start: number; end: number; opener: Opener | null }> = [];
  const first = boundaries[0]?.offset ?? text.length;
  if (first > 0 && text.slice(0, first).trim() !== "") ranges.push({ start: 0, end: first, opener: null });
  for (const [index, boundary] of boundaries.entries()) {
    const start = index === 0 && text.slice(0, first).trim() === "" ? 0 : boundary.offset;
    ranges.push({ start, end: boundaries[index + 1]?.offset ?? text.length, opener: boundary.opener });
  }

  const wrappable = ranges.map((range) => canWrap(text.slice(range.start, range.end)));
  const blocks: PromptBlock[] = ranges.map((range) => {
    const blockText = text.slice(range.start, range.end);
    const wrapped = DISABLED_BLOCK.exec(blockText);
    const source = wrapped?.[1] ?? blockText;
    const opener = range.opener;
    return {
      start: range.start + offset,
      end: range.end + offset,
      level: opener?.level ?? 0,
      title: opener?.title ?? "",
      summary: summarize(source, opener?.heading ?? false),
      guard: opener?.guard ?? null,
      disabled: wrapped !== null,
      variables: variablesOf(source),
      canMoveUp: false,
      canMoveDown: false,
      subtreeDisabled: false,
      toggleable: false,
    };
  });

  for (const [index, block] of blocks.entries()) {
    const end = subtreeEnd(blocks, index);
    const subtree = blocks.slice(index, end);
    block.canMoveUp = previousSibling(blocks, index) !== -1;
    block.canMoveDown = nextSibling(blocks, index) !== -1;
    block.subtreeDisabled = subtree.every((member) => member.disabled);
    block.toggleable = block.subtreeDisabled || subtree.some((member, position) => !member.disabled && wrappable[index + position] === true);
  }
  return { ok: true, blocks };
}

/** `text` with the block that starts at `start`, and the blocks under it, swapped with the next block of the same level above (-1) or below (1); `null` when it has no such neighbour. */
export function moveBlock(text: string, start: number, direction: -1 | 1): string | null {
  const parsed = parsePromptBlocks(text);
  if (!parsed.ok) return null;
  const { blocks } = parsed;
  const index = blocks.findIndex((block) => block.start === start);
  if (index === -1) return null;
  const neighbour = direction < 0 ? previousSibling(blocks, index) : nextSibling(blocks, index);
  if (neighbour === -1) return null;
  const [upper, lower] = direction < 0 ? [neighbour, index] : [index, neighbour];
  const upperStart = blocks[upper]?.start ?? 0;
  const lowerStart = blocks[lower]?.start ?? 0;
  const lowerEnd = blocks[subtreeEnd(blocks, lower) - 1]?.end ?? text.length;
  const lowerText = text.slice(lowerStart, lowerEnd);
  // Only the last block of a file can lack a final newline; moved up it must still end its line.
  const separated = lowerText.endsWith("\n") || lowerEnd < text.length ? lowerText : `${lowerText}\n`;
  return text.slice(0, upperStart) + separated + text.slice(upperStart, lowerStart) + text.slice(lowerEnd);
}

/**
 * Turns the block at `start` and the blocks under it off, or on when all of them are off. A block is turned off by
 * wrapping it in a `{# disabled … #}` comment; a block holding a comment of its own is left as it is. `null` when nothing changes.
 */
export function toggleBlock(text: string, start: number): string | null {
  const parsed = parsePromptBlocks(text);
  if (!parsed.ok) return null;
  const { blocks } = parsed;
  const index = blocks.findIndex((block) => block.start === start);
  if (index === -1) return null;
  const turnOff = !blocks[index]?.subtreeDisabled;
  let next = text;
  let changed = false;
  // Later blocks first, so the offsets of the earlier ones stay valid.
  for (let position = subtreeEnd(blocks, index) - 1; position >= index; position--) {
    const block = blocks[position];
    if (block === undefined || block.disabled === turnOff) continue;
    const blockText = text.slice(block.start, block.end);
    let replacement: string | null;
    if (turnOff) {
      const body = blockText.trimEnd();
      replacement = canWrap(blockText) ? `${DISABLED_OPEN}${body}${DISABLED_CLOSE}${blockText.slice(body.length)}` : null;
    } else {
      const wrapped = DISABLED_BLOCK.exec(blockText);
      replacement = wrapped === null ? null : `${wrapped[1] ?? ""}${wrapped[2] ?? ""}`;
    }
    if (replacement === null) continue;
    next = next.slice(0, block.start) + replacement + next.slice(block.end);
    changed = true;
  }
  return changed ? next : null;
}
