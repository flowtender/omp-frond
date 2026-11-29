/** Tokenizes source text with Prism into one token list per line, and compares token lists by content so unchanged lines can skip rendering. */

import { refractor } from "refractor/core";
import type { RootContent } from "hast";
import { sourceFamily, splitHighlightChunks } from "./source-scan";

export interface SyntaxToken {
  text: string;
  className: string;
}

/** One token list per line of `text`; null when `language` is not registered. A token that spans lines is split at each newline. */
export function highlightLines(text: string, language: string): SyntaxToken[][] | null {
  if (!refractor.registered(language)) return null;
  const lines: SyntaxToken[][] = [[]];
  const visit = (node: RootContent, classes: string) => {
    if (node.type === "text") {
      node.value.split("\n").forEach((part, index) => {
        if (index) lines.push([]);
        if (part) lines[lines.length - 1].push({ text: part, className: classes });
      });
    } else if (node.type === "element") {
      const own = node.properties.className?.join(" ");
      const nested = own ? (classes ? `${classes} ${own}` : own) : classes;
      node.children.forEach((child) => visit(child, nested));
    }
  };
  refractor.highlight(text, language).children.forEach((node) => visit(node, ""));
  return lines;
}

export function sameTokens(a: readonly SyntaxToken[] | undefined, b: readonly SyntaxToken[] | undefined): boolean {
  if (a === b) return true;
  return a?.length === b?.length
    && (a ?? []).every((token, index) => token.text === b![index].text && token.className === b![index].className);
}

/** Chunks of this many characters or more are cut at the next safe line break. */
const CHUNK_MIN_CHARS = 1200;
const MAX_CACHED_CHUNKS = 400;
const chunkCache = new Map<string, SyntaxToken[][]>();

/**
 * Like highlightLines, but for languages whose strings, comments and templates `lib/source-scan.ts` can find, the text is
 * tokenized in chunks cut at line breaks outside them, each chunk remembered by its text. Text that grows at its end
 * tokenizes only the chunk that changed. Other languages are tokenized whole.
 */
export function highlightChunked(text: string, language: string): SyntaxToken[][] | null {
  const family = sourceFamily(language);
  if (!family) return highlightLines(text, language);
  if (!refractor.registered(language)) return null;
  const chunks = splitHighlightChunks(text, family, CHUNK_MIN_CHARS);
  const lines: SyntaxToken[][] = [];
  chunks.forEach((chunk, index) => {
    const key = `${language}\0${chunk}`;
    let tokens = chunkCache.get(key);
    if (tokens) {
      chunkCache.delete(key);
    } else {
      tokens = highlightLines(chunk, language)!;
      if (chunkCache.size >= MAX_CACHED_CHUNKS) chunkCache.delete(chunkCache.keys().next().value!);
    }
    chunkCache.set(key, tokens);
    // A chunk ends in a newline, so its last (empty) line is the first line of the next chunk.
    lines.push(...(index < chunks.length - 1 ? tokens.slice(0, -1) : tokens));
  });
  return lines;
}