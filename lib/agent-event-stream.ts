/** Opens a server-sent events stream for one agent session, applying backpressure, coalescing tool updates and reply deltas, and closing when the session shuts down. */

import { toClientAgentEvent, type AgentEventLike } from "./agent-event-wire";
import { acquireSessionLivenessLease } from "./session-liveness";

export interface AgentEventStreamSession {
  isAlive?(): boolean;
  /** Replays the session's open requests, running tools and reply in progress to a new listener before returning. */
  onEvent(listener: (event: AgentEventLike) => void): () => void;
}

const HEARTBEAT_INTERVAL_MS = 30_000;

/**
 * Backpressure for one SSE connection. The client is often a phone: when it
 * stops reading (screen off, backgrounded tab, flaky network) every event we
 * keep enqueueing stays in this process.
 *
 *  - above STREAM_HIGH_WATER_MARK_BYTES we drop events a later event repairs
 *    (partial tool output);
 *  - above the backlog limit we terminate the stream instead, so the client
 *    reconnects. Its `connected` frame carries `messageEndSeq`, so a client
 *    that missed a `message_end` re-reads the session. A reply's block events cannot be
 *    dropped, so a client that falls behind on one reaches this limit, and
 *    `logBacklogOverflow()` reports it every time.
 *
 * Measured before this: a single 24 MB command with a client that stopped
 * reading left 22.7 MB queued here, and that memory only comes back with a GC
 * this app never triggers.
 *
 * The limit also has to absorb what a healthy client on a slow link has in
 * flight: one `read` of an image emits its base64 in the tool result's
 * `message_end` (its `message_start` goes as the role only), and that queues
 * up while earlier events are still being written to the socket.
 */
const STREAM_HIGH_WATER_MARK_BYTES = 512 * 1024;
const DEFAULT_BACKLOG_LIMIT_BYTES = 16 * 1024 * 1024;
const BACKPRESSURE_LOG_INTERVAL_MS = 60_000;
let lastBackpressureLogAt = 0;

/**
 * How long `tool_execution_update` events wait to be coalesced. Each update
 * carries the tool's whole partial result, so only the latest one per tool call
 * matters: a codemode script publishes a snapshot of every call it made each
 * time one starts or ends, and bash streams its output tail per chunk. A burst
 * inside the window reaches the client as one event per tool call.
 */
export const TOOL_UPDATE_COALESCE_MS = 150;

/**
 * How long reply text deltas wait to be joined. A model emits one per token or
 * less, often faster than a browser paints, so the deltas of one block inside
 * the window reach the client as one. Any other event flushes the held delta
 * first, so order is kept.
 */
export const REPLY_DELTA_COALESCE_MS = 40;

const JOINABLE_DELTA_TYPES: Record<string, true> = { text_delta: true, thinking_delta: true, toolcall_delta: true };

interface ReplyDeltaFields {
  type: string;
  contentIndex: number;
  delta: string;
}

/** The block event of a `message_update` whose text can be joined to the next one on the same block. */
function replyDeltaOf(event: AgentEventLike): ReplyDeltaFields | null {
  if (event.type !== "message_update") return null;
  const block = event.assistantMessageEvent as Partial<ReplyDeltaFields> | undefined;
  return block && typeof block.type === "string" && Object.hasOwn(JOINABLE_DELTA_TYPES, block.type)
    && typeof block.contentIndex === "number" && typeof block.delta === "string"
    ? block as ReplyDeltaFields
    : null;
}

/** `next` joined onto `held` when it extends the same block with the same kind of delta; otherwise null. */
function mergeReplyDeltas(held: AgentEventLike, next: AgentEventLike): AgentEventLike | null {
  const first = replyDeltaOf(held);
  const second = replyDeltaOf(next);
  if (!first || !second || first.type !== second.type || first.contentIndex !== second.contentIndex) return null;
  return { type: "message_update", assistantMessageEvent: { ...first, delta: first.delta + second.delta } };
}

/**
 * Whether a later event repairs this one if it is dropped. A `tool_execution_update`
 * carries the tool's whole partial result, which the next update or
 * `tool_execution_end` supersedes. A reply's block events are never dropped: each
 * is one piece of the text, so a missing one would leave the reply wrong with no
 * sign. Starts and ends are never dropped either, since the client creates and
 * finalizes messages and tool cards from them.
 */
function isDroppableEvent(event: AgentEventLike): boolean {
  return event.type === "tool_execution_update";
}

function resolveBacklogLimitBytes(): number {
  const raw = Number(process.env.OMP_FROND_SSE_BACKLOG_LIMIT_BYTES);
  return Number.isFinite(raw) && raw >= 64 * 1024 ? raw : DEFAULT_BACKLOG_LIMIT_BYTES;
}

/** A client that stays behind drops updates a later one repairs; reported at most once a minute. */
function logBackpressure(sessionId: string, queuedBytes: number, droppedEvents: number): void {
  const now = Date.now();
  if (now - lastBackpressureLogAt < BACKPRESSURE_LOG_INTERVAL_MS) return;
  lastBackpressureLogAt = now;
  console.warn(`[omp-frond] Agent event stream for ${sessionId} is behind (${Math.round(queuedBytes / 1024)} KB queued): dropping updates a later event repairs (${droppedEvents} so far).`);
}

/** The client reconnects after this, so it is reported every time, never throttled. */
function logBacklogOverflow(
  sessionId: string,
  queuedBytes: number,
  limitBytes: number,
  droppedEvents: number,
  eventType: string,
  openForMs: number,
): void {
  console.error(
    `[omp-frond] STREAM OVERFLOW: closed the agent event stream for ${sessionId}: client backlog ${Math.round(queuedBytes / 1024)} KB exceeds ${Math.round(limitBytes / 1024)} KB `
    + `(on a ${eventType} event, ${droppedEvents} updates dropped, stream open ${Math.round(openForMs / 1000)} s). `
    + "The client reconnects and re-reads the session if a message ended meanwhile.",
  );
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * Open the SSE transport immediately, then publish the `connected` frame only
 * after the session is ready and its event listener has been installed.
 * `connectedFields` reads the session's state in the same synchronous step as
 * the subscription, so the replay that follows matches it.
 */
export function createAgentEventStream<Session extends AgentEventStreamSession>(
  req: Request,
  sessionId: string,
  sessionPromise: Promise<Session>,
  connectedFields: (session: Session) => Record<string, unknown>,
): ReadableStream<Uint8Array> {
  let cancelStream: (closeController: boolean | "error") => void = () => {};
  let releaseLease: () => void = () => {};

  return new ReadableStream<Uint8Array>({
    start(controller) {
      const encoder = new TextEncoder();
      let closed = false;
      let heartbeat: ReturnType<typeof setInterval> | null = null;
      let unsubscribe: (() => void) | null = null;
      let abortHandler: (() => void) | null = null;
      // Latest `tool_execution_update` per tool call id, waiting for the flush.
      const pendingToolUpdates = new Map<unknown, AgentEventLike>();
      let toolUpdateTimer: ReturnType<typeof setTimeout> | null = null;
      // The reply delta waiting for the flush, which joins the deltas that follow it on the same block.
      let pendingReplyDelta: AgentEventLike | null = null;
      let replyDeltaTimer: ReturnType<typeof setTimeout> | null = null;

      // "error": hard-terminate the response (SSE client sees a broken
      // stream and reconnects). Used when a client stops consuming: a graceful
      // close() there would leave the socket (and the queued backlog) alive.
      // "true": graceful close after we finished writing a final event.
      const cleanup = (closeController: boolean | "error", reason?: Error) => {
        if (closed) return;
        closed = true;
        releaseLease();
        releaseLease = () => {};
        clearInterval(heartbeat ?? undefined);
        clearTimeout(toolUpdateTimer ?? undefined);
        pendingToolUpdates.clear();
        clearTimeout(replyDeltaTimer ?? undefined);
        pendingReplyDelta = null;
        unsubscribe?.();
        unsubscribe = null;
        if (abortHandler) req.signal.removeEventListener("abort", abortHandler);
        if (closeController === "error") {
          try { controller.error(reason ?? new Error("omp-frond agent event stream closed")); } catch { /* already closed */ }
        } else if (closeController) {
          try { controller.close(); } catch { /* stream already closed */ }
        }
      };
      cancelStream = cleanup;
      const lease = acquireSessionLivenessLease(sessionId);
      releaseLease = lease.release;

      const openedAt = Date.now();
      const backlogLimitBytes = resolveBacklogLimitBytes();
      let droppedEvents = 0;
      const enqueueText = (text: string, options?: { droppable?: boolean; eventType?: string }) => {
        if (closed) return;
        const desiredSize = controller.desiredSize;
        if (desiredSize === null) {
          cleanup(false);
          return;
        }
        const queuedBytes = STREAM_HIGH_WATER_MARK_BYTES - desiredSize;
        if (options?.droppable && queuedBytes > STREAM_HIGH_WATER_MARK_BYTES) {
          droppedEvents += 1;
          logBackpressure(sessionId, queuedBytes, droppedEvents);
          return;
        }
        if (queuedBytes > backlogLimitBytes) {
          logBacklogOverflow(sessionId, queuedBytes, backlogLimitBytes, droppedEvents, options?.eventType ?? "heartbeat", Date.now() - openedAt);
          cleanup(
            "error",
            new Error(`omp-frond agent event stream closed: client backlog exceeded ${Math.round(backlogLimitBytes / 1024)} KB`),
          );
          return;
        }
        try {
          controller.enqueue(encoder.encode(text));
        } catch {
          cleanup(false);
        }
      };
      const encode = (data: { type?: unknown; [key: string]: unknown }, options?: { droppable?: boolean }) => {
        enqueueText(`data: ${JSON.stringify(data)}\n\n`, { ...options, eventType: String(data.type) });
      };
      const flushToolUpdates = () => {
        toolUpdateTimer = null;
        const updates = [...pendingToolUpdates.values()];
        pendingToolUpdates.clear();
        for (const update of updates) encode(update, { droppable: true });
      };
      const flushReplyDelta = () => {
        clearTimeout(replyDeltaTimer ?? undefined);
        replyDeltaTimer = null;
        const pending = pendingReplyDelta;
        pendingReplyDelta = null;
        if (pending) encode(pending);
      };
      /** Holds a reply delta for the window, joining it to the one already held when they extend the same block. */
      const coalesceReplyDelta = (event: AgentEventLike): boolean => {
        const merged = pendingReplyDelta && mergeReplyDeltas(pendingReplyDelta, event);
        if (merged) {
          pendingReplyDelta = merged;
          return true;
        }
        if (!replyDeltaOf(event)) return false;
        flushReplyDelta();
        pendingReplyDelta = event;
        replyDeltaTimer = setTimeout(flushReplyDelta, REPLY_DELTA_COALESCE_MS);
        return true;
      };
      const sendClientEvent = (clientEvent: AgentEventLike) => {
        if (clientEvent.type === "tool_execution_update") {
          pendingToolUpdates.set(clientEvent.toolCallId, clientEvent);
          toolUpdateTimer ??= setTimeout(flushToolUpdates, TOOL_UPDATE_COALESCE_MS);
          return;
        }
        if (coalesceReplyDelta(clientEvent)) return;
        // Everything else goes out after the reply text held back before it.
        flushReplyDelta();
        // The end supersedes a partial result still waiting here, and the client
        // would treat one arriving after the end as a tool that is running again.
        // agent_end does the same for any tool call whose end never came.
        if (clientEvent.type === "tool_execution_end") {
          pendingToolUpdates.delete(clientEvent.toolCallId);
        } else if (clientEvent.type === "agent_end") {
          pendingToolUpdates.clear();
        }
        encode(clientEvent, { droppable: isDroppableEvent(clientEvent) });
      };
      const forwardEvent = (event: AgentEventLike) => {
        const clientEvent = toClientAgentEvent(event);
        if (clientEvent) sendClientEvent(clientEvent);
      };

      const publishSession = async () => {
        try {
          const session = await sessionPromise;
          if (closed) return;
          if (session.isAlive && !session.isAlive()) {
            cleanup(true);
            return;
          }

          const replayedEvents: AgentEventLike[] = [];
          let connectedPublished = false;
          const handleEvent = (event: AgentEventLike) => {
            if (event.type === "session_shutdown") {
              cleanup(true);
              return;
            }
            if (!connectedPublished) {
              replayedEvents.push(event);
              return;
            }
            forwardEvent(event);
          };

          const stopListening = session.onEvent(handleEvent);
          if (closed) {
            stopListening();
            return;
          }
          if (session.isAlive && !session.isAlive()) {
            stopListening();
            cleanup(true);
            return;
          }
          unsubscribe = stopListening;

          encode({ type: "connected", ...connectedFields(session) });
          for (const event of replayedEvents) forwardEvent(event);
          connectedPublished = true;
        } catch (error) {
          if (closed) return;
          encode({
            type: "startup_error",
            errorMessage: `Failed to start agent: ${errorMessage(error)}`,
          });
          cleanup(true);
        }
      };

      // Attach the rejection handler before checking the request signal. The
      // route may already have started a shared cold-start promise.
      void publishSession();

      abortHandler = () => cleanup(true);
      if (req.signal.aborted) {
        cleanup(true);
        return;
      }
      req.signal.addEventListener("abort", abortHandler, { once: true });

      // The open stream shows a browser is watching, so each heartbeat extends the lease.
      heartbeat = setInterval(() => {
        lease.renew();
        enqueueText(":\n\n");
      }, HEARTBEAT_INTERVAL_MS);

      // Force the response headers through without claiming that the agent is
      // ready. The client waits for the later `connected` data event.
      enqueueText(":\n\n");
    },
    cancel() {
      cancelStream(false);
    },
  }, {
    highWaterMark: STREAM_HIGH_WATER_MARK_BYTES,
    size: (chunk) => chunk?.byteLength ?? 0,
  });
}
