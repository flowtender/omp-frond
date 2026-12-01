/** SSE stream. */

import { createAgentEventStream } from "@/lib/agent-event-stream";
import { resolveSessionPath } from "@/lib/session-reader";
import { getRpcSession, startRpcSession } from "@/lib/rpc-manager";
import { RpcProjectTrustError } from "@/lib/project-trust";
import { isApiRequestAllowed } from "@/lib/request-security";
import { readLiveComposer } from "@/lib/session-composer";

// GET /api/agent/[id]/events - SSE stream of agent events
export async function GET(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  if (!isApiRequestAllowed(req)) {
    return new Response("Untrusted API request", { status: 403 });
  }

  const openingId = new URL(req.url).searchParams.get("openingId") ?? undefined;
  let session = getRpcSession(id);
  // An unauthorised observer may join an already-live stream, but must not
  // construct, reload, or replace a runtime.
  if (!openingId && !session?.isAlive()) return new Response("Project opening required", { status: 428 });
  const filePath = session?.isAlive() ? session.sessionFile : await resolveSessionPath(id);
  if (!session?.isAlive() && !filePath) return new Response("Session not found", { status: 404 });
  try {
    if (openingId) ({ session } = await startRpcSession(id, filePath ?? "", session?.cwd, { openingId }));
  } catch (error) {
    return new Response(error instanceof Error ? error.message : "Failed to start agent", {
      status: error instanceof RpcProjectTrustError ? error.status : 500,
    });
  }
  if (!session?.isAlive()) return new Response("Session unavailable", { status: 409 });

  // The frame reads the run state and the open UI requests in the same
  // synchronous step as the subscription, so the replay that follows matches it.
  // A client that was away uses pendingExtensionUiIds to drop requests that
  // were answered on another device, queuedExtensionUiCount to show how many
  // blocking dialogs wait behind the one the replay delivers, and messageEndSeq
  // to learn whether a message ended while it was away.
  const stream = createAgentEventStream(req, session.sessionId, Promise.resolve(session), (live) => ({
    sessionId: live.sessionId,
    runtimeId: live.runtimeId,
    isStreaming: live.isRunning(),
    pendingExtensionUiIds: live.pendingExtensionUiIds(),
    queuedExtensionUiCount: live.queuedExtensionUiCount(),
    messageEndSeq: live.messageEndSeq(),
    composer: readLiveComposer(live.inner),
  }));

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache",
      Connection: "keep-alive",
    },
  });
}
