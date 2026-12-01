/** Animates a bead and its trail along a token-flow wire rail using translate and opacity keyframes sampled from the rail's path. */

import { useContext, useLayoutEffect, useRef } from "react";
import { ChatAnimationsContext } from "@/hooks/useChatAnimations";
import { WIRE_SPARK_ARRIVAL, WIRE_SPARK_BEADS, WIRE_SPARK_EVENT, sampleWire, wireDistances, wireSparkKeyframes } from "@/lib/wire-spark";

/** `delay` is how many animation durations the first pass waits. The keyframes follow the rail's `d`, so a re-laid wire moves the spark without restarting it. */
export function WireSpark({ rail, delay = 0 }: { rail: "input" | "output"; delay?: number }) {
  const duration = useContext(ChatAnimationsContext);
  const beads = useRef<(HTMLSpanElement | null)[]>([]);
  useLayoutEffect(() => {
    const [head] = beads.current;
    const path = head?.parentElement?.querySelector<SVGPathElement>(`[data-flow-rail="${rail}"]`);
    if (!head || !path || !duration) return;
    const animations: Animation[] = [];
    const follow = () => {
      const points = sampleWire(path);
      const length = wireDistances(points).at(-1) ?? 0;
      if (!(length > 0)) return;
      // A bead trailing by `lag` wire units runs the same keyframes that much later in time.
      const timePerUnit = (2 * duration * WIRE_SPARK_ARRIVAL) / length;
      const created = animations.length > 0;
      WIRE_SPARK_BEADS.forEach(({ lag, strength }, index) => {
        const frames = wireSparkKeyframes(points, strength);
        const timing = { duration: 2 * duration, delay: delay * duration + lag * timePerUnit, iterations: Infinity };
        const animation = animations[index];
        if (animation) {
          (animation.effect as KeyframeEffect).setKeyframes(frames);
          animation.effect?.updateTiming(timing);
        } else {
          animations[index] = beads.current[index]!.animate(frames, timing);
        }
      });
      if (!created) head.dispatchEvent(new Event(WIRE_SPARK_EVENT, { bubbles: true }));
    };
    follow();
    const observer = new MutationObserver(follow);
    observer.observe(path, { attributes: true, attributeFilter: ["d"] });
    return () => {
      observer.disconnect();
      for (const animation of animations) animation.cancel();
    };
  }, [rail, delay, duration]);
  return WIRE_SPARK_BEADS.map(({ size }, index) => (
    <span key={index} ref={(element) => { beads.current[index] = element; }} className="token-flow-spark"
      data-flow-spark={index === 0 ? rail : undefined} style={{ "--bead-size": `${size}px` } as React.CSSProperties} aria-hidden="true" />
  ));
}
