/** Computes chat scroll position, render-window sizes, and paging limits for lazily loaded conversation history. */

import type { AssistantMessage } from "./types";

export const VISIBLE_PAGE_SIZE = 50;
// Server-side entry cap for one upward page (`/context?before=…&tail=…`).
// Bounded pages keep long-session paging from shipping the whole branch.
export const LOAD_OLDER_PAGE_TAIL = 200;
// Hard ceiling on entries fetched to restore a saved position automatically.
// Older history remains reachable by scrolling and paging it in explicitly.
export const RESTORE_ENTRY_BUDGET = 1500;
// Row shells kept while following the live tail.
export const TAIL_RENDER_WINDOW = 300;
export const CHAT_SCROLL_TAIL_TOLERANCE = 8;
export const CHAT_SCROLL_REATTACH_TOLERANCE = 96;

/**
 * Next render-window size for a changed `loadedCount`. While attached to the
 * tail the window slides: it stays at most TAIL_RENDER_WINDOW rows anchored
 * at the newest message, dropping older rows off the top (they stay loaded
 * server-side; the sentinel re-pages them). While detached (reading older
 * content) the window only grows to keep every loaded row visible, so
 * prepended pages are never sliced off the top.
 */
export function getNextWindowCount(currentVisibleCount: number, loadedCount: number, attachedToTail: boolean): number {
  return attachedToTail
    ? Math.min(loadedCount, TAIL_RENDER_WINDOW)
    : Math.max(currentVisibleCount, loadedCount);
}

/**
 * The committed rows to mount. `retainedIndex` is the first row of a search or
 * restore target still being placed: the window reaches back to it so the
 * target mounts even when the tail window alone would slice it off the top.
 */
export function getVisibleRenderWindow(totalCount: number, visibleCount: number, retainedIndex?: number): {
  startIndex: number;
  hasMore: boolean;
} {
  const clampedVisibleCount = Math.min(Math.max(visibleCount, 0), Math.max(totalCount, 0));
  let startIndex = Math.max(0, totalCount - clampedVisibleCount);
  if (retainedIndex !== undefined && retainedIndex >= 0 && retainedIndex < totalCount) {
    startIndex = Math.min(startIndex, retainedIndex);
  }
  return { startIndex, hasMore: startIndex > 0 };
}

/**
 * Whether a scroll target that has no element is conclusively missing. A target whose entry is already loaded keeps
 * its row mounted, so a miss is final; otherwise the render that carries it may not have committed yet. A transcript
 * still loading cannot hold the entry, so it also counts as final.
 */
export function isScrollTargetMissFinal(entryIds: readonly string[], entryId: string, loading = false): boolean {
  return loading || entryIds.includes(entryId);
}

export function getNextVisibleCount(currentVisibleCount: number, pageSize = VISIBLE_PAGE_SIZE): number {
  return currentVisibleCount + pageSize;
}

export function captureScrollDistance(scrollHeight: number, scrollTop: number): number {
  return scrollHeight - scrollTop;
}

export function restoreScrollTop(scrollHeight: number, savedDistance: number): number {
  return Math.max(0, scrollHeight - savedDistance);
}

export function isScrollAtTail(
  scrollTop: number,
  clientHeight: number,
  scrollHeight: number,
  tolerance = CHAT_SCROLL_TAIL_TOLERANCE,
): boolean {
  return scrollTop + clientHeight >= scrollHeight - tolerance;
}

export function getLiveFollowAttached(
  wasAttached: boolean,
  previousScrollTop: number,
  scrollTop: number,
  clientHeight: number,
  scrollHeight: number,
  reattachTolerance = CHAT_SCROLL_REATTACH_TOLERANCE,
): boolean {
  if (isScrollAtTail(scrollTop, clientHeight, scrollHeight)) return true;
  if (scrollTop < previousScrollTop) return false;
  if (
    !wasAttached
    && scrollTop > previousScrollTop
    && isScrollAtTail(scrollTop, clientHeight, scrollHeight, reattachTolerance)
  ) return true;
  return wasAttached;
}

export function shouldShowScrollToLatest(
  scrollTop: number,
  clientHeight: number,
  scrollHeight: number,
  tolerance = CHAT_SCROLL_TAIL_TOLERANCE,
): boolean {
  if (scrollHeight <= clientHeight) return false;
  return !isScrollAtTail(scrollTop, clientHeight, scrollHeight, tolerance);
}

export function getPromptAnchorSpacerHeight(
  targetTop: number,
  contentEnd: number,
  clientHeight: number,
): number {
  const clampedTargetTop = Math.max(0, targetTop);
  if (clampedTargetTop === 0) return 0;

  return Math.max(0,
    Math.ceil(clampedTargetTop) + clientHeight - Math.max(0, contentEnd),
  );
}

// Gap kept above a reply's first line; matches the prompt-anchor offset.
export const CHAT_REPLY_TOP_INSET = 16;

/**
 * Whether a streaming reply is a finished-looking text reply. `stopReason` is not set while streaming, so the signal
 * is the content: no tool call (a turn that continues into tools is not final) and the last block is text. An
 * explicit stop reason other than "stop" (e.g. "toolUse") also means the turn continues.
 */
export function isFinalTextReply(message: Pick<AssistantMessage, "content" | "stopReason">): boolean {
  if (message.stopReason !== undefined && message.stopReason !== "stop") return false;
  const { content } = message;
  if (content.some((block) => block.type === "toolCall")) return false;
  const last = content.at(-1);
  return last?.type === "text" && last.text.trim() !== "";
}

/**
 * Whether following the tail should stop because the reply's top has reached the top of the viewport. `replyTop` is the
 * top of the reply's last rendered part relative to the viewport top, measured as if scrolled to the tail. Short
 * replies stay in view while following, and non-final replies are expected to resume with tools before they get tall.
 */
export function shouldPauseFollowAtReplyTop(
  message: Pick<AssistantMessage, "content" | "stopReason">,
  replyTop: number,
  topInset = CHAT_REPLY_TOP_INSET,
): boolean {
  return replyTop <= topInset && isFinalTextReply(message);
}
