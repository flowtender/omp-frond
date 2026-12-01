import assert from "node:assert/strict";
import test from "node:test";

async function loadSubject() {
  try {
    const { createJiti } = await import("jiti");
    return createJiti(import.meta.url).import("./wire-spark.ts");
  } catch {
    return import("./wire-spark.ts");
  }
}

const { WIRE_SPARK_ARRIVAL, wireSparkKeyframes, wireDistances } = await loadSubject();

const line = Array.from({ length: 41 }, (_, index) => ({ x: index * 3, y: 0 }));

test("the spark fades in at the start, fades out at the end and arrives on schedule", () => {
  const frames = wireSparkKeyframes(line);
  assert.equal(frames[0].offset, 0);
  assert.equal(frames[0].opacity, 0);
  assert.equal(frames.at(-2).offset, WIRE_SPARK_ARRIVAL);
  assert.equal(frames.at(-2).opacity, 0);
  assert.equal(frames.at(-1).offset, 1);
  assert.equal(frames.at(-1).opacity, 0);
  assert.equal(Math.max(...frames.map((frame) => frame.opacity)), 1);
});

test("a trailing bead is dimmer by its strength and never rotates", () => {
  const frames = wireSparkKeyframes(line, 0.5);
  assert.equal(Math.max(...frames.map((frame) => frame.opacity)), 0.5);
  assert.ok(frames.every((frame) => !String(frame.transform).includes("rotate")));
});

test("a wire with no length yields no keyframes", () => {
  assert.deepEqual(wireSparkKeyframes([{ x: 1, y: 1 }]), []);
  assert.deepEqual(wireSparkKeyframes([{ x: 1, y: 1 }, { x: 1, y: 1 }]), []);
});

test("distances accumulate along the bends of the wire", () => {
  assert.deepEqual(wireDistances([{ x: 0, y: 0 }, { x: 3, y: 0 }, { x: 3, y: 4 }]), [0, 3, 7]);
});
