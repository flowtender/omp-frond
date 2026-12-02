/** Finds a literal query in a conversation's messages, as the blocks to jump to; the browser and the server's find route share it. */

import type { AgentMessage, ToolCallContent } from "./types";

export const FIND_QUERY_MAX_LENGTH = 200;

/** One matching block, addressed the way a search jump addresses it. */
export interface FindHit {
  entryId: string;
  blockIndex: number;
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

export function findHitKey(hit: FindHit): string {
  return `${hit.entryId}:${hit.blockIndex}`;
}

/** Literal and case-insensitive, like the sidebar search. */
export function compileFindQuery(query: string): RegExp | null {
  const needle = query.trim();
  if (!needle || needle.length > FIND_QUERY_MAX_LENGTH) return null;
  return new RegExp(needle.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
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
  const matcher = compileFindQuery(query);
  const result: FindResult = { hits: [], missingThinking: false };
  if (!matcher) return result;

  // A result is found at the call that made it, where its card is.
  const calls = new Map<string, { at: number; hit: FindHit }>();
  const found: { at: number; blockIndex: number; hit: FindHit }[] = [];
  const add = (at: number, hit: FindHit) => found.push({ at, blockIndex: hit.blockIndex, hit });

  messages.forEach((message, at) => {
    const entryId = entryIds[at];
    if (!entryId) return;
    if (message.role === "user") {
      const blocks = typeof message.content === "string" ? [{ type: "text", text: message.content }] : message.content;
      blocks.forEach((block, blockIndex) => {
        if (block.type === "text" && matcher.test(block.text)) add(at, { entryId, blockIndex });
      });
    } else if (message.role === "assistant") {
      message.content.forEach((block, blockIndex) => {
        const hit = { entryId, blockIndex };
        if (block.type === "toolCall") {
          calls.set(block.toolCallId, { at, hit });
          if (deep && matcher.test(toolCallText(block))) add(at, hit);
        } else if (block.type === "text") {
          if (matcher.test(block.text)) add(at, hit);
        } else if (block.type === "thinking" && deep && !hideThinking) {
          if (block.deferred) result.missingThinking = true;
          else if (matcher.test(block.thinking)) add(at, hit);
        }
      });
    } else if (deep && message.role === "toolResult") {
      const details = message.details as { diff?: unknown } | undefined;
      const text = `${contentText(message.content)}\n${typeof details?.diff === "string" ? details.diff : ""}`;
      if (!matcher.test(text)) return;
      const call = calls.get(message.toolCallId);
      if (call) add(call.at, call.hit);
      else add(at, { entryId, blockIndex: 0 });
    } else if (deep && message.role === "bashExecution" && matcher.test(`${message.command}\n${message.output}`)) {
      add(at, { entryId, blockIndex: 0 });
    }
  });

  found.sort((a, b) => a.at - b.at || a.blockIndex - b.blockIndex);
  const seen = new Set<string>();
  for (const { hit } of found) {
    const key = findHitKey(hit);
    if (seen.has(key)) continue;
    seen.add(key);
    result.hits.push(hit);
  }
  return result;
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
