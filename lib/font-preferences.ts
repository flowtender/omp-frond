/** Sanitizes UI and monospace font family and weight preferences, parsing a family list into entries and into safe CSS font-family values. */

export type FontKind = "ui" | "mono";
/**
 * Base weights stop at Semi Bold (600): headings and labels use 600, bold text,
 * syntax-highlighted bold and the terminal's bold use 700. A heavier base would
 * make ordinary text heavier than the text meant to stand out.
 */
export const FONT_WEIGHT_OPTIONS = [
  { value: 100, label: "settings.fontWeightThin" },
  { value: 200, label: "settings.fontWeightExtraLight" },
  { value: 300, label: "settings.fontWeightLight" },
  { value: 400, label: "settings.fontWeightRegular" },
  { value: 500, label: "settings.fontWeightMedium" },
  { value: 600, label: "settings.fontWeightSemiBold" },
] as const;
export type FontWeight = (typeof FONT_WEIGHT_OPTIONS)[number]["value"];
export type FontPreferences = Record<FontKind, string> & Record<`${FontKind}Weight`, FontWeight>;

export const FONT_FAMILY_MAX_LENGTH = 500;
export const FONT_WEIGHT_DEFAULT: FontWeight = 400;
export const FONT_STORAGE_KEYS: Record<keyof FontPreferences, string> = {
  ui: "frond-ui-font-family",
  mono: "frond-mono-font-family",
  uiWeight: "frond-ui-font-weight",
  monoWeight: "frond-mono-font-weight",
};
export const DEFAULT_FONT_PREFERENCES: FontPreferences = {
  ui: "", mono: "", uiWeight: FONT_WEIGHT_DEFAULT, monoWeight: FONT_WEIGHT_DEFAULT,
};

/** Missing, malformed or unsupported weights keep the original Regular (400). */
export function readFontWeight(value: unknown): FontWeight {
  const weight = typeof value === "string" ? Number(value) : value;
  return FONT_WEIGHT_OPTIONS.find((option) => option.value === weight)?.value ?? FONT_WEIGHT_DEFAULT;
}

/** Keep the input's whitespace while typing; malformed stored values use the default. */
export function readFontPreference(value: unknown): string {
  return typeof value === "string" && value.length <= FONT_FAMILY_MAX_LENGTH ? value : "";
}

const GENERIC_FAMILIES = new Set([
  "serif", "sans-serif", "monospace", "cursive", "fantasy", "system-ui",
  "ui-serif", "ui-sans-serif", "ui-monospace", "ui-rounded",
]);

/** One entry of a font priority list: a family name, or a generic keyword such as `monospace`. */
export interface FontChip {
  name: string;
  generic: boolean;
}

function readFontChip(part: string): FontChip | null {
  let name = part.trim().replace(/\s+/g, " ");
  const quoted = name.length >= 2 && (name[0] === '"' || name[0] === "'") && name.endsWith(name[0]);
  if (quoted) name = name.slice(1, -1).trim();
  if (!name) return null;
  const generic = !quoted && GENERIC_FAMILIES.has(name.toLowerCase());
  return { name: generic ? name.toLowerCase() : name, generic };
}

/**
 * A comma-separated list of font names, not arbitrary CSS. Optional enclosing
 * quotes are accepted; commas always separate names. A quoted name is always a
 * family, so `"monospace"` names a font called monospace.
 */
export function parseFontList(value: unknown): FontChip[] {
  return readFontPreference(value).split(",").flatMap((part) => readFontChip(part) ?? []);
}

/** Typed text as one list entry: whitespace collapsed, commas dropped because they separate names. */
export function fontChipFromText(text: string): FontChip | null {
  return readFontChip(text.replace(/,/g, " "));
}

/** The stored form of a list. A family named like a generic keyword is quoted so it stays a family. */
export function serializeFontList(chips: readonly FontChip[]): string {
  return chips.map(({ name, generic }) => (!generic && GENERIC_FAMILIES.has(name.toLowerCase()) ? `"${name}"` : name)).join(", ");
}

/** The list fits the stored length limit; an addition that would overflow it is refused. */
export function fitsFontFamilyLimit(chips: readonly FontChip[]): boolean {
  return serializeFontList(chips).length <= FONT_FAMILY_MAX_LENGTH;
}

/** Moves the entry at `index` by `delta` places, or returns the list unchanged when that leaves it. */
export function moveFontChip(chips: readonly FontChip[], index: number, delta: number): FontChip[] {
  const target = index + delta;
  if (target < 0 || target >= chips.length) return [...chips];
  const next = [...chips];
  [next[index], next[target]] = [next[target], next[index]];
  return next;
}

/**
 * Every name is quoted, so punctuation, CSS keywords and pasted declarations
 * can never alter styles; only generic keywords stay bare.
 */
export function fontFamilyCss(value: unknown): string {
  return parseFontList(value).map(({ name, generic }) => (generic ? name : JSON.stringify(name))).join(", ");
}

/** Custom names come first, but unavailable fonts retain the original fallback stack. */
export function fontFamilyOverride(kind: FontKind, value: unknown): string {
  const family = fontFamilyCss(value);
  return family ? `${family}, var(--font-${kind}-default)` : "";
}
