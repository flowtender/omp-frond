/** Renders a radial glow that blooms across a chat card from where its wire meets the top edge, timed to the wire's sparks when one feeds the card. Only opacity and transform animate. */

import { useContext, useLayoutEffect, useRef, useState, type AnimationEvent } from "react";
import { ChatAnimationsContext } from "@/hooks/useChatAnimations";
import { portRails } from "@/hooks/useTokenFlowConnections";

const BLOOM_PORT = { user: "input", tool: "input", reply: "output", thought: "output" } as const;
/** Where in one `chat-wire-cast` duration the spark's head reaches the end of the wire: it travels 100 units while the dash offset runs from 24 to -100. */
const CAST_ARRIVAL = 100 / 124;
/** The pulse takes the first 1.05 of each 2-duration cast period, the same pulse the stylesheet plays once. */
const PULSE_FRAMES: Keyframe[] = [
  { opacity: 0.85, transform: "translate(-50%, -50%) scale(.15)", easing: "ease-out" },
  { opacity: 0, transform: "translate(-50%, -50%) scale(1)", offset: 0.525 },
  { opacity: 0, transform: "translate(-50%, -50%) scale(1)" },
];

/** Plays `pulse` each time the live wire's spark reaches its end, on the spark's own clock. Returns a function that lets the current pulse finish and stops. */
function followWireSpark(layout: Element, pulse: Element, duration: number) {
  let animation: Animation | undefined;
  let stopped = false;
  const attach = () => {
    if (animation || stopped) return;
    const cast = layout.querySelector('[data-flow-live] [data-flow-spark="output"]')?.getAnimations()
      .find((candidate) => (candidate as CSSAnimation).animationName === "chat-wire-cast");
    if (!cast) return;
    // The spark's animation delays its first pass by one duration; its arrival in that pass is CAST_ARRIVAL later.
    const pulses = pulse.animate(PULSE_FRAMES, { duration: 2 * duration, delay: duration * (1 + CAST_ARRIVAL), iterations: Infinity });
    animation = pulses;
    void cast.ready.then(() => { pulses.startTime = cast.startTime; });
    cast.addEventListener("cancel", stop, { once: true });
  };
  const onStart = (event: Event) => {
    if ((event as globalThis.AnimationEvent).animationName === "chat-wire-cast") attach();
  };
  function stop() {
    stopped = true;
    layout.removeEventListener("animationstart", onStart);
    const iteration = animation?.effect?.getComputedTiming().currentIteration;
    if (iteration == null) animation?.cancel();
    else animation?.effect?.updateTiming({ iterations: iteration + 1 });
  }
  layout.addEventListener("animationstart", onStart);
  attach();
  return stop;
}

export function CardBloom({ kind, repeat }: {
  kind: keyof typeof BLOOM_PORT;
  /** The bloom keeps pulsing instead of playing once. */
  repeat?: boolean;
}) {
  const duration = useContext(ChatAnimationsContext);
  const ref = useRef<HTMLDivElement>(null);
  // The loop outlives `repeat` until the current pulse completes, so it does not cut off mid-bloom.
  const [looping, setLooping] = useState(Boolean(repeat));
  if (repeat && !looping) setLooping(true);
  const repeating = useRef(repeat);
  repeating.current = repeat;
  const finishPulse = (event: AnimationEvent<HTMLSpanElement>) => {
    if (!repeating.current) event.currentTarget.style.animationIterationCount = "1";
  };
  useLayoutEffect(() => {
    const bloom = ref.current;
    const card = bloom?.parentElement;
    if (!bloom || !card) return;
    const rail = portRails[BLOOM_PORT[kind]].entry;
    const port = card.closest<HTMLElement>("[data-transcript-port]");
    const place = () => {
      const portBox = port?.getBoundingClientRect();
      const x = portBox
        ? portBox.left + portBox.width * rail - card.getBoundingClientRect().left - card.clientLeft
        : card.clientWidth * rail;
      bloom.style.setProperty("--bloom-x", `${Math.min(card.clientWidth, Math.max(0, x))}px`);
    };
    place();
    const observer = new ResizeObserver(place);
    observer.observe(card);
    if (port) observer.observe(port);
    return () => observer.disconnect();
  }, [kind]);
  // A card the live wire runs into stops playing its own timer pulse and pulses with the wire's sparks instead.
  useLayoutEffect(() => {
    const bloom = ref.current;
    const pulse = bloom?.firstElementChild;
    const port = bloom?.parentElement?.closest<HTMLElement>("[data-transcript-port]");
    const layout = port?.closest(".transcript-flow-layout");
    if (!bloom || !pulse || !port || !layout || !duration) return;
    let stopFollowing: (() => void) | undefined;
    const follow = () => {
      if (port.hasAttribute("data-flow-incoming")) {
        if (stopFollowing) return;
        bloom.dataset.bloomSynced = "";
        stopFollowing = followWireSpark(layout, pulse, duration);
      } else {
        stopFollowing?.();
        stopFollowing = undefined;
      }
    };
    follow();
    const observer = new MutationObserver(follow);
    observer.observe(port, { attributes: true, attributeFilter: ["data-flow-incoming"] });
    return () => {
      observer.disconnect();
      stopFollowing?.();
    };
  }, [duration]);
  return (
    <div ref={ref} className="chat-card-bloom" data-bloom-repeat={looping || undefined} aria-hidden="true">
      <span onAnimationIteration={finishPulse} />
    </div>
  );
}
