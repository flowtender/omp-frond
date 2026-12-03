import assert from "node:assert/strict";
import test from "node:test";
import { createJiti } from "jiti";

const jiti = createJiti(import.meta.url);
const { estimateItemBlocks, estimateRowHeight, foldEstimateBlocks } = await jiti.import("./row-height-estimate.ts");

// Every character is 10px wide, so a 200px column fits 20 characters and a 10px font draws 17px lines.
const measure = (text) => text.length * 10;
const metrics = { width: 200, fontSize: 10 };
const LINE = 17;
const plain = (text) => ({ kind: "prose", text, box: "plain" });

test("prose wraps at the column width and a narrower column makes the row taller", () => {
  const text = "aaaa bbbb cccc dddd eeee ffff gggg";
  assert.equal(estimateRowHeight([plain(text)], { ...metrics, width: 400 }, measure), 1 * LINE);
  assert.equal(estimateRowHeight([plain(text)], metrics, measure), 2 * LINE);
});

test("a word wider than the column spills onto extra lines", () => {
  assert.equal(estimateRowHeight([plain("x".repeat(45))], metrics, measure), 3 * LINE);
});

test("a reply card narrows the text by its border and padding and adds them to the height", () => {
  // 19 characters fit 200px but not the 178px inside the card.
  const text = "aaaa bbbb cccc dddd";
  assert.equal(estimateRowHeight([plain(text)], metrics, measure), LINE);
  assert.equal(estimateRowHeight([{ kind: "prose", text }], metrics, measure), 2 * LINE + 18);
});

test("a reply footer adds to the card, and a user bubble is capped at its maximum height", () => {
  assert.equal(estimateRowHeight([{ kind: "prose", text: "hi", footer: 26 }], metrics, measure), LINE + 18 + 26);
  const text = Array(200).fill("line").join("\n");
  assert.equal(estimateRowHeight([{ kind: "prose", text, box: "user" }], metrics, measure), 300);
});

test("paragraphs are separated by a gap, and code keeps its lines up to its cap", () => {
  assert.equal(estimateRowHeight([plain("one\n\ntwo")], metrics, measure), 2 * LINE + 8);
  const code = (lines) => estimateRowHeight([{ kind: "code", text: Array(lines).fill("x").join("\n"), lineHeight: 20, chrome: 22, maxHeight: 100 }], metrics, measure);
  assert.equal(code(2), 62);
  assert.equal(code(1000), 100);
});

test("blocks stack with a gap, and the spacer after the row has none before it", () => {
  const blocks = [{ kind: "fixed", height: 30 }, { kind: "fixed", height: 30 }, { kind: "spacer", height: 16 }];
  assert.equal(estimateRowHeight(blocks, metrics, measure), 30 + 8 + 30 + 16);
});

test("a long text is estimated from its prefix, scaled to the whole", () => {
  const short = estimateRowHeight([plain("word ".repeat(4000))], metrics, measure);
  const long = estimateRowHeight([plain("word ".repeat(8000))], metrics, measure);
  assert.ok(Math.abs(long - 2 * short) < 2 * LINE);
});

test("an assistant part prices only the blocks it covers, and a shell call is priced by its command", () => {
  const message = { role: "assistant", content: [
    { type: "text", text: "hello" },
    { type: "toolCall", toolCallId: "t", toolName: "bash", input: { command: "ls\nwc" } },
  ] };
  const options = { tokenFlow: false };
  const chat = estimateItemBlocks(message, { kind: "assistant", index: 0, part: { kind: "chat", start: 0, end: 1 } }, options);
  const call = estimateItemBlocks(message, { kind: "assistant", index: 0, part: { kind: "call", start: 1, end: 2 } }, options);
  assert.deepEqual(chat, [{ kind: "prose", text: "hello", footer: 26 }, { kind: "spacer", height: 16 }]);
  assert.equal(call[0].kind, "code");
  assert.equal(call[0].text, "ls\nwc");
});

test("in token flow a call part leads with one icon per tool call, wrapped to the width, and prices every call's card", () => {
  const call = (id) => ({ type: "toolCall", toolCallId: id, toolName: "read", input: {} });
  const message = { role: "assistant", content: [call("a"), call("b"), call("c")] };
  const item = { kind: "assistant", index: 0, part: { kind: "call", start: 0, end: 3 } };
  const blocks = estimateItemBlocks(message, item, { tokenFlow: true });
  assert.deepEqual(blocks.map((block) => block.kind), ["icons", "fixed", "fixed", "fixed", "spacer"]);
  assert.deepEqual(blocks[0], { kind: "icons", count: 3 });
  // A 200px column gives the icons 100px: three 28px icons and two 4px gaps fit one row, six need two; the wire gap is above and below.
  assert.equal(estimateRowHeight([{ kind: "icons", count: 3 }], metrics, measure), 34 + 2 * 16);
  assert.equal(estimateRowHeight([{ kind: "icons", count: 6 }], metrics, measure), 28 * 2 + 4 + 2 * 16);
});

test("a result whose call is loaded takes no height of its own, because its card is drawn in the call's row", () => {
  const result = { role: "toolResult", toolCallId: "t", content: [{ type: "text", text: "ok" }] };
  assert.deepEqual(estimateItemBlocks(result, { kind: "result", index: 1, call: { index: 0, blockIndex: 0 } }, { tokenFlow: true }), []);
});

test("a call row prices the open output of a failed call, which has no row of its own", () => {
  const message = { role: "assistant", content: [{ type: "toolCall", toolCallId: "t", toolName: "read", input: {} }] };
  const item = { kind: "assistant", index: 0, part: { kind: "call", start: 0, end: 1 } };
  const failed = new Map([["t", { role: "toolResult", toolCallId: "t", isError: true, content: [{ type: "text", text: "boom\nboom" }] }]]);
  const plain = estimateItemBlocks(message, item, { tokenFlow: true });
  const withFailure = estimateItemBlocks(message, item, { tokenFlow: true, results: failed });
  assert.equal(withFailure.length, plain.length + 1);
  assert.ok(estimateRowHeight(withFailure, metrics, measure) > estimateRowHeight(plain, metrics, measure));
});

test("a reply that carries metadata outside token flow is preceded by the model name", () => {
  const message = { role: "assistant", content: [{ type: "text", text: "hi" }] };
  const item = { kind: "assistant", index: 0, part: { kind: "chat", start: 0, end: 1, metadata: true } };
  assert.deepEqual(estimateItemBlocks(message, item, { tokenFlow: false })[0], { kind: "spacer", height: 17 });
  assert.equal(estimateItemBlocks(message, item, { tokenFlow: true })[0].kind, "prose");
});

test("a successful result is a collapsed card and a failed one shows its output; token flow leaves the gap to the wire rows", () => {
  const item = { kind: "result", index: 0 };
  const result = (isError) => ({ role: "toolResult", toolCallId: "t", isError, content: [{ type: "text", text: "boom\nboom" }] });
  const ok = estimateItemBlocks(result(false), item, { tokenFlow: true });
  const failed = estimateItemBlocks(result(true), item, { tokenFlow: true });
  assert.deepEqual(ok, [{ kind: "fixed", height: 29 }, { kind: "spacer", height: 0 }]);
  assert.equal(failed.length, 3);
  assert.equal(failed[1].kind, "code");
  assert.ok(estimateRowHeight(failed, metrics, measure) > estimateRowHeight(ok, metrics, measure));
});

test("a fold is taller in token flow", () => {
  assert.ok(estimateRowHeight(foldEstimateBlocks(true), metrics, measure) > estimateRowHeight(foldEstimateBlocks(false), metrics, measure));
});
