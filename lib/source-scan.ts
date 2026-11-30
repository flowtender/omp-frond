/** Finds the line breaks of JavaScript, JSON and Python source that fall outside strings, comments and template literals, and splits live source there for highlighting and formatting. */

export type SourceFamily = "js" | "python";

/** A newline outside any multi-line construct. `end` is the index just after it; `depth` counts open brackets; `last` is the last significant character before it. */
export interface LineBreak {
  end: number;
  depth: number;
  last: string;
}

export function sourceFamily(language: string): SourceFamily | null {
  switch (language) {
    case "javascript": case "js": case "jsx": case "typescript": case "ts": case "tsx": case "json": return "js";
    case "python": case "py": return "python";
    default: return null;
  }
}

// A `/` after one of these starts a regular expression; after an operand or `)` it divides.
const REGEX_PRECEDERS = "(,=:[!&|?{};+-*%<>~^";

/** Index after the closing quote, or of the newline that ends an unterminated string. A backslash continues the line. */
function skipQuoted(text: string, start: number): number {
  const quote = text[start];
  let i = start + 1;
  while (i < text.length) {
    const c = text[i];
    if (c === "\\") i += 2;
    else if (c === quote) return i + 1;
    else if (c === "\n") return i;
    else i++;
  }
  return text.length;
}

function skipLine(text: string, start: number): number {
  const end = text.indexOf("\n", start);
  return end < 0 ? text.length : end;
}

function scanJs(text: string): LineBreak[] {
  const breaks: LineBreak[] = [];
  // One entry per open `${`: the braces opened inside it since.
  const expressions: number[] = [];
  let inTemplate = false;
  let depth = 0;
  let last = "";
  let i = 0;
  while (i < text.length) {
    const c = text[i];
    if (inTemplate) {
      if (c === "\\") i += 2;
      else if (c === "`") { inTemplate = false; last = "`"; i++; }
      else if (c === "$" && text[i + 1] === "{") { inTemplate = false; expressions.push(0); i += 2; }
      else i++;
      continue;
    }
    if (c === "\n") {
      if (!expressions.length) breaks.push({ end: i + 1, depth, last });
      i++;
    } else if (c === " " || c === "\t" || c === "\r") {
      i++;
    } else if (c === "/" && text[i + 1] === "/") {
      i = skipLine(text, i);
    } else if (c === "/" && text[i + 1] === "*") {
      const close = text.indexOf("*/", i + 2);
      if (close < 0) return breaks;
      i = close + 2;
    } else if (c === "/" && (last === "" || REGEX_PRECEDERS.includes(last))) {
      i++;
      let inClass = false;
      while (i < text.length && text[i] !== "\n") {
        const r = text[i];
        if (r === "\\") { i += 2; continue; }
        i++;
        if (r === "[") inClass = true;
        else if (r === "]") inClass = false;
        else if (r === "/" && !inClass) break;
      }
      last = "a";
    } else if (c === "'" || c === '"') {
      i = skipQuoted(text, i);
      last = c;
    } else if (c === "`") {
      inTemplate = true;
      i++;
    } else {
      if (c === "{") {
        if (expressions.length) expressions[expressions.length - 1]++;
        depth++;
      } else if (c === "}" && expressions.length && expressions[expressions.length - 1] === 0) {
        expressions.pop();
        inTemplate = true;
        i++;
        continue;
      } else if (c === "}" && expressions.length) {
        expressions[expressions.length - 1]--;
        depth = Math.max(0, depth - 1);
      } else if (c === "(" || c === "[") depth++;
      else if (c === ")" || c === "]" || c === "}") depth = Math.max(0, depth - 1);
      last = c;
      i++;
    }
  }
  return breaks;
}

function scanPython(text: string): LineBreak[] {
  const breaks: LineBreak[] = [];
  let depth = 0;
  let last = "";
  let i = 0;
  while (i < text.length) {
    const c = text[i];
    if (c === "\n") {
      breaks.push({ end: i + 1, depth, last });
      // Each logical line reports its own last character, except a backslash joins the next line to it.
      if (depth === 0 && last !== "\\") last = "";
      i++;
    } else if (c === " " || c === "\t" || c === "\r") {
      i++;
    } else if (c === "#") {
      i = skipLine(text, i);
    } else if (c === "'" || c === '"') {
      const triple = c.repeat(3);
      if (text.startsWith(triple, i)) {
        let j = i + 3;
        while (j < text.length && !text.startsWith(triple, j)) j += text[j] === "\\" ? 2 : 1;
        if (j >= text.length) return breaks;
        i = j + 3;
      } else {
        i = skipQuoted(text, i);
      }
      last = c;
    } else {
      if (c === "(" || c === "[" || c === "{") depth++;
      else if (c === ")" || c === "]" || c === "}") depth = Math.max(0, depth - 1);
      last = c;
      i++;
    }
  }
  return breaks;
}

export function scanLineBreaks(text: string, family: SourceFamily): LineBreak[] {
  return family === "js" ? scanJs(text) : scanPython(text);
}

/**
 * The text cut at line breaks outside strings, comments and templates. A cut is made at the first such break
 * once a chunk has `minChars`, so growing text keeps every earlier cut. Every chunk but the last ends in a newline.
 */
export function splitHighlightChunks(text: string, family: SourceFamily, minChars: number): string[] {
  const chunks: string[] = [];
  let start = 0;
  for (const { end } of scanLineBreaks(text, family)) {
    if (end - start < minChars) continue;
    chunks.push(text.slice(start, end));
    start = end;
  }
  if (start < text.length || chunks.length === 0) chunks.push(text.slice(start));
  return chunks;
}

/** After a closing brace the next line may continue the expression (`else`, a chained call), so a cut there waits for the next token. */
const CONTINUATION_WORDS: Record<string, true> = {
  else: true, catch: true, finally: true, while: true, in: true, instanceof: true, of: true, as: true, satisfies: true,
};

/** Whether the first token after `from` is a whole identifier that begins a new statement. False while it may still be arriving, or when it is punctuation. */
function startsStatement(text: string, from: number): boolean {
  let i = from;
  for (;;) {
    while (i < text.length && /\s/.test(text[i])) i++;
    if (text.startsWith("//", i)) i = skipLine(text, i);
    else if (text.startsWith("/*", i)) {
      const close = text.indexOf("*/", i + 2);
      if (close < 0) return false;
      i = close + 2;
    } else break;
  }
  const identifier = /[A-Za-z_$][\w$]*/y;
  identifier.lastIndex = i;
  const word = identifier.exec(text)?.[0];
  return word !== undefined && i + word.length < text.length && !Object.hasOwn(CONTINUATION_WORDS, word);
}

/**
 * Complete top-level JavaScript statements, and the unfinished rest. A cut follows a line ending in `;`, or in `}` once the
 * next token shows the line is not continued, with no bracket open.
 */
export function splitStatements(text: string): { complete: string[]; tail: string } {
  const complete: string[] = [];
  let start = 0;
  for (const { end, depth, last } of scanJs(text)) {
    if (depth !== 0 || (last !== ";" && !(last === "}" && startsStatement(text, end)))) continue;
    complete.push(text.slice(start, end));
    start = end;
  }
  return { complete, tail: text.slice(start) };
}

/** Complete Python logical lines (a statement, with any bracketed or backslash continuation), each with its newline, and the unfinished rest. */
export function splitLogicalLines(text: string): { complete: string[]; tail: string } {
  const complete: string[] = [];
  let start = 0;
  for (const { end, depth, last } of scanPython(text)) {
    if (depth !== 0 || last === "\\") continue;
    complete.push(text.slice(start, end));
    start = end;
  }
  return { complete, tail: text.slice(start) };
}
