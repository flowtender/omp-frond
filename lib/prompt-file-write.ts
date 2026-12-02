/** Saves one prompt file after checking its directory is one omp reads for that block or the model-template directory, it stays inside the allowed roots, and nobody changed it since the editor loaded it. */

import { mkdirSync } from "fs";
import path from "path";
import { invalidate } from "@oh-my-pi/pi-coding-agent/capability/fs";
import { CONFIG_DIR_NAME } from "@oh-my-pi/pi-utils";
import type { PromptBlockId, PromptFileSaveRequest, PromptFileSaveResponse } from "./api-types";
import { writeFileAtomicSync } from "./atomic-file";
import { runExclusive } from "./exclusive";
import { hasParentDirectorySegment, isPathWithinRoots, resolveRealLocation, resolveRealRoots } from "./path-security";
import { hashPromptContent, readIfPresent, readPromptBlocks } from "./prompt-sources";
import { isTemplateFileName, promptTemplatesDir } from "./prompt-templates";

const BLOCK_OF_FILE: Record<string, PromptBlockId> = {
  "SYSTEM.md": "base",
  "SYSTEM_TEMPLATE.md": "base",
  "APPEND_SYSTEM.md": "append",
  "TITLE_SYSTEM.md": "title",
};

/** Other providers' directories omp reads `SYSTEM.md` and `SYSTEM_TEMPLATE.md` from, besides `.omp`. */
const BASE_CONFIG_DIR_NAMES = new Set([CONFIG_DIR_NAME, ".agent", ".agents"]);

/** Where a file's resolved location may lie: anywhere (the user's own config), inside the allowed roots, or in the templates directory. */
type DestinationRule = "user-config" | "within-roots" | "templates-dir";

/** The request names a file or directory omp-frond never writes to. */
export class PromptFileRefusedError extends Error {}

/** The file on disk no longer matches the request's `baseHash`. */
export class PromptFileConflictError extends Error {
  constructor(
    readonly content: string | null,
    readonly hash: string | null,
  ) {
    super("The file changed since it was loaded");
  }
}

function samePath(a: string, b: string): boolean {
  return path.resolve(a) === path.resolve(b);
}

function isSelfOrAncestor(ancestor: string, descendant: string): boolean {
  const relative = path.relative(ancestor, descendant);
  return !relative.startsWith("..") && !path.isAbsolute(relative);
}

/** Refuses a block file in a directory omp does not read it from; otherwise says where its resolved location may lie. */
async function blockFileRule(target: string, cwd: string, roots: Set<string>): Promise<DestinationRule> {
  const blockId = Object.hasOwn(BLOCK_OF_FILE, path.basename(target)) ? BLOCK_OF_FILE[path.basename(target)] : undefined;
  if (!blockId) throw new PromptFileRefusedError("Only SYSTEM.md, SYSTEM_TEMPLATE.md, APPEND_SYSTEM.md and TITLE_SYSTEM.md, or a .md file in the model-template directory, can be saved");

  const dir = path.dirname(target);
  const block = (await readPromptBlocks(cwd, roots)).find((candidate) => candidate.id === blockId)!;
  const userDirs = [
    ...block.scopes.filter((scope) => scope.level === "user").map((scope) => scope.dir),
    ...block.candidates.filter((candidate) => candidate.level === "user").map((candidate) => path.dirname(candidate.path)),
  ];
  const known =
    block.scopes.some((scope) => samePath(scope.dir, dir)) ||
    block.candidates.some((candidate) => samePath(path.dirname(candidate.path), dir));
  const typed =
    blockId === "base" && BASE_CONFIG_DIR_NAMES.has(path.basename(dir)) && isSelfOrAncestor(path.dirname(dir), path.resolve(cwd));
  if (!known && !typed) throw new PromptFileRefusedError("omp does not read this prompt file from that directory");

  return userDirs.some((userDir) => samePath(userDir, dir)) ? "user-config" : "within-roots";
}

/**
 * `target` with every link resolved, after checking that location against `rule`. The caller must write
 * to the returned path, not to `target`: a link can be replaced between this check and a later resolution.
 */
function authorizedDestination(target: string, rule: DestinationRule, roots: Set<string>): string {
  const destination = resolveRealLocation(target);
  if (rule === "templates-dir" && !samePath(path.dirname(destination), resolveRealLocation(promptTemplatesDir()))) {
    throw new PromptFileRefusedError("A template file cannot link outside the model-template directory");
  }
  if (rule === "within-roots" && !(isPathWithinRoots(target, roots) && isPathWithinRoots(destination, resolveRealRoots(roots)))) {
    throw new PromptFileRefusedError("Access denied");
  }
  return destination;
}

/**
 * Writes `request.content` to `request.path` and drops omp's cached copy of it. A `.md` file directly in
 * the model-template directory (`<agent dir>/prompts`) is accepted. Otherwise a directory is accepted
 * when it is one of the block's scopes, holds one of its candidates, or (base block only) is a typed
 * `.omp`, `.agent` or `.agents` directory of an ancestor of the cwd. Directories outside the user's
 * own config (the agent directory and other providers' user directories) must also lie inside `roots`,
 * links resolved, so a repository's own symlink cannot redirect the write. Saves of one file run one at a
 * time, and the file is read and written at the location the links resolve to when the write is made.
 */
export async function savePromptFile(request: PromptFileSaveRequest, roots: Set<string>): Promise<PromptFileSaveResponse> {
  const { cwd, content, baseHash, force } = request;
  if (!path.isAbsolute(request.path) || hasParentDirectorySegment(request.path)) {
    throw new PromptFileRefusedError("path must be absolute and free of '..' segments");
  }
  const target = path.resolve(request.path);
  let rule: DestinationRule;
  if (samePath(path.dirname(target), promptTemplatesDir())) {
    if (!isTemplateFileName(path.basename(target))) throw new PromptFileRefusedError("A template file name must be a single .md file name without a leading dot");
    rule = "templates-dir";
  } else {
    rule = await blockFileRule(target, cwd, roots);
  }

  return runExclusive(resolveRealLocation(target), async () => {
    // Authorized before the read, so a refused location never has its text returned in a conflict.
    const destination = authorizedDestination(target, rule, roots);
    const current = await readIfPresent(destination);
    const currentHash = current === null ? null : hashPromptContent(current);
    if (!force && baseHash !== currentHash) throw new PromptFileConflictError(current, currentHash);

    // Nothing awaits between this check and the write below.
    if (authorizedDestination(target, rule, roots) !== destination) throw new PromptFileRefusedError("The file's link changed while it was being saved");
    mkdirSync(path.dirname(destination), { recursive: true });
    if (current === null) writeFileAtomicSync(destination, content, 0o644);
    else writeFileAtomicSync(destination, content);
    // omp caches file text for the life of the process; sessions started later must read this write.
    invalidate(target);
    invalidate(destination);
    return { hash: hashPromptContent(content) };
  });
}
