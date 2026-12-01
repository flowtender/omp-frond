/** Wraps each session in a family row for the sidebar, sorted by latest activity. */

import type { SessionInfo } from "./types";

export interface SessionFamily {
  root: SessionInfo;
  latestModified: string;
}

export function listSessionFamilies(sessions: readonly SessionInfo[]): SessionFamily[] {
  return sessions
    .map((session) => ({ root: session, latestModified: session.modified }))
    .sort((a, b) => b.latestModified.localeCompare(a.latestModified));
}

export function getSessionFamily(
  sessions: readonly SessionInfo[],
  sessionId: string | null | undefined,
): SessionFamily | null {
  if (!sessionId) return null;
  return listSessionFamilies(sessions).find((family) => family.root.id === sessionId) ?? null;
}
