/** Provides the display helpers for assistant messages in the chat transcript, covering thinking previews and pieces, block filtering, answer splitting, and error or truncation notices. */

import type { AgentMessage, AssistantContentBlock, AssistantMessage, TextContent, ThinkingContent, ToolCallContent } from "./types";
import { parseStreamingToolArgs } from "./streaming-tool-args";

export interface DisplayOptions {
  isStreaming?: boolean;
  /** omp's `hideThinkingBlock` setting: drop thinking blocks entirely. */
  hideThinking?: boolean;
}

/** The render options for omp's `hideThinkingBlock` setting; the transcript grouping and each message row build theirs here so they cannot disagree. */
export function displayOptionsFor(hideThinkingBlock: boolean, isStreaming?: boolean): DisplayOptions {
  return isStreaming === undefined ? { hideThinking: hideThinkingBlock } : { isStreaming, hideThinking: hideThinkingBlock };
}

/** The latest paragraph of a thinking text on one line, cut at 240 characters; the collapsed block shows it. */
export function getThinkingPreview(thinking: string): string {
  const end = thinking.trimEnd().length;
  let start = end;
  // Walk back line by line to the blank line above the last paragraph, so a long text costs only that paragraph.
  for (let at = end; at > 0;) {
    const lineStart = thinking.lastIndexOf("\n", at - 1) + 1;
    if (!/\S/.test(thinking.slice(lineStart, at))) break;
    start = lineStart;
    at = lineStart - 1;
  }
  return thinking.slice(start, Math.min(end, start + 2000)).replace(/\s+/g, " ").trim().match(/^.{0,240}/u)?.[0].trimEnd() ?? "";
}

export const THINKING_PIECE_CHARS = 8_000;

/** A piece of a thinking text; `lineBreak`: a "\n" follows it there, left out of the pieces. */
export interface ThinkingPiece {
  text: string;
  lineBreak: boolean;
}

/**
 * Cuts a long thinking text at the first line break past each
 * THINKING_PIECE_CHARS characters, so the expanded block lays it out piece
 * by piece. The line break at a cut is left out: the block boundary
 * stands in for it. One that ends an empty line is never a cut. A piece with
 * no line break by twice THINKING_PIECE_CHARS is cut there, losing nothing
 * and never splitting a surrogate pair. A cut depends only on the text
 * before it, so while thinking streams only the last piece changes. Text that
 * fits one piece stays one.
 */
export function splitThinkingPieces(thinking: string): ThinkingPiece[] {
  const pieces: ThinkingPiece[] = [];
  let start = 0;
  while (thinking.length - start > THINKING_PIECE_CHARS) {
    const from = start + THINKING_PIECE_CHARS;
    const hardCut = from + THINKING_PIECE_CHARS;
    // Searched up to the hard cut only: an unbroken line is not scanned to
    // its end again for every piece.
    const window = thinking.slice(from, hardCut + 1);
    let found = window.indexOf("\n");
    // Never at a "\n" that ends an empty line: the piece would end in a line
    // break, and a block draws no line for a trailing one, so that empty line
    // would be lost.
    while (found >= 0 && /\n\r?$/.test(thinking.slice(from + found - 2, from + found))) {
      found = window.indexOf("\n", found + 1);
    }
    if (found >= 0) {
      const lineBreak = from + found;
      if (lineBreak === thinking.length - 1) break;
      pieces.push({ text: thinking.slice(start, lineBreak), lineBreak: true });
      start = lineBreak + 1;
    } else if (thinking.length > hardCut) {
      const last = thinking.charCodeAt(hardCut - 1);
      const cut = last >= 0xd800 && last <= 0xdbff ? hardCut - 1 : hardCut;
      pieces.push({ text: thinking.slice(start, cut), lineBreak: false });
      start = cut;
    } else {
      break;
    }
  }
  pieces.push({ text: thinking.slice(start), lineBreak: false });
  return pieces;
}

/**
 * pi's TUI renders a custom message only when `display` is set; `display: false`
 * is how an extension keeps a message for the model alone. The chat skips it too.
 */
export function isHiddenCustomMessage(message: { role?: AgentMessage["role"]; display?: boolean }): boolean {
  return message.role === "custom" && !message.display;
}

export function isMessageGroupAnchor(message: { role?: AgentMessage["role"]; customType?: string; display?: boolean }): boolean {
  // Displayed omp async results and compaction summaries start turns; other
  // custom messages stay inside the current turn.
  return message.role === "user"
    || (message.role === "custom" && !isHiddenCustomMessage(message) && (
      message.customType === "compaction"
      || message.customType === "async-result"
    ));
}

export function isEmptyThinkingBlock(block: AssistantContentBlock, options: DisplayOptions = {}): block is ThinkingContent {
  return block.type === "thinking" && !block.deferred && !options.isStreaming && block.thinking.trim() === "";
}

/** True for blocks the transcript must not render at all. */
export function isHiddenAssistantBlock(block: AssistantContentBlock, options: DisplayOptions = {}): boolean {
  if (options.hideThinking && block.type === "thinking") return true;
  return isEmptyThinkingBlock(block, options);
}

export function getDisplayableAssistantBlocks(
  message: AssistantMessage,
  options: DisplayOptions = {},
): AssistantContentBlock[] {
  return (message.content ?? []).filter((block) => !isHiddenAssistantBlock(block, options));
}

/**
 * The Markdown of a `write` to `out://`, omp's mid-turn reply channel, read from the arguments while
 * they still stream; undefined for any other block, and for a reply whose `result` failed, which stays a tool card.
 */
export function outReplyText(block: AssistantContentBlock, result?: { isError?: boolean }): string | undefined {
  if (block.type !== "toolCall" || block.toolName !== "write" || result?.isError) return undefined;
  const input = block.rawInput === undefined ? block.input : parseStreamingToolArgs(block.rawInput);
  if (typeof input.path !== "string" || !input.path.startsWith("out://")) return undefined;
  return typeof input.content === "string" ? input.content : "";
}

/** `block` as the transcript draws it: an `out://` reply becomes the text block it is shown as. */
export function asDisplayedBlock(block: AssistantContentBlock, result?: { isError?: boolean }): AssistantContentBlock {
  const reply = outReplyText(block, result);
  return reply === undefined ? block : { type: "text", text: reply } satisfies TextContent;
}

export function getAssistantErrorMessage(
  message: AssistantMessage,
  options: DisplayOptions = {},
): string | null {
  if (options.isStreaming || message.stopReason !== "error") return null;
  return message.errorMessage?.trim() || "Unknown provider error";
}

/**
 * A turn that ended on `stopReason: "length"` spent its whole output budget
 * (often on reasoning alone) and produced no final answer; without a notice it
 * looks like a hung session. The copy lives in i18n (`chat.truncatedByOutputLimit`).
 */
export function isAssistantTruncated(
  message: AssistantMessage,
  options: DisplayOptions = {},
): boolean {
  return !options.isStreaming && message.stopReason === "length";
}

/** Text, an image, or a tool call is an answer. Thinking alone is not. */
export function hasAssistantAnswer(message: AssistantMessage): boolean {
  return (message.content ?? []).some((block) => {
    if (block.type === "text") return block.text.trim().length > 0;
    return block.type === "image" || block.type === "toolCall";
  });
}

function isFinalAnswerBlock(block: AssistantContentBlock): boolean {
  return block.type === "text" || block.type === "image" || outReplyText(block) !== undefined;
}

export function splitFinalAssistantBlocks(
  message: AssistantMessage,
  options: DisplayOptions = {},
): { answerBlocks: AssistantContentBlock[]; processBlocks: AssistantContentBlock[] } {
  const blocks = getDisplayableAssistantBlocks(message, options);
  const lastProcessIndex = blocks.findLastIndex((block) => !isFinalAnswerBlock(block));
  if (lastProcessIndex === -1) {
    return { answerBlocks: blocks, processBlocks: [] };
  }
  return {
    answerBlocks: blocks.slice(lastProcessIndex + 1),
    processBlocks: blocks.slice(0, lastProcessIndex + 1),
  };
}

export function countToolCallBlocks(blocks: AssistantContentBlock[]): number {
  return blocks.filter((block): block is ToolCallContent => block.type === "toolCall").length;
}

/**
 * Process details start collapsed only above a real answer: text or an image in
 * the answer the turn shows (null when it shows none). Under an error or
 * truncation notice alone they stay open, since text the turn wrote before its
 * last tool call sits in them and would be hidden.
 */
export function collapsesProcessDetails(answer: AssistantMessage | null): boolean {
  return (answer?.content ?? []).some((block) => {
    const shown = asDisplayedBlock(block);
    return shown.type === "image" || (shown.type === "text" && shown.text.trim().length > 0);
  });
}

const REACTION_GRAPHEME = /^(?:[#*0-9]\uFE0F?\u20E3|[\p{Extended_Pictographic}\p{Regional_Indicator}][\p{Extended_Pictographic}\p{Emoji_Modifier}\p{Regional_Indicator}\u{E0020}-\u{E007F}\uFE0F\u200D\u20E3]*)$/u;
const graphemes = typeof Intl.Segmenter === "function" ? new Intl.Segmenter(undefined, { granularity: "grapheme" }) : null;

/**
 * Splits the reaction emoji off the front of a reply, as omp's `tui.reactions`
 * setting invites the agent to open with one. The emoji must be one whole grapheme
 * (ZWJ sequence, skin tone, flag and keycap included) followed by whitespace, which is
 * dropped with it. While streaming, an emoji with nothing after it yet counts too, so it
 * does not show in the prose for one chunk before moving. Without a reaction `body` is `text`.
 */
export function splitReactionEmoji(text: string, isStreaming = false): { emoji?: string; body: string } {
  const start = text.length - text.trimStart().length;
  const first = graphemes?.segment(text.slice(start))[Symbol.iterator]().next().value?.segment;
  if (!first || !REACTION_GRAPHEME.test(first)) return { body: text };
  const rest = text.slice(start + first.length);
  if (rest === "") return isStreaming ? { emoji: first, body: "" } : { body: text };
  const space = rest.match(/^[ \t]*\r?\n|^[ \t]+/);
  return space ? { emoji: first, body: rest.slice(space[0].length) } : { body: text };
}
