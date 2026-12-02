/** Reads omp's bundled base and title prompts from the SDK package: the texts a SYSTEM_TEMPLATE.md, a model template and a TITLE_SYSTEM.md replace. */

import { readFile } from "fs/promises";
import { fileURLToPath } from "url";
import type { PromptBundledTexts } from "./api-types";

/** SDK `prompts/*` export names, which the package maps to `src/prompts/<name>.md`. */
const BUNDLED_PROMPT_EXPORTS = {
  base: "@oh-my-pi/pi-coding-agent/prompts/system/system-prompt",
  title: "@oh-my-pi/pi-coding-agent/prompts/system/title-system",
} as const;

/** The file's text, or `undefined` where the SDK ships no prompt files (a `bun --compile` binary). */
async function readBundled(specifier: string): Promise<string | undefined> {
  try {
    return await readFile(fileURLToPath(import.meta.resolve(specifier)), "utf8");
  } catch {
    return undefined;
  }
}

export async function readBundledPrompts(): Promise<PromptBundledTexts> {
  const [base, title] = await Promise.all([readBundled(BUNDLED_PROMPT_EXPORTS.base), readBundled(BUNDLED_PROMPT_EXPORTS.title)]);
  return { ...(base === undefined ? {} : { base }), ...(title === undefined ? {} : { title }) };
}
