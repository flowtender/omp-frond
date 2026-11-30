import assert from "node:assert/strict";
import test from "node:test";
import { createJiti } from "jiti";

const jiti = createJiti(import.meta.url, { tsconfigPaths: true });
const { scanLineBreaks, splitHighlightChunks, splitStatements, splitLogicalLines, sourceFamily } = await jiti.import("@/lib/source-scan");
const { loadPrismLanguages } = await jiti.import("@/lib/prism-languages");
const { highlightLines, highlightChunked, sameTokens } = await jiti.import("@/lib/syntax-lines");
const { formatJavaScriptChunk, peekFormattedJavaScriptChunk, pythonChunkFormatter } = await jiti.import("@/lib/eval-code-format");

await loadPrismLanguages();

const insideLine = (text, breaks, needle) => {
  const at = text.indexOf(needle);
  return breaks.some(({ end }) => end > at && end <= at + needle.length);
};

test("no JavaScript line break is reported inside a template, block comment or nested template expression", () => {
  const text = "const a = `one\ntwo ${ b ? `x\ny` : 1 }\nthree`;\n/* c1\nc2 */\nlet d = 1;\n";
  const breaks = scanLineBreaks(text, "js");
  for (const needle of ["one\ntwo", "x\ny", "\nthree", "c1\nc2"]) assert.ok(!insideLine(text, breaks, needle), needle);
  assert.deepEqual(breaks.map(({ end }) => end), [text.indexOf("/* c1"), text.indexOf("let"), text.length]);
});

test("a quote or backtick inside a regular expression or comment does not open a string", () => {
  const text = "const re = /['\"`]/g;\n// it's `odd\nconst next = 1;\n";
  const ends = scanLineBreaks(text, "js").map(({ end }) => end);
  assert.deepEqual(ends, [text.indexOf("// it"), text.indexOf("const next"), text.length]);
});

test("Python triple-quoted strings and comments hide their newlines", () => {
  const text = 'doc = """a\nb"""\n# c "\nx = 1\n';
  const ends = scanLineBreaks(text, "python").map(({ end }) => end);
  assert.deepEqual(ends, [text.indexOf("# c"), text.indexOf("x = 1"), text.length]);
});

test("chunks rejoin to the text, end in newlines and keep their cuts as the text grows", () => {
  const line = "const value = `a\nb`; // note\n";
  const text = line.repeat(120);
  const chunks = splitHighlightChunks(text, "js", 400);
  assert.equal(chunks.join(""), text);
  assert.ok(chunks.length > 3);
  for (const chunk of chunks.slice(0, -1)) assert.ok(chunk.endsWith("\n") && (chunk.match(/`/g)?.length ?? 0) % 2 === 0);
  const grown = splitHighlightChunks(text + "const more = 1;", "js", 400);
  assert.deepEqual(grown.slice(0, chunks.length - 1), chunks.slice(0, -1));
});

test("chunked highlighting yields the tokens of highlighting the whole text", () => {
  const text = ("const s = `x ${ y }\nz`; /* a\nb */\nif (a / b) { return /re[/]/.test(c); }\n").repeat(40);
  const whole = highlightLines(text, "javascript");
  const chunked = highlightChunked(text, "javascript");
  assert.equal(chunked.length, whole.length);
  chunked.forEach((line, index) => assert.ok(sameTokens(line, whole[index]), `line ${index}`));
  assert.equal(highlightChunked("x", "not-a-language"), null);
});

test("statements are cut after a line ending in ; with no bracket open", () => {
  const { complete, tail } = splitStatements("const a = 1;\nconst o = {\n  b: 2,\n};\nfoo(\n  1,\n");
  assert.deepEqual(complete, ["const a = 1;\n", "const o = {\n  b: 2,\n};\n"]);
  assert.equal(tail, "foo(\n  1,\n");
});

test("a closing brace ends a statement only once the next token shows the line is not continued", () => {
  const cut = (text) => splitStatements(text).complete;
  assert.deepEqual(cut("if (a) {\n  b();\n}\nelse {\n  c();\n}\nnext();\n"), ["if (a) {\n  b();\n}\nelse {\n  c();\n}\n", "next();\n"]);
  assert.deepEqual(cut("if (a) {\n  b();\n}\nlater();\n"), ["if (a) {\n  b();\n}\n", "later();\n"]);
  assert.deepEqual(cut("const f = () => {}\n  .call();\n"), ["const f = () => {}\n  .call();\n"]);
  assert.deepEqual(cut("x = {}\n// note\nelse"), []);
  assert.deepEqual(cut("x = {}\n/* note */\nlater();\n"), ["x = {}\n", "/* note */\n", "later();\n"]);
  assert.deepEqual(cut("try {\n}\ncatch (e) {\n}\n"), []);
  // the next token is still arriving, or has not arrived
  assert.deepEqual(cut("if (a) {\n}\nel"), []);
  assert.deepEqual(cut("if (a) {\n}\n"), []);
  assert.deepEqual(cut("const f = function () {}\n(1)\n"), []);
});

test("a statement chunk formats with its surrounding whitespace, and one the formatter rejects stays as written", async () => {
  assert.equal(await formatJavaScriptChunk("\nconst a={b:1};\n"), "\nconst a = { b: 1 };\n");
  assert.equal(peekFormattedJavaScriptChunk("\nconst a={b:1};\n"), "\nconst a = { b: 1 };\n");
  assert.equal(await formatJavaScriptChunk("else {\n}\n"), "else {\n}\n");
});

test("only JavaScript, JSON and Python sources can be chunked", () => {
  assert.equal(sourceFamily("json"), "js");
  assert.equal(sourceFamily("python"), "python");
  assert.equal(sourceFamily("rust"), null);
});

test("Python logical lines keep brackets, backslashes and triple-quoted strings whole", () => {
  const { complete, tail } = splitLogicalLines('a = 1\nb = foo(\n  2,\n)\nc = 1 + \\\n  2\nd = """x\ny"""\ne = 5');
  assert.deepEqual(complete, ["a = 1\n", "b = foo(\n  2,\n)\n", "c = 1 + \\\n  2\n", 'd = """x\ny"""\n']);
  assert.equal(tail, "e = 5");
});

test("a Python line is dedented for the formatter and indented back, and a block header is not sent", async () => {
  const sent = [];
  const saved = Object.getOwnPropertyDescriptor(globalThis, "fetch");
  Object.defineProperty(globalThis, "fetch", {
    configurable: true,
    writable: true,
    value: async (_url, init) => {
      const { source } = JSON.parse(init.body);
      sent.push(source);
      const formatted = source === "if x: y = 1" ? "if x:\n    y = 1" : null;
      return { ok: true, json: async () => ({ formatted }) };
    },
  });
  try {
    const formatter = pythonChunkFormatter({ cwd: "/project-a", formatter: "auto" });
    assert.equal(await formatter.format("    if x: y = 1\n"), "    if x:\n        y = 1\n");
    assert.equal(formatter.peek("    if x: y = 1\n"), "    if x:\n        y = 1\n");
    assert.equal(await formatter.format("def f(a):\n"), "def f(a):\n");
    assert.equal(await formatter.format("# note\n"), "# note\n");
    assert.equal(await formatter.format("else: z = 2\n"), "else: z = 2\n");
    assert.deepEqual(sent, ["if x: y = 1", "else: z = 2"]);
  } finally {
    if (saved) Object.defineProperty(globalThis, "fetch", saved);
  }
});

test("a Python line whose string literal spans lines is left as written, including whitespace-only lines in it", async () => {
  const saved = Object.getOwnPropertyDescriptor(globalThis, "fetch");
  let requests = 0;
  Object.defineProperty(globalThis, "fetch", {
    configurable: true,
    writable: true,
    value: async () => { requests++; return { ok: true, json: async () => ({ formatted: "rewritten" }) }; },
  });
  try {
    const formatter = pythonChunkFormatter({ cwd: "/project-literal", formatter: "auto" });
    for (const chunk of ['    x = """a\n  \n    b"""\n', "    s = 'a\\\n  b'\n", '    f = f"""\n    {x}\n"""\n']) {
      assert.equal(await formatter.format(chunk), chunk);
    }
    assert.equal(requests, 0);
  } finally {
    if (saved) Object.defineProperty(globalThis, "fetch", saved);
  }
});
