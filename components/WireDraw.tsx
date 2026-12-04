/** Draws a live token-flow rail in with compositor-only scale and opacity animations on overlay pieces, while the real rail stays hidden until the overlay's timer ends. */

import { useContext, useLayoutEffect, useRef } from "react";
import { ChatAnimationsContext } from "@/hooks/useChatAnimations";
import { followClock } from "@/lib/animation-clock";
import { wireDrawPieces, wireDrawTime, type WirePiece } from "@/lib/wire-draw";

const SVG_NAMESPACE = "http://www.w3.org/2000/svg";
const THICKNESS = 1.25;

function createPiece(piece: WirePiece): { element: Element; frames: Keyframe[] } {
  const { from, to, control } = piece;
  if (piece.kind === "line" || !control) {
    const element = document.createElement("span");
    element.className = "token-flow-draw-line";
    element.style.width = `${Math.hypot(to.x - from.x, to.y - from.y)}px`;
    const turn = `rotate(${Math.atan2(to.y - from.y, to.x - from.x)}rad)`;
    const at = `translate(${from.x}px, ${from.y}px)`;
    return { element, frames: [{ transform: `${at} ${turn} scaleX(0)` }, { transform: `${at} ${turn} scaleX(1)` }] };
  }
  const left = Math.min(from.x, control.x, to.x) - THICKNESS;
  const top = Math.min(from.y, control.y, to.y) - THICKNESS;
  const width = Math.max(from.x, control.x, to.x) + THICKNESS - left;
  const height = Math.max(from.y, control.y, to.y) + THICKNESS - top;
  const element = document.createElementNS(SVG_NAMESPACE, "svg");
  element.setAttribute("class", "token-flow-draw-curve");
  element.setAttribute("width", String(width));
  element.setAttribute("height", String(height));
  element.style.left = `${left}px`;
  element.style.top = `${top}px`;
  const curve = document.createElementNS(SVG_NAMESPACE, "path");
  curve.setAttribute("d", `M${from.x - left} ${from.y - top} Q${control.x - left} ${control.y - top} ${to.x - left} ${to.y - top}`);
  element.append(curve);
  return { element, frames: [{ opacity: 0 }, { opacity: 1 }] };
}

/** Mount while the layer's own `chat-wire-draw` timer runs: the pieces start on its clock, the layer empties when it ends, and `onDrawn` tells the row its rail is drawn. A layer whose timer waits for a condition is picked up when the timer starts. */
export function WireDraw({ rail, onDrawn }: { rail: "input" | "output" | "handoff"; onDrawn?: () => void }) {
  const duration = useContext(ChatAnimationsContext);
  const layer = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const overlay = layer.current;
    const path = overlay?.parentElement?.querySelector<SVGPathElement>(`[data-flow-rail="${rail}"]`);
    if (!overlay || !path || !duration) return;
    let finished = false;
    let current: { animation: Animation; d: string } | undefined;
    const draw = () => {
      const drawing = overlay.getAnimations().find((animation) => (animation as CSSAnimation).animationName === "chat-wire-draw");
      const d = path.getAttribute("d");
      const pieces = d ? wireDrawPieces(d) : undefined;
      if (finished || !drawing || !d || !pieces || (current?.animation === drawing && current.d === d)) return;
      current = { animation: drawing, d };
      overlay.replaceChildren();
      const animations = pieces.map((piece) => {
        const { element, frames } = createPiece(piece);
        overlay.append(element);
        const start = wireDrawTime(piece.start);
        return element.animate(frames, { duration: duration * (wireDrawTime(piece.end) - start), delay: duration * start, fill: "both" });
      });
      // A redrawn rail keeps the progress of the draw already under way.
      followClock(drawing, animations);
    };
    const finish = () => {
      finished = true;
      overlay.replaceChildren();
    };
    draw();
    const observer = new MutationObserver(draw);
    observer.observe(path, { attributes: true, attributeFilter: ["d"] });
    overlay.addEventListener("animationstart", draw);
    overlay.addEventListener("animationend", finish, { once: true });
    return () => {
      observer.disconnect();
      overlay.removeEventListener("animationstart", draw);
      overlay.removeEventListener("animationend", finish);
      overlay.replaceChildren();
    };
  }, [rail, duration]);
  return <span ref={layer} className="token-flow-draw" aria-hidden="true" onAnimationEnd={onDrawn} />;
}
