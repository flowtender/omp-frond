/** Builds the token-flow wires' fixed-shape SVG paths from the transcript's width alone, measuring no row, gap or neighbour. */

/** Where a wire sits across the transcript: a quarter or three quarters of its width. */
export type Rail = "left" | "right";

export const RAIL_SHARE: Record<Rail, number> = { left: 0.25, right: 0.75 };

export const WIRE_RADIUS = 8;
/** Space above and below a wire row's content, which the wire crosses. Keep in step with `--flow-gap` in `globals.css`. */
export const FLOW_GAP = 16;
/** Content heights of the wire rows. Keep in step with the `.token-flow` rules in `globals.css`. */
export const MODEL_BAND = 56;
export const USER_BAND = 56;
export const TOOLS_BAND = 34;
/** The toggle slot above and below a collapsed fold's bracket. */
export const FOLD_SLOT = 34;
/** The open-fold toggle is an icon button this tall, centred on the wire. */
const TOGGLE_SIZE = 28;

export const rowHeight = (band: number) => band + 2 * FLOW_GAP;
export const FOLD_PIECE_HEIGHT = FOLD_SLOT + FLOW_GAP;

export const railX = (rail: Rail, width: number) => width * RAIL_SHARE[rail];

const r = WIRE_RADIUS;

function arrow(x: number, y: number) {
  return `M${x - 3.5} ${y - 4} L${x} ${y} l3.5 -4`;
}

/** Drops from `fromY`, shifts sideways to `toX` at the middle of the span, and drops to `toY`. */
function shift(fromX: number, fromY: number, toX: number, toY: number) {
  const delta = toX - fromX;
  const bend = Math.min(r, Math.abs(delta) / 2, (toY - fromY) / 4);
  if (bend < 0.5) return `L${toX} ${toY}`;
  const turn = Math.sign(delta);
  const y = (fromY + toY) / 2;
  return `V${y - bend} q0 ${bend} ${turn * bend} ${bend} H${toX - turn * bend} q${turn * bend} 0 ${turn * bend} ${bend} V${toY}`;
}

/** Input arrives on the right, goes behind the model icon and leaves on the left. */
export function modelWire(width: number, withArrow: boolean) {
  const height = rowHeight(MODEL_BAND);
  const mid = height / 2;
  const centre = width / 2;
  const right = railX("right", width);
  const left = railX("left", width);
  return {
    height,
    input: `M${right} 0 V${mid - r} q0 ${r} ${-r} ${r} H${centre}`,
    output: `M${centre} ${mid} H${left + r} q${-r} 0 ${-r} ${r} V${height}`,
    arrow: withArrow ? arrow(left, height) : undefined,
  };
}

/** From the model's output on the left to the next input on the right, behind the icons on the way. */
export function handoffWire(width: number, band: number, withArrow: boolean) {
  const height = rowHeight(band);
  const mid = height / 2;
  const left = railX("left", width);
  const right = railX("right", width);
  const path = `M${left} 0 V${mid - r} q0 ${r} ${r} ${r} H${right - r} q${r} 0 ${r} ${r} V${height}`;
  return { height, path: withArrow ? `${path} ${arrow(right, height)}` : path };
}

/** Carries the wire through the open-fold toggle at the middle of the row, then on to the rail the next element needs. */
export function processWire(width: number, from: Rail, to: Rail, withArrow: boolean) {
  const height = rowHeight(TOOLS_BAND);
  const fromX = railX(from, width);
  const toX = railX(to, width);
  const toggleBottom = height / 2 + TOGGLE_SIZE / 2;
  const path = `M${fromX} 0 V${toggleBottom} ${shift(fromX, toggleBottom, toX, height)}`;
  return { height, path: withArrow ? `${path} ${arrow(toX, height)}` : path };
}

/** A collapsed fold's wire is two pieces, one above its bracket and one below, each a fixed height. */
export function foldWires(width: number, from: Rail, to: Rail, withArrow: boolean) {
  const centre = width / 2;
  const fromX = railX(from, width);
  const toX = railX(to, width);
  const inTurn = Math.sign(centre - fromX);
  const outTurn = Math.sign(toX - centre);
  const top = `M${fromX} 0 q0 ${r} ${inTurn * r} ${r} H${centre - inTurn * r} q${inTurn * r} 0 ${inTurn * r} ${r} V${FOLD_PIECE_HEIGHT}`;
  const jog = FOLD_SLOT;
  const bottom = `M${centre} 0 V${jog} q0 ${r} ${outTurn * r} ${r} H${toX - outTurn * r} q${outTurn * r} 0 ${outTurn * r} ${r}${withArrow ? ` ${arrow(toX, FOLD_PIECE_HEIGHT)}` : ""}`;
  return { height: FOLD_PIECE_HEIGHT, top, bottom };
}
