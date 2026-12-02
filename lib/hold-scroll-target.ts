/** Keeps a scrolled-to element at a fixed offset from the top of its scroller while rows above it mount and change height, until the offset stops moving or the reader scrolls. */

const STABLE_FRAMES = 12;
const MAX_HOLD_MS = 3000;
const READER_INPUT = ["wheel", "touchstart", "pointerdown", "keydown"] as const;

export interface ScrollHold {
  stableFrames: number;
  /** Pixels the scroller must move to put the element back at its offset. */
  correction: number;
}

/** The next hold state after a frame in which the element sits `drift` px from where it should be. */
export function stepScrollHold(hold: ScrollHold, drift: number): ScrollHold {
  if (Math.abs(drift) < 1) return { stableFrames: hold.stableFrames + 1, correction: 0 };
  return { stableFrames: 0, correction: drift };
}

export function isScrollHoldSettled(hold: ScrollHold) {
  return hold.stableFrames >= STABLE_FRAMES;
}

/** What a hold follows: an element, or anything that reports where it is, such as a text range. */
export type ScrollAnchor = Pick<Element, "isConnected" | "getBoundingClientRect">;

/** Starts holding `element` at `offset` px below the top of `scroller`; the returned function stops it. */
export function holdScrollTarget(scroller: HTMLElement, element: ScrollAnchor, offset: number): () => void {
  const startedAt = performance.now();
  let hold: ScrollHold = { stableFrames: 0, correction: 0 };
  let frame = 0;
  const stop = () => {
    cancelAnimationFrame(frame);
    for (const type of READER_INPUT) scroller.removeEventListener(type, stop);
  };
  const tick = () => {
    if (!element.isConnected || performance.now() - startedAt > MAX_HOLD_MS) return stop();
    const top = element.getBoundingClientRect().top - scroller.getBoundingClientRect().top;
    hold = stepScrollHold(hold, top - offset);
    if (hold.correction) scroller.scrollTo({ top: scroller.scrollTop + hold.correction, behavior: "instant" });
    if (isScrollHoldSettled(hold)) return stop();
    frame = requestAnimationFrame(tick);
  };
  for (const type of READER_INPUT) scroller.addEventListener(type, stop, { passive: true });
  frame = requestAnimationFrame(tick);
  return stop;
}
