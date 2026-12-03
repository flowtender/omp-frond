/** Splits a wire rail's path data into straight and curved pieces with the share of the rail's length each covers, so a draw-in can reveal them one by one. */

import type { WirePoint } from "./wire-spark";

export type WirePiece = {
  kind: "line" | "curve";
  from: WirePoint;
  /** The quadratic's control point; lines have none. */
  control?: WirePoint;
  to: WirePoint;
  /** Fractions of the whole rail's length at which the piece starts and ends. */
  start: number;
  end: number;
};

/** Rails use only absolute M, L, H and V, relative l and q (see `lib/flow-wires.ts`); anything else makes the rail undrawable. */
export function wireDrawPieces(d: string): WirePiece[] | undefined {
  const tokens = d.match(/[A-Za-z]|-?\d*\.?\d+(?:e[-+]?\d+)?/gi);
  if (!tokens) return undefined;
  const raw: { kind: "line" | "curve"; from: WirePoint; control?: WirePoint; to: WirePoint }[] = [];
  let at: WirePoint = { x: 0, y: 0 };
  let index = 0;
  let command = "";
  const numbers = (count: number) => {
    const values = tokens.slice(index, index + count).map(Number);
    index += count;
    return values.length === count && values.every(Number.isFinite) ? values : undefined;
  };
  while (index < tokens.length) {
    if (/^[A-Za-z]$/.test(tokens[index])) command = tokens[index++];
    const count = { M: 2, L: 2, H: 1, V: 1, q: 4, l: 2 }[command];
    const values = count && numbers(count);
    if (!values) return undefined;
    let next: WirePoint;
    if (command === "M" || command === "L") next = { x: values[0], y: values[1] };
    else if (command === "H") next = { x: values[0], y: at.y };
    else if (command === "V") next = { x: at.x, y: values[0] };
    else if (command === "l") next = { x: at.x + values[0], y: at.y + values[1] };
    else {
      next = { x: at.x + values[2], y: at.y + values[3] };
      raw.push({ kind: "curve", from: at, control: { x: at.x + values[0], y: at.y + values[1] }, to: next });
      at = next;
      continue;
    }
    if (command !== "M") raw.push({ kind: "line", from: at, to: next });
    at = next;
    // A number run after M continues as L, as in SVG; the rails never rely on it.
    if (command === "M") command = "L";
  }
  const lengths = raw.map(pieceLength);
  const total = lengths.reduce((sum, length) => sum + length, 0);
  if (!(total > 0)) return undefined;
  let covered = 0;
  return raw.map((piece, position) => {
    const start = covered / total;
    covered += lengths[position];
    return { ...piece, start, end: covered / total };
  });
}

function pieceLength({ kind, from, control, to }: { kind: "line" | "curve"; from: WirePoint; control?: WirePoint; to: WirePoint }): number {
  if (kind === "line" || !control) return Math.hypot(to.x - from.x, to.y - from.y);
  let length = 0;
  let last = from;
  for (let step = 1; step <= 8; step++) {
    const t = step / 8;
    const point = {
      x: (1 - t) ** 2 * from.x + 2 * (1 - t) * t * control.x + t * t * to.x,
      y: (1 - t) ** 2 * from.y + 2 * (1 - t) * t * control.y + t * t * to.y,
    };
    length += Math.hypot(point.x - last.x, point.y - last.y);
    last = point;
  }
  return length;
}

/** Fraction of the draw's duration at which the leading edge has covered `fraction` of the rail, so the pieces ease out like the stroke they replace: the inverse of an ease-out quad. */
export function wireDrawTime(fraction: number): number {
  return 1 - Math.sqrt(1 - fraction);
}
