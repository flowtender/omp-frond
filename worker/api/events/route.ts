/** Streams session activity topics (running, awaiting input) as server-sent events, sending only the topics the client names. */

import { isActivityTopic, subscribeActivity, type ActivityTopic } from "@/lib/activity-bus";
import { getActivityFrame } from "@/lib/rpc-manager";
import { isApiRequestAllowed } from "@/lib/request-security";

const HEARTBEAT_INTERVAL_MS = 30_000;

// GET /api/events?topics=running,awaiting - one frame per topic on connect, then one per change.
export async function GET(req: Request) {
  if (!isApiRequestAllowed(req)) {
    return new Response("Untrusted API request", { status: 403 });
  }
  const names = (new URL(req.url).searchParams.get("topics") ?? "").split(",").filter(Boolean);
  if (names.length === 0 || !names.every(isActivityTopic)) {
    return Response.json({ error: "topics must name one or more of: running, awaiting" }, { status: 400 });
  }
  const topics = new Set<ActivityTopic>(names as ActivityTopic[]);

  let closeStream: (closeController: boolean) => void = () => {};
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      const encoder = new TextEncoder();
      let closed = false;
      let unsubscribe: (() => void) | null = null;
      const cleanup = (closeController: boolean) => {
        if (closed) return;
        closed = true;
        clearInterval(heartbeat);
        unsubscribe?.();
        req.signal.removeEventListener("abort", abort);
        if (closeController) {
          try { controller.close(); } catch { /* already closed */ }
        }
      };
      const abort = () => cleanup(true);
      const enqueue = (text: string) => {
        if (closed) return;
        try {
          if ((controller.desiredSize ?? 0) <= 0) cleanup(true);
          else controller.enqueue(encoder.encode(text));
        } catch {
          cleanup(false);
        }
      };
      closeStream = cleanup;
      const heartbeat = setInterval(() => enqueue(":\n\n"), HEARTBEAT_INTERVAL_MS);
      controller.enqueue(encoder.encode(":\n\n"));
      unsubscribe = subscribeActivity(topics, getActivityFrame, (frame) => enqueue(`data: ${JSON.stringify(frame)}\n\n`));
      if (closed) return;
      req.signal.addEventListener("abort", abort, { once: true });
      if (req.signal.aborted) {
        abort();
        return;
      }
    },
    cancel() {
      closeStream(false);
    },
  }, { highWaterMark: 64 * 1024, size: (chunk) => chunk?.byteLength ?? 0 });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    },
  });
}
