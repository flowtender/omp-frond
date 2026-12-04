/** Draws a thinking level as a progressively filled circle in omp's colour for that level. */

import type { ThinkingChoice } from "@/lib/model-role-edits";

/** The CSS variable carrying each level's colour (`--thinking-*`, set from omp's theme); `max` shares `xhigh`'s, as omp's pickers do. */
const LEVEL_COLOR: Record<ThinkingChoice, string> = {
  auto: "var(--text-muted)",
  off: "var(--thinking-off)",
  minimal: "var(--thinking-minimal)",
  low: "var(--thinking-low)",
  medium: "var(--thinking-medium)",
  high: "var(--thinking-high)",
  xhigh: "var(--thinking-xhigh)",
  max: "var(--thinking-xhigh)",
};

/** Wedge from twelve o'clock clockwise, as a share of the circle: a quarter, a half, three quarters. */
const WEDGE_PATH: Partial<Record<ThinkingChoice, string>> = {
  low: "M8 8V2A6 6 0 0 1 14 8Z",
  medium: "M8 8V2A6 6 0 0 1 8 14Z",
  high: "M8 8V2A6 6 0 1 1 2 8Z",
};

/**
 * One glyph per level on a single scale: `off` is an empty ring struck through,
 * `minimal` a ring with a dot, `low`, `medium` and `high` fill a quarter, half
 * and three quarters, `xhigh` the whole disc and `max` the disc inside a second
 * ring. `auto`, which picks the effort per turn, is a dashed ring.
 */
export function ThinkingGlyph({ level, size = 14, label }: { level: ThinkingChoice; size?: number; label?: string }) {
  const wedge = WEDGE_PATH[level];
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      role={label ? "img" : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      style={{ color: LEVEL_COLOR[level], flexShrink: 0 }}
    >
      {level === "auto" && <circle cx="8" cy="8" r="6" strokeDasharray="2.4 2.4" />}
      {level === "off" && (
        <>
          <circle cx="8" cy="8" r="6" />
          <line x1="3.8" y1="12.2" x2="12.2" y2="3.8" />
        </>
      )}
      {level === "minimal" && (
        <>
          <circle cx="8" cy="8" r="6" />
          <circle cx="8" cy="8" r="1.4" fill="currentColor" stroke="none" />
        </>
      )}
      {wedge && (
        <>
          <circle cx="8" cy="8" r="6" />
          <path d={wedge} fill="currentColor" stroke="none" />
        </>
      )}
      {level === "xhigh" && <circle cx="8" cy="8" r="6.2" fill="currentColor" stroke="none" />}
      {level === "max" && (
        <>
          <circle cx="8" cy="8" r="6.6" />
          <circle cx="8" cy="8" r="4" fill="currentColor" stroke="none" />
        </>
      )}
    </svg>
  );
}
