import assert from "node:assert/strict";
import test from "node:test";
import { createJiti } from "jiti";

const jiti = createJiti(import.meta.url, { tsconfigPaths: true });
const { loadPrismLanguages } = await jiti.import("@/lib/prism-languages");
const { highlightLines, sameTokens } = await jiti.import("@/lib/syntax-lines");

await loadPrismLanguages();

test("every line keeps its source text, and a token spanning lines is split at the newline", () => {
  const source = "const a = `one\ntwo`;\nlet b = 2;";
  const lines = highlightLines(source, "javascript");
  assert.equal(lines.length, 3);
  assert.equal(lines.map((tokens) => tokens.map((token) => token.text).join("")).join("\n"), source);
  assert.match(lines[1][0].className, /string/, "the template literal's second line is still a string token");
});

test("an unregistered language yields no tokens, so the caller shows plain text", () => {
  assert.equal(highlightLines("x", "not-a-language"), null);
});

test("text that grows re-tokenizes the lines already complete to the same tokens", () => {
  const before = highlightLines("const a = 1;\nconst b = 2;\n", "javascript");
  const after = highlightLines("const a = 1;\nconst b = 2;\nconst c = 3;", "javascript");
  assert.ok(sameTokens(before[0], after[0]));
  assert.ok(sameTokens(before[1], after[1]));
  assert.ok(!sameTokens(before[2], after[2]));
});

test("token lists compare by content", () => {
  assert.ok(sameTokens([{ text: "a", className: "x" }], [{ text: "a", className: "x" }]));
  assert.ok(!sameTokens([{ text: "a", className: "x" }], [{ text: "a", className: "y" }]));
  assert.ok(!sameTokens([{ text: "a", className: "x" }], undefined));
  assert.ok(sameTokens(undefined, undefined));
});
