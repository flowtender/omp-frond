/** Animates the collapse and expand of transcript sections: the content tilts about its top edge while the rows below follow it, with bracket sweeps in flow mode. */

import { useCallback, useContext, useLayoutEffect, useRef, useState } from "react";
import { ChatAnimationsContext } from "@/hooks/useChatAnimations";
import { FOLD_LAYOUT_EVENT, FOLD_SAMPLES, foldFollowers, foldOpenShareAt, foldShifts, foldTiltAt, type FoldSweep } from "@/lib/fold-motion";

/** Space between the toggle and the open details in text mode; it collapses away with the fold. */
export const FOLD_DETAILS_MARGIN = 8;

const SCROLLER = "[data-chat-transcript-scroll]";

interface FoldMotion {
  animations: Animation[];
  openShare: () => number;
  cleanup: () => void;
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
  const rememberedScroll = useRef<{ top: number; anchor: { element: Element; top: number } | null } | null>(null);
  const bracketRef = useRef<HTMLDivElement>(null);
  const bracketAnimation = useRef<Animation | null>(null);
  const openingCover = useRef<Animation[]>([]);
  const [bracketsMoving, setBracketsMoving] = useState(false);
  const showDetails = !collapsed || (duration > 0 && retained);

  const cancelTransition = useCallback(() => {
    for (const animation of [...(motion.current?.animations ?? []), bracketAnimation.current, ...openingCover.current]) {
      if (!animation) continue;
      animation.onfinish = null;
      animation.cancel();
    }
    motion.current?.cleanup();
    motion.current = null;
    bracketAnimation.current = null;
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
      const compact = `${summary?.width || bracket.offsetWidth}px`;
      const bracketSweep = bracket.animate([
        { width: compact, offset: 0 },
        { width: "100%", offset: 1 / 3 },
        { width: "100%", offset: 2 / 3 },
        { width: compact, offset: 1 },
      ], { duration: 3 * phaseDuration, easing: "linear" });
      bracketSweep.currentTime = 0;
      const cover = openingCoverRef.current;
      if (!collapsed && cover) {
        openingCover.current = [
          cover.animate([{ visibility: "visible" }, { visibility: "visible" }], phaseDuration),
          content.animate([{ visibility: "hidden" }, { visibility: "hidden" }], phaseDuration),
        ];
        for (const effect of openingCover.current) effect.currentTime = 0;
      }
      bracketAnimation.current = bracketSweep;
      setBracketsMoving(true);
      bracketSweep.onfinish = () => {
        bracketAnimation.current = null;
        setBracketsMoving(false);
      };
    }

    // An opening fold has its wires drawn for the final layout now, while nothing is tilted or shifted yet. A closing
    // fold keeps the wires it has: they stay joined because the rows they join move together.
    if (!collapsed) details.dispatchEvent(new Event(FOLD_LAYOUT_EVENT, { bubbles: true }));
    // The layout already holds the final state. The content tilts about its top edge and the rows below
    // slide from where the old layout had them; none of that touches layout, so it stays off the main thread.
    details.style.height = collapsed ? `${closedHeight}px` : "";
    const timing: KeyframeAnimationOptions = {
      delay: bracket ? phaseDuration : 0,
      duration: bracket ? phaseDuration : phaseDuration * Math.abs(sweep.to - sweep.from),
      easing: "linear", fill: "both",
    };
    const tiltFrame = (progress: number) => ({ transform: `rotateX(${foldTiltAt(sweep, progress) * 180 / Math.PI}deg)` });
    const tilt = content.animate([tiltFrame(0), tiltFrame(1)], timing);
    const shifts = foldShifts(sweep, extent, !collapsed);
    const shiftFrames = shifts.map((shift, i) => ({ transform: `translateY(${shift}px)`, offset: i / FOLD_SAMPLES }));
    const scroller = details.closest<HTMLElement>(SCROLLER);
    const followers = scroller ? foldFollowers(details, scroller, Math.abs(extent)) : [];
    const bracketEnd = bracket?.firstElementChild;
    if (bracketEnd) followers.push(bracketEnd as HTMLElement);
    const animations = [tilt, ...followers.map((follower) => follower.animate(shiftFrames, timing))];

    // Collapsing near the end of the transcript shortens the scrollable range at once, which would pull the
    // scroll offset back; a spacer shrinking in step with the rows keeps the range the old layout had.
    // A collapse from a toggle below the details also moves the scroll offset each frame so that toggle, which
    // slides with the rows after it, stays where it was on screen instead of sliding off.
    let spacer: HTMLElement | undefined;
    let scrollFrame = 0;
    let settleScroll = () => {};
    if (collapsed && scroller && remembered && (remembered.anchor || scroller.scrollTop < remembered.top - 0.5)) {
      spacer = document.createElement("div");
      spacer.setAttribute("aria-hidden", "true");
      spacer.style.height = `${shifts[0]}px`;
      scroller.firstElementChild?.append(spacer);
      scroller.scrollTop = remembered.top;
      animations.push(spacer.animate(shiftFrames.map(({ offset }, i) => ({ height: `${Math.max(0, shifts[i])}px`, offset })), timing));
      const { anchor } = remembered;
      if (anchor) {
        let written = scroller.scrollTop;
        const realign = () => {
          // The reader scrolled meanwhile: the motion no longer owns the offset.
          if (Math.abs(scroller.scrollTop - written) > 1) return false;
          written = scroller.scrollTop + anchor.element.getBoundingClientRect().top - anchor.top;
          scroller.scrollTop = written;
          return true;
        };
        const follow = () => {
          if (realign()) scrollFrame = requestAnimationFrame(follow);
        };
        settleScroll = realign;
        scrollFrame = requestAnimationFrame(follow);
      }
    }
    for (const animation of animations) animation.currentTime = 0;
    motion.current = {
      animations,
      openShare: () => foldOpenShareAt(sweep, tilt.effect?.getComputedTiming().progress ?? sweep.to),
      cleanup: () => {
        cancelAnimationFrame(scrollFrame);
        details.style.height = "";
        spacer?.remove();
      },
    };
    tilt.onfinish = () => {
      if (collapsed) setRetained(false);
      // A collapsed fold keeps its content tilted shut until the details unmount.
      for (const animation of collapsed ? animations.slice(1) : animations) animation.cancel();
      if (!collapsed) details.style.height = "";
      cancelAnimationFrame(scrollFrame);
      settleScroll();
      spacer?.remove();
      motion.current = null;
    };
  }, [collapsed, duration, instant, flow, cancelTransition]);

  useLayoutEffect(() => cancelTransition, [cancelTransition]);

  return { detailsRef, contentRef, summaryRef, openingCoverRef, bracketRef, showDetails, bracketsMoving, measureBrackets: flow && duration > 0, rememberScroll };
}
