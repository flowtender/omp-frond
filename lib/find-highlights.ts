/** Locates the blocks and text a conversation find hit marks in the mounted transcript, and announces the current hit. Browser-only except `findTextSpans`. */

import type { ScrollAnchor } from "./hold-scroll-target";

/** The boxes a hit marks: replies, thinking, tool cards, shell output and user bubbles. Mirrored by the find rules in `globals.css`. */
const FIND_BLOCK_SELECTOR = ".chat-reply-card, .chat-thinking-card, .chat-tool-card, .shell-output-preview, .transcript-user-bubble";
/** A block's matches past this are not highlighted; a model looping in its thinking can write megabytes. */
const MAX_SPANS_PER_BLOCK = 500;
/** A match this close to the scroller's edge is not counted as in view. */
const REVEAL_MARGIN = 24;
/** A match deeper than this share of the viewport below its block's top is scrolled to instead of the block. */
const DEEP_MATCH_SHARE = 0.6;
const DEEP_MATCH_OFFSET_SHARE = 1 / 3;
const PULSE_MS = 900;
const PULSE_REDUCED_MS = 1500;

/** A match in a list of texts: the text it starts in and ends in, with offsets into each. */
export interface TextSpan {
  startNode: number;
  startOffset: number;
  endNode: number;
  endOffset: number;
}

/** Every match of `matcher` in the concatenation of `texts`, so a match split across markdown spans or syntax tokens is still one span. */
export function findTextSpans(texts: readonly string[], matcher: RegExp): TextSpan[] {
  const starts: number[] = [];
  let length = 0;
  for (const text of texts) {
    starts.push(length);
    length += text.length;
  }
  const global = matcher.global ? matcher : new RegExp(matcher.source, `${matcher.flags}g`);
  const spans: TextSpan[] = [];
  let first = 0;
  for (const match of texts.join("").matchAll(global)) {
    const from = match.index;
    const to = from + match[0].length;
    while (starts[first] + texts[first].length <= from) first++;
    let last = first;
    while (starts[last] + texts[last].length < to) last++;
    spans.push({ startNode: first, startOffset: from - starts[first], endNode: last, endOffset: to - starts[last] });
    if (spans.length >= MAX_SPANS_PER_BLOCK) break;
  }
  return spans;
}

/** The visible box `element` is or holds: a tool call's wrapper holds its card. */
export function blockOf(element: Element): HTMLElement | null {
  return element.matches(FIND_BLOCK_SELECTOR) ? element as HTMLElement : element.querySelector<HTMLElement>(FIND_BLOCK_SELECTOR);
}

/** The block of `blockIndex` inside a transcript row of its entry, or null when this row does not hold it. */
export function hitBlockIn(row: Element, blockIndex: number): HTMLElement | null {
  const indexed = row.querySelector(`[data-block-index="${blockIndex}"]`);
  if (indexed) return blockOf(indexed);
  // An assistant row indexes its blocks; any other row (user, shell, a result without its call) is one block.
  return row.querySelector("[data-block-index]") ? null : blockOf(row);
}

/** A range for each match of `matcher` in `block`'s rendered text. */
export function blockRanges(block: Element, matcher: RegExp): Range[] {
  const nodes: Text[] = [];
  const walker = document.createTreeWalker(block, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) nodes.push(node as Text);
  return findTextSpans(nodes.map((node) => node.data), matcher).map((span) => {
    const range = document.createRange();
    range.setStart(nodes[span.startNode], span.startOffset);
    range.setEnd(nodes[span.endNode], span.endOffset);
    return range;
  });
}

/** The Custom Highlight API is missing before Safari 17.2 and Firefox 140; blocks are still marked there. */
export function supportsTextHighlights(): boolean {
  return typeof Highlight !== "undefined" && typeof CSS !== "undefined" && "highlights" in CSS;
}

/** Paints `active` over `others`; an empty list removes the highlight. */
export function paintFindHighlights(others: readonly Range[], active: readonly Range[]) {
  if (!supportsTextHighlights()) return;
  for (const [name, ranges, priority] of [["find-hit", others, 0], ["find-hit-active", active, 1]] as const) {
    if (ranges.length === 0) {
      CSS.highlights.delete(name);
      continue;
    }
    const highlight = new Highlight(...ranges);
    highlight.priority = priority;
    CSS.highlights.set(name, highlight);
  }
}

const pulses = new WeakMap<HTMLElement, Animation>();

/** Announces a jump's arrival on `block`. Animates only the opacity of its `::before` layer, which `globals.css` gives the current-hit look while `data-find-pulse` is set. */
export function pulseBlock(block: HTMLElement) {
  pulses.get(block)?.cancel();
  block.setAttribute("data-find-pulse", "");
  const done = () => block.removeAttribute("data-find-pulse");
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
    setTimeout(done, PULSE_REDUCED_MS);
    return;
  }
  const animation = block.animate(
    [{ opacity: 0 }, { opacity: 1, offset: 0.2 }, { opacity: 0.35, offset: 0.6 }, { opacity: 1 }],
    { duration: PULSE_MS, easing: "ease-out", pseudoElement: "::before" },
  );
  pulses.set(block, animation);
  animation.addEventListener("finish", done);
}

/**
 * What a find jump scrolls to, with the offset to hold it at. A block's first occurrence shows the block, or the match when
 * it lies deep inside a long block; a later occurrence stays put while it is in view below `offset`, else moves a third down.
 * The rendered text can hold fewer matches than the source, so `occurrence` is clamped to the last one.
 */
export function jumpAnchor(scroller: HTMLElement, element: HTMLElement, matcher: RegExp | null, offset: number, occurrence = 0): { anchor: ScrollAnchor; offset: number } {
  const block = blockOf(element);
  const ranges = matcher && block ? blockRanges(block, matcher) : [];
  const match = ranges[Math.min(occurrence, ranges.length - 1)];
  const rect = match?.getBoundingClientRect();
  if (!match || !rect || rect.height === 0) return { anchor: element, offset };
  const anchor: ScrollAnchor = {
    get isConnected() { return match.startContainer.isConnected; },
    getBoundingClientRect: () => match.getBoundingClientRect(),
  };
  const box = scroller.getBoundingClientRect();
  const third = Math.max(offset, Math.round(scroller.clientHeight * DEEP_MATCH_OFFSET_SHARE));
  if (occurrence > 0) {
    const inView = rect.top >= box.top + offset && rect.bottom <= box.bottom - REVEAL_MARGIN;
    return { anchor, offset: inView ? Math.round(rect.top - box.top) : third };
  }
  const depth = rect.top - element.getBoundingClientRect().top;
  if (depth < scroller.clientHeight * DEEP_MATCH_SHARE) return { anchor: element, offset };
  return { anchor, offset: third };
}

/** Scrolls `scroller` to put `range` a third of the way down it, unless the match is already in view. */
export function revealRange(scroller: HTMLElement, range: Range) {
  const rect = range.getBoundingClientRect();
  const box = scroller.getBoundingClientRect();
  if (rect.height === 0 || (rect.top >= box.top + REVEAL_MARGIN && rect.bottom <= box.bottom - REVEAL_MARGIN)) return;
  scroller.scrollTo({ top: scroller.scrollTop + rect.top - box.top - scroller.clientHeight * DEEP_MATCH_OFFSET_SHARE, behavior: "instant" });
}
