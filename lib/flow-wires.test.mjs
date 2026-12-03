import assert from "node:assert/strict";
import test from "node:test";
import { FLOW_GAP, FOLD_PIECE_HEIGHT, MODEL_BAND, TOOLS_BAND, USER_BAND, foldWires, handoffWire, modelWire, processWire, railX, rowHeight } from "./flow-wires.ts";
import { wireDrawPieces } from "./wire-draw.ts";

const WIDTHS = [320, 420, 820];
const ends = (d) => {
  const pieces = wireDrawPieces(d);
  return { start: pieces[0].from, end: pieces.at(-1).to, pieces };
};

test("rows hand the wire to each other on the rails: the model's input arrives right and its output leaves left", () => {
  for (const width of WIDTHS) {
    const model = modelWire(width, false);
    assert.deepEqual(ends(model.input).start, { x: railX("right", width), y: 0 });
    assert.deepEqual(ends(model.output).end, { x: railX("left", width), y: model.height });
    const handoff = handoffWire(width, USER_BAND, false);
    assert.deepEqual(ends(handoff.path).start, { x: railX("left", width), y: 0 });
    assert.deepEqual(ends(handoff.path).end, { x: railX("right", width), y: handoff.height });
  }
});

test("the model row's two rails meet behind the icon at the middle of the row", () => {
  for (const width of WIDTHS) {
    const model = modelWire(width, false);
    assert.deepEqual(ends(model.input).end, { x: width / 2, y: model.height / 2 });
    assert.deepEqual(ends(model.output).start, { x: width / 2, y: model.height / 2 });
  }
});

test("row heights are the content band plus the gap above and below", () => {
  assert.equal(modelWire(800, false).height, MODEL_BAND + 2 * FLOW_GAP);
  assert.equal(handoffWire(800, TOOLS_BAND, false).height, rowHeight(TOOLS_BAND));
  assert.equal(processWire(800, "left", "right", false).height, rowHeight(TOOLS_BAND));
});

test("an open fold's toggle row keeps the wire on its arriving rail through the toggle, then moves it to the rail the next element takes", () => {
  for (const [from, to] of [["left", "left"], ["left", "right"], ["right", "left"], ["right", "right"]]) {
    const width = 600;
    const { height, path } = processWire(width, from, to, false);
    const { start, end, pieces } = ends(path);
    assert.deepEqual(start, { x: railX(from, width), y: 0 });
    assert.deepEqual(end, { x: railX(to, width), y: height });
    const toggleBottom = height / 2 + 14;
    // Down to the toggle's lower edge the wire stays on the arriving rail.
    for (const piece of pieces) {
      if (piece.from.y < toggleBottom) assert.equal(piece.from.x, railX(from, width));
      if (piece.to.y <= toggleBottom) assert.equal(piece.to.x, railX(from, width));
    }
  }
});

test("a collapsed fold's wire is two fixed pieces that bend toward the centre above the bracket and away from it below", () => {
  for (const [from, to] of [["left", "left"], ["right", "left"], ["left", "right"]]) {
    const width = 700;
    const wires = foldWires(width, from, to, true);
    assert.equal(wires.height, FOLD_PIECE_HEIGHT);
    const top = ends(wires.top);
    assert.deepEqual(top.start, { x: railX(from, width), y: 0 });
    assert.deepEqual(top.end, { x: width / 2, y: FOLD_PIECE_HEIGHT });
    const bottom = ends(foldWires(width, from, to, false).bottom);
    assert.deepEqual(bottom.start, { x: width / 2, y: 0 });
    assert.deepEqual(bottom.end, { x: railX(to, width), y: FOLD_PIECE_HEIGHT });
    // The arrow sits at the end of the wire, pointing into the card below.
    assert.deepEqual(ends(wires.bottom).pieces.at(-1).to.y, FOLD_PIECE_HEIGHT - 4);
  }
});

test("no path leaves its row", () => {
  for (const width of WIDTHS) {
    const paths = [
      ...Object.values(modelWire(width, true)).filter((value) => typeof value === "string"),
      handoffWire(width, TOOLS_BAND, true).path,
      handoffWire(width, USER_BAND, true).path,
      processWire(width, "left", "right", true).path,
      processWire(width, "right", "left", true).path,
      foldWires(width, "right", "left", true).top,
      foldWires(width, "right", "left", true).bottom,
    ];
    for (const d of paths) {
      for (const piece of wireDrawPieces(d)) {
        for (const point of [piece.from, piece.to]) {
          assert.ok(point.x >= 0 && point.x <= width, `${d} leaves the width`);
          assert.ok(point.y >= -4 && point.y <= 2 * FLOW_GAP + USER_BAND, `${d} leaves the height`);
        }
      }
    }
  }
});
