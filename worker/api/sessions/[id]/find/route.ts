/** ?q=&deep=&hideThinking=&leafId= — the blocks of the session's whole active branch that match a literal query. */

import { SessionManager } from "@oh-my-pi/pi-coding-agent/session/session-manager";
import { resolveSessionPath, buildSessionContext } from "@/lib/session-reader";
import { getRpcSession, getFinalRpcSessionId } from "@/lib/rpc-manager";
import { FIND_QUERY_MAX_LENGTH, findInMessages } from "@/lib/transcript-find";

export async function GET(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  const url = new URL(req.url);
  const query = (url.searchParams.get("q") ?? "").trim();
  const leafId = url.searchParams.get("leafId") ?? undefined;
  const headers = { "Cache-Control": "no-store" };
  if (query.length > FIND_QUERY_MAX_LENGTH) {
    return Response.json({ error: "Search query exceeds 200 characters" }, { status: 400, headers });
  }

  try {
    const directRpc = getRpcSession(id);
    const canonicalId = directRpc?.sessionId ?? getFinalRpcSessionId(id) ?? id;
    const rpc = directRpc ?? getRpcSession(canonicalId);
    const liveRpc = rpc?.isAlive() ? rpc : undefined;
    const filePath = liveRpc ? null : await resolveSessionPath(canonicalId);
    if (!liveRpc && !filePath) {
      return Response.json({ error: "Session not found" }, { status: 404, headers });
    }

    const sm = liveRpc?.inner.sessionManager ?? await SessionManager.open(filePath!);
    // No tail and no deferral: the whole branch, with thinking in full.
    const { messages, entryIds } = buildSessionContext(sm.getEntries() as never, leafId);
    const { hits } = findInMessages(messages, entryIds, query, {
      deep: url.searchParams.has("deep"),
      hideThinking: url.searchParams.has("hideThinking"),
    });
    return Response.json({ hits }, { headers });
  } catch (error) {
    return Response.json({ error: String(error) }, { status: 500, headers });
  }
}
