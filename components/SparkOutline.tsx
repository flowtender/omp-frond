/** Renders an animated SVG border spark for chat cards: evenly spaced sparks run down both sides between the wires; the model icon's spark orbits. */

import { useLayoutEffect, useRef, useState, type AnimationEvent, type CSSProperties } from "react";
import { portRails } from "@/hooks/useTokenFlowConnections";

const CORNER = 5;
const INSET = 1;
/** A border gets one spark per this much length. Sparks launch from the wire one after another, evenly spaced. */
const SPARK_SPACING = 300;
/** Border length a spark covers per animation duration. */
const SPARK_SPEED = 300;
const SPARK_PORT = { user: "input", tool: "input", reply: "output", thought: "output" } as const;

interface WireRun {
  d: string;
  length: number;
  count: number;
}

/** The two border paths from where the wire meets the card's top edge to where it leaves the bottom edge. */
function wireRuns(card: HTMLElement, variant: keyof typeof SPARK_PORT): WireRun[] {
  const width = card.offsetWidth;
  const height = card.offsetHeight;
  const rail = portRails[SPARK_PORT[variant]].entry;
  const port = card.closest<HTMLElement>("[data-transcript-port]");
  const min = INSET + CORNER;
  const portBox = port?.getBoundingClientRect();
  const raw = portBox ? portBox.left + portBox.width * rail - card.getBoundingClientRect().left : width * rail;
  const x = Math.min(width - INSET - CORNER, Math.max(min, raw));
  const right = width - INSET;
  const bottom = height - INSET;
  const side = bottom - INSET - 2 * CORNER;
  const arc = (Math.PI / 2) * CORNER * 2;
  const run = (d: string, length: number) => ({ d, length, count: Math.max(1, Math.round(length / SPARK_SPACING)) });
  return [
    run(`M${x} ${INSET}H${min}A${CORNER} ${CORNER} 0 0 0 ${INSET} ${min}V${bottom - CORNER}A${CORNER} ${CORNER} 0 0 0 ${min} ${bottom}H${x}`,
      2 * (x - min) + arc + side),
    run(`M${x} ${INSET}H${right - CORNER}A${CORNER} ${CORNER} 0 0 1 ${right} ${min}V${bottom - CORNER}A${CORNER} ${CORNER} 0 0 1 ${right - CORNER} ${bottom}H${x}`,
      2 * (right - CORNER - x) + arc + side),
  ];
}

const sameRuns = (a: WireRun[], b: WireRun[]) => a.length === b.length && a.every((run, i) => run.d === b[i].d);

export function SparkOutline({ variant, repeat }: {
  variant: "user" | "tool" | "reply" | "thought" | "model";
  /** Sparks keep running instead of crossing the card once. */
  repeat?: boolean;
}) {
  const ref = useRef<SVGSVGElement>(null);
  const [runs, setRuns] = useState<WireRun[]>([]);
  // The loop outlives `repeat` until each spark completes its own lap, so a short border does not vanish before a long one.
  const [looping, setLooping] = useState(Boolean(repeat));
  if (repeat && !looping) setLooping(true);
  const repeating = useRef(repeat);
  repeating.current = repeat;
  const finishLap = (event: AnimationEvent<SVGPathElement>) => {
    if (!repeating.current) event.currentTarget.style.animationIterationCount = "1";
  };
  useLayoutEffect(() => {
    const card = ref.current?.parentElement;
    if (!card || variant === "model") return;
    const measure = () => setRuns((previous) => {
      const next = wireRuns(card, variant);
      return sameRuns(previous, next) ? previous : next;
    });
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(card);
    const port = card.closest("[data-transcript-port]");
    if (port) observer.observe(port);
    return () => observer.disconnect();
  }, [variant]);
  return (
    <svg
      ref={ref}
      className={variant === "model" ? "chat-card-spark token-flow-model-spark" : "chat-card-spark"}
      data-card-spark={variant === "model" ? undefined : variant}
      data-spark-repeat={looping || undefined}
      aria-hidden="true"
    >
      {variant === "model"
        ? <rect x="1" y="1" pathLength="100" />
        : runs.flatMap(({ d, length, count }, run) => Array.from({ length: count }, (_, spark) => (
          <path key={`${run}:${spark}`} d={d} onAnimationIteration={finishLap}
            style={{
              "--run-length": length,
              "--run-end": -length,
              "--run-speed": length / SPARK_SPEED,
              "--run-delay": spark * length / count / SPARK_SPEED,
            } as CSSProperties} />
        )))}
    </svg>
  );
}
