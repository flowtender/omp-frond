#!/usr/bin/env bun
// Generates the file map (docs/reference/file-map.md and one page per area in docs/reference/file-map/)
// from the header comment of each source file and the paths the reference docs name.
// `bun run docs:map` rewrites the files; `bun scripts/generate-file-map.mjs --check` reports drift.
// A source file without a header comment is an error: write the comment, never an override list.
import { existsSync, readdirSync, readFileSync, rmSync, statSync, mkdirSync, writeFileSync } from "node:fs";
import { posix } from "node:path";
import { assignAreas, ROUTE_ROOTS } from "./file-map-areas.mjs";
import { importGraph } from "./file-map-imports.mjs";

const INDEX = "docs/reference/file-map.md";
const AREA_DIR = "docs/reference/file-map";
const REFERENCE_DIR = "docs/reference";
const ROOTS = ["app", "worker", "bin", "lib", "components", "hooks"];
const SOURCE_FILE = /\.(ts|tsx|js)$/;
const NOT_DESCRIBED = /\.(test|d)\.tsx?$/;
const DIRECTIVE_LINE = /^(#!|["']use (client|server|strict)["'];?\s*$)/;
const TOOLING_COMMENT = /^(\/\/|\/\*)\s*(eslint|@ts-|prettier|biome|istanbul|c8|<reference)/;
const MAX_LENGTH = 220;

/** Index of the first line after shebang, directives and tooling comments. */
function headerStart(lines) {
  let index = 0;
  while (index < lines.length && (lines[index].trim() === "" || DIRECTIVE_LINE.test(lines[index]) || TOOLING_COMMENT.test(lines[index].trim()))) index++;
  return index;
}

/** The comment block that opens a file, as plain text; undefined when the file opens with code. */
export function headerComment(source) {
  const lines = source.split("\n");
  const start = headerStart(lines);
  const first = lines[start]?.trim() ?? "";
  const block = [];
  if (first.startsWith("/*")) {
    for (let index = start; index < lines.length; index++) {
      block.push(lines[index]);
      if (lines[index].includes("*/")) break;
    }
    return block.join("\n").replace(/^\s*\/\*+/, "").replace(/\*+\/\s*$/, "").split("\n").map((line) => line.replace(/^\s*\*? ?/, "")).join("\n").trim() || undefined;
  }
  if (first.startsWith("//")) {
    for (let index = start; index < lines.length && lines[index].trim().startsWith("//"); index++) block.push(lines[index].trim().replace(/^\/\/ ?/, ""));
    return block.join("\n").trim() || undefined;
  }
  return undefined;
}

/** First sentence of the header comment, on one line. */
export function describe(source) {
  const comment = headerComment(source);
  if (!comment || comment.startsWith("@")) return undefined;
  const paragraph = comment.split(/\n\s*\n/)[0].replace(/\s+/g, " ").trim();
  const sentence = /^(.+?[.!?])(?:\s|$)/.exec(paragraph)?.[1] ?? paragraph;
  return sentence.length > MAX_LENGTH ? `${sentence.slice(0, MAX_LENGTH - 1)}…` : sentence;
}

/** Writes `description` as a one-line header comment above the first import or statement. */
export function withHeader(source, description) {
  const lines = source.split("\n");
  let start = 0;
  while (start < lines.length && (DIRECTIVE_LINE.test(lines[start]) || TOOLING_COMMENT.test(lines[start].trim()) || (lines[start].trim() === "" && start > 0))) start++;
  const needsBlankBefore = start > 0 && lines[start - 1].trim() !== "";
  const insertion = [...(needsBlankBefore ? [""] : []), `/** ${description} */`];
  lines.splice(start, 0, ...insertion);
  return lines.join("\n");
}

export function httpMethods(source) {
  const methods = new Set();
  for (const match of source.matchAll(/export\s+(?:async\s+function|const|function)\s+(GET|POST|PUT|PATCH|DELETE)\b/g)) methods.add(match[1]);
  return [...methods];
}

function walk(directory) {
  if (!existsSync(directory)) return [];
  return readdirSync(directory).sort().flatMap((name) => {
    const path = posix.join(directory, name);
    if (statSync(path).isDirectory()) return name.startsWith("__") ? [] : walk(path);
    return SOURCE_FILE.test(name) && !NOT_DESCRIBED.test(name) ? [path] : [];
  });
}

export function sourceFiles() {
  return ROOTS.flatMap((root) => walk(root));
}

function firstSentence(text) {
  const flat = text.replace(/\[([^\]]+)\]\([^)]*\)/g, "$1").replace(/[`*]/g, "").replace(/\s+/g, " ").trim();
  return /^(.+?[.!?])(?:\s|$)/.exec(flat)?.[1] ?? flat;
}

/** A reference doc's title (its first heading) and, when prose follows it, that prose's first sentence. */
export function describeDoc(name, text) {
  const lines = text.split("\n");
  const heading = lines.findIndex((line) => line.startsWith("# "));
  const title = heading === -1 ? name : lines[heading].slice(2).trim();
  const next = heading === -1 ? undefined : lines.slice(heading + 1).find((line) => line.trim() !== "");
  const isProse = next !== undefined && !/^\s*(#|[-*>|`]|\d+\.)/.test(next);
  return { title, summary: isProse ? firstSentence(next) : undefined };
}

function referenceDocs() {
  return readdirSync(REFERENCE_DIR)
    .filter((file) => file.endsWith(".md") && file !== posix.basename(INDEX))
    .sort()
    .map((file) => {
      const name = file.replace(/\.md$/, "");
      const text = readFileSync(posix.join(REFERENCE_DIR, file), "utf8");
      return { name, text, ...describeDoc(name, text) };
    });
}

const plural = (count) => `${count} file${count === 1 ? "" : "s"}`;

function rowsBlock(files, describeFile) {
  const rows = files.map(({ path, also }) => {
    const text = describeFile(path);
    return [path, also.length > 0 ? `${text} (also: ${also.join(", ")})` : text];
  });
  const width = Math.max(...rows.map(([path]) => path.length));
  return ["```", ...rows.map(([path, text]) => `${path.padEnd(width)}  ${text}`), "```"];
}

function areaPage(area, describeFile) {
  const named = area.files.filter((file) => !file.inferred);
  const inferred = area.files.filter((file) => file.inferred);
  const intro = area.doc
    ? `Files that the reference doc [${area.doc}.md](../${area.doc}.md) names. Back to the [file map](../file-map.md).`
    : "Files that no reference doc names, grouped by directory and filename prefix. Back to the [file map](../file-map.md).";
  return [
    `# ${area.title}`, "", intro, "", ...rowsBlock(named, describeFile),
    ...(inferred.length === 0 ? [] : [
      "", "## Related by imports", "",
      "No reference doc names these files, but most of the files they import or that import them are named above.", "",
      ...rowsBlock(inferred, describeFile),
    ]),
    "",
  ].join("\n");
}

function indexPage(areas) {
  const entry = (area) => {
    const link = `[${area.title}](file-map/${area.slug}.md)`;
    const inferred = area.files.filter((file) => file.inferred).length;
    const count = inferred === 0 ? plural(area.files.length) : `${plural(area.files.length - inferred)} named, ${inferred} by imports`;
    return `- ${link}, ${count}${area.summary ? `: ${area.summary}` : ""}`;
  };
  return [
    "# File map",
    "",
    "Generated by `bun run docs:map` from the header comment of each source file and the paths the reference docs name; edit the comment or the doc, not these files. `bun run docs:check` reports a stale map or a file without a header comment.",
    "",
    "Each source file is in one area. The reference doc that names a file by path owns it (the doc that names it most often, if several do); failing that, a doc that names its unique file name. A file's row ends `(also: …)` when other docs name it too. A file no doc names joins a doc's area under \"Related by imports\" when most of the files it imports or that import it belong to that doc; the rest are grouped by directory and filename prefix.",
    "",
    "Most routes are served by the SDK worker and relayed by the web server; a few are answered by the web server itself (see [architecture](../../architecture.md)).",
    "",
    "## Areas with a reference doc",
    "",
    ...areas.filter((area) => area.doc).map(entry),
    "",
    "## Areas no reference doc covers",
    "",
    ...areas.filter((area) => !area.doc).map(entry),
    "",
  ].join("\n");
}

/** @returns {{ pages: Map<string, string>, missing: string[] }} the text of every generated page by path, and the files with no header comment */
export function buildFileMap() {
  const missing = [];
  const descriptions = new Map();
  for (const path of sourceFiles()) {
    const source = readFileSync(path, "utf8");
    const description = describe(source);
    if (!description) missing.push(path);
    const methods = ROUTE_ROOTS.some((root) => path.startsWith(root)) ? httpMethods(source).join("/") : "";
    descriptions.set(path, methods ? `${methods} ${description ?? ""}`.trim() : (description ?? ""));
  }
  const paths = [...descriptions.keys()];
  const areas = assignAreas(paths, referenceDocs(), importGraph(paths, (path) => readFileSync(path, "utf8")));
  const pages = new Map([[INDEX, indexPage(areas)]]);
  for (const area of areas) pages.set(posix.join(AREA_DIR, `${area.slug}.md`), areaPage(area, (path) => descriptions.get(path)));
  return { pages, missing };
}

/** Generated pages whose file differs from the text, is missing, or is left over from an area that no longer exists. */
export function stalePages(pages) {
  const stale = [...pages].filter(([path, text]) => !existsSync(path) || readFileSync(path, "utf8") !== text).map(([path]) => path);
  const leftover = existsSync(AREA_DIR) ? readdirSync(AREA_DIR).map((name) => posix.join(AREA_DIR, name)).filter((path) => !pages.has(path)) : [];
  return [...stale, ...leftover];
}

function main() {
  const { pages, missing } = buildFileMap();
  if (missing.length > 0) {
    for (const path of missing) console.error(`${path}  missing-header  opens with code; add a one-sentence header comment`);
    process.exitCode = 1;
    return;
  }
  const stale = stalePages(pages);
  if (process.argv.includes("--check")) {
    for (const path of stale) console.error(`${path}  stale-file-map  run bun run docs:map`);
    if (stale.length > 0) process.exitCode = 1;
    else console.log("file map ok");
    return;
  }
  rmSync(AREA_DIR, { recursive: true, force: true });
  mkdirSync(AREA_DIR, { recursive: true });
  for (const [path, text] of pages) writeFileSync(path, text);
  console.log(`wrote ${pages.size} pages under ${posix.dirname(INDEX)}`);
}

if (import.meta.main) main();
