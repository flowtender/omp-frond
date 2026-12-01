/** Shares one /api/events stream per tab among every component watching an activity topic, reconnecting when the set of topics changes. */

import type { ActivityFrame, ActivityTopic } from "./activity-bus";

type FrameOf<Topic extends ActivityTopic> = Extract<ActivityFrame, { topic: Topic }>;
type FrameListener = (frame: ActivityFrame) => void;

const listeners = new Map<ActivityTopic, Set<FrameListener>>();
// A topic's latest frame, so a component that starts watching later does not wait for a change.
const latest = new Map<ActivityTopic, ActivityFrame>();
let source: EventSource | null = null;
let openTopics = "";

// The server sends every requested topic's current frame on connect, so closing and
// reopening (a topic added or removed, the tab hidden then shown) always re-syncs.
function syncConnection(): void {
  const topics = document.visibilityState === "visible" ? [...listeners.keys()].sort().join(",") : "";
  if (topics === openTopics) return;
  source?.close();
  source = null;
  openTopics = topics;
  if (!topics) return;
  const opened = new EventSource(`/api/events?topics=${topics}`);
  opened.onmessage = (message) => {
    let frame: ActivityFrame;
    try {
      frame = JSON.parse(message.data) as ActivityFrame;
    } catch {
      return;
    }
    latest.set(frame.topic, frame);
    for (const listener of listeners.get(frame.topic) ?? []) listener(frame);
  };
  source = opened;
}

/** Calls `listener` with the topic's current state and again on each change. Returns the unsubscribe function. */
export function watchActivityTopic<Topic extends ActivityTopic>(
  topic: Topic,
  listener: (frame: FrameOf<Topic>) => void,
): () => void {
  const wrapped = listener as FrameListener;
  if (listeners.size === 0) document.addEventListener("visibilitychange", syncConnection);
  const forTopic = listeners.get(topic) ?? new Set<FrameListener>();
  forTopic.add(wrapped);
  listeners.set(topic, forTopic);
  const known = latest.get(topic);
  if (known) wrapped(known);
  syncConnection();
  return () => {
    forTopic.delete(wrapped);
    if (forTopic.size === 0) {
      listeners.delete(topic);
      latest.delete(topic);
    }
    if (listeners.size === 0) document.removeEventListener("visibilitychange", syncConnection);
    syncConnection();
  };
}
