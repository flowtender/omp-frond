import assert from "node:assert/strict";
import test from "node:test";

async function loadSubject() {
  try {
    const { createJiti } = await import("jiti");
    return createJiti(import.meta.url).import("./wire-draw.ts");
  } catch {
    return import("./wire-draw.ts");
  }
}

const { wireDrawPieces, wireDrawTime } = await loadSubject();

test("a rail with corners splits into lines and curves that cover it end to end", () => {
  const pieces = wireDrawPieces("M40 0 V30 q0 8 -8 8 H20 q-8 0 -8 8 V100 q0 8 8 8 H130");
  assert.deepEqual(pieces.map((piece) => piece.kind), ["line", "curve", "line", "curve", "line", "curve", "line"]);
  assert.equal(pieces[0].start, 0);
  assert.equal(pieces.at(-1).end, 1);
  for (let index = 1; index < pieces.length; index++) {
    assert.ok(Math.abs(pieces[index].start - pieces[index - 1].end) < 1e-9);
    assert.deepEqual(pieces[index].from, pieces[index - 1].to);
  }
  assert.deepEqual(pieces[1].control, { x: 40, y: 38 });
  assert.deepEqual(pieces[1].to, { x: 32, y: 38 });
});

test("an arrowhead's relative line is drawn after the wire it ends", () => {
  const pieces = wireDrawPieces("M10 0 V40 M6.5 36 L10 40 l3.5 -4");
  assert.deepEqual(pieces.map((piece) => piece.kind), ["line", "line", "line"]);
  assert.deepEqual(pieces[2].from, { x: 10, y: 40 });
  assert.deepEqual(pieces[2].to, { x: 13.5, y: 36 });
  assert.equal(pieces[2].end, 1);
});

test("a rail with commands it cannot split is left to appear whole", () => {
  assert.equal(wireDrawPieces("M0 0 C1 1 2 2 3 3"), undefined);
  assert.equal(wireDrawPieces("M0 0"), undefined);
});

test("the leading edge eases out: it covers the first half of the rail in under half the time", () => {
  assert.equal(wireDrawTime(0), 0);
  assert.equal(wireDrawTime(1), 1);
  assert.ok(wireDrawTime(0.5) < 0.5);
});
