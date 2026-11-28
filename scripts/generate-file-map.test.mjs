import assert from "node:assert/strict";
import test from "node:test";
import { describe, headerComment, httpMethods, withHeader } from "./generate-file-map.mjs";

test("a header comment above the imports is the description, after directives and tooling comments", () => {
  const source = '"use client";\n// eslint-disable-next-line x\n/**\n * Holds the draft. It also syncs.\n */\nimport a from "a";\n';
  assert.equal(describe(source), "Holds the draft.");
});

test("a file that opens with code, or with a comment after its imports, has no description", () => {
  assert.equal(describe('import a from "a";\n/** Late comment. */\nexport const b = 1;\n'), undefined);
  assert.equal(headerComment("export const b = 1;\n"), undefined);
});

test("consecutive line comments form one header and stop at the first sentence", () => {
  assert.equal(describe("// Reads the list.\n// Second line of the same sentence.\nimport a from 'a';\n"), "Reads the list.");
});

test("withHeader puts the comment after the directive and a blank line before the imports", () => {
  const written = withHeader('"use client";\n\nimport a from "a";\n', "Draws the bar.");
  assert.equal(written, '"use client";\n\n/** Draws the bar. */\nimport a from "a";\n');
  assert.equal(describe(written), "Draws the bar.");
});

test("route methods come from the exported handlers", () => {
  const source = "export async function GET() {}\nexport const POST = async () => {};\nexport function helper() {}\n";
  assert.deepEqual(httpMethods(source), ["GET", "POST"]);
});
