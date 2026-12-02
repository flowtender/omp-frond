/** Computes slider values from thumb drags and keys, snapped to the step and clamped to the range, for ConfigSlider. */

export interface SliderRange {
  min: number;
  max: number;
  step: number;
}

const PAGE_STEPS = 10;

export function snapSliderValue(raw: number, { min, max, step }: SliderRange): number {
  const snapped = min + Math.round((raw - min) / step) * step;
  return Math.min(max, Math.max(min, snapped));
}

/** The value a thumb dragged `deltaPx` from `startValue` lands on, when the full range spans `travelPx`. */
export function sliderValueFromDrag(startValue: number, deltaPx: number, travelPx: number, range: SliderRange): number {
  if (travelPx <= 0) return startValue;
  return snapSliderValue(startValue + (deltaPx / travelPx) * (range.max - range.min), range);
}

/** The value after a key, or null when the key does not move a slider. */
export function sliderValueFromKey(key: string, value: number, range: SliderRange): number | null {
  switch (key) {
    case "ArrowRight":
    case "ArrowUp":
      return snapSliderValue(value + range.step, range);
    case "ArrowLeft":
    case "ArrowDown":
      return snapSliderValue(value - range.step, range);
    case "PageUp":
      return snapSliderValue(value + range.step * PAGE_STEPS, range);
    case "PageDown":
      return snapSliderValue(value - range.step * PAGE_STEPS, range);
    case "Home":
      return range.min;
    case "End":
      return range.max;
    default:
      return null;
  }
}
