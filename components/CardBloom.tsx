/** Renders a radial glow that blooms across a chat card from where its wire meets the top edge, timed to the wire's sparks when one feeds the card. Only opacity and transform animate. */

import { useContext, useLayoutEffect, useRef, useState, type AnimationEvent } from "react";
import { ChatAnimationsContext } from "@/hooks/useChatAnimations";
import { followClock } from "@/lib/animation-clock";
import { portRails } from "@/hooks/useTokenFlowConnections";
import { WIRE_SPARK_ARRIVAL, WIRE_SPARK_EVENT } from "@/lib/wire-spark";

const BLOOM_PORT = { user: "input", tool: "input", reply: "output", thought: "output" } as const;
/** The pulse takes the first 1.05 of each 2-duration spark period, the same pulse the stylesheet plays once. */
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
    const cast = layout.querySelector('[data-flow-live] [data-flow-spark="output"]')?.getAnimations()[0];
    if (!cast) return;
    // The spark's animation delays its first pass by one duration; it reaches the wire's end WIRE_SPARK_ARRIVAL of a 2-duration period later.
    const pulses = pulse.animate(PULSE_FRAMES, { duration: 2 * duration, delay: duration * (1 + 2 * WIRE_SPARK_ARRIVAL), iterations: Infinity });
    animation = pulses;
    followClock(cast, [pulses]);
    cast.addEventListener("cancel", stop, { once: true });
  };
  function stop() {
    stopped = true;
    layout.removeEventListener(WIRE_SPARK_EVENT, attach);
    const iteration = animation?.effect?.getComputedTiming().currentIteration;
    if (iteration == null) animation?.cancel();
    else animation?.effect?.updateTiming({ iterations: iteration + 1 });
  }
  layout.addEventListener(WIRE_SPARK_EVENT, attach);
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
  // A bloom that has played leaves the DOM: the stylesheet animation would play again whenever its card is moved or re-attached.
  const [ended, setEnded] = useState(false);
  if (repeat && ended) setEnded(false);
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
  }, [kind, ended]);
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
  }, [duration, ended]);
  if (ended) return null;
  return (
    <div ref={ref} className="chat-card-bloom" data-bloom-repeat={looping || undefined} aria-hidden="true">
      <span onAnimationIteration={finishPulse} onAnimationEnd={() => { if (!repeating.current) setEnded(true); }} />
    </div>
  );
}
