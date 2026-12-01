/** Samples a wire path into points and builds the translate and opacity keyframes that carry a spark's beads along it. */

export type WirePoint = { x: number; y: number };

/** Fraction of one spark period in which the head travels from the wire's start to its end; it then waits out the rest. */
export const WIRE_SPARK_ARRIVAL = 0.4;
/** Fired on a spark element once its animation exists, so a card can time its bloom to it. */
export const WIRE_SPARK_EVENT = "wire-spark-start";
/** The head bead and the beads trailing it: `lag` is wire units behind the head, `strength` scales opacity, `size` is in px. Each follows the wire itself, so the tail bends around corners. */
export const WIRE_SPARK_BEADS = [
  { lag: 0, strength: 1, size: 15 },
  { lag: 12, strength: 0.7, size: 12 },
  { lag: 21, strength: 0.5, size: 9 },
  { lag: 27, strength: 0.3, size: 6 },
  { lag: 30, strength: 0.15, size: 3 },
] as const;
/** Distance in wire units over which the spark fades in at the start and out at the end. */
const FADE_DISTANCE = 12;
/** Gap between sampled points; rounded corners are 8 units, so a smaller gap keeps them smooth. */
const SAMPLE_STEP = 3;

export function sampleWire(path: SVGGeometryElement): WirePoint[] {
  const total = path.getTotalLength();
  if (!(total > 0)) return [];
  const steps = Math.max(1, Math.ceil(total / SAMPLE_STEP));
  return Array.from({ length: steps + 1 }, (_, index) => {
    const { x, y } = path.getPointAtLength((total * index) / steps);
    return { x, y };
  });
}

/** Distance along `points` to each point. */
export function wireDistances(points: WirePoint[]): number[] {
  const distances = [0];
  for (let index = 1; index < points.length; index++) {
    distances.push(distances[index - 1] + Math.hypot(points[index].x - points[index - 1].x, points[index].y - points[index - 1].y));
  }
  return distances;
}

/** Keyframes that move a bead along `points` over the first `WIRE_SPARK_ARRIVAL` of its period, fading it in and out at the ends. */
export function wireSparkKeyframes(points: WirePoint[], strength = 1): Keyframe[] {
  if (points.length < 2) return [];
  const distances = wireDistances(points);
  const total = distances[distances.length - 1];
  if (total === 0) return [];
  const frames: Keyframe[] = points.map((point, index) => ({
    offset: (WIRE_SPARK_ARRIVAL * distances[index]) / total,
    transform: `translate(${point.x.toFixed(2)}px, ${point.y.toFixed(2)}px)`,
    opacity: strength * Math.min(1, distances[index] / FADE_DISTANCE, (total - distances[index]) / FADE_DISTANCE),
  }));
  frames.push({ ...frames[frames.length - 1], offset: 1 });
  return frames;
}
