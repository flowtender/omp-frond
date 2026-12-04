/** Animates the collapse and expand of transcript sections: the content tilts about its top edge while the rows below follow it, with bracket sweeps in flow mode. */

import { useCallback, useContext, useLayoutEffect, useRef, useState } from "react";
import { ChatAnimationsContext } from "@/hooks/useChatAnimations";
import { FOLD_SAMPLES, foldFollowers, foldOpenShareAt, foldScrollOffsets, foldShifts, foldTiltAt, type FoldSweep } from "@/lib/fold-motion";

/** Space between the toggle and the open details in text mode; it collapses away with the fold. */
export const FOLD_DETAILS_MARGIN = 8;

const SCROLLER = "[data-chat-transcript-scroll]";
const ROWS = "[data-transcript-content]";
const STUCK_ROWS = "[data-transcript-stuck]";

/** Width of a bracket corner cap; `.transcript-fold-bracket-cap` in `app/globals.css` has the same width. */
const BRACKET_CAP = 7;

interface FoldMotion {
  animations: Animation[];
  openShare: () => number;
  cleanup: () => void;
}

interface RememberedScroll {
  top: number;
  anchor: { element: Element; top: number } | null;
}

/**
 * A collapse near the end of the transcript shortens the scroll range at once and would pull the offset back, and a collapse
 * from a toggle below the details has to keep that toggle where it was on screen. The offset takes its final value now;
 * `drift` is how far the rows above the fold sit from their laid-out place at each sample to look as they did at the old offset.
 */
function holdScroll(scroller: HTMLElement, remembered: RememberedScroll, shifts: number[]) {
  const offsets = foldScrollOffsets(shifts, remembered.top, scroller.scrollHeight - scroller.clientHeight, remembered.anchor !== null);
  scroller.scrollTop = offsets[FOLD_SAMPLES];
  const settled = scroller.scrollTop;
  const { anchor } = remembered;
  return {
    drift: offsets.map((offset) => offsets[FOLD_SAMPLES] - offset),
    // Measured once the transforms are gone, so rounding in the fold's extent does not leave the toggle a pixel off; a reader who scrolled meanwhile keeps their offset.
    settle: () => {
      if (anchor && Math.abs(scroller.scrollTop - settled) <= 1) scroller.scrollTop += anchor.element.getBoundingClientRect().top - anchor.top;
    },
  };
}

export function useTranscriptFold(collapsed: boolean, instant: boolean, flow: boolean) {
  const duration = useContext(ChatAnimationsContext);
  const [retained, setRetained] = useState(!collapsed);
  const detailsRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const summaryRef = useRef<HTMLDivElement>(null);
  const openingCoverRef = useRef<HTMLDivElement>(null);
  const previousCollapsed = useRef(collapsed);
  const motion = useRef<FoldMotion | null>(null);
  const rememberedScroll = useRef<RememberedScroll | null>(null);
  const bracketRef = useRef<HTMLDivElement>(null);
  const bracketAnimations = useRef<Animation[]>([]);
  const openingCover = useRef<Animation[]>([]);
  const [bracketsMoving, setBracketsMoving] = useState(false);
  const showDetails = !collapsed || (duration > 0 && retained);

  const cancelTransition = useCallback(() => {
    for (const animation of [...(motion.current?.animations ?? []), ...bracketAnimations.current, ...openingCover.current]) {
      animation.onfinish = null;
      animation.cancel();
    }
    motion.current?.cleanup();
    motion.current = null;
    bracketAnimations.current = [];
    openingCover.current = [];
  }, []);

  /**
   * Call just before a toggle changes the layout. A collapse near the end of the transcript would otherwise pull the
   * scroll offset back, and a collapse from a toggle below the details has to keep that toggle still on screen.
   */
  const rememberScroll = useCallback((from: Element) => {
    const scroller = from.closest(SCROLLER);
    const details = detailsRef.current;
    rememberedScroll.current = scroller
      ? {
        top: scroller.scrollTop,
        anchor: details && details.compareDocumentPosition(from) & details.DOCUMENT_POSITION_FOLLOWING ? { element: from, top: from.getBoundingClientRect().top } : null,
      }
      : null;
  }, []);

  useLayoutEffect(() => {
    const changed = collapsed !== previousCollapsed.current;
    previousCollapsed.current = collapsed;
    if (!collapsed) setRetained(true);
    else if (!duration || instant) setRetained(false);
    const details = detailsRef.current;
    const remembered = rememberedScroll.current;
    rememberedScroll.current = null;
    if (!details || !duration || instant) {
      cancelTransition();
      setBracketsMoving(false);
      return;
    }
    if (!changed) return;
    const content = contentRef.current;
    const height = content?.offsetHeight ?? 0;
    const bracket = flow ? bracketRef.current : null;
    const summary = bracket ? summaryRef.current?.getBoundingClientRect() : undefined;
    const closedHeight = summary?.height ?? 0;
    // Both ends of a fold in text mode sit in the same layout slot; only the details' margin differs.
    const extent = height + (flow ? 0 : FOLD_DETAILS_MARGIN) - closedHeight;
    const sweep: FoldSweep = { from: motion.current?.openShare() ?? (collapsed ? 1 : 0), to: collapsed ? 0 : 1 };
    cancelTransition();
    if (!content || (!bracket && (height === 0 || sweep.from === sweep.to))) {
      if (collapsed) setRetained(false);
      return;
    }
    const phaseDuration = duration / 2;
    if (bracket) {
      const full = bracket.parentElement!.clientWidth;
      const compact = summary?.width ?? 0;
      const half = (full - compact) / 2;
      const lineScale = (compact - 2 * BRACKET_CAP) / (full - 2 * BRACKET_CAP);
      const sweepFrames = (closed: string, open: string) => [
        { transform: closed, offset: 0 }, { transform: open, offset: 1 / 3 }, { transform: open, offset: 2 / 3 }, { transform: closed, offset: 1 },
      ];
      const sweepTiming: KeyframeAnimationOptions = { duration: 3 * phaseDuration, easing: "linear", fill: "forwards" };
      // Each end of the bracket is two corner caps and the line between them: the caps slide out from the middle and the line stretches, so the corners keep their shape.
      bracketAnimations.current = Array.from(bracket.children, (end) => {
        const [start, line, finish] = end.children;
        return [
          start.animate(sweepFrames(`translateX(${half}px)`, "translateX(0)"), sweepTiming),
          line.animate(sweepFrames(`scaleX(${lineScale})`, "scaleX(1)"), sweepTiming),
          finish.animate(sweepFrames(`translateX(${-half}px)`, "translateX(0)"), sweepTiming),
        ];
      }).flat();
      for (const animation of bracketAnimations.current) animation.currentTime = 0;
      const cover = openingCoverRef.current;
      if (!collapsed && cover) {
        // The step happens once and paints nothing per frame; only `visibility` also takes the hidden content out of focus and hit testing.
        openingCover.current = [
          cover.animate([{ visibility: "visible" }, { visibility: "visible" }], phaseDuration),
          content.animate([{ visibility: "hidden" }, { visibility: "hidden" }], phaseDuration),
        ];
        for (const effect of openingCover.current) effect.currentTime = 0;
      }
      setBracketsMoving(true);
      bracketAnimations.current[0].onfinish = () => setBracketsMoving(false);
    }

    // The layout already holds the final state. The content tilts about its top edge and the rows below
    // slide from where the old layout had them; none of that touches layout, so it stays off the main thread.
    details.style.height = collapsed ? `${closedHeight}px` : "";
    const timing: KeyframeAnimationOptions = {
      delay: bracket ? phaseDuration : 0,
      duration: bracket ? phaseDuration : phaseDuration * Math.abs(sweep.to - sweep.from),
      easing: "linear", fill: "both",
    };
    const slide = (offsets: number[]) => offsets.map((offset, i) => ({ transform: `translateY(${offset}px)`, offset: i / FOLD_SAMPLES }));
    const shifts = foldShifts(sweep, extent, !collapsed);
    const scroller = details.closest<HTMLElement>(SCROLLER);
    const rows = details.closest<HTMLElement>(ROWS);
    // Read before any animation exists, so the scroll range is the one the final layout gives.
    const held = collapsed && scroller && rows && remembered && (remembered.anchor || scroller.scrollTop < remembered.top - 0.5)
      ? holdScroll(scroller, remembered, shifts)
      : null;
    const tiltFrame = (progress: number) => ({ transform: `rotateX(${foldTiltAt(sweep, progress) * 180 / Math.PI}deg)` });
    const tilt = content.animate([tiltFrame(0), tiltFrame(1)], timing);
    const shiftFrames = slide(shifts);
    const followers = scroller ? foldFollowers(details, scroller, Math.abs(extent)) : [];
    const bracketEnd = bracket?.querySelector<HTMLElement>(".transcript-fold-bracket-end");
    if (bracketEnd) followers.push(bracketEnd);
    const animations = [tilt];
    // A floating prompt stays pinned while the rows around it move, so it takes the opposite of their drift.
    const pinned = new Set(held ? scroller?.querySelectorAll<HTMLElement>(STUCK_ROWS) : []);
    for (const follower of followers) {
      animations.push(follower.animate(held && pinned.delete(follower) ? slide(shifts.map((shift, i) => shift - held.drift[i])) : shiftFrames, timing));
    }
    if (held && rows) {
      // The scroll offset already holds its final value, so the rows above the fold drift from the offset the old layout had.
      animations.push(rows.animate(slide(held.drift), timing));
      for (const row of pinned) animations.push(row.animate(slide(held.drift.map((drift) => -drift)), timing));
    }
    for (const animation of animations) animation.currentTime = 0;
    motion.current = {
      animations,
      openShare: () => foldOpenShareAt(sweep, tilt.effect?.getComputedTiming().progress ?? sweep.to),
      cleanup: () => {
        details.style.height = "";
      },
    };
    tilt.onfinish = () => {
      if (collapsed) setRetained(false);
      // A collapsed fold keeps its content tilted shut until the details unmount.
      for (const animation of collapsed ? animations.slice(1) : animations) animation.cancel();
      if (!collapsed) details.style.height = "";
      held?.settle();
      motion.current = null;
    };
  }, [collapsed, duration, instant, flow, cancelTransition]);

  useLayoutEffect(() => cancelTransition, [cancelTransition]);

  return { detailsRef, contentRef, summaryRef, openingCoverRef, bracketRef, showDetails, bracketsMoving, measureBrackets: flow && duration > 0, rememberScroll };
}
