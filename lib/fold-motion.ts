/** Computes a transcript fold's content tilt, the shifts of the rows below it and the scroll offsets of a collapse. A fold opens by tilting its content about its top edge, without perspective; tilt and shifts are transforms, so they animate off the main thread. */

/** Keyframes sampled along a sweep; the shift is not linear in time, so it is drawn as a polyline. */
export const FOLD_SAMPLES = 12;

/** The share of a fold's content height that is open: 1 is fully open, 0 is closed. A sweep runs between two shares. */
export interface FoldSweep {
  from: number;
  to: number;
}

/** The share of the content's height that still shows when it is tilted back by `angle` radians about its top edge. */
export function foldOpenShare(angle: number) {
  return Math.cos(angle);
}

/** The tilt, in radians, at which `share` of the content's height shows: the inverse of `foldOpenShare`. */
export function foldTiltForShare(share: number) {
  return Math.acos(Math.min(1, Math.max(0, share)));
}

/** The tilt of the content, in radians, `progress` (0 to 1) of the way along a sweep. */
export function foldTiltAt(sweep: FoldSweep, progress: number) {
  const from = foldTiltForShare(sweep.from);
  return from + (foldTiltForShare(sweep.to) - from) * progress;
}

/** The share of the content's height that is open `progress` of the way along a sweep. */
export function foldOpenShareAt(sweep: FoldSweep, progress: number) {
  return foldOpenShare(foldTiltAt(sweep, progress));
}

/**
 * How far, in px, the rows below the fold sit from their laid-out position at each sample along the sweep.
 * `extent` is the layout height the fold adds when open. The layout already holds the final state, so a
 * fold laid out open (`layoutOpen`) starts with the rows pushed up and a fold laid out closed with them pushed down.
 */
export function foldShifts(sweep: FoldSweep, extent: number, layoutOpen: boolean) {
  const shifts: number[] = [];
  for (let i = 0; i <= FOLD_SAMPLES; i++) {
    shifts.push(extent * (foldOpenShareAt(sweep, i / FOLD_SAMPLES) - (layoutOpen ? 1 : 0)));
  }
  return shifts;
}

/**
 * The scroll offset the old layout would have shown at each sample of a collapse. Without `keepsAnchor` the reader keeps their
 * offset for as long as the shrinking range `reach` allows; with it the offset follows the shift so a toggle below the fold stays where it was.
 */
export function foldScrollOffsets(shifts: number[], scrollTop: number, reach: number, keepsAnchor: boolean) {
  return shifts.map((shift) => {
    const wanted = keepsAnchor ? scrollTop - shifts[0] + shift : scrollTop;
    return Math.min(Math.max(0, wanted), reach + Math.max(0, shift));
  });
}

/** The elements after `anchor` in document order within `scroller`, skipping those so far below that they never reach the view. */
export function foldFollowers(anchor: Element, scroller: Element, reach: number) {
  const limit = scroller.getBoundingClientRect().bottom + reach;
  const followers: HTMLElement[] = [];
  for (let node: Element | null = anchor; node && node !== scroller; node = node.parentElement) {
    for (let next = node.nextElementSibling; next; next = next.nextElementSibling) {
      if (next instanceof HTMLElement && next.getBoundingClientRect().top < limit) followers.push(next);
    }
  }
  return followers;
}
