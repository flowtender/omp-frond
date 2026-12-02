/** Flies a finished job's result block from its running row in the session dock to its place in the transcript, crossfading a copy of the row into the block. */

/** Marks a dock row with the id its result will carry, so the transcript can find it. */
export const DOCK_SOURCE_ATTRIBUTE = "data-dock-source";

interface Box {
  left: number;
  top: number;
  width: number;
  height: number;
}

export function dockSourceProps(id: string): Record<typeof DOCK_SOURCE_ATTRIBUTE, string> {
  return { [DOCK_SOURCE_ATTRIBUTE]: id };
}

export function dockSourceSelector(ids: readonly string[]): string {
  return ids.map((id) => `[${DOCK_SOURCE_ATTRIBUTE}="${CSS.escape(id)}"]`).join(",");
}

/** The transform that draws a box at `from`'s size and place, as an offset from where it stands at `to`. */
export function boxTransform(from: Box, to: Box): string {
  return `translate(${from.left - to.left}px, ${from.top - to.top}px) scale(${from.width / to.width}, ${from.height / to.height})`;
}

function isShown(box: Box): boolean {
  return box.width > 0 && box.height > 0 && box.top < window.innerHeight && box.top + box.height > 0
    && box.left < window.innerWidth && box.left + box.width > 0;
}

function visibleSources(ids: readonly string[]): HTMLElement[] {
  if (ids.length === 0) return [];
  return Array.from(document.querySelectorAll<HTMLElement>(dockSourceSelector(ids)))
    .filter((row) => !row.closest("[inert]") && isShown(row.getBoundingClientRect()));
}

/**
 * Plays the flight when a row with one of `ids` and the block are both on screen, and says whether it did.
 * The block is drawn at the first row's size and place and moves to its own while fading in; a fixed copy of each
 * row moves to the block's place while fading out. Only transform and opacity animate (ADR 0007): the block
 * takes its final layout at once, so scaling it from a row's size stretches it, which the crossfade hides.
 */
export function flyFromDock(block: HTMLElement, ids: readonly string[], duration: number): boolean {
  const target = block.getBoundingClientRect();
  if (duration <= 0 || !isShown(target)) return false;
  const sources = visibleSources(ids);
  if (sources.length === 0) return false;

  const options: KeyframeAnimationOptions = { duration, easing: "cubic-bezier(.2, .8, .2, 1)", fill: "backwards" };
  const ghosts = sources.map((row) => {
    const from = row.getBoundingClientRect();
    const ghost = row.cloneNode(true) as HTMLElement;
    ghost.removeAttribute(DOCK_SOURCE_ATTRIBUTE);
    ghost.querySelectorAll("[id]").forEach((element) => element.removeAttribute("id"));
    ghost.setAttribute("aria-hidden", "true");
    ghost.tabIndex = -1;
    Object.assign(ghost.style, {
      position: "fixed", left: `${from.left}px`, top: `${from.top}px`, width: `${from.width}px`, height: `${from.height}px`,
      margin: "0", boxSizing: "border-box", overflow: "hidden", pointerEvents: "none", zIndex: "60",
      transformOrigin: "0 0", background: "var(--bg-panel)", borderRadius: "7px", listStyle: "none",
    });
    document.body.appendChild(ghost);
    return { ghost, from };
  });

  block.style.transformOrigin = "0 0";
  const animations = [
    block.animate([{ opacity: 0, transform: boxTransform(ghosts[0].from, target) }, { opacity: 1, transform: "none" }], options),
    ...ghosts.map(({ ghost, from }) => ghost.animate([{ opacity: 1, transform: "none" }, { opacity: 0, transform: boxTransform(target, from) }], { ...options, fill: "forwards" })),
  ];
  Promise.allSettled(animations.map((animation) => animation.finished)).then(() => {
    block.style.transformOrigin = "";
    for (const { ghost } of ghosts) ghost.remove();
  });
  return true;
}
