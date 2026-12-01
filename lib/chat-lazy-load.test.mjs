import test from "node:test";
import assert from "node:assert/strict";

async function loadSubject() {
  return import("./chat-lazy-load.ts");
}

test("shows only the last visible render items", async () => {
  const { getVisibleRenderWindow } = await loadSubject();
  assert.deepEqual(getVisibleRenderWindow(200, 50), { startIndex: 150, hasMore: true });
});

test("shows all render items when the visible count reaches the total", async () => {
  const { getVisibleRenderWindow } = await loadSubject();
  assert.deepEqual(getVisibleRenderWindow(30, 50), { startIndex: 0, hasMore: false });
  assert.deepEqual(getVisibleRenderWindow(50, 50), { startIndex: 0, hasMore: false });
  assert.deepEqual(getVisibleRenderWindow(0, 50), { startIndex: 0, hasMore: false });
});

test("continues paging when render items outnumber source messages", async () => {
  const { getNextVisibleCount, getVisibleRenderWindow } = await loadSubject();
  let visibleCount = 50;

  visibleCount = getNextVisibleCount(visibleCount);
  assert.deepEqual(getVisibleRenderWindow(120, visibleCount), { startIndex: 20, hasMore: true });

  visibleCount = getNextVisibleCount(visibleCount);
  assert.deepEqual(getVisibleRenderWindow(120, visibleCount), { startIndex: 0, hasMore: false });
});

test("restores the viewport after prepending content", async () => {
  const { captureScrollDistance, restoreScrollTop } = await loadSubject();
  const savedDistance = captureScrollDistance(2000, 500);

  assert.equal(savedDistance, 1500);
  assert.equal(restoreScrollTop(2500, savedDistance), 1000);
});

test("restores top and bottom boundary positions", async () => {
  const { captureScrollDistance, restoreScrollTop } = await loadSubject();
  assert.equal(restoreScrollTop(3000, captureScrollDistance(2000, 0)), 1000);
  assert.equal(restoreScrollTop(3000, captureScrollDistance(2000, 2000)), 3000);
});

test("treats only the real message tail as live-follow attached", async () => {
  const {
    CHAT_SCROLL_REATTACH_TOLERANCE,
    CHAT_SCROLL_TAIL_TOLERANCE,
    getLiveFollowAttached,
    isScrollAtTail,
  } = await loadSubject();

  assert.equal(CHAT_SCROLL_TAIL_TOLERANCE, 8);
  assert.equal(CHAT_SCROLL_REATTACH_TOLERANCE, 96);
  assert.deepEqual(
    [392, 391.99, 400].map((scrollTop) => isScrollAtTail(scrollTop, 600, 1000)),
    [true, false, true],
  );
  assert.equal(isScrollAtTail(0, 600, 400), true);

  // Layout growth alone must not detach a view that was already following.
  assert.equal(getLiveFollowAttached(true, 400, 400, 600, 1040), true);
  // Any upward movement outside the strict tail tolerance detaches, even inside
  // the wider downward-only reattach window.
  assert.equal(getLiveFollowAttached(true, 400, 380, 600, 1000), false);
  assert.equal(getLiveFollowAttached(false, 380, 370, 600, 1000), false);
  // A detached view stays detached until downward movement enters the reattach window.
  assert.equal(getLiveFollowAttached(false, 280, 303, 600, 1000), false);
  assert.equal(getLiveFollowAttached(false, 303, 304, 600, 1000), true);
  // Reaching the old tail still reattaches after one to four new rendered lines.
  for (const lines of [1, 2, 3, 4]) {
    assert.equal(getLiveFollowAttached(false, 380, 400, 600, 1000 + lines * 24), true);
  }
  assert.equal(getLiveFollowAttached(false, 380, 400, 600, 1120), false);
  // Streaming growth without downward user movement must not reattach.
  assert.equal(getLiveFollowAttached(false, 400, 400, 600, 1096), false);
  assert.equal(getLiveFollowAttached(false, 391, 392, 600, 1000), true);
});

test("shows the scroll-to-latest affordance only when the tail is out of reach", async () => {
  const { shouldShowScrollToLatest } = await loadSubject();

  // A view already at, or within the tail tolerance of, the live edge has
  // nothing to jump to.
  assert.equal(shouldShowScrollToLatest(400, 600, 1000), false);
  assert.equal(shouldShowScrollToLatest(392, 600, 1000), false);
  assert.equal(shouldShowScrollToLatest(391.99, 600, 1000), true);

  // No overflow means there is no tail to return to.
  assert.equal(shouldShowScrollToLatest(0, 600, 600), false);
  assert.equal(shouldShowScrollToLatest(0, 600, 400), false);

  // Scrolled up anywhere above the tolerance shows the button.
  assert.equal(shouldShowScrollToLatest(0, 600, 1000), true);
  assert.equal(shouldShowScrollToLatest(300, 600, 4000), true);
});

test("prompt anchor spacer uses the rendered content end", async () => {
  const { getPromptAnchorSpacerHeight } = await loadSubject();
  const initial = getPromptAnchorSpacerHeight(400, 700, 600);
  const afterRender = getPromptAnchorSpacerHeight(400, 700, 600);

  assert.equal(initial, 300);
  assert.equal(afterRender, initial);
});

test("prompt anchor spacer includes the viewport deficit for short conversations", async () => {
  const { getPromptAnchorSpacerHeight } = await loadSubject();
  const targetTop = 168;
  const clientHeight = 579;

  let contentHeight = 411;
  let spacerHeight = getPromptAnchorSpacerHeight(targetTop, contentHeight, clientHeight);
  assert.equal(spacerHeight, 336);
  assert.equal(contentHeight + spacerHeight - clientHeight, targetTop);

  contentHeight += 24;
  spacerHeight = getPromptAnchorSpacerHeight(targetTop, contentHeight, clientHeight);
  assert.equal(spacerHeight, 312);
  assert.equal(contentHeight + spacerHeight - clientHeight, targetTop);

  // Completion can remove a phase row and grow the viewport.
  contentHeight -= 24;
  spacerHeight = getPromptAnchorSpacerHeight(targetTop, contentHeight, clientHeight + 2);
  assert.equal(contentHeight + spacerHeight - (clientHeight + 2), targetTop);
});

test("prompt anchor spacer clamps at zero once content can reach the target", async () => {
  const { getPromptAnchorSpacerHeight } = await loadSubject();
  assert.equal(getPromptAnchorSpacerHeight(100, 750, 600), 0);
  assert.equal(getPromptAnchorSpacerHeight(-20, 200, 600), 0);
});

test("prompt anchor spacer rounds fractional layout measurements up", async () => {
  const { getPromptAnchorSpacerHeight } = await loadSubject();
  assert.equal(getPromptAnchorSpacerHeight(400.25, 700, 600), 301);
  for (const contentEnd of [700.1875, 676.390625]) {
    assert.equal(contentEnd + getPromptAnchorSpacerHeight(400.25, contentEnd, 600), 1001);
  }
});

test("streaming content consumes the prompt anchor before advancing the tail", async () => {
  const { getPromptAnchorSpacerHeight } = await loadSubject();
  const targetTop = 400;
  const clientHeight = 600;

  let contentHeight = 700;
  let spacerHeight = getPromptAnchorSpacerHeight(targetTop, contentHeight, clientHeight);
  assert.equal(spacerHeight, 300);
  assert.equal(contentHeight + spacerHeight - clientHeight, targetTop);

  contentHeight += 120;
  spacerHeight = getPromptAnchorSpacerHeight(targetTop, contentHeight, clientHeight);
  assert.equal(spacerHeight, 180);
  assert.equal(contentHeight + spacerHeight - clientHeight, targetTop);

  contentHeight += 180;
  spacerHeight = getPromptAnchorSpacerHeight(targetTop, contentHeight, clientHeight);
  assert.equal(spacerHeight, 0);
  assert.equal(contentHeight - clientHeight, targetTop);

  contentHeight += 40;
  spacerHeight = getPromptAnchorSpacerHeight(targetTop, contentHeight, clientHeight);
  assert.equal(spacerHeight, 0);
  assert.equal(contentHeight - clientHeight, targetTop + 40);
});

test("the tail window slides: new turns in, same count of old rows out", async () => {
  const { getNextWindowCount, TAIL_RENDER_WINDOW } = await loadSubject();
  // At the tail, loaded growth past the cap keeps the window pinned at the cap.
  assert.equal(getNextWindowCount(TAIL_RENDER_WINDOW, TAIL_RENDER_WINDOW + 40, true), TAIL_RENDER_WINDOW);
  // Below the cap everything loaded stays visible.
  assert.equal(getNextWindowCount(50, 120, true), 120);
  // Detached (reading older content) the window grows with prepended pages…
  assert.equal(getNextWindowCount(500, 700, false), 700);
  // …and never slices off rows that were already rendered.
  assert.equal(getNextWindowCount(500, 420, false), 500);
});

test("returning to the tail trims the window back to the cap", async () => {
  const { getNextWindowCount, TAIL_RENDER_WINDOW } = await loadSubject();
  // After paging deep history the window is large; re-attaching at the tail
  // trims it so live turns slide against a bounded DOM again.
  assert.equal(getNextWindowCount(4000, 4200, true), TAIL_RENDER_WINDOW);
});

test("a retained target pulls the render window back to its row", async () => {
  const { getVisibleRenderWindow } = await loadSubject();
  // Without a target the window is the newest rows.
  assert.deepEqual(getVisibleRenderWindow(500, 300), { startIndex: 200, hasMore: true });
  // A target above the window extends it to that row, keeping every row below it.
  assert.deepEqual(getVisibleRenderWindow(500, 300, 40), { startIndex: 40, hasMore: true });
  assert.deepEqual(getVisibleRenderWindow(500, 300, 0), { startIndex: 0, hasMore: false });
  // A target inside the window, absent (-1), or past the committed rows changes nothing.
  assert.deepEqual(getVisibleRenderWindow(500, 300, 450), { startIndex: 200, hasMore: true });
  assert.deepEqual(getVisibleRenderWindow(500, 300, -1), { startIndex: 200, hasMore: true });
  assert.deepEqual(getVisibleRenderWindow(500, 300, 500), { startIndex: 200, hasMore: true });
});

test("a scroll target without an element is only conclusively missing once its entry is loaded or loading has ended", async () => {
  const { isScrollTargetMissFinal } = await loadSubject();
  // The hit's entry is loaded but its row has not rendered yet: not final, the jump waits for the render.
  assert.equal(isScrollTargetMissFinal(["a", "b"], "z"), false);
  // The entry is loaded, so its row is kept mounted and a miss means the target is not renderable.
  assert.equal(isScrollTargetMissFinal(["a", "z"], "z"), true);
  // A transcript that is not loading anymore cannot gain the entry by waiting.
  assert.equal(isScrollTargetMissFinal(["a", "b"], "z", true), true);
});

test("follow pauses only when a final text reply's top reaches the viewport top", async () => {
  const { shouldPauseFollowAtReplyTop } = await loadSubject();
  const text = { role: "assistant", content: [{ type: "text", text: "a long answer" }] };
  // Shorter than the viewport: its top stays below the viewport top, so follow continues.
  assert.equal(shouldPauseFollowAtReplyTop(text, 240), false);
  // Taller than the viewport: the top would scroll out of view, so follow stops.
  assert.equal(shouldPauseFollowAtReplyTop(text, -400), true);
  assert.equal(shouldPauseFollowAtReplyTop(text, 16), true);
  assert.equal(shouldPauseFollowAtReplyTop(text, 17), false);
});

test("follow keeps going for replies that continue into tools, however tall", async () => {
  const { shouldPauseFollowAtReplyTop } = await loadSubject();
  const tall = -400;
  const withCall = { role: "assistant", content: [
    { type: "text", text: "let me check" },
    { type: "toolCall", toolCallId: "t1", toolName: "read", input: {} },
  ] };
  assert.equal(shouldPauseFollowAtReplyTop(withCall, tall), false);
  assert.equal(shouldPauseFollowAtReplyTop({ role: "assistant", content: [{ type: "text", text: "x" }], stopReason: "toolUse" }, tall), false);
  // Still thinking, or only whitespace so far: no text reply yet.
  assert.equal(shouldPauseFollowAtReplyTop({ role: "assistant", content: [{ type: "thinking", thinking: "hmm" }] }, tall), false);
  assert.equal(shouldPauseFollowAtReplyTop({ role: "assistant", content: [{ type: "text", text: "  \n" }] }, tall), false);
  // A reply that finished normally counts as final.
  assert.equal(shouldPauseFollowAtReplyTop({ role: "assistant", content: [{ type: "text", text: "done" }], stopReason: "stop" }, tall), true);
});
