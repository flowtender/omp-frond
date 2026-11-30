/** Formats JavaScript and Python notebook cells for display, using Prettier in the browser and a server endpoint for Python with a per-source cache. */

import { PYTHON_FORMAT_MAX_CHARS, type PythonFormatterChoice } from "./python-format-shared";
import { scanLineBreaks, splitLogicalLines, splitStatements } from "./source-scan";

export async function formatEvalJavaScript(source: string): Promise<string> {
  if (/^\s*%/.test(source)) return source;
  try {
    const [{ format }, babel, estree] = await Promise.all([
      import("prettier/standalone"),
      import("prettier/plugins/babel"),
      import("prettier/plugins/estree"),
    ]);
    const formatted = await format(source, { parser: "babel", plugins: [babel.default, estree.default] });
    return source.endsWith("\n") ? formatted : formatted.replace(/\n$/, "");
  } catch {
    // A cell may be incomplete or use syntax the formatter doesn't recognize.
    return source;
  }
}

const MAX_JAVASCRIPT_CHUNK_CACHE_ENTRIES = 300;
const javascriptChunks = new Map<string, Promise<string>>();
const formattedJavascriptChunks = new Map<string, string>();

/** The statements' answer once formatted, or undefined while it is being formatted. */
export function peekFormattedJavaScriptChunk(chunk: string): string | undefined {
  return formattedJavascriptChunks.get(chunk);
}

/**
 * One complete top-level statement (`splitStatements`) as the formatter lays it out, keeping the whitespace around it.
 * A chunk the formatter rejects stays as written. Answers are kept per chunk, so a statement that streamed in whole
 * is formatted once however often the cell re-renders.
 */
export function formatJavaScriptChunk(chunk: string): Promise<string> {
  const cached = javascriptChunks.get(chunk);
  if (cached) return cached;
  const lead = /^\s*/.exec(chunk)![0];
  const trail = chunk.length > lead.length ? /\s*$/.exec(chunk)![0] : "";
  const pending = formatEvalJavaScript(chunk.slice(lead.length, chunk.length - trail.length)).then((formatted) => {
    const result = lead + formatted + trail;
    formattedJavascriptChunks.set(chunk, result);
    return result;
  });
  javascriptChunks.set(chunk, pending);
  if (javascriptChunks.size > MAX_JAVASCRIPT_CHUNK_CACHE_ENTRIES) {
    const oldest = javascriptChunks.keys().next().value!;
    javascriptChunks.delete(oldest);
    formattedJavascriptChunks.delete(oldest);
  }
  return pending;
}

export interface PythonFormatRequest {
  cwd?: string;
  formatter: PythonFormatterChoice;
}

const MAX_PYTHON_CACHE_ENTRIES = 200;
const pythonFormatCache = new Map<string, Promise<string>>();

async function requestPythonFormat(source: string, { cwd, formatter }: PythonFormatRequest): Promise<string | null> {
  try {
    const response = await fetch("/api/format/python", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ source, cwd, formatter }),
    });
    if (!response.ok) return null;
    const data = await response.json() as { formatted?: unknown };
    return typeof data.formatted === "string" ? data.formatted : source;
  } catch {
    return null;
  }
}

/**
 * The cell as the machine's own Python formatter lays it out, or the cell itself
 * when there is no formatter, the cell is not valid Python, or it is a `%` command.
 * Answers are kept per source, so re-rendering a card asks the server once.
 */
export function formatEvalPython(source: string, request: PythonFormatRequest): Promise<string> {
  if (/^\s*%/.test(source) || source.length > PYTHON_FORMAT_MAX_CHARS) return Promise.resolve(source);
  const key = `${request.formatter}\0${request.cwd ?? ""}\0${source}`;
  const cached = pythonFormatCache.get(key);
  if (cached) return cached;
  const pending = requestPythonFormat(source, request).then((formatted) => {
    // A failed request is not remembered: the formatter may be reachable next time.
    if (formatted === null) pythonFormatCache.delete(key);
    return formatted ?? source;
  });
  pythonFormatCache.set(key, pending);
  if (pythonFormatCache.size > MAX_PYTHON_CACHE_ENTRIES) {
    const oldest = pythonFormatCache.keys().next().value;
    if (oldest !== undefined) pythonFormatCache.delete(oldest);
  }
  return pending;
}

const MAX_PYTHON_LINE_CACHE_ENTRIES = 600;
const formattedPythonLines = new Map<string, string>();
const pythonLineRequests = new Map<string, Promise<string>>();

const pythonLineKey = (chunk: string, { cwd, formatter }: PythonFormatRequest) => `${formatter}\0${cwd ?? ""}\0${chunk}`;

/** Whether a logical line can be formatted without the lines around it: a block header, decorator, comment or `%` command cannot. */
function standsAlone(chunk: string): boolean {
  if (!chunk.trim() || /^\s*(?:#|@|%)/.test(chunk)) return false;
  return scanLineBreaks(chunk, "python").at(-1)?.last !== ":";
}

async function formatPythonLine(chunk: string, request: PythonFormatRequest): Promise<string> {
  if (!standsAlone(chunk)) return chunk;
  // A newline inside a string literal is part of its value, and dedenting then indenting would rewrite whitespace-only lines in it.
  if ((chunk.match(/\n/g)?.length ?? 0) !== scanLineBreaks(chunk, "python").length) return chunk;
  const indent = /^[ \t]*/.exec(chunk)![0];
  const lines = chunk.replace(/\n$/, "").split("\n");
  // A continuation line indented less than its statement cannot be moved to column 0 without changing it.
  if (!lines.every((line) => line.startsWith(indent) || !line.trim())) return chunk;
  const source = lines.map((line) => line.slice(indent.length)).join("\n");
  const formatted = await formatEvalPython(source, request);
  if (formatted === source) return chunk;
  return formatted.split("\n").map((line) => line && indent + line).join("\n") + (chunk.endsWith("\n") ? "\n" : "");
}

/** Formats a stream of cell source in pieces whose completed ones keep their layout while the rest still arrives. */
export interface ChunkFormatter {
  /** The finished pieces of `source`, in order, and the unfinished rest. */
  split(source: string): { complete: string[]; tail: string };
  /** A piece's formatted text once known, undefined while it is being formatted. */
  peek(chunk: string): string | undefined;
  format(chunk: string): Promise<string>;
}

export const javascriptChunkFormatter: ChunkFormatter = {
  split: splitStatements,
  peek: peekFormattedJavaScriptChunk,
  format: formatJavaScriptChunk,
};

/**
 * Python cells are formatted a logical line at a time, each dedented to column 0 and indented back. This gets most of
 * the formatter's effect (one-line blocks split, quotes and spacing normalized, long calls wrapped) without the
 * blank-line rules between definitions, and a block header (`if x:`) is left as written.
 */
export function pythonChunkFormatter(request: PythonFormatRequest): ChunkFormatter {
  return {
    split: splitLogicalLines,
    peek: (chunk) => formattedPythonLines.get(pythonLineKey(chunk, request)),
    format(chunk) {
      const key = pythonLineKey(chunk, request);
      const cached = pythonLineRequests.get(key);
      if (cached) return cached;
      const pending = formatPythonLine(chunk, request).then((formatted) => {
        formattedPythonLines.set(key, formatted);
        return formatted;
      });
      pythonLineRequests.set(key, pending);
      if (pythonLineRequests.size > MAX_PYTHON_LINE_CACHE_ENTRIES) {
        const oldest = pythonLineRequests.keys().next().value!;
        pythonLineRequests.delete(oldest);
        formattedPythonLines.delete(oldest);
      }
      return pending;
    },
  };
}
