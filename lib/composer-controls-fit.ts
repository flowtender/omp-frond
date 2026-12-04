/**
 * Decides how far the composer's controls row shortens for the width it has. The row sheds in a fixed order;
 * `ChatInput` measures what each step needs once per content change and calls this on every resize.
 */

/**
 * Shed steps, in the order the row gives them up:
 * 0 nothing shed; 1 the meter's "Context" word; 2 the Compact word; 3 the meter's token figures;
 * 4 the role tag shortens to its first letter; 5 the model name truncates to its minimum;
 * 6 the meter's bar shortens to its minimum; 7 the Compact and sound controls move behind the "more controls" button.
 */
export const SHED_CONTROLS_COLLAPSED = 7;

/**
 * Width the row needs at each step, in px, indexed by step (steps 5 to 7 measured with the model name at its
 * minimum). Returns the first step that fits `available`. When none does, the step that needs the least
 * room: step 7 saves nothing when the controls it hides are no wider than its button, and then step 6 wins.
 * Pure in both arguments, so the same widths and width always pick the same step and the row cannot oscillate.
 */
export function controlsShedLevel(needed: readonly number[], available: number): number {
  const fits = needed.findIndex((width) => width <= available);
  if (fits !== -1) return fits;
  return needed.reduce((narrowest, width, step) => (width < needed[narrowest] ? step : narrowest), 0);
}
