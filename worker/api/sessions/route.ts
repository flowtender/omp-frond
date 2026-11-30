/** List all sessions. */

import {
  attachSessionProjectInfo,
  getSessionListVersion,
  listAllSessions,
  listSessionSummaries,
  mergeSessionLists,
} from "@/lib/session-reader";
import { getRpcSessionInfos, getRpcSessionActivitySnapshot } from "@/lib/rpc-manager";
import { readArchivedIds } from "@/lib/session-archive";


export async function GET(req: Request) {
  try {
    const searchParams = new URL(req.url).searchParams;
    const summary = searchParams.get("summary") === "1";
    const force = searchParams.get("force") === "1";
    const showArchived = searchParams.get("archived") === "1";
    // A mutation during a summary scan still needs to trigger a later refresh.
    const summaryVersion = summary ? getSessionListVersion() : undefined;
    const [persistedSessions, runtimeSessions] = await Promise.all([
      summary ? listSessionSummaries() : listAllSessions({ force }),
      attachSessionProjectInfo(getRpcSessionInfos()),
    ]);
    const archived = readArchivedIds();
    const sessionListVersion = summaryVersion ?? getSessionListVersion();
    const sessions = mergeSessionLists(persistedSessions, runtimeSessions)
      .filter((s) => (showArchived ? archived.has(s.id) : !archived.has(s.id)));
    return Response.json(
      { sessions, sessionListVersion, ...getRpcSessionActivitySnapshot() },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    return Response.json(
      { error: String(error) },
      { status: 500, headers: { "Cache-Control": "no-store" } },
    );
  }
}
