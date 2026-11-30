/** Lists the source files of a standalone extension, reads their text, and scans them for registered hooks, commands, tools, shortcuts and flags. */

import { readdirSync, realpathSync, type Dirent } from "node:fs";
import { basename, isAbsolute, join, relative, sep } from "node:path";
import type { PluginExtensionFile, PluginExtensionRegistrations } from "./api-types";
import { samePath } from "./paths";
import { readRegularFileText } from "./regular-file";

/** Largest file the panel reads, scans or serves. */
export const EXTENSION_SOURCE_MAX_BYTES = 512 * 1024;
const MAX_EXTENSION_FILES = 100;
const MAX_DESCRIPTION_CHARS = 1500;
const SOURCE_FILE = /\.(?:[cm]?[jt]sx?|json|md)$/i;

/** Accept an existing path under an already canonical root, without following links below that root. */
export function canonicalExtensionPath(root: string, path: string): string | undefined {
  const fromRoot = relative(root, path);
  if (fromRoot === ".." || fromRoot.startsWith(`..${sep}`) || isAbsolute(fromRoot)) return undefined;
  try {
    const canonical = realpathSync.native(path);
    return samePath(path, canonical) ? canonical : undefined;
  } catch {
    return undefined;
  }
}

function readDirEntries(dir: string): Dirent[] {
  try {
    return readdirSync(dir, { withFileTypes: true });
  } catch {
    return [];
  }
}

function walkSourceFiles(dir: string, found: string[], entryPath: string): void {
  for (const entry of readDirEntries(dir).sort((a, b) => a.name.localeCompare(b.name))) {
    if (found.length >= MAX_EXTENSION_FILES) return;
    const path = join(dir, entry.name);
    // Symlinks report neither isFile nor isDirectory, so nothing outside the folder is followed.
    if (entry.isDirectory()) {
      if (entry.name !== "node_modules" && !entry.name.startsWith(".")) walkSourceFiles(path, found, entryPath);
    } else if (entry.isFile() && path !== entryPath && SOURCE_FILE.test(entry.name)) {
      found.push(path);
    }
  }
}

/**
 * The files of one standalone extension: the module itself when it sits directly
 * in `extensions/`, otherwise the source files of its own subfolder, entry first.
 * Paths are relative to that folder (or the file's own name).
 */
export function listExtensionFiles(extensionsDir: string, entryPath: string): { root: string; files: PluginExtensionFile[] } | undefined {
  const entry = canonicalExtensionPath(extensionsDir, entryPath);
  if (!entry) return undefined;
  const entryRelativeToExtensions = relative(extensionsDir, entry);
  const folderName = entryRelativeToExtensions.split(sep)[0];
  if (!entryRelativeToExtensions.includes(sep)) {
    return { root: extensionsDir, files: [{ path: entry, relativePath: basename(entry) }] };
  }
  const root = join(extensionsDir, folderName);
  const found: string[] = [entry];
  walkSourceFiles(root, found, entry);
  const files = found.map((path) => ({
    path,
    relativePath: relative(root, path).split(sep).join("/"),
  }));
  return { root, files };
}

/** Read only a regular, size-capped file whose canonical path stays under the extension root. */
export function readExtensionSource(root: string, path: string): string | undefined {
  const canonical = canonicalExtensionPath(root, path);
  if (!canonical) return undefined;
  try {
    return readRegularFileText(canonical, EXTENSION_SOURCE_MAX_BYTES, { noFollow: true });
  } catch {
    return undefined;
  }
}

/**
 * The comment a module opens with, as plain text: a block comment with its
 * leading asterisks removed, else a run of `//` lines. License banners are skipped.
 */
export function leadingComment(source: string): string | undefined {
  const text = source.replace(/^#![^\n]*\n/, "").trimStart();
  let body: string | undefined;
  const block = /^\/\*([\s\S]*?)\*\//.exec(text);
  if (block) {
    body = block[1]
      .replace(/^\*/, "")
      .split("\n")
      .map((line) => line.replace(/^\s*\*\s?/, ""))
      .join("\n");
  } else {
    const lines: string[] = [];
    for (const line of text.split("\n")) {
      const match = /^\s*\/\/\s?(.*)$/.exec(line);
      if (!match) break;
      lines.push(match[1]);
    }
    if (lines.length > 0) body = lines.join("\n");
  }
  const trimmed = body?.trim();
  if (!trimmed || /@license|copyright/i.test(trimmed)) return undefined;
  return trimmed.length > MAX_DESCRIPTION_CHARS ? `${trimmed.slice(0, MAX_DESCRIPTION_CHARS)}…` : trimmed;
}

/** The name the default export gives the extension API, `pi` when it cannot be read. */
function apiReceiverName(source: string): string {
  const match = /export\s+default\s+(?:async\s+)?(?:function\s*\*?\s*\w*\s*)?\(\s*(\w+)/.exec(source);
  return match?.[1] ?? "pi";
}

function firstArguments(source: string, pattern: RegExp): string[] {
  return [...source.matchAll(pattern)].map((match) => match[1]);
}

/**
 * What a module registers, read from its text alone (nothing is run), so a
 * registration built dynamically is not seen. Calls are matched on the receiver
 * the default export names, so `process.on("exit")` is not mistaken for a hook.
 */
export function scanRegistrations(source: string): PluginExtensionRegistrations {
  const api = apiReceiverName(source);
  const quoted = String.raw`\(\s*["'\`]([^"'\`\n]+)["'\`]`;
  return {
    hooks: firstArguments(source, new RegExp(String.raw`\b${api}\.on${quoted}`, "g")),
    commands: firstArguments(source, new RegExp(String.raw`\b${api}\.registerCommand${quoted}`, "g")),
    tools: firstArguments(
      source,
      new RegExp(String.raw`\b${api}\.registerTool\(\s*\{[\s\S]{0,400}?\bname:\s*["'\`]([^"'\`\n]+)["'\`]`, "g"),
    ),
    shortcuts: firstArguments(source, new RegExp(String.raw`\b${api}\.registerShortcut${quoted}`, "g")),
    flags: firstArguments(source, new RegExp(String.raw`\b${api}\.registerFlag${quoted}`, "g")),
  };
}

/** The description of the entry file and the registrations of every file, each name once. */
export function describeExtension(root: string, files: readonly PluginExtensionFile[]): {
  description?: string;
  registrations: PluginExtensionRegistrations;
} {
  const registrations: PluginExtensionRegistrations = { hooks: [], commands: [], tools: [], shortcuts: [], flags: [] };
  let description: string | undefined;
  files.forEach((file, index) => {
    if (!/\.[cm]?[jt]sx?$/i.test(file.path)) return;
    const source = readExtensionSource(root, file.path);
    if (source === undefined) return;
    if (index === 0) description = leadingComment(source);
    const found = scanRegistrations(source);
    for (const kind of Object.keys(registrations) as (keyof PluginExtensionRegistrations)[]) {
      registrations[kind] = [...new Set([...registrations[kind], ...found[kind]])];
    }
  });
  return { description, registrations };
}
