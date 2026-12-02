/** Fades and slides newly arrived transcript content in once per key, staggering tool outputs, or flies it from the dock row it answers. */

import { useContext, useLayoutEffect, useRef, type ComponentProps } from "react";
import { ChatAnimationsContext } from "@/hooks/useChatAnimations";
import { flyFromDock } from "@/lib/dock-flight";
import { createAnimationQueue, type AnimationQueue } from "@/lib/animation-queue";

const FLIGHT_MAX_MS = 700;
const TOOL_ENTRANCE_MAX_MS = 300;
/** Pause after one tool output starts entering before the next may start. */
const TOOL_STAGGER_MS = 120;
const ENTRANCE_OFFSET_PX = 18;
const ENTRANCE_OVERSHOOT_PX = 3;
// A cast-in: the block snaps up past its resting place in the first 40% of the duration, then eases back down onto it.
// Only opacity and transform animate: the block takes its full height at once,
// so layout and the scroll follower never chase a growing height.
const ENTRANCE_FRAMES: Keyframe[] = [
  { opacity: 0, transform: `translateY(${ENTRANCE_OFFSET_PX}px)`, easing: "cubic-bezier(.1, .9, .2, 1)" },
  { opacity: 1, transform: `translateY(${-ENTRANCE_OVERSHOOT_PX}px)`, offset: 0.4, easing: "ease-in-out" },
  { opacity: 1, transform: "translateY(0)" },
];
const toolArrivals = new WeakMap<Element, AnimationQueue>();

/** Entrances that have started. A row that unmounts off-screen and remounts renders its final state. */
const startedEntrances = new Set<string>();
const STARTED_ENTRANCE_LIMIT = 512;

function markEntranceStarted(key: string) {
  startedEntrances.add(key);
  if (startedEntrances.size <= STARTED_ENTRANCE_LIMIT) return;
  const oldest = startedEntrances.values().next().value;
  if (oldest !== undefined) startedEntrances.delete(oldest);
}

export function TranscriptGrowth({ arrival, toolArrival, flightFrom, entranceKey, className, children, ...props }: ComponentProps<"div"> & {
  /** The content arrived live and enters immediately. */
  arrival?: boolean;
  /** The content is a tool output that waits for earlier tool outputs to finish entering. */
  toolArrival?: boolean;
  /** Ids of dock rows this content answers; when one is on screen the content flies from it instead of entering. */
  flightFrom?: readonly string[];
  /** Identifies the content across remounts; its entrance runs only the first time the key is seen. */
  entranceKey?: string;
}) {
  const duration = useContext(ChatAnimationsContext);
  const ref = useRef<HTMLDivElement>(null);
  const key = useRef(entranceKey);
  const flight = useRef(flightFrom);
  const pending = useRef(Boolean((arrival || toolArrival) && !(entranceKey && startedEntrances.has(entranceKey))));
  const queued = useRef(toolArrival);

  useLayoutEffect(() => {
    const outer = ref.current;
    if (!outer || !pending.current) return;
    if (key.current) markEntranceStarted(key.current);
    if (!duration) {
      pending.current = false;
      return;
    }
    if (flight.current && flyFromDock(outer, flight.current, Math.min(duration, FLIGHT_MAX_MS))) {
      pending.current = false;
      return;
    }
    const chat = queued.current ? outer.closest(".chat-content") : null;
    if (queued.current && !chat) return;
    const animation = outer.animate(ENTRANCE_FRAMES, {
      duration: queued.current ? Math.min(duration, TOOL_ENTRANCE_MAX_MS) : duration,
      fill: "backwards",
    });
    animation.onfinish = () => {
      pending.current = false;
      outer.removeAttribute("data-entrance");
    };
    // Hold the first frame until the block is on screen and, for tool outputs, until earlier ones have started entering.
    // data-entrance is "unseen", then "queued" (tool outputs only), then "playing", and absent once the entrance is over.
    animation.pause();
    animation.currentTime = 0;
    outer.setAttribute("data-entrance", "unseen");
    let queue: AnimationQueue | undefined;
    if (chat) {
      queue = toolArrivals.get(chat) ?? createAnimationQueue();
      toolArrivals.set(chat, queue);
    }
    let cancelled = false;
    const play = () => {
      outer.setAttribute("data-entrance", "playing");
      animation.play();
    };
    const observer = new IntersectionObserver((entries) => {
      if (!entries.some((entry) => entry.isIntersecting)) return;
      observer.disconnect();
      if (!queue) {
        play();
        return;
      }
      outer.setAttribute("data-entrance", "queued");
      queue.enqueue(() => {
        if (cancelled) return;
        play();
        // Not Promise.withResolvers(): Safari before 17.4 lacks it, and the client targets iOS 16.2.
        return new Promise<void>((resolve) => setTimeout(resolve, TOOL_STAGGER_MS));
      });
    });
    observer.observe(outer);
    return () => {
      cancelled = true;
      observer.disconnect();
      outer.removeAttribute("data-entrance");
      animation.onfinish = null;
      animation.cancel();
    };
  }, [duration]);

  return (
    <div ref={ref} className={className ? `transcript-growth flow-root min-w-0 ${className}` : "transcript-growth flow-root min-w-0"} {...props}>
      {children}
    </div>
  );
}
