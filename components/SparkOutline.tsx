/** Renders an animated SVG border spark for chat cards: two sparks run down both sides between the wires; the model icon's spark orbits. */

import { useLayoutEffect, useRef, useState, type AnimationEventHandler, type CSSProperties } from "react";

const CORNER = 5;
const INSET = 1;
/** Where each card's wire meets it, as a fraction of the row: input wires on the right rail, output wires on the left. */
const WIRE_RAIL = { user: 0.75, tool: 0.75, reply: 0.25, thought: 0.25 } as const;

interface WireRun {
  d: string;
  length: number;
}

/** The two border paths from where the wire meets the card's top edge to where it leaves the bottom edge. */
function wireRuns(card: HTMLElement, rail: number): WireRun[] {
  const width = card.offsetWidth;
  const height = card.offsetHeight;
  const port = card.closest<HTMLElement>("[data-transcript-port]");
  const portBox = port?.getBoundingClientRect();
  const cardBox = card.getBoundingClientRect();
  const min = INSET + CORNER;
  const raw = portBox ? portBox.left + portBox.width * rail - cardBox.left : width * rail;
  const x = Math.min(width - INSET - CORNER, Math.max(min, raw));
  const right = width - INSET;
  const bottom = height - INSET;
  const side = bottom - INSET - 2 * CORNER;
  const arc = (Math.PI / 2) * CORNER * 2;
  return [
    {
      d: `M${x} ${INSET}H${min}A${CORNER} ${CORNER} 0 0 0 ${INSET} ${min}V${bottom - CORNER}A${CORNER} ${CORNER} 0 0 0 ${min} ${bottom}H${x}`,
      length: 2 * (x - min) + arc + side,
    },
    {
      d: `M${x} ${INSET}H${right - CORNER}A${CORNER} ${CORNER} 0 0 1 ${right} ${min}V${bottom - CORNER}A${CORNER} ${CORNER} 0 0 1 ${right - CORNER} ${bottom}H${x}`,
      length: 2 * (right - CORNER - x) + arc + side,
    },
  ];
}

export function SparkOutline({ variant, lap, onAnimationEnd }: {
  variant: "user" | "tool" | "reply" | "thought" | "model";
  lap?: number;
  onAnimationEnd?: AnimationEventHandler<SVGElement>;
}) {
  const ref = useRef<SVGSVGElement>(null);
  const [runs, setRuns] = useState<WireRun[]>([]);
  useLayoutEffect(() => {
    const card = ref.current?.parentElement;
    if (card && variant !== "model") setRuns(wireRuns(card, WIRE_RAIL[variant]));
  }, [variant, lap]);
  return (
    <svg
      ref={ref}
      className={variant === "model" ? "chat-card-spark token-flow-model-spark" : "chat-card-spark"}
      data-card-spark={variant === "model" ? undefined : variant}
      aria-hidden="true"
    >
      {variant === "model"
        ? <rect key={lap} x="1" y="1" pathLength="100" onAnimationEnd={onAnimationEnd} />
        : runs.map(({ d, length }) => (
          <path key={`${lap}:${d}`} d={d} onAnimationEnd={onAnimationEnd}
            style={{ "--run-length": length, "--run-end": -length } as CSSProperties} />
        ))}
    </svg>
  );
}
