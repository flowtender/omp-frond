/** Finds a literal query in a conversation's messages, as the blocks to jump to; the browser and the server's find route share it. */

import type { AgentMessage, ToolCallContent } from "./types";
import { asDisplayedBlock } from "./message-display";

export const FIND_QUERY_MAX_LENGTH = 200;

/** One matching block, addressed the way a search jump addresses it, with how often the query occurs in it. */
export interface FindHit {
  entryId: string;
  blockIndex: number;
  /** Occurrences in the block's source text; a tool call's include its result's. */
  count: number;
}

/** A single occurrence: the `occurrence`-th match (0-based) inside `hits[index]`. */
export interface FindPosition {
  index: number;
  occurrence: number;
}

export interface FindOptions {
  /** Also search tool calls and their results (diffs included), shell output and thinking. */
  deep: boolean;
  /** Thinking blocks omp's `hideThinkingBlock` setting removes from the transcript have nothing to jump to. */
  hideThinking?: boolean;
}

export interface FindResult {
  hits: FindHit[];
  /** Deep results may miss thinking this session holds only as a preview until the server reads it. */
  missingThinking: boolean;
}

export function findHitKey(hit: Pick<FindHit, "entryId" | "blockIndex">): string {
  return `${hit.entryId}:${hit.blockIndex}`;
}

/** Literal and case-insensitive, like the sidebar search. */
export function compileFindQuery(query: string): RegExp | null {
  const needle = query.trim();
  if (!needle || needle.length > FIND_QUERY_MAX_LENGTH) return null;
  return new RegExp(needle.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
}

function countMatches(text: string, matcher: RegExp): number {
  matcher.lastIndex = 0;
  let count = 0;
  while (matcher.exec(text)) count++;
  return count;
}

const callInputText = new WeakMap<ToolCallContent, string>();

function toolCallText(block: ToolCallContent): string {
  let text = callInputText.get(block);
  if (text === undefined) {
    text = `${block.toolName} ${JSON.stringify(block.input ?? {})}`;
    callInputText.set(block, text);
  }
  return text;
}

function contentText(content: unknown): string {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return content.flatMap((block) => block?.type === "text" && typeof block.text === "string" ? [block.text as string] : []).join("\n");
}

/** The hits for `query` in message order; `entryIds` is parallel to `messages`, and a message without an id cannot be jumped to. */
export function findInMessages(
  messages: readonly AgentMessage[],
  entryIds: readonly (string | undefined)[],
  query: string,
  { deep, hideThinking = false }: FindOptions,
): FindResult {
  const compiled = compileFindQuery(query);
  const result: FindResult = { hits: [], missingThinking: false };
  if (!compiled) return result;
  const matcher = new RegExp(compiled.source, "gi");

  // A result is found at the call that made it, where its card is.
  const calls = new Map<string, { at: number; entryId: string; blockIndex: number }>();
  // An `out://` reply is found as its text; its result is never drawn.
  const replies = new Set<string>();
  const found: { at: number; entryId: string; blockIndex: number; count: number }[] = [];
  const add = (at: number, entryId: string, blockIndex: number, text: string) => {
    const count = countMatches(text, matcher);
    if (count > 0) found.push({ at, entryId, blockIndex, count });
  };

  messages.forEach((message, at) => {
    const entryId = entryIds[at];
    if (!entryId) return;
    if (message.role === "user") {
      const blocks = typeof message.content === "string" ? [{ type: "text", text: message.content }] : message.content;
      blocks.forEach((block, blockIndex) => {
        if (block.type === "text") add(at, entryId, blockIndex, block.text);
      });
    } else if (message.role === "assistant") {
      message.content.forEach((recorded, blockIndex) => {
        const block = asDisplayedBlock(recorded);
        if (block !== recorded && recorded.type === "toolCall") replies.add(recorded.toolCallId);
        if (block.type === "toolCall") {
          calls.set(block.toolCallId, { at, entryId, blockIndex });
          if (deep) add(at, entryId, blockIndex, toolCallText(block));
        } else if (block.type === "text") {
          add(at, entryId, blockIndex, block.text);
        } else if (block.type === "thinking" && deep && !hideThinking) {
          if (block.deferred) result.missingThinking = true;
          else add(at, entryId, blockIndex, block.thinking);
        }
      });
    } else if (deep && message.role === "toolResult" && !replies.has(message.toolCallId)) {
      const details = message.details as { diff?: unknown } | undefined;
      const text = `${contentText(message.content)}\n${typeof details?.diff === "string" ? details.diff : ""}`;
      const call = calls.get(message.toolCallId);
      if (call) add(call.at, call.entryId, call.blockIndex, text);
      else add(at, entryId, 0, text);
    } else if (deep && message.role === "bashExecution") {
      add(at, entryId, 0, `${message.command}\n${message.output}`);
    }
  });

  found.sort((a, b) => a.at - b.at || a.blockIndex - b.blockIndex);
  const byKey = new Map<string, FindHit>();
  for (const { entryId, blockIndex, count } of found) {
    const key = findHitKey({ entryId, blockIndex });
    const hit = byKey.get(key);
    if (hit) {
      hit.count += count;
      continue;
    }
    const created = { entryId, blockIndex, count };
    byKey.set(key, created);
    result.hits.push(created);
  }
  return result;
}

/** The occurrence `delta` steps from `from`, wrapping around; with nothing selected, the first (forward) or the last (back). */
export function stepFindPosition(hits: readonly FindHit[], from: FindPosition | null, delta: 1 | -1): FindPosition | null {
  if (hits.length === 0) return null;
  const last = (index: number) => ({ index, occurrence: hits[index].count - 1 });
  if (!from) return delta > 0 ? { index: 0, occurrence: 0 } : last(hits.length - 1);
  const occurrence = from.occurrence + delta;
  if (occurrence >= 0 && occurrence < hits[from.index].count) return { index: from.index, occurrence };
  const index = (from.index + delta + hits.length) % hits.length;
  return delta > 0 ? { index, occurrence: 0 } : last(index);
}

/**
 * Local hits with the server's. The server read the whole branch, so its list is complete and ordered; a local hit it
 * lacks is a message newer than that read, which follows every hit the server found.
 */
export function mergeFindHits(local: readonly FindHit[], remote: readonly FindHit[] | undefined): FindHit[] {
  if (!remote) return local as FindHit[];
  const known = new Set(remote.map(findHitKey));
  return [...remote, ...local.filter((hit) => !known.has(findHitKey(hit)))];
}
