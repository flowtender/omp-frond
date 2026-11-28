/** Lazily loads Prettier and per-language parser plugins to produce display-only formatted text for supported source file types. */

import type { Plugin } from "prettier";

// Prettier and its parsers are large and only needed once someone turns formatting on, so
// they load on demand as separate browser chunks (as lib/eval-code-format.ts does).

type PluginLoader = () => Promise<Plugin[]>;

const loadBabel: PluginLoader = async () => {
  const [babel, estree] = await Promise.all([import("prettier/plugins/babel"), import("prettier/plugins/estree")]);
  return [babel.default, estree.default];
};
const loadTypescript: PluginLoader = async () => {
  const [typescript, estree] = await Promise.all([import("prettier/plugins/typescript"), import("prettier/plugins/estree")]);
  return [typescript.default, estree.default];
};
const loadMarkdown: PluginLoader = async () => [(await import("prettier/plugins/markdown")).default];

const FORMATTERS: Readonly<Record<string, { parser: string; load: PluginLoader }>> = {
  ts: { parser: "typescript", load: loadTypescript },
  mts: { parser: "typescript", load: loadTypescript },
  cts: { parser: "typescript", load: loadTypescript },
  tsx: { parser: "typescript", load: loadTypescript },
  js: { parser: "babel", load: loadBabel },
  mjs: { parser: "babel", load: loadBabel },
  cjs: { parser: "babel", load: loadBabel },
  jsx: { parser: "babel", load: loadBabel },
  json: { parser: "json", load: loadBabel },
  md: { parser: "markdown", load: loadMarkdown },
};

/** Whether `formatSourceText` has a formatter for this file name. */
export function canFormatSource(fileName: string): boolean {
  return Object.hasOwn(FORMATTERS, fileName.slice(fileName.lastIndexOf(".") + 1).toLowerCase());
}

/**
 * The text as Prettier lays it out, for display only (nothing is written back).
 * Null when the file type has no formatter or the text does not parse.
 */
export async function formatSourceText(text: string, fileName: string): Promise<string | null> {
  if (!canFormatSource(fileName)) return null;
  const { parser, load } = FORMATTERS[fileName.slice(fileName.lastIndexOf(".") + 1).toLowerCase()];
  try {
    const [{ format }, plugins] = await Promise.all([import("prettier/standalone"), load()]);
    return await format(text, { parser, plugins });
  } catch {
    return null;
  }
}
