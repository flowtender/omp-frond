/** Streams one running subagent of a live chat as server-sent events: its transcript and live state on connect, then its session events. */

import { createAgentEventStream } from "@/lib/agent-event-stream";
import { getRpcSession } from "@/lib/rpc-manager";
import { isApiRequestAllowed } from "@/lib/request-security";
import { followSubagent } from "@/lib/subagent-event-source";

// GET /api/agent/[id]/subagents/[subagentId]/events - SSE stream of one subagent's session events
export async function GET(
  req: Request,
  { params }: { params: Promise<{ id: string; subagentId: string }> }
) {
  const { id, subagentId } = await params;
  if (!isApiRequestAllowed(req)) {
    return new Response("Untrusted API request", { status: 403 });
  }

  // Watching a subagent never starts or reloads its parent chat.
  const session = getRpcSession(id);
  if (!session?.isAlive()) return new Response("Session unavailable", { status: 409 });
  const source = followSubagent(session.liveSubagent(subagentId), req.signal);
  // A finished subagent has no live session: `get_subagent_messages` reads its transcript.
  if (!source) return new Response("Subagent not running", { status: 404 });

  // The parent's liveness lease keeps the chat, and with it the subagent, alive while someone watches.
  const stream = createAgentEventStream(req, session.sessionId, source, (subagent) => ({
    sessionId: session.sessionId,
    runtimeId: session.runtimeId,
    subagentId,
    subagentSessionId: subagent.sessionId,
    isStreaming: subagent.running,
    entries: subagent.entries,
  }));

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache",
      Connection: "keep-alive",
    },
  });
}
