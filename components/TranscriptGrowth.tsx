/** Fades and slides newly arrived transcript content in once per key, staggering tool outputs. */

import { useContext, useLayoutEffect, useRef, type ComponentProps } from "react";
import { ChatAnimationsContext } from "@/hooks/useChatAnimations";
import { createAnimationQueue, type AnimationQueue } from "@/lib/animation-queue";

const TOOL_ENTRANCE_MAX_MS = 300;
/** Pause after one tool output starts entering before the next may start. */
const TOOL_STAGGER_MS = 120;
const ENTRANCE_OFFSET_PX = 12;
// Cubic Bézier with a steep start: about half the opacity and travel arrive in the first tenth
// of the duration, and the remainder tapers out slowly.
const ENTRANCE_EASING = "cubic-bezier(.16, 1, .3, 1)";
// Only opacity and transform animate: the block takes its full height at once,
// so layout and the scroll follower never chase a growing height.
const ENTRANCE_FRAMES = [
  { opacity: 0, transform: `translateY(${ENTRANCE_OFFSET_PX}px)` },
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

export function TranscriptGrowth({ arrival, toolArrival, entranceKey, className, children, ...props }: ComponentProps<"div"> & {
  /** The content arrived live and enters immediately. */
  arrival?: boolean;
  /** The content is a tool output that waits for earlier tool outputs to finish entering. */
  toolArrival?: boolean;
  /** Identifies the content across remounts; its entrance runs only the first time the key is seen. */
  entranceKey?: string;
}) {
  const duration = useContext(ChatAnimationsContext);
  const ref = useRef<HTMLDivElement>(null);
  const key = useRef(entranceKey);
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
    const chat = queued.current ? outer.closest(".chat-content") : null;
    if (queued.current && !chat) return;
    const animation = outer.animate(ENTRANCE_FRAMES, {
      duration: queued.current ? Math.min(duration, TOOL_ENTRANCE_MAX_MS) : duration,
      fill: "backwards",
      easing: ENTRANCE_EASING,
    });
    animation.onfinish = () => {
      pending.current = false;
      outer.removeAttribute("data-tool-entrance-queued");
    };
    // Hold the first frame until the block is on screen and, for tool outputs, until earlier ones have started entering.
    animation.pause();
    animation.currentTime = 0;
    outer.setAttribute("data-chat-unseen", "");
    if (chat) outer.setAttribute("data-tool-entrance-queued", "");
    let queue: AnimationQueue | undefined;
    if (chat) {
      queue = toolArrivals.get(chat) ?? createAnimationQueue();
      toolArrivals.set(chat, queue);
    }
    let cancelled = false;
    const observer = new IntersectionObserver((entries) => {
      if (!entries.some((entry) => entry.isIntersecting)) return;
      observer.disconnect();
      outer.removeAttribute("data-chat-unseen");
      if (!queue) {
        animation.play();
        return;
      }
      queue.enqueue(() => {
        if (cancelled) return;
        animation.play();
        const { promise, resolve } = Promise.withResolvers<void>();
        setTimeout(resolve, TOOL_STAGGER_MS);
        return promise;
      });
    });
    observer.observe(outer);
    return () => {
      cancelled = true;
      observer.disconnect();
      outer.removeAttribute("data-chat-unseen");
      outer.removeAttribute("data-tool-entrance-queued");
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
