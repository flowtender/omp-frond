/** Reads and edits the global `systemPromptTemplates` map in config.yml and reads the template file each entry names. */

import path from "path";
import { expandTilde, getAgentDir } from "@oh-my-pi/pi-utils";
import type { PromptTemplateEntry, PromptTemplatesView } from "./api-types";
import { getOmpRuntime } from "./omp-runtime";
import { setSetting, unsetSetting } from "./omp-settings";
import { hashPromptContent, readIfPresent } from "./prompt-sources";

const SETTING_ID = "systemPromptTemplates";
const MAX_FILE_NAME_LENGTH = 200;

/** The request names a pattern or file name the editor never stores. */
export class PromptTemplateInputError extends Error {}

/** The only directory the editor writes template files to. */
export function promptTemplatesDir(): string {
  return path.join(getAgentDir(), "prompts");
}

/** A single Markdown file name: no separators, no leading dot, so it cannot leave the templates directory. */
export function isTemplateFileName(name: string): boolean {
  return name.length <= MAX_FILE_NAME_LENGTH && /^[^.\\/\0][^\\/\0]*\.md$/.test(name);
}

function storedTemplates(settings: { getGlobalSettings(): Record<string, unknown> }): Record<string, string> {
  return { ...(settings.getGlobalSettings()[SETTING_ID] as Record<string, string> | undefined) };
}

async function entryFor(pattern: string, configuredPath: string, dir: string): Promise<PromptTemplateEntry> {
  const file = path.resolve(expandTilde(configuredPath));
  const content = await readIfPresent(file);
  return {
    pattern,
    configuredPath,
    path: file,
    editable: path.dirname(file) === path.resolve(dir),
    exists: content !== null,
    content: content ?? "",
    hash: content === null ? null : hashPromptContent(content),
  };
}

/** Every entry of the global map, in config order, with its file read fresh from disk. */
export async function readPromptTemplates(): Promise<PromptTemplatesView> {
  const { settings } = await getOmpRuntime();
  const dir = promptTemplatesDir();
  const entries = await Promise.all(
    Object.entries(storedTemplates(settings)).map(([pattern, configuredPath]) => entryFor(pattern, configuredPath, dir)),
  );
  return { dir, entries };
}

async function writeTemplates(templates: Record<string, string>): Promise<void> {
  const { settings } = await getOmpRuntime();
  if (Object.keys(templates).length > 0) setSetting(settings, SETTING_ID, templates);
  else unsetSetting(settings, SETTING_ID);
  await settings.flush();
}

/** Adds `pattern → <templates dir>/<fileName>` to the global map. omp matches patterns case-insensitively, so a case-only duplicate counts. */
export async function addPromptTemplate(pattern: string, fileName: string): Promise<PromptTemplatesView> {
  const trimmed = pattern.trim();
  if (!trimmed) throw new PromptTemplateInputError("The model pattern must not be blank");
  if (!isTemplateFileName(fileName)) throw new PromptTemplateInputError("The file name must be a single .md file name without a leading dot");
  const { settings } = await getOmpRuntime();
  const templates = storedTemplates(settings);
  if (Object.keys(templates).some((existing) => existing.toLowerCase() === trimmed.toLowerCase())) {
    throw new PromptTemplateInputError("This model pattern already has a template");
  }
  templates[trimmed] = path.join(promptTemplatesDir(), fileName);
  await writeTemplates(templates);
  return readPromptTemplates();
}

/** Removes `pattern` from the global map; the template file stays on disk. */
export async function removePromptTemplate(pattern: string): Promise<PromptTemplatesView> {
  const { settings } = await getOmpRuntime();
  const templates = storedTemplates(settings);
  if (!Object.hasOwn(templates, pattern)) throw new PromptTemplateInputError("No template has this model pattern");
  delete templates[pattern];
  await writeTemplates(templates);
  return readPromptTemplates();
}
