import assert from "node:assert/strict";
import test from "node:test";
import { createJiti } from "jiti";
import { compile } from "@oh-my-pi/pi-utils/template";

const jiti = createJiti(import.meta.url, { alias: { "@": process.cwd() } });
const { moveBlock, parsePromptBlocks, toggleBlock } = await jiti.import("./prompt-blocks.ts");
const { readBundledPrompts } = await jiti.import("./bundled-prompts.ts");

const bundled = (await readBundledPrompts()).base;

const DATA = {
  renderMermaid: true, renderSvg: true, renderEmbeds: true, autoGraph: true, reactions: true, personality: "P",
  skills: [{ name: "s1", description: "d" }], alwaysApplyRules: [], rules: [{ name: "r", globs: ["*.ts"], description: "x" }],
  internalUrls: ["skill://"], internalUrlReference: [], tools: ["read", "write", "edit", "bash", "find", "lsp", "task", "ask", "todo", "think"],
  toolInfo: [{ name: "read" }], toolListMode: true, toolInventory: "INV", mountedCommands: [{ name: "x" }], toolCommandDocs: "DOCS",
  toolRefs: { read: "read", write: "write", edit: "edit", bash: "bash", find: "find", lsp: "lsp", task: "task", think: "think" },
  intentTracing: true, intentField: "intent", intentGuidance: "", secretsEnabled: true, resultShaping: "",
  encourageEdits: true, autoQaEnabled: true, ovnfs: "'ovnfs'", delegationTier: "balanced", eagerTasks: false, eagerTasksAlways: false,
  taskBatch: true, scoutAvailable: true, taskIrcEnabled: true, subagent: false, browserEnabled: true, computerEnabled: true,
};
const render = (text) => compile(text).render(DATA).text;
const sortedLines = (text) => text.split("\n").filter(Boolean).sort().join("\n");

function blocksOf(text) {
  const parsed = parsePromptBlocks(text);
  assert.ok(parsed.ok, JSON.stringify(parsed));
  return parsed.blocks;
}

// An SDK upgrade that adds, removes or renames a heading fails here with the new outline; update the list once the outline still makes sense.
const BUNDLED_OUTLINE = [
  "0 ",
  "2 Engineering",
  "2 Personality",
  "1 Runtime",
  "2 Skills & Rules",
  "2 Internal URLs",
  "2 Tool Inventory",
  "2 Tool Commands",
  "1 Scratchpad",
  "1 Tool Policy",
  "2 General",
  "2 Tool I/O",
  "2 Specialized Tools",
  "3 <critical>",
  "3 <critical>",
  "2 Exploration",
  "2 Separate checkouts",
  "2 Delegation",
  "1 Workflow",
  "2 1. Before Editing",
  "2 2. Hand-off",
  "2 3. Cleanup",
  "1 Delivery",
  "1 Critical",
  "3 <critical>",
];

test("omp's bundled prompt splits into the pinned outline and the blocks tile it exactly", () => {
  assert.ok(bundled);
  const blocks = blocksOf(bundled);
  assert.deepEqual(blocks.map((block) => `${block.level} ${block.title}`), BUNDLED_OUTLINE);
  assert.equal(blocks.map((block) => bundled.slice(block.start, block.end)).join(""), bundled);
});

test("a conditional that spans several headings stays one block with its condition as the guard", () => {
  const delegation = blocksOf(bundled).find((block) => block.title === "Delegation");
  assert.equal(delegation?.guard, '"task" in tools');
  assert.match(bundled.slice(delegation.start, delegation.end), /## Delegation gates/);
});

test("a block lists the variables it reads without loop variables, properties, filters or strings", () => {
  const [block] = blocksOf('# Tools\n{% for skill in skills %}{{ skill.name }}{% endfor %}{{ toolRefs.bash | default("bash") }}{% if "read" in tools %}x{% endif %}\n');
  assert.deepEqual(block.variables, ["skills", "toolRefs", "tools"]);
});

test("turning off any block keeps the bundled template compiling and never adds text; turning it on restores every byte", () => {
  const baseline = render(bundled).length;
  for (const block of blocksOf(bundled)) {
    const off = toggleBlock(bundled, block.start);
    assert.notEqual(off, null, block.title);
    assert.ok(render(off).length <= baseline, block.title);
    assert.equal(toggleBlock(off, block.start), bundled, block.title);
  }
});

test("turning a group off turns its blocks off, and the group shows as off only while all of them are", () => {
  const runtime = blocksOf(bundled).find((block) => block.title === "Runtime");
  const off = toggleBlock(bundled, runtime.start);
  const after = blocksOf(off);
  const group = after.findIndex((block) => block.title === "Runtime");
  assert.equal(after[group].subtreeDisabled, true);
  assert.equal(after[group + 1].title, "Skills & Rules");
  assert.equal(after[group + 1].disabled, true);
  const reopened = blocksOf(toggleBlock(off, after[group + 1].start));
  assert.equal(reopened[group + 1].disabled, false);
  assert.equal(reopened[group].subtreeDisabled, false);
});

test("moving a block swaps it with a sibling exactly where parsing says it can, and keeps every rendered line", () => {
  const baseline = sortedLines(render(bundled));
  for (const block of blocksOf(bundled)) {
    for (const [direction, allowed] of [[1, block.canMoveDown], [-1, block.canMoveUp]]) {
      const moved = moveBlock(bundled, block.start, direction);
      assert.equal(moved === null, !allowed, `${block.title} ${direction}`);
      if (moved !== null) assert.equal(sortedLines(render(moved)), baseline, `${block.title} ${direction}`);
    }
  }
});

test("a group moves with the blocks under it, and moving it back restores the text", () => {
  const workflow = blocksOf(bundled).find((block) => block.title === "Workflow");
  const moved = moveBlock(bundled, workflow.start, 1);
  const titles = blocksOf(moved).map((block) => block.title);
  assert.ok(titles.indexOf("Delivery") < titles.indexOf("Workflow"));
  assert.equal(titles[titles.indexOf("Workflow") + 1], "1. Before Editing");
  const movedWorkflow = blocksOf(moved).find((block) => block.title === "Workflow");
  assert.equal(moveBlock(moved, movedWorkflow.start, -1), bundled);
});

test("the text before the first heading cannot move, and a heading inside a code fence or comment opens nothing", () => {
  const text = "Intro\n\n# A\n```\n# not a heading\n```\n{# \n# nor this\n#}\n# B\nbody\n";
  const blocks = blocksOf(text);
  assert.deepEqual(blocks.map((block) => block.title), ["", "A", "B"]);
  assert.equal(blocks[0].canMoveDown, false);
  assert.equal(moveBlock(text, blocks[0].start, 1), null);
});

test("a last block without a final newline still starts on its own line after it moves up", () => {
  const moved = moveBlock("# A\none\n\n# B\ntwo", 0, 1);
  assert.equal(moved, "# B\ntwo\n# A\none\n\n");
  assert.deepEqual(blocksOf(moved).map((block) => block.title), ["B", "A"]);
});

test("a turned-off block reports itself, keeps its heading and variables, and survives a round trip", () => {
  const text = "# A\n{{ personality }}\n\n# B\ntwo\n";
  const off = toggleBlock(text, 0);
  assert.equal(off, "{# disabled\n# A\n{{ personality }}\n#}\n\n# B\ntwo\n");
  const [a, b] = blocksOf(off);
  assert.deepEqual([a.disabled, a.title, a.variables, b.disabled], [true, "A", ["personality"], false]);
  assert.equal(toggleBlock(off, a.start), text);
});

test("a block that holds a comment cannot be turned off, because the comment would end at its first #}", () => {
  const text = "# A\n{# note #}\nbody\n# B\ntwo\n";
  const [a, b] = blocksOf(text);
  assert.equal(a.toggleable, false);
  assert.equal(toggleBlock(text, a.start), null);
  assert.equal(b.toggleable, true);
});

test("tags that do not pair up report the line that breaks the template", () => {
  assert.deepEqual(parsePromptBlocks("# A\n{% if a %}\nx\n"), { ok: false, reason: "unclosed", line: 2 });
  assert.deepEqual(parsePromptBlocks("# A\nx\n{% endif %}\n"), { ok: false, reason: "unexpected", line: 3 });
  assert.deepEqual(parsePromptBlocks("{% if a %}\n{% endfor %}\n"), { ok: false, reason: "unexpected", line: 2 });
});

test("an empty template has no blocks", () => {
  assert.deepEqual(parsePromptBlocks(""), { ok: true, blocks: [] });
  assert.deepEqual(parsePromptBlocks("  \n\n"), { ok: true, blocks: [] });
});
