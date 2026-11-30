import assert from "node:assert/strict";
import test from "node:test";
import { createJiti } from "jiti";

const jiti = createJiti(import.meta.url);
const { previewEditInput } = await jiti.import("./apply-patch.ts");
const { createSnapshotLines } = await jiti.import("./snapshot-lines.ts");

const describeRows = (files) => files[0].rows.map((row) => {
  if (row.type === "gap") return `gap ${row.count}`;
  const side = (cell) => cell.unloaded ? `?${cell.lineNo}` : `${cell.type[0]}${cell.lineNo ?? ""}:${cell.text}`;
  return `${side(row.left)} | ${side(row.right)}`;
});

const read = (tag, from, to) => ({
  role: "toolResult",
  toolCallId: `read-${tag}`,
  content: [{ type: "text", text: [`[a.ts#${tag}]`, ...Array.from({ length: to - from + 1 }, (_, i) => `${from + i}:line ${from + i}`)].join("\n") }],
});

test("a replaced range shows its snapshot lines in red, the new lines in green and three lines of context around them", () => {
  const lookup = createSnapshotLines([read("ABCD", 1, 20)]);
  const files = previewEditInput({}, "[a.ts#ABCD]\nPUT 10.=11:\n+new ten\n+new eleven\n+new twelve\n", lookup);
  assert.deepEqual(describeRows(files), [
    "c7:line 7 | c7:line 7", "c8:line 8 | c8:line 8", "c9:line 9 | c9:line 9",
    "r10:line 10 | a10:new ten", "r11:line 11 | a11:new eleven", "e: | a12:new twelve",
    "c12:line 12 | c13:line 12", "c13:line 13 | c14:line 13", "c14:line 14 | c15:line 14",
  ]);
});

test("lines the transcript never showed stay as red blanks and faded unloaded context, so the space is kept", () => {
  const files = previewEditInput({}, "[a.ts#ABCD]\nPUT 3.=4:\n+x\n", createSnapshotLines([]));
  assert.deepEqual(describeRows(files), [
    "?1 | ?1", "?2 | ?2", "r3: | a3:x", "r4: | e:", "?5 | ?4", "?6 | ?5", "?7 | ?6",
  ]);
});

test("operations far apart leave a gap that names how many lines it hides, near ones share their context", () => {
  const lookup = createSnapshotLines([read("ABCD", 1, 40)]);
  const far = describeRows(previewEditInput({}, "[a.ts#ABCD]\nPUT 5.=5:\n+a\nPUT 30.=30:\n+b\n", lookup));
  assert.ok(far.includes("gap 18"), far.join("\n"));
  const near = describeRows(previewEditInput({}, "[a.ts#ABCD]\nPUT 5.=5:\n+a\nPUT 10.=10:\n+b\n", lookup));
  assert.ok(!near.some((row) => row.startsWith("gap")), near.join("\n"));
  assert.ok(near.includes("c7:line 7 | c7:line 7") && near.includes("c9:line 9 | c9:line 9"));
});

test("inserts land between lines, and an operation still arriving is not read from half its header", () => {
  const lookup = createSnapshotLines([read("ABCD", 1, 10)]);
  const inserted = describeRows(previewEditInput({}, "[a.ts#ABCD]\nPUT >5:\n+between\n", lookup));
  assert.deepEqual(inserted, [
    "c3:line 3 | c3:line 3", "c4:line 4 | c4:line 4", "c5:line 5 | c5:line 5", "e: | a6:between",
    "c6:line 6 | c7:line 6", "c7:line 7 | c8:line 7", "c8:line 8 | c9:line 8",
  ]);
  const partial = previewEditInput({}, "[a.ts#ABCD]\nCUT 5.=7", lookup);
  assert.equal(partial, null);
});

test("a later read of the same file under another tag does not mix into an earlier snapshot", () => {
  const lookup = createSnapshotLines([read("AAAA", 1, 5), { ...read("BBBB", 1, 5), content: [{ type: "text", text: "[a.ts#BBBB]\n3:changed" }] }]);
  assert.equal(lookup("a.ts", "aaaa").get(3), "line 3");
  assert.equal(lookup("a.ts", "BBBB").get(3), "changed");
  assert.equal(lookup("a.ts", "CCCC"), undefined);
});

test("a written file's lines come from the write call, since its result shows only the tag", () => {
  const lookup = createSnapshotLines([
    { role: "assistant", content: [{ type: "toolCall", toolCallId: "w1", toolName: "write", input: { path: "a.ts", content: "one\ntwo\n" } }] },
    { role: "toolResult", toolCallId: "w1", toolName: "write", content: [{ type: "text", text: "[a.ts#ABCD]\nSuccessfully wrote 8 bytes to a.ts" }] },
  ]);
  assert.deepEqual([...lookup("a.ts", "ABCD")], [[1, "one"], [2, "two"]]);
});

test("a write the tool changed does not seed text it never reported", () => {
  const call = { role: "assistant", content: [{ type: "toolCall", toolCallId: "w1", toolName: "write", input: { path: "a.ts", content: "[a.ts#ABCD]\n1:one\n" } }] };
  const stripped = createSnapshotLines([call, { role: "toolResult", toolCallId: "w1", toolName: "write", content: [{ type: "text", text: "[a.ts#ABCD]\nSuccessfully wrote 18 bytes to a.ts\nNote: auto-stripped hashline display prefixes from content before writing." }] }]);
  assert.equal(stripped("a.ts", "ABCD").size, 0);
  const reformatted = createSnapshotLines([call, { role: "toolResult", toolCallId: "w1", toolName: "write", content: [{ type: "text", text: "[a.ts#ABCD]\nSuccessfully wrote 9 bytes to a.ts" }] }]);
  assert.equal(reformatted("a.ts", "ABCD").size, 0);
});

test("right-hand numbers follow earlier edits and are left out when an operation's place is not known", () => {
  const lookup = createSnapshotLines([read("ABCD", 1, 40)]);
  const shifted = describeRows(previewEditInput({}, "[a.ts#ABCD]\nPUT 5.=5:\n+a\n+b\n+c\nPUT 30.=30:\n+d\n", lookup));
  assert.ok(shifted.includes("r30:line 30 | a32:d"), shifted.join("\n"));
  assert.ok(shifted.includes("c31:line 31 | c33:line 31"), shifted.join("\n"));
  const ambiguous = describeRows(previewEditInput({}, "[a.ts#ABCD]\nPUT 5.=5:\n+a\n+b\nPUT 20*:\n+c\nPUT 30.=30:\n+d\n", lookup));
  assert.ok(ambiguous.includes("r30:line 30 | a:d"), ambiguous.join("\n"));
  assert.ok(ambiguous.includes("c31:line 31 | c:line 31"), ambiguous.join("\n"));
  const overlapping = describeRows(previewEditInput({}, "[a.ts#ABCD]\nPUT 5.=8:\n+a\nPUT 7.=9:\n+b\n", lookup));
  assert.ok(overlapping.every((row) => !/\| [a-z]\d/.test(row)), overlapping.join("\n"));
});

test("coordinates that cannot be real are dropped, and a huge range costs one row", () => {
  const lookup = createSnapshotLines([read("ABCD", 1, 10)]);
  assert.equal(previewEditInput({}, "[a.ts#ABCD]\nPUT 0.=3:\n+x\nPUT 9.=2:\n+y\nPUT 99999999999999999999.=1:\n+z\n", lookup), null);
  const huge = describeRows(previewEditInput({}, "[a.ts#ABCD]\nPUT 9.=900000000:\n+x\n", lookup));
  assert.ok(huge.length < 20, `${huge.length} rows`);
  assert.ok(huge.includes("r9:line 9 | a9:x"), huge.join("\n"));
  assert.ok(huge.includes("r10:line 10 | e:"), huge.join("\n"));
  assert.ok(huge.includes("?11 | e:"), huge.join("\n"));
});
