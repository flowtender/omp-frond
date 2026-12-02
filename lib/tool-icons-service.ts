/**
 * Builds the tool-icon index for a chat's folder and stores the SVGs it names under content-hash URLs.
 * Sources, first match wins: the tool's own `icon` (a value or a callback), an `.svg` beside the tool's file,
 * then each icon folder's `tool-icons.json` entries and `<tool name>.svg` files, project folder before user folder.
 */

import { createHash } from "node:crypto";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, extname, isAbsolute, join, resolve } from "node:path";
import { isExistingPathWithinRoots } from "@/lib/path-security";
import {
  globMatches,
  isToolIconColorName,
  type ToolIconColorName,
  type ToolIconIndex,
  type ToolIconRef,
} from "@/lib/tool-icon-index";

const MAX_ICON_BYTES = 64 * 1024;
const MAX_STORED_ICONS = 512;
const CALLBACK_TIMEOUT_MS = 2_000;
const MAP_FILE = "tool-icons.json";

/** A tool as the icon lookup sees it. `icon` is whatever the live tool object declares under that name. */
export interface ToolIconTool {
  name: string;
  sourcePath?: string;
  mcpServerName?: string;
  icon?: unknown;
}

/** The part of a live omp session the icon lookup reads. */
export interface ToolIconSession {
  getAllToolInfos?(): Array<{ name: string; sourceInfo?: { path?: string }; mcpServerName?: string }>;
  getToolByName(name: string): object | undefined;
}

export interface ToolIconRequest {
  agentDir: string;
  /** The chat's folder; without one only the user folder applies. */
  cwd?: string;
  /** False for an untrusted project: its icon folder is not read. */
  includeProject: boolean;
  /** The chat's registered tools; absent before the session exists. */
  tools?: ToolIconTool[];
}

declare global {
  var __ompToolIcons: Map<string, string> | undefined;
}

// On globalThis so a hot reload keeps the URLs the browser already holds.
function iconStore(): Map<string, string> {
  return (globalThis.__ompToolIcons ??= new Map());
}

/** Stores `svg` under the hash of its bytes and returns the URL that serves it. */
function storeIcon(svg: string): string {
  const hash = createHash("sha256").update(svg).digest("hex");
  const store = iconStore();
  store.delete(hash);
  store.set(hash, svg);
  if (store.size > MAX_STORED_ICONS) store.delete(store.keys().next().value as string);
  return `/api/tool-icons/${hash}.svg`;
}

/** The stored SVG a `<hash>.svg` request names. */
export function readStoredToolIcon(file: string): string | undefined {
  const match = /^([0-9a-f]{64})\.svg$/.exec(file);
  return match ? iconStore().get(match[1]) : undefined;
}

function isSvg(text: string): boolean {
  return Buffer.byteLength(text) <= MAX_ICON_BYTES && /<svg[\s>]/i.test(text.slice(0, 2048));
}

function readSvgFile(file: string): string | undefined {
  try {
    const stat = statSync(file);
    if (!stat.isFile() || stat.size > MAX_ICON_BYTES) return undefined;
    const text = readFileSync(file, "utf8");
    return isSvg(text) ? text : undefined;
  } catch {
    return undefined;
  }
}

/** Reads `file` only when it stays inside `root` after links resolve. */
function readContainedSvg(file: string, root: string): string | undefined {
  return isExistingPathWithinRoots(file, new Set([root])) ? readSvgFile(file) : undefined;
}

function makeRef(svg: string, color?: ToolIconColorName): ToolIconRef {
  return color ? { url: storeIcon(svg), color } : { url: storeIcon(svg) };
}

/** One condition on a tool, and the icon it earns. Exactly one of `tool`, `mcp` and `source` is set. */
interface MapEntry {
  tool?: string;
  mcp?: string;
  source?: string;
  icon: ToolIconRef;
}

/** The icons one folder offers: files named for tools, and the entries of its `tool-icons.json`. */
interface IconLayer {
  names: Map<string, ToolIconRef>;
  entries: MapEntry[];
}

interface RawMapEntry {
  tool?: unknown;
  mcp?: unknown;
  source?: unknown;
  icon?: unknown;
  color?: unknown;
}

function readMapEntries(dir: string): MapEntry[] {
  const file = join(dir, MAP_FILE);
  let text: string;
  try {
    text = readFileSync(file, "utf8");
  } catch {
    return [];
  }
  let list: unknown;
  try {
    list = (JSON.parse(text) as { icons?: unknown } | null)?.icons;
  } catch (error) {
    console.warn(`[omp-frond] ${file} is not valid JSON: ${error instanceof Error ? error.message : String(error)}`);
    return [];
  }
  if (!Array.isArray(list)) return [];
  const entries: MapEntry[] = [];
  for (const item of list) {
    const raw = item as RawMapEntry | null;
    if (typeof raw?.icon !== "string") continue;
    const conditions = (["tool", "mcp", "source"] as const).filter((key) => typeof raw[key] === "string" && raw[key] !== "");
    if (conditions.length !== 1) {
      console.warn(`[omp-frond] ${file}: an entry needs exactly one of "tool", "mcp" and "source"`);
      continue;
    }
    const svg = readContainedSvg(resolve(dir, raw.icon), dir);
    if (!svg) {
      console.warn(`[omp-frond] ${file}: "${raw.icon}" is not an SVG inside the folder`);
      continue;
    }
    const color = isToolIconColorName(raw.color) ? raw.color : undefined;
    entries.push({ [conditions[0]]: raw[conditions[0]] as string, icon: makeRef(svg, color) });
  }
  return entries;
}

function readLayer(dir: string): IconLayer {
  const names = new Map<string, ToolIconRef>();
  let files: string[] = [];
  try {
    files = readdirSync(dir);
  } catch {
    return { names, entries: [] };
  }
  for (const file of files) {
    if (extname(file) !== ".svg") continue;
    const svg = readContainedSvg(join(dir, file), dir);
    if (svg) names.set(file.slice(0, -".svg".length), makeRef(svg));
  }
  return { names, entries: readMapEntries(dir) };
}

function slashed(path: string): string {
  return path.replaceAll("\\", "/");
}

function entryMatches(entry: MapEntry, tool: ToolIconTool): boolean {
  if (entry.tool !== undefined) return globMatches(entry.tool, tool.name);
  if (entry.mcp !== undefined) return entry.mcp === tool.mcpServerName;
  return tool.sourcePath !== undefined && globMatches(slashed(entry.source ?? ""), slashed(tool.sourcePath));
}

function iconFromLayer(layer: IconLayer, tool: ToolIconTool): ToolIconRef | undefined {
  return layer.entries.find((entry) => entryMatches(entry, tool))?.icon ?? layer.names.get(tool.name);
}

/** The `.svg` that shares the tool file's name and folder, such as `deploy.svg` for `deploy.ts`. */
function iconBesideTool(tool: ToolIconTool): ToolIconRef | undefined {
  if (!tool.sourcePath) return undefined;
  const dir = dirname(tool.sourcePath);
  const stem = tool.sourcePath.slice(0, tool.sourcePath.length - extname(tool.sourcePath).length);
  const svg = readContainedSvg(`${stem}.svg`, dir);
  return svg ? makeRef(svg) : undefined;
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  const { promise: timeout, reject } = Promise.withResolvers<never>();
  const timer = setTimeout(() => reject(new Error(`no answer in ${ms} ms`)), ms);
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

interface DeclaredIcon {
  icon?: unknown;
  color?: unknown;
}

/**
 * The icon a tool declares on itself: `icon` is a string or `{ icon, color }`, or a function that returns one.
 * The string is SVG markup or the path of an SVG file, relative to the tool's own file.
 */
async function iconFromTool(tool: ToolIconTool): Promise<ToolIconRef | undefined> {
  let declared: unknown = tool.icon;
  if (typeof declared === "function") {
    try {
      declared = await withTimeout(Promise.resolve((declared as () => unknown)()), CALLBACK_TIMEOUT_MS);
    } catch (error) {
      console.warn(`[omp-frond] icon() of tool ${tool.name} failed: ${error instanceof Error ? error.message : String(error)}`);
      return undefined;
    }
  }
  const fields = typeof declared === "object" && declared !== null ? declared as DeclaredIcon : undefined;
  const value = fields ? fields.icon : declared;
  if (typeof value !== "string" || value.trim() === "") return undefined;
  const color = isToolIconColorName(fields?.color) ? fields.color : undefined;
  if (value.trimStart().startsWith("<")) return isSvg(value) ? makeRef(value, color) : undefined;
  const file = isAbsolute(value) ? value : tool.sourcePath ? resolve(dirname(tool.sourcePath), value) : undefined;
  const svg = file ? readSvgFile(file) : undefined;
  return svg ? makeRef(svg, color) : undefined;
}

/** Reads the tools a live session registered, with the file and MCP server each came from. */
export function toolIconTools(session: ToolIconSession): ToolIconTool[] {
  return (session.getAllToolInfos?.() ?? []).map((info) => {
    const path = info.sourceInfo?.path;
    const object = session.getToolByName(info.name) as { icon?: unknown } | undefined;
    return {
      name: info.name,
      ...(path && isAbsolute(path) ? { sourcePath: path } : {}),
      ...(info.mcpServerName ? { mcpServerName: info.mcpServerName } : {}),
      ...(object ? { icon: object.icon } : {}),
    };
  });
}

export async function buildToolIconIndex(request: ToolIconRequest): Promise<ToolIconIndex> {
  const layers = [
    ...(request.cwd && request.includeProject ? [readLayer(join(request.cwd, ".omp", "tool-icons"))] : []),
    readLayer(join(request.agentDir, "tool-icons")),
  ];
  const index: ToolIconIndex = { exact: {}, mcpServers: {}, globs: [] };

  // Lowest priority first, so a later layer overwrites what an earlier one set.
  for (const layer of [...layers].reverse()) {
    for (const [name, icon] of layer.names) index.exact[name] = icon;
    for (const entry of layer.entries) {
      if (entry.mcp !== undefined) index.mcpServers[entry.mcp] = entry.icon;
      else if (entry.tool !== undefined && !entry.tool.includes("*")) index.exact[entry.tool] = entry.icon;
    }
  }
  for (const layer of layers) {
    for (const entry of layer.entries) {
      if (entry.tool?.includes("*")) index.globs.push({ pattern: entry.tool, icon: entry.icon });
    }
  }

  const resolved = await Promise.all((request.tools ?? []).map(async (tool) => {
    const icon = await iconFromTool(tool) ?? iconBesideTool(tool)
      ?? layers.map((layer) => iconFromLayer(layer, tool)).find((found) => found !== undefined);
    return [tool.name, icon] as const;
  }));
  for (const [name, icon] of resolved) {
    if (icon) index.exact[name] = icon;
  }
  return index;
}
