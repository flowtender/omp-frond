/**
 * Lists the font families the picker offers for the interface and for code: bundled, system and generic.
 * The picker probes the system ones in the browser; nothing here is read from the device.
 */

import type { FontKind } from "./font-preferences";

export interface FontCandidate {
  family: string;
  /** Linux fontconfig answers for this name with a metric-compatible font, so a probe cannot tell the real one. */
  substituted?: boolean;
}

/** Families `app/layout.tsx` serves from `@fontsource-variable/*`, named as their stylesheets declare them. */
export const BUNDLED_FONT_FAMILIES: Record<FontKind, string> = {
  ui: "Atkinson Hyperlegible Next Variable",
  mono: "JetBrains Mono Variable",
};

const UI_SYSTEM_FONTS: FontCandidate[] = [
  { family: "Inter" },
  { family: "Roboto" },
  { family: "Roboto Flex" },
  { family: "Noto Sans" },
  { family: "Open Sans" },
  { family: "Lato" },
  { family: "Source Sans 3" },
  { family: "IBM Plex Sans" },
  { family: "Fira Sans" },
  { family: "Ubuntu" },
  { family: "Cantarell" },
  { family: "DejaVu Sans" },
  { family: "Liberation Sans" },
  { family: "Droid Sans" },
  { family: "Segoe UI" },
  { family: "Segoe UI Variable" },
  { family: "Tahoma" },
  { family: "Verdana" },
  { family: "Trebuchet MS" },
  { family: "Candara" },
  { family: "Corbel" },
  { family: "Arial", substituted: true },
  { family: "Calibri", substituted: true },
  { family: "Helvetica", substituted: true },
  { family: "Helvetica Neue" },
  { family: "Avenir" },
  { family: "Avenir Next" },
  { family: "Optima" },
  { family: "Gill Sans" },
  { family: "Futura" },
  { family: "Lucida Grande" },
  { family: "Georgia", substituted: true },
  { family: "Cambria", substituted: true },
  { family: "Times New Roman", substituted: true },
  { family: "Palatino", substituted: true },
  { family: "Charter" },
  { family: "Baskerville" },
  { family: "Hoefler Text" },
  { family: "Noto Serif" },
  { family: "Source Serif 4" },
  { family: "Merriweather" },
];

const MONO_SYSTEM_FONTS: FontCandidate[] = [
  { family: "JetBrains Mono" },
  { family: "Fira Code" },
  { family: "Fira Mono" },
  { family: "Cascadia Code" },
  { family: "Cascadia Mono" },
  { family: "Source Code Pro" },
  { family: "IBM Plex Mono" },
  { family: "Hack" },
  { family: "Inconsolata" },
  { family: "Roboto Mono" },
  { family: "Ubuntu Mono" },
  { family: "DejaVu Sans Mono" },
  { family: "Liberation Mono" },
  { family: "Noto Sans Mono" },
  { family: "Droid Sans Mono" },
  { family: "Cousine" },
  { family: "Victor Mono" },
  { family: "Iosevka" },
  { family: "Geist Mono" },
  { family: "Space Mono" },
  { family: "PT Mono" },
  { family: "Anonymous Pro" },
  { family: "SF Mono" },
  { family: "Menlo" },
  { family: "Monaco" },
  { family: "Andale Mono" },
  { family: "Consolas" },
  { family: "Lucida Console" },
  { family: "Courier New", substituted: true },
  { family: "Courier", substituted: true },
  { family: "JetBrainsMono Nerd Font" },
  { family: "JetBrainsMono Nerd Font Mono" },
  { family: "FiraCode Nerd Font" },
  { family: "CaskaydiaCove Nerd Font" },
  { family: "Hack Nerd Font" },
  { family: "MesloLGS NF" },
];

/** System fonts worth offering, by kind; the bundled family is listed apart (`BUNDLED_FONT_FAMILIES`). */
export const SYSTEM_FONT_CANDIDATES: Record<FontKind, readonly FontCandidate[]> = {
  ui: UI_SYSTEM_FONTS,
  mono: MONO_SYSTEM_FONTS,
};

/** CSS keywords that name no font file, so every browser resolves them. */
export const GENERIC_FONT_KEYWORDS: Record<FontKind, readonly string[]> = {
  ui: ["system-ui", "ui-sans-serif", "sans-serif", "ui-serif", "serif", "ui-rounded"],
  mono: ["ui-monospace", "monospace"],
};
