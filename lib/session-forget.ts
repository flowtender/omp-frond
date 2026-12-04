/** Cleans up after a deleted session file: re-attaches the forks that named it as parent and drops its sidebar pin, archive entry and unsent draft. */

import { dirname } from "path";
import { forgetSessionDrafts } from "./session-draft-store";
import { sessionPathKey } from "./session-path";
import { childrenToReparent, reparentSessionFile } from "./session-reparent";
import { forgetSessionUiState } from "./session-ui-state";

/** Points each direct child of `filePath` at the deleted session's own parent, or at none. */
export function reparentChildrenOf(filePath: string, parentSessionPath: string | undefined): void {
  const targetPathKey = sessionPathKey(filePath);
  for (const child of childrenToReparent(dirname(filePath), (key) => key === targetPathKey)) {
    reparentSessionFile(child.path, parentSessionPath);
  }
}

/** Best effort: the file is already gone, so a failure only logs. */
export async function forgetDeletedSessionState(id: string): Promise<void> {
  try {
    await forgetSessionUiState([id]);
    forgetSessionDrafts([id]);
  } catch (error) {
    console.warn(`[omp-frond] could not clear the sidebar state or unsent draft of ${id}: ${error instanceof Error ? error.message : String(error)}`);
  }
}
