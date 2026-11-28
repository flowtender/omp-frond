import assert from "node:assert/strict";
import test from "node:test";
import { findProblems, headingAnchors } from "./check-docs.mjs";

function check(docs, { files = [], symbols = [], scripts = ["test"] } = {}) {
  const known = new Set([...Object.keys(docs), ...files]);
  return findProblems({
    docs,
    exists: (path) => known.has(path) || [...known].some((file) => file.startsWith(`${path}/`)),
    readDoc: () => undefined,
    sourceMentions: (symbol) => symbols.includes(symbol),
    scripts: new Set(scripts),
  }).map(({ file, rule }) => `${file} ${rule}`);
}

test("a link to a missing file or heading is reported, a link to an existing heading is not", () => {
  const docs = {
    "docs/README.md": "# Map\n[guide](guide.md#setup) [gone](gone.md) [bad](guide.md#nope)",
    "docs/guide.md": "# Guide\n## Setup\n",
  };
  assert.deepEqual(check(docs), ["docs/README.md broken-link", "docs/README.md broken-link"]);
});

test("links inside fenced and inline code are not checked", () => {
  const docs = { "README.md": "```\n[x](missing.md)\n```\n`[y](missing.md)`" };
  assert.deepEqual(check(docs), []);
});

test("heading anchors follow GitHub's slug and number duplicates", () => {
  assert.deepEqual([...headingAnchors("# A `b` c!\n## Same\n## Same\n```\n# not a heading\n```")], ["a-b-c", "same", "same-1"]);
});

test("a doc nothing links to and an ADR missing from the index are reported", () => {
  const docs = {
    "docs/README.md": "# Map",
    "docs/lonely.md": "# Lonely",
    "docs/adr/README.md": "[one](one.md)",
    "docs/adr/one.md": "# One",
    "docs/adr/two.md": "# Two",
  };
  assert.deepEqual(check(docs).sort(), ["docs/adr/two.md unindexed-adr", "docs/lonely.md orphan-doc"]);
});

test("current docs must name existing paths, symbols and scripts, and no line or issue numbers", () => {
  const docs = {
    "AGENTS.md": [
      "See `lib/real.ts` and `lib/gone.ts`.",
      "Registry: globalThis.__alive, globalThis.__dead.",
      "Run `bun run test` or `bun run nothing`.",
      "Defined at lib/real.ts:42 (#58).",
    ].join("\n"),
    "docs/history-like.md": "Mentions lib/gone.ts freely.",
  };
  const problems = check(docs, { files: ["lib/real.ts"], symbols: ["__alive"] });
  assert.deepEqual(problems.filter((problem) => problem.startsWith("AGENTS.md")), [
    "AGENTS.md missing-path",
    "AGENTS.md missing-symbol",
    "AGENTS.md missing-script",
    "AGENTS.md volatile-ref",
  ]);
  assert.ok(!problems.some((problem) => problem.startsWith("docs/history-like.md missing-path")));
});
