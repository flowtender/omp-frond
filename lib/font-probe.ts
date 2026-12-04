/**
 * Detects which candidate fonts a browser has by comparing text widths on a canvas, and lists the picker's options from that.
 * `document.fonts.check()` answers true for any family the page declares no @font-face for, so it cannot tell an installed font from a missing one.
 */

import { BUNDLED_FONT_FAMILIES, GENERIC_FONT_KEYWORDS, SYSTEM_FONT_CANDIDATES, type FontCandidate } from "./font-candidates";
import type { FontChip, FontKind } from "./font-preferences";

/** Generic families a missing font falls back to; a font that exists differs from at least one of them. */
const PROBE_BASES = ["monospace", "serif", "sans-serif"] as const;
const PROBE_FONT_SIZE_PX = 72;
// Wide and narrow glyphs, digits, punctuation and accents: fonts of one class still differ on this.
const PROBE_TEXT = "mmmmmmmmmmlli1|WwQqgy0Oo@#% The quick brown fox jumps over the lazy dog ÆØÅßǅ";
const WIDTH_NOISE_PX = 0.001;

export type FontAvailability = "installed" | "substituted" | "missing";

/** Widths of the probe text under `"family", <generic>` and under the bare generic, in `PROBE_BASES` order. */
export function widthsDiffer(withFamily: readonly number[], bare: readonly number[]): boolean {
  return withFamily.some((width, index) => Math.abs(width - bare[index]) > WIDTH_NOISE_PX);
}

/** A candidate that differs from the generics is installed, or is only a name fontconfig answers for with another font. */
export function fontAvailability(candidate: FontCandidate, differsFromGenerics: boolean): FontAvailability {
  if (!differsFromGenerics) return "missing";
  return candidate.substituted ? "substituted" : "installed";
}

/** Whether each family differs from the bare generics, measured by `measureWidth(cssFont)`. */
export function probeFamilies(families: Iterable<string>, measureWidth: (font: string) => number): Map<string, boolean> {
  const bare = PROBE_BASES.map((base) => measureWidth(`${PROBE_FONT_SIZE_PX}px ${base}`));
  const result = new Map<string, boolean>();
  for (const family of families) {
    const withFamily = PROBE_BASES.map((base) => measureWidth(`${PROBE_FONT_SIZE_PX}px ${JSON.stringify(family)}, ${base}`));
    result.set(family, widthsDiffer(withFamily, bare));
  }
  return result;
}

function canvasMeasure(): (font: string) => number {
  const context = document.createElement("canvas").getContext("2d");
  if (!context) throw new Error("Canvas is unavailable");
  return (font) => {
    context.font = font;
    return context.measureText(PROBE_TEXT).width;
  };
}

let systemFontProbe: Map<string, boolean> | undefined;

/** Probes every candidate of both lists, once per page load: installing a font mid-session shows after a reload. */
export function probeSystemFonts(): Map<string, boolean> {
  if (!systemFontProbe) {
    const families = [...SYSTEM_FONT_CANDIDATES.ui, ...SYSTEM_FONT_CANDIDATES.mono].map((candidate) => candidate.family);
    systemFontProbe = probeFamilies(new Set(families), canvasMeasure());
  }
  return systemFontProbe;
}

export type FontOptionGroup = "bundled" | "installed" | "keywords" | "other";

export interface FontOption {
  chip: FontChip;
  group: FontOptionGroup;
  /** Why a font in the "other" group is not offered as installed. */
  note?: Exclude<FontAvailability, "installed">;
}

/**
 * The picker's options for one list: the bundled family, installed fonts, CSS keywords, then fonts that may be
 * substituted or are not installed (still selectable, marked). Entries already in the list and entries that
 * do not contain `query` are left out.
 */
export function listFontOptions(kind: FontKind, taken: readonly FontChip[], probe: ReadonlyMap<string, boolean>, query: string): FontOption[] {
  const takenNames = new Set(taken.map((chip) => chip.name.toLowerCase()));
  const needle = query.trim().toLowerCase();
  const offered = (name: string) => !takenNames.has(name.toLowerCase()) && name.toLowerCase().includes(needle);
  const bundledFamily = BUNDLED_FONT_FAMILIES[kind];
  const bundled: FontOption[] = offered(bundledFamily) ? [{ chip: { name: bundledFamily, generic: false }, group: "bundled" }] : [];
  const installed: FontOption[] = [];
  const substituted: FontOption[] = [];
  const missing: FontOption[] = [];
  for (const candidate of SYSTEM_FONT_CANDIDATES[kind]) {
    if (!offered(candidate.family)) continue;
    const availability = fontAvailability(candidate, probe.get(candidate.family) ?? false);
    const chip = { name: candidate.family, generic: false };
    if (availability === "installed") installed.push({ chip, group: "installed" });
    else (availability === "substituted" ? substituted : missing).push({ chip, group: "other", note: availability });
  }
  const keywords: FontOption[] = GENERIC_FONT_KEYWORDS[kind].filter(offered).map((name) => ({ chip: { name, generic: true }, group: "keywords" }));
  return [...bundled, ...installed, ...keywords, ...substituted, ...missing];
}
