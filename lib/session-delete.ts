/**
 * Bulk session deletion for a project group or the archive. A surviving
 * session whose header names a deleted parent is re-pointed to its nearest
 * surviving ancestor. Open wrappers are shut down before removing the
 * requested files, then the deleted sessions' sidebar state and drafts go too.
 */

import { unlinkSync } from "fs";
import { dirname } from "path";
import { getRpcSession, getRunningRpcSessionIds } from "./rpc-manager";
import {
  invalidateSessionListCache,
  invalidateSessionManagerCache,
  invalidateSessionPathCache,
  readSessionHeader,
  resolveSessionPath,
} from "./session-reader";
import { forgetSessionDrafts } from "./session-draft-store";
import { sessionPathKey } from "./session-path";
import { forgetSessionUiState } from "./session-ui-state";
import { childrenToReparent, reparentSessionFile } from "./session-reparent";

/** Most ids one POST /api/sessions/delete takes; the sidebar sends a bigger project in parts. */
export const MAX_SESSION_DELETE_IDS = 500;

export interface SessionDeleteResult {
  /** Named ids removed. */
  deleted: string[];
  /** Named ids with neither a file nor a cached path. */
  missing: string[];
  /** Named ids kept because they are running. */
  running: string[];
}

/** Delete only the requested sessions that are not running. */
export async function deleteSessions(ids: readonly string[]): Promise<SessionDeleteResult> {
  const targets = new Map<string, string>();
  const missing: string[] = [];
  for (const id of new Set(ids)) {
    const filePath = await resolveSessionPath(id);
    if (filePath) targets.set(id, filePath);
    else missing.push(id);
  }
  const runningIds = new Set(getRunningRpcSessionIds());
  const running: string[] = [];
  for (const id of targets.keys()) {
    if (!runningIds.has(id)) continue;
    running.push(id);
    targets.delete(id);
  }
  if (targets.size === 0) return { deleted: [], missing, running };

  // Read only the bounded headers before deleting.
  const parentPathByKey = new Map<string, string | undefined>();
  for (const filePath of targets.values()) {
    let parentSessionPath: string | undefined;
    try {
      parentSessionPath = readSessionHeader(filePath)?.parentSession;
    } catch (error) {
      // Empty runtime sessions have a cached path before their first disk write.
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    }
    parentPathByKey.set(sessionPathKey(filePath), parentSessionPath);
  }

  // A session left behind whose parent goes is re-attached to the nearest
  // ancestor that stays (cascade re-parent).
  const survivingParent = (parentSessionPath: string | undefined): string | undefined => {
    const seen = new Set<string>();
    let current = parentSessionPath;
    while (current) {
      const key = sessionPathKey(current);
      if (!parentPathByKey.has(key)) return current;
      if (seen.has(key)) return undefined;
      seen.add(key);
      current = parentPathByKey.get(key);
    }
    return undefined;
  };
  const scanDirs = new Set([...targets.values()].map((path) => dirname(path)));
  for (const dir of scanDirs) {
    for (const child of childrenToReparent(dir, (key) => parentPathByKey.has(key))) {
      reparentSessionFile(child.path, survivingParent(child.parent));
    }
  }

  const deleted = [...targets.keys()];
  for (const id of deleted) await getRpcSession(id)?.shutdown();
  for (const [deletedId, deletedPath] of targets) {
    try {
      unlinkSync(deletedPath);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    }
    invalidateSessionPathCache(deletedId);
    invalidateSessionManagerCache(deletedPath);
  }
  // Drop their pins and archive times; best effort, the files are already gone.
  try {
    await forgetSessionUiState(deleted);
  } catch (error) {
    console.warn(`[omp-frond] could not clear the sidebar state of deleted sessions: ${error instanceof Error ? error.message : String(error)}`);
  }
  // The unsent drafts of those sessions go too; best effort like the sidebar state.
  try {
    forgetSessionDrafts(deleted);
  } catch (error) {
    console.warn(`[omp-frond] could not clear the unsent drafts of deleted sessions: ${error instanceof Error ? error.message : String(error)}`);
  }
  invalidateSessionListCache();
  return { deleted, missing, running };
}
