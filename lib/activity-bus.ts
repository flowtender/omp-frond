/** Fans changes to session activity (running, awaiting input) out to stream subscribers, sending each only the topics it asked for. */

export const ACTIVITY_TOPICS = ["running", "awaiting"] as const;
export type ActivityTopic = (typeof ACTIVITY_TOPICS)[number];

/**
 * How long a topic coalesces publishes before sending, in ms. Zero sends at once. A topic that changes
 * on every keystroke (a shared composer draft) takes a delay so its subscribers get one frame per window.
 */
const ACTIVITY_COALESCE_MS: Record<ActivityTopic, number> = { running: 0, awaiting: 0 };
const coalescing = new Map<ActivityTopic, ReturnType<typeof setTimeout>>();

/** The whole state of one topic: a frame replaces what the client held, never patches it. */
export type ActivityFrame =
  | { topic: "running"; runningSessionIds: string[] }
  | { topic: "awaiting"; awaitingInputSessionIds: string[] };

type Subscriber = { check(topic: ActivityTopic): void };

declare global {
  var __ompActivitySubscribers: Set<Subscriber> | undefined;
}

// On globalThis so a Next.js hot reload keeps the connected streams.
function subscribers(): Set<Subscriber> {
  return (globalThis.__ompActivitySubscribers ??= new Set());
}

export function isActivityTopic(value: string): value is ActivityTopic {
  return (ACTIVITY_TOPICS as readonly string[]).includes(value);
}

/**
 * Sends `send` the current frame of each requested topic, then a new frame
 * whenever publishActivity() finds that topic's state differs from what this
 * subscriber last received. Returns the unsubscribe function.
 */
export function subscribeActivity(
  topics: ReadonlySet<ActivityTopic>,
  readFrame: (topic: ActivityTopic) => ActivityFrame,
  send: (frame: ActivityFrame) => void,
): () => void {
  const lastSent = new Map<ActivityTopic, string>();
  const subscriber: Subscriber = {
    check(topic) {
      if (!topics.has(topic)) return;
      const frame = readFrame(topic);
      const key = JSON.stringify(frame);
      if (lastSent.get(topic) === key) return;
      lastSent.set(topic, key);
      send(frame);
    },
  };
  subscribers().add(subscriber);
  for (const topic of topics) subscriber.check(topic);
  return () => { subscribers().delete(subscriber); };
}

/** Delivers a topic's state to its subscribers at once; the publish below may defer this. */
function deliver(topic: ActivityTopic): void {
  for (const subscriber of [...subscribers()]) {
    try {
      subscriber.check(topic);
    } catch {
      // A closing stream must not stop the others from hearing.
    }
  }
}

/**
 * Tells subscribers a topic's state may have changed; each re-reads it and sends only a real change.
 * A topic with a delay sends at most one frame per delay, of the state at that moment, however often it is published.
 */
export function publishActivity(topic: ActivityTopic, delayMs = ACTIVITY_COALESCE_MS[topic]): void {
  if (delayMs <= 0) {
    deliver(topic);
    return;
  }
  if (coalescing.has(topic)) return;
  coalescing.set(topic, setTimeout(() => {
    coalescing.delete(topic);
    deliver(topic);
  }, delayMs));
}
