/** Lists each prompt block's candidate files with content hashes and whether omp uses, overrides or would be overridden by each. */

import { createHash } from "crypto";
import { readdir, readFile, stat } from "fs/promises";
import { homedir } from "os";
import path from "path";
import { clearCache, findRepoRoot, invalidate } from "@oh-my-pi/pi-coding-agent/capability/fs";
import type { SystemPrompt } from "@oh-my-pi/pi-coding-agent/capability/system-prompt";
import { loadCapability } from "@oh-my-pi/pi-coding-agent/discovery";
import { getProjectAncestorDirs } from "@oh-my-pi/pi-coding-agent/discovery/builtin";
import { discoverSystemPromptOverride, discoverTitleSystemPromptFile } from "@oh-my-pi/pi-coding-agent/system-prompt";
import { CONFIG_DIR_NAME, getAgentDir } from "@oh-my-pi/pi-utils";
import type { PromptBlockId, PromptBlockView, PromptCandidate, PromptScope } from "./api-types";
import { discoverPromptFile } from "./session-system-prompt";

/**
 * omp discovers `SYSTEM.md` and `SYSTEM_TEMPLATE.md` through its capability loader, which lists only
 * files that exist and are non-empty, and never the paths a new file could go to. This module lists
 * omp's own project and user paths itself and takes the winner from omp (`discoverSystemPromptOverride`),
 * so the precedence rule is never re-implemented here.
 *
 * The loader caches file contents for the life of the process, so every read starts by clearing that
 * cache; a file edited outside omp-frond would otherwise show its old content.
 */

const NATIVE_PROVIDER = { id: "native", name: "OMP" } as const;

interface ProjectConfigLocation {
  repoRoot: string | null;
  /** The `.omp` directory omp reads project prompt files from; `undefined` when omp treats no ancestor as a project. */
  nearest: string | undefined;
}

type Unstated = Omit<PromptCandidate, "state">;

const BASE_GROUPS = [
  { level: "project", kind: "text", file: "SYSTEM.md" },
  { level: "project", kind: "template", file: "SYSTEM_TEMPLATE.md" },
  { level: "user", kind: "text", file: "SYSTEM.md" },
  { level: "user", kind: "template", file: "SYSTEM_TEMPLATE.md" },
] as const;

export function hashPromptContent(content: string): string {
  return createHash("sha256").update(content).digest("hex");
}

/** File text, or `null` when nothing readable and regular is there: omp treats such a path as absent. */
export async function readIfPresent(file: string): Promise<string | null> {
  try {
    if (!(await stat(file)).isFile()) return null;
    return await readFile(file, "utf8");
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === "ENOENT" || code === "ENOTDIR") return null;
    throw error;
  }
}

async function candidateFor(
  file: string,
  level: PromptCandidate["level"],
  kind: PromptCandidate["kind"],
  provider: { id: string; name: string } = NATIVE_PROVIDER,
): Promise<Unstated> {
  const content = await readIfPresent(file);
  return {
    path: file,
    level,
    kind,
    providerId: provider.id,
    providerName: provider.name,
    exists: content !== null,
    content: content ?? "",
    hash: content === null ? null : hashPromptContent(content),
  };
}

/** The winner and everything below it are `winner` and `superseded`; everything above it is `open`. */
function assignStates(ordered: Unstated[], winnerPath: string | undefined): PromptCandidate[] {
  const winner = winnerPath === undefined ? -1 : ordered.findIndex((candidate) => path.resolve(candidate.path) === path.resolve(winnerPath));
  return ordered.map((candidate, index) => ({
    ...candidate,
    state: index === winner ? "winner" : winner >= 0 && index > winner ? "superseded" : "open",
  }));
}

async function hasEntries(dir: string): Promise<boolean> {
  try {
    return (await readdir(dir)).length > 0;
  } catch {
    return false;
  }
}

/**
 * The project config directory omp's `.omp` loader reads `SYSTEM.md` from: the nearest non-empty `.omp`
 * between cwd and the repository root, never the home directory. With none, the directory omp would read
 * once one is created, which is the first ancestor it considers.
 */
async function locateProjectConfig(cwd: string): Promise<ProjectConfigLocation> {
  const repoRoot = await findRepoRoot(cwd);
  let first: string | undefined;
  for await (const { dir } of getProjectAncestorDirs({ cwd, home: homedir(), repoRoot })) {
    const config = path.join(dir, CONFIG_DIR_NAME);
    if (await hasEntries(config)) return { repoRoot, nearest: config };
    first ??= config;
  }
  return { repoRoot, nearest: first };
}

function scopesFor(cwd: string, repoRoot: string | null, nearest: string | undefined, readsOnlyCwd: boolean): PromptScope[] {
  const home = path.resolve(homedir());
  const projectDirs: Array<[PromptScope["id"], string | undefined]> = readsOnlyCwd
    ? [["cwd", path.join(cwd, CONFIG_DIR_NAME)]]
    : [
      ["cwd", path.join(cwd, CONFIG_DIR_NAME)],
      ["nearest", nearest],
      ["repo", repoRoot ? path.join(repoRoot, CONFIG_DIR_NAME) : undefined],
    ];
  const seen = new Set<string>();
  const scopes: PromptScope[] = [];
  for (const [id, dir] of projectDirs) {
    // omp never reads `<home>/.omp` as a project directory: it is the parent of the user config root.
    if (!dir || path.dirname(dir) === home || seen.has(dir)) continue;
    seen.add(dir);
    scopes.push({ id, dir, level: "project" });
  }
  scopes.push({ id: "user", dir: getAgentDir(), level: "user" });
  return scopes;
}

async function baseBlock(cwd: string, project: ProjectConfigLocation): Promise<PromptBlockView> {
  const [override, loaded] = await Promise.all([
    discoverSystemPromptOverride(cwd),
    loadCapability<SystemPrompt>("system-prompt", { cwd }),
  ]);
  const ordered: Unstated[] = [];
  for (const { level, kind, file } of BASE_GROUPS) {
    const dir = level === "project" ? project.nearest : getAgentDir();
    if (dir) ordered.push(await candidateFor(path.join(dir, file), level, kind));
    const native = ordered.at(-1)?.path;
    for (const item of loaded.all) {
      if (item.level !== level || (item.kind ?? "text") !== kind || item._source.provider === NATIVE_PROVIDER.id) continue;
      if (item.path === native) continue;
      ordered.push(await candidateFor(item.path, level, kind, { id: item._source.provider, name: item._source.providerName }));
    }
  }
  return {
    id: "base",
    candidates: assignStates(ordered, override?.path),
    winnerPath: override?.path ?? null,
    scopes: scopesFor(cwd, project.repoRoot, project.nearest, false),
  };
}

async function appendOrTitleBlock(
  id: Exclude<PromptBlockId, "base">,
  file: string,
  winnerPath: string | undefined,
  cwd: string,
  project: ProjectConfigLocation,
): Promise<PromptBlockView> {
  const ordered = await Promise.all([
    candidateFor(path.join(cwd, CONFIG_DIR_NAME, file), "project", "text"),
    candidateFor(path.join(getAgentDir(), file), "user", "text"),
  ]);
  return {
    id,
    candidates: assignStates(ordered, winnerPath),
    winnerPath: winnerPath ?? null,
    scopes: scopesFor(cwd, project.repoRoot, project.nearest, true),
  };
}

async function buildPromptBlocks(cwd: string): Promise<PromptBlockView[]> {
  const project = await locateProjectConfig(cwd);
  return Promise.all([
    baseBlock(cwd, project),
    appendOrTitleBlock("append", "APPEND_SYSTEM.md", discoverPromptFile("APPEND_SYSTEM.md", cwd), cwd, project),
    appendOrTitleBlock("title", "TITLE_SYSTEM.md", discoverTitleSystemPromptFile(cwd), cwd, project),
  ]);
}

/** Every block's candidates for a session started in `cwd`, read fresh from disk. */
export async function readPromptBlocks(cwd: string): Promise<PromptBlockView[]> {
  clearCache();
  return buildPromptBlocks(cwd);
}

/**
 * Drops omp's cached contents of every prompt-file candidate for `cwd`, so a session started now reads
 * edits made outside omp-frond. Other cached files and listings stay.
 */
export async function invalidatePromptFileCache(cwd: string): Promise<void> {
  for (const block of await buildPromptBlocks(cwd)) {
    for (const candidate of block.candidates) invalidate(candidate.path);
  }
}
