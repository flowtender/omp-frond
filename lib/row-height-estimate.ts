/**
 * Estimates the rendered height of a transcript row from its text and the column width, so a row that was never measured still gets a plausible placeholder.
 * Pure arithmetic over an injected text-width function; the estimator worker supplies one backed by OffscreenCanvas.
 * Sizes the components also draw from come from `transcript-metrics.ts`; the rest are repeated here beside the stylesheet rule that sets them.
 * Every row is priced in its default state: tool and thinking cards collapsed, a failed tool result open.
 */

import type { ChatTranscriptItem } from "./chat-transcript";
import { FLOW_GAP, FOLD_SLOT, MODEL_BAND, TOOLS_BAND, rowHeight } from "./flow-wires";
import {
  REPLY_COPY_BUTTON_HEIGHT, REPLY_IMAGE_MAX_HEIGHT, SHELL_COMMAND_FONT_SIZE, SHELL_COMMAND_LINE_HEIGHT, THINKING_FONT_SIZE, THINKING_LINE_HEIGHT,
  THINKING_PADDING_Y, TOOL_HEADER_FONT_SIZE, TOOL_HEADER_PADDING_Y, USER_BUBBLE_LINE_HEIGHT, USER_BUBBLE_MAX_HEIGHT,
  USER_BUBBLE_PADDING_X, USER_BUBBLE_PADDING_Y, USER_BUBBLE_WIDTH_RATIO, USER_IMAGE_MAX_SIZE,
} from "./transcript-metrics";
import type { AgentMessage, ToolCallContent, ToolResultMessage } from "./types";
import { asDisplayedBlock } from "./message-display";

/** The box a run of prose is drawn in: how much of the column it takes, and the border and padding around the text. */
export interface ProseBox {
  /** Share of the column width the box may take. */
  widthRatio: number;
  /** Border and horizontal padding, subtracted from the box's width. */
  inset: number;
  /** Border and vertical padding, added to the text's height. */
  chrome: number;
  lineHeight: number;
  maxHeight?: number;
}

/** A 1px border on each side. */
const BORDER = 2;
/** `.chat-reply-card`: 1px border, 8px 10px padding; `.markdown-body` sets the 1.7 line height. */
const REPLY_BOX: ProseBox = { widthRatio: 1, inset: BORDER + 20, chrome: BORDER + 16, lineHeight: 1.7 };
const USER_BOX: ProseBox = {
  widthRatio: USER_BUBBLE_WIDTH_RATIO,
  inset: BORDER + 2 * USER_BUBBLE_PADDING_X,
  chrome: BORDER + 2 * USER_BUBBLE_PADDING_Y,
  lineHeight: USER_BUBBLE_LINE_HEIGHT,
  maxHeight: USER_BUBBLE_MAX_HEIGHT,
};
const PLAIN_BOX: ProseBox = { widthRatio: 1, inset: 0, chrome: 0, lineHeight: 1.7 };
const BOXES = { reply: REPLY_BOX, user: USER_BOX, plain: PLAIN_BOX };

/**
 * `prose` wraps inside its box and may carry the reply footer; `code` keeps its lines, clipped at `maxHeight`;
 * `thinking` is a collapsed thinking card; `fixed` is a known height that sits among sibling blocks;
 * `icons` is the token-flow row of one icon per tool call; `spacer` is margin that takes no gap before or after it.
 */
export type EstimateBlock =
  | { kind: "prose"; text: string; box?: "reply" | "user" | "plain"; footer?: number }
  | { kind: "code"; text: string; lineHeight: number; chrome: number; maxHeight: number }
  | { kind: "thinking" }
  | { kind: "fixed"; height: number }
  | { kind: "icons"; count: number }
  | { kind: "spacer"; height: number };

export interface EstimateMetrics {
  /** Column width in px. */
  width: number;
  fontSize: number;
}

export type MeasureText = (text: string) => number;

/** The `flex flex-col gap-2` around an assistant message's blocks. */
const BLOCK_GAP = 8;
const PARAGRAPH_GAP = 8;
/** `.transcript-message` margin-bottom; the token-flow layout (`.transcript-flow-layout`) drops it, because the wire rows carry the space between cards. */
const MESSAGE_GAP = 16;
const MESSAGE_GAP_FLOW = 0;
/** Model name above a reply outside token flow: an 11px line (about 1.2 times its size) and 4px margin. */
const MODEL_LABEL_HEIGHT = 17;
/** `.transcript-reply-footer` margin-top 4px above the copy button; in token flow the footer floats under its card and takes no height. */
const REPLY_FOOTER_HEIGHT = 4 + REPLY_COPY_BUTTON_HEIGHT;
/** A `line-height: normal` line is about 1.25 times its font size. */
const NORMAL_LINE_HEIGHT = 1.25;
/** Collapsed `ToolCard`: 1px borders around its header button's padding and one line of text. */
const TOOL_CARD_HEIGHT = BORDER + 2 * TOOL_HEADER_PADDING_Y + Math.round(TOOL_HEADER_FONT_SIZE * NORMAL_LINE_HEIGHT);
/** Collapsed shell card: the command line pads 11px above and 9px below inside a 1px border. */
const SHELL_LINE_HEIGHT = Math.round(SHELL_COMMAND_FONT_SIZE * SHELL_COMMAND_LINE_HEIGHT);
const SHELL_CHROME = BORDER + 11 + 9;
/** A failed result opens its card: `.shell-output-body` at 12px, line height 1.55, padding and divider, capped at 420px. */
const OPEN_OUTPUT_LINE_HEIGHT = Math.round(12 * 1.55);
const OPEN_OUTPUT_CHROME = 36;
const OPEN_OUTPUT_MAX_HEIGHT = 420;
/** `.token-flow`: a 56px band with the wire gap above and below; the user handoff row is as tall. */
const TOKEN_FLOW_ROW_HEIGHT = rowHeight(MODEL_BAND);
/** `.token-flow-handoff` for tools: 28px icons in a 34px band. The icons wrap inside the middle half of the column. */
const HANDOFF_ICON = 28;
const HANDOFF_ICON_GAP = 4;
const HANDOFF_ICONS_WIDTH_RATIO = 0.5;
/** `.transcript-fold-toggle` min-height 24px, then `.transcript-process` margin-bottom 14px; a collapsed flow fold is its two wire gaps and toggle slots around a bracket of 18px padding and about three 14px stat rows. */
const FOLD_HEIGHT = 24;
const FOLD_SPACER = 14;
const FLOW_FOLD_HEIGHT = 2 * FLOW_GAP + 2 * FOLD_SLOT + 78;
const REPLY_IMAGE_HEIGHT = REPLY_IMAGE_MAX_HEIGHT + REPLY_BOX.chrome;
/** Tool result images: `max-h-80`. */
const RESULT_IMAGE_HEIGHT = 320;
/** Text past this many characters is measured on a prefix and the line count scaled to the whole. */
const MEASURED_CHARS = 20000;

function wrappedLines(line: string, width: number, measure: MeasureText) {
  if (!line.trim()) return 1;
  const space = measure(" ");
  let lines = 1;
  let used = 0;
  for (const word of line.split(" ")) {
    const wordWidth = measure(word);
    if (used > 0 && used + space + wordWidth > width) {
      lines++;
      used = 0;
    }
    if (wordWidth > width) {
      lines += Math.floor(wordWidth / width);
      used = wordWidth % width;
    } else used += (used > 0 ? space : 0) + wordWidth;
  }
  return lines;
}

function proseHeight(text: string, box: ProseBox, footer: number, { width, fontSize }: EstimateMetrics, measure: MeasureText) {
  const sample = text.length > MEASURED_CHARS ? text.slice(0, MEASURED_CHARS) : text;
  const paragraphs = sample.split(/\n{2,}/);
  const textWidth = Math.max(1, width * box.widthRatio - box.inset);
  let lines = 0;
  for (const paragraph of paragraphs) {
    for (const line of paragraph.split("\n")) lines += wrappedLines(line, textWidth, measure);
  }
  const textHeight = (lines * fontSize * box.lineHeight + (paragraphs.length - 1) * PARAGRAPH_GAP) * (text.length / sample.length);
  return Math.min(textHeight + box.chrome + footer, box.maxHeight ?? Infinity);
}

function codeHeight(text: string, { lineHeight, chrome, maxHeight }: { lineHeight: number; chrome: number; maxHeight: number }) {
  let lines = 1;
  for (let i = text.indexOf("\n"); i >= 0; i = text.indexOf("\n", i + 1)) lines++;
  return Math.min(lines * lineHeight + chrome, maxHeight);
}

function iconsHeight(count: number, width: number) {
  const perRow = Math.max(1, Math.floor((width * HANDOFF_ICONS_WIDTH_RATIO + HANDOFF_ICON_GAP) / (HANDOFF_ICON + HANDOFF_ICON_GAP)));
  const rows = Math.ceil(count / perRow);
  const icons = rows * HANDOFF_ICON + (rows - 1) * HANDOFF_ICON_GAP;
  return rowHeight(Math.max(TOOLS_BAND, icons));
}

export function estimateRowHeight(blocks: readonly EstimateBlock[], metrics: EstimateMetrics, measure: MeasureText) {
  let height = 0;
  let stacked = 0;
  for (const block of blocks) {
    if (block.kind === "spacer") height += block.height;
    else if (block.kind === "icons") height += iconsHeight(block.count, metrics.width);
    else {
      if (stacked++ > 0) height += BLOCK_GAP;
      if (block.kind === "fixed") height += block.height;
      else if (block.kind === "thinking") {
        const fontSize = metrics.fontSize + THINKING_FONT_SIZE - 14;
        height += BORDER + 2 * THINKING_PADDING_Y + fontSize * THINKING_LINE_HEIGHT;
      } else if (block.kind === "code") height += codeHeight(block.text, block);
      else height += proseHeight(block.text, BOXES[block.box ?? "reply"], block.footer ?? 0, metrics, measure);
    }
  }
  return Math.round(height);
}

export interface EstimateOptions {
  /** The transcript draws token-flow rows and tighter message gaps. */
  tokenFlow: boolean;
  /** Results by call id; a failed call's card opens on its output, which the call's row then draws. */
  results?: ReadonlyMap<string, ToolResultMessage>;
}

export function foldEstimateBlocks(tokenFlow: boolean): EstimateBlock[] {
  return tokenFlow ? [{ kind: "fixed", height: FLOW_FOLD_HEIGHT }] : [{ kind: "fixed", height: FOLD_HEIGHT }, { kind: "spacer", height: FOLD_SPACER }];
}

function contentText(content: string | readonly { type: string; text?: string }[]) {
  if (typeof content === "string") return content;
  return content.map((block) => (block.type === "text" ? block.text ?? "" : "")).filter(Boolean).join("\n\n");
}

function toolCardBlocks(call: ToolCallContent | undefined): EstimateBlock[] {
  const command = call?.input.command;
  if (typeof command !== "string") return [{ kind: "fixed", height: TOOL_CARD_HEIGHT }];
  return [{ kind: "code", text: command, lineHeight: SHELL_LINE_HEIGHT, chrome: SHELL_CHROME, maxHeight: Infinity }];
}

function failedOutputBlock(result: ToolResultMessage): EstimateBlock {
  return { kind: "code", text: contentText(result.content), lineHeight: OPEN_OUTPUT_LINE_HEIGHT, chrome: OPEN_OUTPUT_CHROME, maxHeight: OPEN_OUTPUT_MAX_HEIGHT };
}

/** What a transcript item draws, in the units `estimateRowHeight` prices. */
export function estimateItemBlocks(message: AgentMessage, item: ChatTranscriptItem, { tokenFlow, results }: EstimateOptions): EstimateBlock[] {
  if (item.kind === "model" || item.kind === "user-handoff") return [{ kind: "fixed", height: TOKEN_FLOW_ROW_HEIGHT }];
  // A result with a loaded call is drawn as that call's card, in the call's row.
  if (item.kind === "result" && item.call) return [];
  const blocks: EstimateBlock[] = [];
  if (message.role === "assistant" && item.kind === "assistant") {
    const content = message.content.slice(item.part.start, item.part.end).map((block) => (
      block.type === "toolCall" ? asDisplayedBlock(block, results?.get(block.toolCallId)) : block));
    if (item.part.metadata && !tokenFlow) blocks.push({ kind: "spacer", height: MODEL_LABEL_HEIGHT });
    const calls = content.filter((block) => block.type === "toolCall");
    if (tokenFlow && calls.length) blocks.push({ kind: "icons", count: calls.length });
    const footerAt = content.findLastIndex((block) => block.type === "text" && block.text.trim() !== "");
    content.forEach((block, index) => {
      if (block.type === "text" && block.text) {
        blocks.push({ kind: "prose", text: block.text, footer: index === footerAt && !tokenFlow ? REPLY_FOOTER_HEIGHT : undefined });
      } else if (block.type === "thinking") blocks.push({ kind: "thinking" });
      else if (block.type === "image") blocks.push({ kind: "fixed", height: REPLY_IMAGE_HEIGHT });
      else if (block.type === "toolCall") {
        blocks.push(...toolCardBlocks(block));
        const result = results?.get(block.toolCallId);
        if (result?.isError) blocks.push(failedOutputBlock(result));
      }
    });
  } else if (message.role === "toolResult") {
    blocks.push(...toolCardBlocks(undefined));
    if (message.isError) blocks.push(failedOutputBlock(message));
    if (message.content.some((block) => block.type === "image")) blocks.push({ kind: "fixed", height: RESULT_IMAGE_HEIGHT });
  } else if (message.role === "bashExecution") {
    blocks.push(...toolCardBlocks({ type: "toolCall", toolCallId: "", toolName: "bash", input: { command: message.command } }));
  } else if (message.role === "user" || message.role === "custom") {
    const text = contentText(message.content);
    const hasImage = typeof message.content !== "string" && message.content.some((block) => block.type === "image");
    if (hasImage) blocks.push({ kind: "fixed", height: USER_IMAGE_MAX_SIZE });
    if (text) blocks.push({ kind: "prose", text, box: message.role === "user" ? "user" : "plain" });
  }
  blocks.push({ kind: "spacer", height: tokenFlow ? MESSAGE_GAP_FLOW : MESSAGE_GAP });
  return blocks;
}
