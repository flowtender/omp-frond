import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { createJiti } from "jiti";
import ts from "typescript";

const jiti = createJiti(import.meta.url, {
  jsx: { runtime: "automatic" },
  tsconfigPaths: true,
});
const React = await jiti.import("react");
const { renderToStaticMarkup } = await jiti.import("react-dom/server");
const { I18nProvider } = await jiti.import("@/hooks/useI18n");
const { splitFinalAssistantBlocks } = await jiti.import("@/lib/message-display");
const { clearExpandedToolCalls, setToolCallExpanded } = await jiti.import("@/lib/tool-call-expansion");
const { parseUnifiedPatch } = await jiti.import("@/lib/patch");
const { attachDeferredTaskResults } = await jiti.import("@/lib/task-tool-display");
const { readToolPreview } = await jiti.import("@/lib/read-tool-display");
const { revealStreamingMessage } = await jiti.import("@/lib/streaming-presentation.ts");
const { formatEvalJavaScript } = await jiti.import("@/lib/eval-code-format");
const { MAX_STREAMING_HIGHLIGHT_CHARS } = await jiti.import("@/lib/diff-syntax");
const {
  CompactionSummaryDetails,
  MessageView,
  PatchDiffFiles,
  ThinkingBlock,
  ThinkingText,
  formatToolDuration,
  getModelDisplayName,
  getToolCallInputText,
  getToolPreview,
  replaceUserMessageText,
} = await jiti.import("./MessageView.tsx");
const { getTokenEstimateText } = await jiti.import("@/hooks/useStreamingStats");

function renderMessage(message, props = {}) {
  return renderToStaticMarkup(
    React.createElement(
      I18nProvider,
      null,
      React.createElement(MessageView, { message, ...props }),
    ),
  );
}

test("updates a reused message when its written files change", () => {
  const props = { message: { role: "assistant", content: [] } };
  assert.equal(MessageView.compare(props, props), true);
  assert.equal(MessageView.compare(props, { ...props, writtenFiles: [{ path: "/tmp/result.txt" }] }), false);
});

test("matches response model aliases and otherwise includes the provider", () => {
  const names = {
    "gateway:claude-sonnet-5": "Sonnet 5",
    "custom-api:GLM-5.3": "GLM 5.3",
  };

  assert.equal(getModelDisplayName("gateway", "anthropic/claude-sonnet-5", names), "Sonnet 5");
  assert.equal(getModelDisplayName("CUSTOM-API", "glm-5.3", names), "GLM 5.3");
  assert.equal(getModelDisplayName("gateway", "unknown-model", names), "gateway/unknown-model");
});

test("server rendering shows the latest thinking paragraph without revealing the rest", () => {
  const html = renderToStaticMarkup(React.createElement(
    I18nProvider,
    null,
    React.createElement(ThinkingBlock, {
      block: { type: "thinking", thinking: "Earlier notes.\n\n**Latest** paragraph." },
      blockIndex: 2,
      duration: 3,
    }),
  ));
  assert.match(html, /aria-expanded="false"/);
  assert.match(html, />Latest paragraph\.</);
  assert.doesNotMatch(html, /Earlier notes/);
  assert.match(html, /aria-label="Thinking: /);
  assert.match(html, /3s/);
});

test("renders finished thinking blocks as markdown and the streaming one as plain text", () => {
  const render = (props) => renderToStaticMarkup(React.createElement(I18nProvider, null, React.createElement(ThinkingText, props)));
  const thinking = "**Plan**\n\nthen *this*";
  const finished = render({ text: thinking });
  assert.match(finished, /<strong>Plan<\/strong>/);
  assert.match(finished, /<em>this<\/em>/);
  const streaming = render({ text: thinking, streaming: true });
  assert.match(streaming, /<strong>Plan<\/strong>/);
  assert.match(streaming, />then \*this\*</);
  assert.doesNotMatch(streaming, /<em>/);
});

test("renders a long thinking block in plain pieces", () => {
  const render = (text) => renderToStaticMarkup(React.createElement(ThinkingText, { text }));
  const piecesOf = (thinking) => {
    const content = render(thinking);
    const inner = content.match(/^<div class="chat-thinking-text"><div style="[^"]*">(.*)<\/div><\/div>$/s)[1];
    const pieces = [...inner.matchAll(/<div>([^<]*)<\/div>/g)].map((match) => match[1]);
    assert.equal(pieces.map((piece) => `<div>${piece}</div>`).join(""), inner);
    assert.ok(pieces.length > 1);
    return pieces;
  };

  // The block boundary stands in for the line break at a cut; a line with
  // no break is cut with nothing left out.
  const thinking = "Wait, let me check settings.json again.\n".repeat(2_000);
  assert.equal(piecesOf(thinking).join("\n"), thinking);
  const oneLine = "Wait, let me check settings.json again. ".repeat(2_000);
  assert.equal(piecesOf(oneLine).join(""), oneLine);
});

test("shows deferred thinking previews without loading the full content", () => {
  const html = renderMessage({
    role: "assistant",
    content: [{ type: "thinking", thinking: "Historical first line", deferred: true }],
  });
  assert.match(html, />Historical first line<\/span>/);
  assert.match(html, /aria-expanded="false"/);
});

test("keys an assistant message's blocks by their place, not the entry id", () => {
  // A message of the running turn gets its entry id when the file is read again.
  // A block keyed by it remounted then: open thinking closed, a tool output's
  // scroll went back to the top. ThinkingBlock drops what it loaded for another id.
  const source = ts.createSourceFile("MessageView.tsx", readFileSync(new URL("./MessageView.tsx", import.meta.url), "utf8"), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const keys = [];
  const keyOf = (element) => {
    const key = element.attributes.properties.find((attribute) => ts.isJsxAttribute(attribute) && attribute.name.getText(source) === "key");
    return key?.initializer?.expression?.getText(source);
  };
  // A tool call's BlockView sits in a keyed TranscriptBlock wrapper; the wrapper's key is what React sees.
  (function visit(node) {
    if ((ts.isJsxSelfClosingElement(node) || ts.isJsxOpeningElement(node)) && node.tagName.getText(source) === "BlockView") {
      const wrapper = node.parent;
      const ownKey = keyOf(node);
      const wrapperKey = !ownKey && ts.isJsxElement(wrapper) ? keyOf(wrapper.openingElement) : undefined;
      keys.push(ownKey ?? wrapperKey);
    }
    ts.forEachChild(node, visit);
  })(source);
  assert.deepEqual(keys, ["originalIndex", "originalIndex"]);
});

test("marks only the matched text block after splitting thinking and the final answer", () => {
  const message = {
    role: "assistant",
    content: [
      { type: "thinking", thinking: "" },
      { type: "thinking", thinking: "Thinking about the result" },
      { type: "text", text: "Process text" },
      { type: "toolCall", toolCallId: "read-1", toolName: "read", input: {} },
      { type: "text", text: "First answer" },
      { type: "text", text: "Matched pi-cwd-spark answer" },
    ],
  };
  const { processBlocks, answerBlocks } = splitFinalAssistantBlocks(message);
  for (const index of [2, 4, 5]) {
    const searchBlock = message.content[index];
    for (const content of [processBlocks, answerBlocks]) {
      const html = renderMessage({ ...message, content }, { searchBlock });
      assert.equal((html.match(/data-search-target="true"/g) ?? []).length, content.includes(searchBlock) ? 1 : 0);
      if (content.includes(searchBlock)) {
        assert.match(html, new RegExp(`data-search-target="true"[^>]*>(?:(?!data-message-text)[\\s\\S])*${searchBlock.text}`));
      }
    }
  }
});

test("a call part draws every call's card, finished or not, so a card is one element from call to result", () => {
  const message = {
    role: "assistant",
    provider: "test",
    model: "test",
    content: [
      { type: "toolCall", toolCallId: "finished", toolName: "finished_tool_name", input: {} },
      { type: "toolCall", toolCallId: "running", toolName: "running_tool_name", input: {} },
    ],
  };
  const toolResults = new Map([["finished", { role: "toolResult", toolCallId: "finished", content: [{ type: "text", text: "ok" }], timestamp: 5 }]]);
  const html = renderMessage(message, { tokenDisplay: "text", transcriptPart: { kind: "call", start: 0, end: 2 }, toolResults });
  assert.match(html, /\bfinished_tool_name\b/);
  assert.match(html, /\brunning_tool_name\b/);
});

test("keeps streamed tool input out of collapsed markup while counting it", () => {
  const block = {
    type: "toolCall",
    toolCallId: "call-write-1",
    toolName: "write",
    input: {},
    rawInput: '{"path":"/tmp/file","content":"secret-stream-fragment',
  };
  const html = renderMessage({
    role: "assistant",
    provider: "anthropic",
    model: "claude-test",
    content: [block],
  }, { isStreaming: true });

  assert.match(html, /write/);
  assert.match(html, /\/tmp\/file/);
  assert.doesNotMatch(html, /secret-stream-fragment/);
  assert.equal(getToolCallInputText(block), block.rawInput);
  assert.equal(getTokenEstimateText(block), block.rawInput);
});

test("flow appears as soon as streaming starts and marks the growing output as estimated", () => {
  const message = { role: "assistant", provider: "anthropic", model: "claude-test", content: [] };
  const props = { isStreaming: true, tokenDisplay: "flow" };
  const starting = renderMessage(message, props);
  assert.match(starting, /Token display: anthropic\/claude-test/);
  assert.match(starting, /New input: Not reported/);
  const content = [{ type: "text", text: "A reply still being generated." }];
  const generating = renderMessage({ ...message, content }, props);
  assert.match(generating, /Output: \d+ · Estimated token count while streaming/);
  assert.match(generating, /≈/);
  assert.doesNotMatch(renderMessage({ ...message, content }, { ...props, tokenDisplay: "text" }), /Token display:/);
});

test("renders write tool content as readable file text", () => {
  const block = {
    type: "toolCall",
    toolCallId: "call-write-file",
    toolName: "write",
    input: { path: "src/example.ts", content: "first line\nsecond line\n" },
  };
  clearExpandedToolCalls();
  setToolCallExpanded(block.toolCallId, true);
  try {
    const html = renderMessage({
      role: "assistant",
      provider: "anthropic",
      model: "claude-test",
      content: [block],
    });

    assert.ok(html.includes("src/example.ts"));
    assert.match(html, /first line\nsecond line\n/);
    assert.ok(!html.includes("<table"));
    assert.doesNotMatch(textOf(html), /"content":/);
  } finally {
    clearExpandedToolCalls();
  }
});

test("a write with another argument or an empty file keeps the remaining arguments visible", () => {
  const cases = [
    { id: "call-write-mode", input: { path: "notes.md", content: "text", mode: "append" }, expect: "append" },
    { id: "call-write-empty", input: { path: "empty.txt", content: "" }, expect: "(empty)" },
  ];
  for (const { id, input, expect } of cases) {
    const block = { type: "toolCall", toolCallId: id, toolName: "write", input };
    clearExpandedToolCalls();
    setToolCallExpanded(id, true);
    try {
      const html = renderMessage({ role: "assistant", provider: "anthropic", model: "claude-test", content: [block] });
      assert.ok(textOf(html).includes(expect), id);
      assert.doesNotMatch(textOf(html), /"path":/, id);
    } finally {
      clearExpandedToolCalls();
    }
  }
});

test("expanded file tools highlight the paced source prefix instead of JSON", async (t) => {
  const { loadPrismLanguages } = await jiti.import("@/lib/prism-languages");
  await loadPrismLanguages();
  const code = 'const greeting = "hello";';
  const suffix = JSON.stringify(`${code}\n// unseen tail after the next frame`).slice(1, -1);
  for (const [id, toolName, start] of [
    ["write", "write", '{"path":"a.ts","content":"'],
    ["replace", "edit", '{"path":"a.ts","old_string":"const old = 1;","new_string":"'],
    ["patch", "edit", '{"path":"a.ts","edits":[{"op":"update","diff":"@@\\n-const old = 1;\\n+'],
    ["hashline", "edit", '{"input":"*** Begin Patch\\n[a.ts#ABCD]\\nPUT 1.=1:\\n+'],
    ["apply-patch", "apply_patch", '{"input":"*** Begin Patch\\n*** Update File: a.ts\\n@@\\n+'],
  ]) {
    const block = { type: "toolCall", toolCallId: `paced-${id}`, toolName, input: {}, rawInput: start };
    setToolCallExpanded(block.toolCallId, true);
    t.after(() => setToolCallExpanded(block.toolCallId, false));
    const before = { role: "assistant", provider: "anthropic", model: "claude-test", content: [block] };
    const latest = { ...before, content: [{ ...block, rawInput: `${start}${suffix}` }] };
    const shown = revealStreamingMessage(before, latest, 0.5);
    const html = renderMessage(shown, { isStreaming: true });
    const text = textOf(html);
    assert.match(html, /token keyword[^>]*>const</, id);
    assert.ok(text.includes(code), id);
    assert.doesNotMatch(text, /unseen tail|"path":|"input":|"content":|"edits":|\\n|ABCD/, id);
    if (id === "replace" || id === "patch") assert.match(text, /const old = 1;/, id);
  }
});

test("a streamed write waits for the rest of a split JSON escape but preserves literal backslashes", (t) => {
  const id = "write-escape";
  setToolCallExpanded(id, true);
  t.after(() => setToolCallExpanded(id, false));
  const render = (rawInput) => textOf(renderMessage({
    role: "assistant",
    content: [{ type: "toolCall", toolCallId: id, toolName: "write", input: {}, rawInput }],
  }, { isStreaming: true }));
  const prefix = '{"path":"notes.txt","content":"before ';
  assert.doesNotMatch(render(`${prefix}\\u26`), /\\u26/);
  assert.match(render(`${prefix}\\u2603`), /before ☃/);
  assert.match(render(`${prefix}\\\\`), /before \\/);
});

test("a write to out:// draws as a reply card with its Markdown, and a failed one as a write card", () => {
  const message = {
    role: "assistant",
    content: [{ type: "toolCall", toolCallId: "reply", toolName: "write", input: { path: "out://", content: "**halfway** there" } }],
  };
  const reply = renderMessage(message);
  assert.match(reply, /chat-reply-card/);
  assert.match(reply, /<strong>halfway<\/strong> there/);

  const failed = renderMessage(message, { toolResults: new Map([["reply", { role: "toolResult", toolCallId: "reply", toolName: "write", content: [{ type: "text", text: "out:// is off" }], isError: true }]]) });
  assert.doesNotMatch(failed, /chat-reply-card/);
});

test("an expanded shell call still shows its paced argument prefix", (t) => {
  const block = { type: "toolCall", toolCallId: "paced-bash", toolName: "bash", input: {}, rawInput: '{"command":"printf ' };
  setToolCallExpanded(block.toolCallId, true);
  t.after(() => setToolCallExpanded(block.toolCallId, false));
  const before = { role: "assistant", provider: "anthropic", model: "claude-test", content: [block] };
  const latest = { ...before, content: [{ ...block, rawInput: `${block.rawInput}visible text then unseen tail` }] };
  const shown = revealStreamingMessage(before, latest, 0.5);
  const text = textOf(renderMessage(shown, { isStreaming: true }));
  assert.ok(text.includes(`${block.rawInput}visible text`));
  assert.doesNotMatch(text, /unseen tail/);
});

test("a nested argument keeps the JSON body: a row cannot hold a subtree", () => {
  const block = {
    type: "toolCall",
    toolCallId: "call-mcp-nested",
    toolName: "mcp__issues__search",
    input: { query: "open bugs", filter: { labels: ["bug"], assignee: "me" }, limit: 10 },
  };
  clearExpandedToolCalls();
  setToolCallExpanded(block.toolCallId, true);
  try {
    const html = renderMessage({ role: "assistant", provider: "anthropic", model: "claude-test", content: [block] });
    assert.ok(!html.includes("<table"));
    assert.ok(textOf(html).includes('"filter"'));
    assert.ok(textOf(html).includes('"labels"'));
  } finally {
    clearExpandedToolCalls();
  }
});

test("an edit call shows no table: its arguments are a list of patches", () => {
  const input = {
    path: "src/app/page.tsx",
    edits: [{ oldText: "const a = 1", newText: "const a = 2" }],
  };
  const block = { type: "toolCall", toolCallId: "call-edit-nested", toolName: "edit", input };
  clearExpandedToolCalls();
  setToolCallExpanded(block.toolCallId, true);
  try {
    const html = renderMessage({ role: "assistant", provider: "anthropic", model: "claude-test", content: [block] });
    assert.ok(!html.includes("<table"));
  } finally {
    clearExpandedToolCalls();
  }
});

test("expanded Read, subagent and flat MCP cards retain arguments not shown in their headers", (t) => {
  const cases = [
    { id: "call-read-rows", toolName: "read", input: { path: "lib/tool-fields.ts", offset: 120, limit: 80 }, expect: ["lib/tool-fields.ts", ">offset</td>", ">120</td>", ">limit</td>", ">80</td>"] },
    { id: "call-agent-rows", toolName: "Agent", input: { subagent_type: "Explore", prompt: "Find the parser" }, expect: [">subagent_type</td>", "Find the parser"] },
    { id: "call-mcp-flat-rows", toolName: "mcp__issues__search", input: { query: "open bugs", limit: 10 }, expect: [">query</td>", "open bugs", ">10</td>"] },
  ];
  for (const { id, toolName, input, expect } of cases) {
    const block = { type: "toolCall", toolCallId: id, toolName, input };
    setToolCallExpanded(id, true);
    t.after(() => setToolCallExpanded(id, false));
    const html = renderMessage({ role: "assistant", provider: "anthropic", model: "claude-test", content: [block] });
    assert.ok(html.includes("<table"), id);
    for (const needle of expect) assert.ok(html.includes(needle), `${id}: ${needle}`);
    if (toolName === "read") assert.doesNotMatch(html, />path<\/td>/);
  }
});

test("a long or multi-line value stays inside the card", (t) => {
  const content = Array.from({ length: 40 }, (_, index) => `line ${index}`).join("\n");
  const block = {
    type: "toolCall",
    toolCallId: "call-agent-long",
    toolName: "Agent",
    input: { subagent_type: "a".repeat(200), prompt: content },
  };
  setToolCallExpanded(block.toolCallId, true);
  t.after(() => setToolCallExpanded(block.toolCallId, false));
  const html = renderMessage({ role: "assistant", provider: "anthropic", model: "claude-test", content: [block] });
  // A single-line value wraps in its cell; a value with lines of its own scrolls in a block.
  assert.ok(html.includes("<table"));
  assert.match(html, /overflow-wrap:anywhere/);
  assert.match(html, /calc\(12px \+ var\(--chat-font-size-offset, 0px\)\)/);
  assert.match(html, /max-height:260px/);
  assert.match(html, /overflow:auto/);
  assert.ok(textOf(html).includes("line 39"));
});

test("a deferred completion goes under the mounted task that started it, not its batch siblings", (t) => {
  t.after(clearExpandedToolCalls);
  const call = { type: "toolCall", toolName: "bash", toolCallId: "mounted-tasks", input: { command: "task; task" } };
  const task = (jobId, agentId) => ({ tool: "task", mode: "execute", exitCode: 0, inner: {
    results: [], progress: [{ id: agentId }], async: { type: "task", jobId, state: "running" },
  } });
  const result = {
    role: "toolResult", toolName: "bash", toolCallId: call.toolCallId,
    content: [{ type: "text", text: "Spawned agents" }],
    details: { toolCommands: [task("first-job", "first-agent"), task("other-job", "other-agent")] },
  };
  const notice = {
    role: "custom", customType: "async-result", display: true,
    details: { jobs: [
      { jobId: "shell-job", type: "bash", status: "completed" },
      { jobId: "renamed-job", agentId: "first-agent", type: "task", status: "completed", label: "Find the parser", durationMs: 2300 },
    ] },
    content: `<system-notice>
2 background jobs have completed. Resume your work using the results below.

── Job shell-job (echo) ──
Unrelated shell output
── Job renamed-job (Find the parser) ──
<task-result id="first-agent" agent="explore" status="completed" duration="2.3s">
<output>
**Parser located**
</output>
</task-result>
</system-notice>`,
  };
  const message = { role: "assistant", provider: "test", model: "test", content: [call] };
  const toolResults = new Map([[result.toolCallId, result]]);
  attachDeferredTaskResults(toolResults, [result, notice]);
  setToolCallExpanded("mounted-tasks:cmd:0", true);
  setToolCallExpanded("mounted-tasks:cmd:1", true);
  assert.doesNotMatch(renderMessage(message, { toolResults }), /Parser located/);
  setToolCallExpanded("mounted-tasks:cmd:0:result:renamed-job:0", true);
  const html = renderMessage(message, { toolResults });
  assert.match(html, /explore.*Find the parser.*Completed.*2\.3s.*<strong>Parser located<\/strong>/);
  assert.doesNotMatch(html, /Unrelated shell output|&lt;task-result/);
  setToolCallExpanded("mounted-tasks:cmd:0", false);
  assert.doesNotMatch(renderMessage(message, { toolResults }), /Find the parser|Parser located/);
});

test("an async notice renders each bash job as a bash card, open on its output, beside a collapsed task", (t) => {
  t.after(clearExpandedToolCalls);
  const message = {
    role: "custom", customType: "async-result", display: true, timestamp: 456,
    details: { jobs: [
      { jobId: "build-job", type: "bash", status: "failed", label: "Build", durationMs: 3600 },
      { jobId: "review-job", agentId: "reviewer", type: "task", status: "completed", durationMs: 800 },
    ] },
    content: `<system-notice>
2 background jobs have completed. Resume your work using the results below.

── Job build-job (printf '%s\\n' "$VALUE" && bun run compile) ──
  failure: <missing>
── Job review-job (Review changes) ──
<task-result id="reviewer" agent="review" status="completed" duration="800ms">
<output>
**No issues**
</output>
</task-result>
</system-notice>`,
  };
  setToolCallExpanded("async:456:result:build-job:0", true);
  const html = renderMessage(message);
  assert.match(html, /Background job results/);
  assert.match(textOf(html), /bash.*printf '%s\\n' "\$VALUE"\s+&&\s+bun run compile/s);
  assert.match(textOf(html), /Failed.*3\.6s/);
  assert.match(html, /class="shell-output-line is-error"><span>  failure: &lt;missing&gt;<\/span>/);
  assert.equal(html.match(/failure: &lt;missing&gt;/g)?.length, 1);
  assert.doesNotMatch(html, /<summary>Raw output<\/summary>/);
  assert.match(html, /review.*Review changes.*Completed.*0\.8s/);
  assert.doesNotMatch(html, /<strong>No issues<\/strong>/);
  setToolCallExpanded("async:456:result:review-job:1", true);
  assert.match(renderMessage(message), /<strong>No issues<\/strong>/);
});

test("an async bash job that runs one tool command renders as that tool's card", (t) => {
  t.after(clearExpandedToolCalls);
  const command = "lsp diagnostics --file components/CardBloom.tsx --timeout 20";
  const message = {
    role: "custom", customType: "async-result", display: true, timestamp: 321,
    details: { jobs: [{ jobId: "bg_2", type: "bash", status: "completed", label: command, durationMs: 4200 }] },
    content: `<system-notice>
Background job bg_2 (${command}) has completed.
Resume your work using the result below.
components/CardBloom.tsx: no diagnostics
</system-notice>`,
  };
  setToolCallExpanded("async:321:result:bg_2:0", true);
  const html = renderMessage(message);
  assert.match(textOf(html), /lsp.*diagnostics · components\/CardBloom\.tsx.*4\.2s/);
  assert.doesNotMatch(textOf(html), /--file/);
  assert.match(html, /no diagnostics/);
  const piped = renderMessage({ ...message, content: message.content.replace(`(${command})`, `(${command} | tail -5)`) });
  assert.match(textOf(piped), /bash.*\|\s*tail -5/s);
});

test("a single async job keeps its command and falls back if the report no longer matches", (t) => {
  t.after(clearExpandedToolCalls);
  setToolCallExpanded("async:789:result:test-job:0", true);
  const message = {
    role: "custom", customType: "async-result", display: true, timestamp: 789,
    details: { jobs: [{ jobId: "test-job", type: "bash", status: "completed", label: "Old title" }] },
    content: `<system-notice>
Background job test-job (bun test (unit)) has completed.
Resume your work using the result below.
1 test passed
</system-notice>`,
  };
  const html = renderMessage(message);
  assert.match(textOf(html), /bun test \(unit\)/);
  assert.doesNotMatch(textOf(html), /\$ bun test/);
  assert.match(html, /class="shell-output-line"><span>1 test passed<\/span>/);
  const fallback = renderMessage({ ...message, content: "Legacy result without a job heading" });
  assert.match(fallback, /Legacy result without a job heading/);
  assert.doesNotMatch(fallback, /Background job results/);
});

test("wait shows each task's status and readable output without discarding other jobs' raw output", (t) => {
  t.after(clearExpandedToolCalls);
  const call = { type: "toolCall", toolName: "wait", toolCallId: "wait-tasks", input: {} };
  const result = {
    role: "toolResult", toolName: "wait", toolCallId: call.toolCallId,
    content: [{ type: "text", text: "Non-task console output" }],
    details: { op: "wait", jobs: [
      { id: "review", type: "task", status: "failed", intent: "Review the change", durationMs: 4900, errorText: "Provider timed out" },
      { id: "shell", type: "bash", status: "completed" },
    ] },
  };
  setToolCallExpanded("wait-tasks", true);
  setToolCallExpanded("wait-tasks:result:review:0", true);
  const html = renderMessage({ role: "assistant", provider: "test", model: "test", content: [call] }, {
    toolResults: new Map([[result.toolCallId, result]]),
  });
  assert.match(html, /review.*Review the change.*Failed.*4\.9s.*Provider timed out/);
  assert.match(html, /<summary>Raw output<\/summary>.*Non-task console output/);
});

test("a tool card shows the run time pi recorded, else the timestamps' difference, never a tiny one", () => {
  const block = { type: "toolCall", toolCallId: "call-duration-1", toolName: "bash", arguments: { command: "make" } };
  const message = { role: "assistant", provider: "anthropic", model: "claude-test", content: [block], timestamp: 1_000_000, durationMs: 4_000 };
  const header = (result) => renderMessage(message, { toolResults: new Map([[block.toolCallId, result]]) });
  const result = { role: "toolResult", toolCallId: block.toolCallId, toolName: "bash", content: [], isError: false };
  // pi 1.1 records the execution itself; the timestamps would count the model's 4 s of generation too.
  assert.match(header({ ...result, timestamp: 1_006_400, durationMs: 2_400 }), />2\.4s</);
  // A result saved before pi recorded durations falls back to the timestamps.
  assert.match(header({ ...result, timestamp: 1_006_400 }), />6\.4s</);
  assert.doesNotMatch(header({ ...result, timestamp: 1_006_400, durationMs: 40 }), />\d+\.\ds</);

  assert.equal(formatToolDuration(400), "0.4s");
  assert.equal(formatToolDuration(59_940), "59.9s");
  assert.equal(formatToolDuration(185_000), "3m 5s");
  assert.equal(formatToolDuration(3_725_000), "1h 2m 5s");
});

const COMPLETE_SKILL_EXPANSION = `<skill name="review" location="/skills/review/SKILL.md">
References are relative to /skills/review.

Review the supplied files.
</skill>

src/main.ts`;

test("renders a provider error when the assistant message has no content", () => {
  const html = renderMessage({
    role: "assistant",
    provider: "openai",
    model: "gpt-test",
    content: [],
    stopReason: "error",
    errorMessage: "OpenAI API error (403): <html>request forbidden</html>",
  });

  assert.match(html, /role="alert"/);
  assert.match(html, /Error: OpenAI API error \(403\)/);
  assert.match(html, /&lt;html&gt;request forbidden&lt;\/html&gt;/);
});

test("renders a truncation notice for stopReason length", () => {
  const html = renderMessage({
    role: "assistant",
    provider: "anthropic",
    model: "claude-test",
    content: [{ type: "thinking", thinking: "Long reasoning chain" }],
    stopReason: "length",
  });

  assert.match(html, /role="alert"/);
  assert.match(html, /output limit was reached before an answer/i);
  assert.doesNotMatch(html, /follow-up/i);
});

test("keeps the follow-up hint when a truncated response already has text", () => {
  const html = renderMessage({
    role: "assistant",
    provider: "anthropic",
    model: "claude-test",
    content: [{ type: "text", text: "Partial answer" }],
    stopReason: "length",
  });

  assert.match(html, /Partial answer/);
  assert.match(html, /follow-up/i);
  assert.doesNotMatch(html, /Compact context/);
});

test("offers compaction on an unanswered truncation and keeps its error with the reply", () => {
  let compacted = 0;
  const html = renderMessage({
    role: "assistant",
    provider: "anthropic",
    model: "claude-test",
    content: [],
    stopReason: "length",
  }, {
    onCompact: () => { compacted += 1; },
    compactError: "Summarization failed: generation hit the token cap",
  });

  assert.match(html, /Compact context/);
  assert.match(html, /generation hit the token cap/);
  assert.equal(compacted, 0);
});

test("renders partial assistant content before the provider error", () => {
  const html = renderMessage({
    role: "assistant",
    provider: "openai",
    model: "gpt-test",
    content: [{ type: "text", text: "Partial response" }],
    stopReason: "error",
    errorMessage: "Connection closed",
  });

  assert.match(html, /Partial response/);
  assert.match(html, /Error: Connection closed/);
});

test("renders shell blocks as themed terminal content", (t) => {
  t.after(clearExpandedToolCalls);
  setToolCallExpanded("shell-1", true);
  const html = renderToStaticMarkup(
    React.createElement(
      I18nProvider,
      null,
      React.createElement(MessageView, {
        message: {
          role: "assistant",
          provider: "openai",
          model: "gpt-test",
          content: [{
            type: "toolCall",
            toolCallId: "shell-1",
            toolName: "bash",
            input: { command: "git status --short" },
          }],
        },
        toolResults: new Map([
          ["shell-1", {
            role: "toolResult",
            toolCallId: "shell-1",
            content: [{ type: "text", text: "staged 0, unstaged 1\n M components/MessageView.tsx" }],
          }],
        ]),
      }),
    ),
  );

  assert.match(html, /class="shell-tool-commands"/);
  assert.match(textOf(html), /git status/);
  assert.match(html, /--short/);
  assert.match(html, /Output/);
  assert.match(html, /components\/MessageView\.tsx/);
});

test("a running shell card names the mounted command before output and uses confirmed dispatches when they arrive", () => {
  const toolCallId = "live-mounted";
  const message = { role: "assistant", content: [
    { type: "toolCall", toolCallId, toolName: "bash", input: { command: "lsp diagnostics" } },
  ] };
  const render = (result) => renderMessage(message, { toolResults: new Map([[toolCallId, {
    role: "toolResult", toolCallId, toolName: "bash", content: [], ...result,
  }]]) });
  const running = render({ pendingShellToolName: "lsp", liveTiming: { startedAt: Date.now() } });
  assert.match(running, />lsp<\/span>/);
  assert.doesNotMatch(running, />bash<\/span>/);
  const confirmed = render({
    pendingShellToolName: "lsp",
    details: { toolCommands: [{ tool: "glob", mode: "execute", exitCode: 0 }] },
  });
  assert.match(confirmed, />glob<\/span>/);
  assert.doesNotMatch(confirmed, />lsp<\/span>/);
});

test("shows ordered shell dispatches without assigning shared output to an inner tool", () => {
  const gitnexus = "mcp__gitnexus_impact";
  const output = "Usage: mcp__gitnexus_impact\nshared pipeline output";
  const impact = { target: { name: "root" }, risk: "LOW", summary: { direct: 2 } };
  const details = {
    toolCommands: [
      { tool: gitnexus, mode: "help", exitCode: 0 },
      { tool: "lsp", mode: "execute", exitCode: 0, args: { action: "references", file: "src/main.ts", line: 9, symbol: "root" }, inner: { serverName: "tsserver" } },
      {
        tool: gitnexus, mode: "execute", exitCode: 0, args: { direction: "upstream" },
        inner: { serverName: "gitnexus", mcpToolName: "impact", rawContent: [{ type: "text", text: `${JSON.stringify(impact)}\n\n---\n**Next:** review callers` }] },
      },
    ],
  };
  const render = () => renderMessage(
    { role: "assistant", content: [{ type: "toolCall", toolCallId: "shell", toolName: "bash", input: { command: `${gitnexus} --help; lsp references; ${gitnexus} upstream | head` } }] },
    { toolResults: new Map([["shell", { role: "toolResult", content: [{ type: "text", text: output }], details }]]) },
  );
  const html = render();

  const help = html.indexOf(">Help</span>");
  const references = html.indexOf(">references · src/main.ts:9 · root</span>");
  const gitnexusResult = html.indexOf(">root · Risk: LOW · Direct callers: 2</span>");
  assert.ok(help !== -1 && help < references && references < gitnexusResult);
  assert.match(html, />tsserver<\/span>/);
  assert.equal(html.match(/<button type="button" aria-expanded="false"/g)?.length, 4);
  assert.doesNotMatch(html, /--help;|shared pipeline output|>direction<\/td>/);
  setToolCallExpanded("shell:cmd:2", true);
  setToolCallExpanded("shell", true);
  try {
    const expanded = render();
    assert.match(expanded, />direction<\/td>.*>upstream<\/td>/);
    assert.match(expanded, /title="mcp__gitnexus_impact"[^>]*><span[^>]*>gitnexus\/<\/span>impact<\/span>/);
    assert.equal(expanded.match(/shared pipeline output/g)?.length, 1);
    assert.doesNotMatch(expanded, /--help;/);
  } finally {
    setToolCallExpanded("shell:cmd:2", false);
    setToolCallExpanded("shell", false);
  }
});

test("a single help card discloses help output, never the bash command", () => {
  const render = () => renderMessage(
    { role: "assistant", content: [{ type: "toolCall", toolCallId: "help", toolName: "bash", input: { command: "lsp --help" } }] },
    { toolResults: new Map([["help", { role: "toolResult", content: [{ type: "text", text: "List language servers" }], details: { toolCommands: [{ tool: "lsp", mode: "help", exitCode: 0 }] } }]]) },
  );
  assert.doesNotMatch(render(), /--help|List language servers/);
  setToolCallExpanded("help", true);
  try {
    const html = render();
    assert.match(html, /aria-expanded="true"[^>]*>.*List language servers/);
    assert.doesNotMatch(html, /--help/);
  } finally {
    setToolCallExpanded("help", false);
  }
});

test("shows a memory result summary without requiring the tool card to be opened", () => {
  const html = renderMessage(
    { role: "assistant", content: [{ type: "toolCall", toolCallId: "memory", toolName: "retain", input: { items: [{ content: "a preference" }] } }] },
    { toolResults: new Map([["memory", { role: "toolResult", content: [{ type: "text", text: "Raw memory response" }], details: { count: 2 } }]]) },
  );
  assert.match(html, />Stored: 2<\/span>/);
  assert.doesNotMatch(html, /Raw memory response/);
});

test("uses i/title in the standard header for grep, read, write, glob, and eval blocks", () => {
  const cases = [
    ["read", "i", "Verifico bridge startSessionReplay e campionamento", { i: "Verifico bridge startSessionReplay e campionamento", path: "lib/main.dart" }, "lib/main.dart"],
    ["grep", "i", "Individuo avvio e stop del session replay", { i: "Individuo avvio e stop del session replay", path: "lib/main.dart" }, "lib/main.dart"],
    ["write", "i", "Individuo simbolo Main dell'app Flutter", { i: "Individuo simbolo Main dell'app Flutter", path: "lib/main.dart" }, "lib/main.dart"],
    ["glob", "i", "Individuo componenti TypeScript", { i: "Individuo componenti TypeScript", path: "components/**/*.tsx" }, "components/**/*.tsx"],
    ["eval", "title", "Valuto il risultato del parser", { title: "Valuto il risultato del parser", code: "return 42" }, "return 42"],
  ];

  for (const [toolName, property, preview, input, fallback] of cases) {
    const html = renderMessage({
      role: "assistant",
      provider: "openai",
      model: "gpt-test",
      content: [{
        type: "toolCall",
        toolCallId: `${toolName}-preview`,
        toolName,
        input,
      }],
    });

    const renderedPreview = preview.replaceAll("'", "&#x27;");
    const previewPosition = html.indexOf(renderedPreview);
    const toolPosition = html.indexOf(`>${toolName}</span>`);
    assert.ok(previewPosition > toolPosition, `expected ${property} from ${toolName} in the standard header`);
    assert.doesNotMatch(html, /class="tool-intent-preview"/);
    if (toolName === "glob") assert.ok(html.includes(`${renderedPreview} · ${fallback}`));
    else assert.ok(!html.includes(fallback), `expected ${toolName} fallback to stay out of the header`);
  }
});

test("an eval block without a title shows the first line of its code in the header", () => {
  const render = (input) => renderMessage({
    role: "assistant",
    content: [{ type: "toolCall", toolCallId: "eval-untitled", toolName: "eval", input }],
  });
  const header = render({ language: "py", code: "\n  import re  \nprint(1)" });
  assert.ok(header.indexOf("import re") > header.indexOf(">eval</span>"), "first non-blank code line labels the card");
  assert.ok(!header.includes("print(1)"), "later lines stay out of the header");
  assert.ok(render({ language: "py", title: "Parse it", code: "import re" }).includes("Parse it"));
  assert.ok(!render({ language: "py", title: "Parse it", code: "import re" }).includes("import re"), "an explicit title wins");
});

test("glob moves its search scope and flags into the header for direct and mounted calls", (t) => {
  const args = { path: "src", pattern: "**/*.ts", hidden: false, gitignore: false, limit: 12 };
  for (const mounted of [false, true]) {
    const id = mounted ? "mounted-glob-badges" : "direct-glob-badges";
    setToolCallExpanded(id, true);
    t.after(() => setToolCallExpanded(id, false));
    const html = renderMessage({ role: "assistant", content: [{
      type: "toolCall", toolCallId: id, toolName: mounted ? "bash" : "glob",
      input: mounted ? { command: "glob" } : args,
    }] }, { toolResults: new Map([[id, {
      role: "toolResult", content: [{ type: "text", text: "src/main.ts" }],
      details: mounted ? { toolCommands: [{ tool: "glob", mode: "execute", exitCode: 0, args }] } : undefined,
    }]]) });
    const header = /<button[^>]*aria-expanded="true"[^>]*>(.*?)<\/button>/s.exec(html)?.[1] ?? "";
    assert.match(header, />src · \*\*\/\*\.ts<\/span>/);
    assert.match(header, /data-state="off"[^>]*aria-label="Exclude hidden files\."><svg/);
    assert.match(header, /data-state="off"[^>]*aria-label="Do not use gitignore rules\."><svg/);
    assert.match(header, /title="Return up to 12 matches\.">≤ 12<\/span>/);
    assert.match(html, /src\/main\.ts/);
    assert.doesNotMatch(html, /<table\b/);
  }
});

test("task badges distinguish a single isolation request from a mixed batch", (t) => {
  const id = "task-isolation-flags";
  setToolCallExpanded(id, true);
  t.after(() => setToolCallExpanded(id, false));
  const render = (input) => renderMessage({ role: "assistant", content: [
    { type: "toolCall", toolCallId: id, toolName: "task", input },
  ] });
  const isolated = render({ task: "Check the parser", isolated: true });
  assert.match(isolated, /data-state="on"[^>]*aria-label="Request an isolated worktree for this task\."><svg/);
  assert.doesNotMatch(isolated, />isolated<\/td>/);
  assert.match(render({ task: "Check the parser" }), /data-state="off"[^>]*aria-label="Run this task in the shared checkout\."/);
  const batch = render({ context: "Parser", tasks: [
    { task: "Check imports", isolated: true },
    { task: "Check comments", isolated: true },
    { task: "Check exports" },
    { task: "Check syntax", isolated: null },
  ] });
  assert.match(batch, /data-state="on"[^>]*aria-label="Batch tasks requesting an isolated worktree: 2\."><svg/);
  assert.match(batch, /data-state="off"[^>]*aria-label="Batch tasks using the shared checkout: 1\."><svg/);
  assert.match(batch, /class="tool-card-badge" title="Batch tasks with an invalid null isolation flag: 1\."/);
});

test("browser open badges show explicit overrides without assuming the retained tab mode", (t) => {
  const id = "browser-open-flags";
  setToolCallExpanded(id, true);
  t.after(() => setToolCallExpanded(id, false));
  const render = (input) => renderMessage({ role: "assistant", content: [
    { type: "toolCall", toolCallId: id, toolName: "browser", input },
  ] });
  const explicit = render({ action: "open", name: "docs", headed: false, persist: true });
  assert.match(explicit, /data-state="off"[^>]*aria-label="Request a headless browser\."><svg/);
  assert.match(explicit, /data-state="on"[^>]*aria-label="Keep this browser tab open\."><svg/);
  assert.doesNotMatch(explicit, />(?:headed|persist)<\/td>/);
  assert.doesNotMatch(render({ action: "open", name: "docs" }), /class="tool-card-badge"/);
  assert.match(render({ action: "open", headed: null }), /class="tool-card-badge" title="headed: This flag takes true or false, not null\."/);
});

test("ast_grep, ast_edit, debug and browser put their subject in the header, not grep's flags", () => {
  const title = (toolName, input) => textOf(renderMessage({ role: "assistant", content: [
    { type: "toolCall", toolCallId: `title-${toolName}`, toolName, input },
  ] }));
  const astGrep = title("ast_grep", { pat: "getToolPreview($$$A)", path: "components" });
  assert.match(astGrep, /getToolPreview\(\$\$\$A\)/);
  const badges = renderMessage({ role: "assistant", content: [{ type: "toolCall", toolCallId: "ag", toolName: "ast_grep", input: { pat: "x" } }] }).match(/class="tool-card-badge"/g) ?? [];
  assert.equal(badges.length, 1, "only the skip badge: no regex case or gitignore flags on a structural search");
  assert.match(title("ast_edit", { ops: [{ pat: "foo($A)", out: "bar($A)" }, { pat: "baz" }], paths: ["lib"] }), /foo\(\$A\) · baz/);
  assert.match(title("debug", { action: "set_breakpoint", file: "a.c", line: 12 }), /set_breakpoint · a\.c:12/);
  assert.match(title("debug", { action: "launch", program: "/tmp/a.out" }), /launch · \/tmp\/a\.out/);
  assert.match(title("browser", { action: "click", selector: "#go" }), /click · #go/);
});

test("shows an operation icon beside every standard tool label", () => {
  const cases = [
    ["read", "read", "var(--accent)"],
    ["write", "write", "var(--warning)"],
    ["glob", "glob", "var(--accent-hover)"],
    ["grep", "grep", "var(--accent)"],
    ["edit", "edit", "var(--warning)"],
    ["eval", "eval", "var(--accent-hover)"],
    ["functions.task", "task", "var(--accent)"],
    ["lsp", "lsp", "var(--accent)"],
    ["retain", "retain", "var(--warning)"],
    ["recall", "recall", "var(--accent)"],
    ["reflect", "reflect", "var(--accent-hover)"],
    ["memory_edit", "memory_edit", "var(--warning)"],
    ["mcp__docs__search", "mcp", "var(--accent-hover)"],
    ["mcp__gitnexus_impact", "gitnexus-impact", "var(--accent)"],
    ["impact", "gitnexus-impact", "var(--accent)"],
    ["changes", "changes", "var(--warning)"],
    ["runtests", "runtests", "var(--success)"],
    ["typecheck", "typecheck", "var(--accent)"],
    ["gitshow", "gitshow", "var(--accent-hover)"],
    ["upstream", "upstream", "var(--accent-hover)"],
    ["wait", "wait", "var(--warning)"],
    ["ask", "ask", "var(--accent)"],
    ["github", "github", "var(--text-muted)"],
    ["debug", "debug", "var(--accent-hover)"],
    ["unknown_tool", "generic", "var(--text-dim)"],
  ];

  for (const [toolName, iconKind, themeColor] of cases) {
    const html = renderMessage({
      role: "assistant",
      provider: "openai",
      model: "gpt-test",
      content: [{
        type: "toolCall",
        toolCallId: `${toolName}-icon`,
        toolName,
        input: {},
      }],
    });

    const iconPosition = html.indexOf(`data-tool-icon="${iconKind}"`);
    const iconEnd = html.indexOf(">", iconPosition);
    const toolPosition = html.indexOf(`>${toolName}</span>`);
    assert.ok(iconPosition >= 0, `expected ${iconKind} icon for ${toolName}`);
    assert.ok(html.slice(iconPosition, iconEnd).includes(`color:${themeColor}`), `expected ${toolName} icon to use ${themeColor}`);
    assert.ok(iconPosition < toolPosition, `expected ${iconKind} icon before ${toolName}`);
  }
});

test("mounted GitNexus impact uses the impact glyph when the SDK name has a suffix", () => {
  const html = renderMessage(
    { role: "assistant", content: [{ type: "toolCall", toolCallId: "impact", toolName: "bash", input: {} }] },
    { toolResults: new Map([["impact", {
      role: "toolResult",
      content: [],
      isError: true,
      details: { toolCommands: [{
        tool: "mcp__gitnexus__impact_6b8ae1c0",
        mode: "execute",
        exitCode: 1,
        inner: { serverName: "gitnexus", mcpToolName: "impact" },
      }] },
    }]]) },
  );
  assert.match(html, /data-tool-icon="gitnexus-impact" style="[^"]*color:var\(--danger\)"/);
});


test("renders every todo task in an integrated checklist", (t) => {
  t.after(clearExpandedToolCalls);
  setToolCallExpanded("todo-1", true);
  const html = renderToStaticMarkup(
    React.createElement(
      I18nProvider,
      null,
      React.createElement(MessageView, {
        message: {
          role: "assistant",
          provider: "openai",
          model: "gpt-test",
          content: [{
            type: "toolCall",
            toolCallId: "todo-1",
            toolName: "todo",
            input: {
              list: [{
                phase: "Implementation",
                items: ["First task", "Second task", "Third task", "Fourth task"],
              }],
            },
          }],
        },
        toolResults: new Map([
          ["todo-1", {
            role: "toolResult",
            toolCallId: "todo-1",
            details: {
              phases: [{
                name: "Implementation",
                tasks: [
                  { content: "First task", status: "completed" },
                  { content: "Second task", status: "completed" },
                  { content: "Third task", status: "in_progress" },
                  { content: "Fourth task", status: "pending" },
                ],
              }],
            },
            content: [],
          }],
        ]),
      }),
    ),
  );

  assert.match(html, /class="todo-checklist-preview"/);
  assert.match(html, /Todo 4 tasks/);
  assert.match(html, /First task/);
  assert.match(html, /Second task/);
  assert.match(html, /Third task/);
  assert.match(html, /Fourth task/);
  assert.doesNotMatch(html, /… 1/);
});

test("a todo update card is titled by the task it changes and expands to the whole list", (t) => {
  t.after(clearExpandedToolCalls);
  setToolCallExpanded("todo-2", true);
  const html = renderToStaticMarkup(
    React.createElement(
      I18nProvider,
      null,
      React.createElement(MessageView, {
        message: {
          role: "assistant",
          provider: "openai",
          model: "gpt-test",
          content: [{ type: "toolCall", toolCallId: "todo-2", toolName: "todo", input: { op: "done", task: "First task" } }],
        },
        toolResults: new Map([
          ["todo-2", {
            role: "toolResult",
            toolCallId: "todo-2",
            details: {
              phases: [{ name: "Implementation", tasks: [{ content: "First task", status: "completed" }, { content: "Second task", status: "pending" }] }],
            },
            content: [],
          }],
        ]),
      }),
    ),
  );

  assert.match(html, /✓\u00a0First task/);
  assert.match(html, /1\/2/);
  assert.match(html, /Second task/);
});

test("marks persisted assistant messages with their source entry", () => {
  const html = renderMessage({
    role: "assistant",
    provider: "openai",
    model: "gpt-test",
    content: [{ type: "text", text: "Select this response" }],
  }, { entryId: "assistant-entry" });

  assert.match(html, /data-message-role="assistant"/);
  assert.match(html, /data-entry-id="assistant-entry"/);
});

test("only a streaming reply that reads as final carries the follow stop", () => {
  const reply = (content, options) => renderMessage({ role: "assistant", provider: "openai", model: "gpt-test", content }, options);
  const text = [{ type: "text", text: "An answer" }];
  assert.match(reply(text, { isStreaming: true }), /data-follow-stop=""/);
  assert.doesNotMatch(reply(text), /data-follow-stop/);
  assert.doesNotMatch(reply([...text, { type: "toolCall", toolCallId: "t", toolName: "read", input: {} }], { isStreaming: true }), /data-follow-stop/);
});

test("renders a complete SDK skill expansion as a compact command", () => {
  const html = renderMessage({
    role: "user",
    content: COMPLETE_SKILL_EXPANSION,
  });

  assert.match(html, /\/skill:review/);
  assert.match(html, /src\/main\.ts/);
  assert.match(html, /aria-expanded="false"/);
  assert.doesNotMatch(html, /Review the supplied files/);
});

test("does not collapse incomplete skill-looking user text", () => {
  const html = renderMessage({
    role: "user",
    content: '<skill name="review" location="/skills/review/SKILL.md">\nordinary user text',
  });

  assert.match(html, /ordinary user text/);
  assert.doesNotMatch(html, /aria-expanded/);
});

test("shows every line of pasted plain text in a user message", () => {
  const lines = [
    "第1题（看门狗）",
    "嵌入式系统中，看门狗（WatchDog）的基本工作原理是（ ）",
    "A. 监控系统温度，过热时自动降频",
    "B. 计数器自动计数，程序定期将其重置；若程序跑飞计数器溢出，则系统复位重启",
  ];
  const expected = `<p>${lines.join("<br/>")}</p>`;

  for (const lineEnding of ["\n", "\r\n", "\r"]) {
    const html = renderMessage({ role: "user", content: lines.join(lineEnding) });
    assert.ok(html.includes(expected), JSON.stringify(lineEnding));
    assert.doesNotMatch(html, /\r/);
  }

  const listHtml = renderMessage({
    role: "user",
    content: [{ type: "text", text: "1. 看门狗的原理是（ ）\nA. 监控温度\nB. 计数器" }],
  });
  assert.match(listHtml, /<li>看门狗的原理是（ ）<br\/>A\. 监控温度<br\/>B\. 计数器<\/li>/);
});

test("keeps assistant soft line breaks as Markdown paragraphs", () => {
  const html = renderMessage({ role: "assistant", content: [{ type: "text", text: "one\ntwo" }] });

  assert.match(html, /<p>one\ntwo<\/p>/);
  assert.doesNotMatch(html, /<br/);
});

test("renders lone carriage returns in compact command arguments as line breaks", () => {
  const html = renderMessage({
    role: "user",
    content: COMPLETE_SKILL_EXPANSION.replace("src/main.ts", "src/main.ts\rsrc/app.ts"),
  });

  assert.match(html, /\/skill:review/);
  assert.match(html, /src\/main\.ts\nsrc\/app\.ts/);
  assert.doesNotMatch(html, /\r/);
});

test("keeps attached images when restoring a compact command for editing", () => {
  const image = {
    type: "image",
    source: { type: "base64", media_type: "image/png", data: "QUJDRA==" },
  };
  const restored = replaceUserMessageText({
    role: "user",
    content: [{ type: "text", text: COMPLETE_SKILL_EXPANSION }, image],
  }, "/skill:review src/main.ts");

  assert.deepEqual(restored.content, [
    { type: "text", text: "/skill:review src/main.ts" },
    image,
  ]);
});

test("renders user-message images as buttons that open a larger preview", () => {
  const html = renderMessage({
    role: "user",
    content: [
      { type: "text", text: "inspect this" },
      { type: "image", data: "YWJj", mimeType: "image/png" },
    ],
    timestamp: Date.now(),
  });

  assert.match(html, /<button[^>]+aria-label="Preview image"[^>]*>/);
  assert.match(html, /<img[^>]+src="data:image\/png;base64,YWJj"/);
});

test("marks apply_patch returned failures as errors even when isError is unset", () => {
  const block = {
    type: "toolCall",
    toolCallId: "call-patch-1",
    toolName: "apply_patch",
    input: {
      input: "*** Begin Patch\n*** Update File: src/a.ts\n-old\n+new\n*** End Patch",
    },
  };
  const failed = {
    role: "toolResult",
    toolCallId: block.toolCallId,
    content: [{ type: "text", text: "apply_patch failed.\nRecovery: MUST read src/a.ts before retrying." }],
    details: {
      result: { appliedFiles: [], failures: [{ filePath: "src/a.ts", message: "context mismatch" }] },
    },
  };
  const html = renderMessage({
    role: "assistant",
    provider: "openai",
    model: "gpt-test",
    content: [block],
  }, { toolResults: new Map([[block.toolCallId, failed]]) });

  assert.match(html, /border:1px solid rgba\(248,113,113,0\.45\)/);
  assert.match(html, />apply_patch</);
  assert.doesNotMatch(html, /border:1px solid rgba\(34,197,94,0\.25\)/);
});

test("collapses a displayed custom message from its header alone", () => {
  const custom = (props) => renderMessage({
    role: "custom",
    customType: "extension",
    display: true,
    timestamp: Date.now(),
    ...props,
  });
  // The header is the card's first button and the only one holding the title.
  const header = (html) => html.slice(0, html.indexOf("</button>"));

  // The header is the toggle, so a message with no `details` can collapse too.
  const shown = custom({ content: [{ type: "text", text: "a message with no details" }] });
  assert.match(header(shown), /aria-expanded="true"/);
  assert.match(header(shown), />extension</);
  // The footer is for details only; it is not a second way to collapse.
  assert.doesNotMatch(shown, /Show details|Hide details/);

  // It starts expanded, as pi's TUI draws a displayed custom message in full.
  assert.match(shown, /a message with no details/);
  // A message with no text (images only) can collapse too.
  assert.match(header(custom({ content: [] })), /aria-expanded="true"/);

  // A message that does carry details keeps that button, for its details.
  assert.match(
    custom({ content: [{ type: "text", text: "a message with details" }], details: { files: ["a.ts"] } }),
    /Show details/,
  );
});

test("renders custom-message images as buttons that open a larger preview", () => {
  const html = renderMessage({
    role: "custom",
    customType: "extension",
    content: [{ type: "image", data: "YWJj", mimeType: "image/png" }],
    timestamp: Date.now(),
  });

  assert.match(html, /<button[^>]+aria-label="Preview image"[^>]*>/);
  assert.match(html, /<img[^>]+src="data:image\/png;base64,YWJj"/);
});

test("shows tool-result images while the tool details stay collapsed", () => {
  const block = {
    type: "toolCall",
    toolCallId: "call-shot-1",
    toolName: "page_screenshot",
    input: { tabId: 7 },
  };
  const result = {
    role: "toolResult",
    toolCallId: block.toolCallId,
    content: [
      { type: "text", text: "captured-1280x720" },
      { type: "image", data: "YWJj", mimeType: "image/png" },
    ],
  };
  const html = renderMessage({
    role: "assistant",
    provider: "anthropic",
    model: "claude-test",
    content: [block],
  }, { toolResults: new Map([[block.toolCallId, result]]) });

  assert.match(html, /<button[^>]+aria-label="Preview image"[^>]*>/);
  assert.match(html, /<img[^>]+src="data:image\/png;base64,YWJj"/);
  assert.doesNotMatch(html, /captured-1280x720/);
  assert.doesNotMatch(html, /"tabId"/);
});

test("uses the unanswered truncation notice for an empty length reply", () => {
  // A nearly full context can clamp the output so far that nothing, not even
  // thinking, comes back; the notice must not blame thinking alone.
  const html = renderMessage({
    role: "assistant",
    provider: "anthropic",
    model: "claude-test",
    content: [],
    stopReason: "length",
  });

  assert.match(html, /output limit was reached before an answer/i);
  assert.match(html, /nearly full context/i);
  assert.doesNotMatch(html, /follow-up/i);
});

function textOf(html) {
  return html.replace(/<[^>]+>/g, "").replace(/&quot;/g, "\"").replace(/&amp;/g, "&").replace(/&#x27;/g, "'");
}

function codemodeCall(toolCallId, code) {
  return { type: "toolCall", toolCallId, toolName: "codemode", input: { code } };
}

function renderCodemode(block, result) {
  return renderMessage({
    role: "assistant",
    provider: "anthropic",
    model: "claude-test",
    content: [block],
  }, { toolResults: new Map(result ? [[block.toolCallId, result]] : []) });
}

const CODEMODE_SCRIPT = "// @options: {\"timeoutMs\": 5000}\nconst files = await tools.ls({ path: \".\" });\nreturn files.length;";

test("collapses a codemode call to its first script line and call count", (t) => {
  const block = codemodeCall("call-codemode-collapsed", CODEMODE_SCRIPT);
  t.after(() => setToolCallExpanded(block.toolCallId, false));
  const html = renderCodemode(block, {
    role: "toolResult",
    toolCallId: block.toolCallId,
    content: [{ type: "text", text: "Script completed\nWall time 0.1 seconds\nOutput:\n" }, { type: "text", text: "3" }],
    details: {
      calls: [
        { id: "call-codemode-collapsed/1", name: "ls", args: "{\"path\":\".\"}", status: "ok", durationMs: 4 },
        { id: "call-codemode-collapsed/2", name: "read", args: "{\"path\":\"a\"}", status: "ok", durationMs: 2 },
      ],
    },
  });
  const text = textOf(html);
  assert.match(text, /codemode/);
  assert.match(text, /const files = await tools\.ls\(\{ path: "\." \}\);/);
  assert.match(text, /2 calls/);
  assert.doesNotMatch(text, /@options/);
  assert.doesNotMatch(text, /"code"/);
  assert.doesNotMatch(text, /Tool calls/);
});

test("expands a codemode call into its script, its calls, and the output without the header", (t) => {
  const block = codemodeCall("call-codemode-expanded", CODEMODE_SCRIPT);
  setToolCallExpanded(block.toolCallId, true);
  t.after(() => setToolCallExpanded(block.toolCallId, false));
  const calls = Array.from({ length: 23 }, (_, index) => ({
    id: `call-codemode-expanded/${index + 1}`,
    name: index === 22 ? "bash" : "read",
    args: `{"path":"file-${index + 1}"}`,
    status: index === 22 ? "error" : "ok",
    durationMs: 1500,
    ...(index === 22 ? { error: "exit code 2" } : {}),
  }));
  calls.push(
    { id: "call-codemode-expanded/24", name: "models.classify", args: "", status: "ok", cost: 0.004 },
    { id: "call-codemode-expanded/25", name: "models.classify", args: "", status: "ok", cost: 0.006 },
  );
  const html = renderCodemode(block, {
    role: "toolResult",
    toolCallId: block.toolCallId,
    isError: true,
    content: [
      { type: "text", text: "Script failed\nWall time 4.2 seconds\nOutput:\n" },
      { type: "text", text: "Script error:\nError: exit code 2" },
    ],
    details: { calls },
  });
  const text = textOf(html);

  // The script stays in the tool input box, not a markdown code block.
  assert.doesNotMatch(html, /markdown-code-block/);
  assert.equal(textOf(html.match(/<pre[^>]*>([\s\S]*?)<\/pre>/)[1]), CODEMODE_SCRIPT);
  assert.match(text, /Tool calls/);
  assert.match(text, /Show 5 earlier calls/);
  // The newest 20 of 25 calls are listed; the 5 oldest are folded.
  assert.doesNotMatch(text, /"file-5"/);
  assert.match(text, /"file-6"/);
  assert.match(text, /bash\{"path":"file-23"\}1\.5s/);
  assert.match(text, /exit code 2/);
  assert.match(html, /aria-label="Failed"/);
  assert.match(text, /Model calls: \$0\.01/);
  assert.match(text, /Script error:\nError: exit code 2/);
  assert.doesNotMatch(text, /Wall time/);
  assert.doesNotMatch(text, /"code":/);
});

test("shows a running script's calls without an empty output", (t) => {
  const block = codemodeCall("call-codemode-running", "await tools.read({ path: \"a\" })");
  setToolCallExpanded(block.toolCallId, true);
  t.after(() => setToolCallExpanded(block.toolCallId, false));
  const html = renderCodemode(block, {
    role: "toolResult",
    toolCallId: block.toolCallId,
    content: [],
    details: {
      calls: [{ id: "call-codemode-running/201", name: "read", args: "{\"path\":\"a\"}", status: "running" }],
      omittedCalls: 200,
    },
  });
  const text = textOf(html);
  assert.match(text, /201 calls/);
  assert.match(text, /200 earlier calls not shown/);
  assert.match(html, /aria-label="Running"/);
  assert.doesNotMatch(text, /No output/i);
});

test("a codemode call with no script or streaming input falls back to a plain body", (t) => {
  const streaming = { ...codemodeCall("call-codemode-streaming", ""), input: {}, rawInput: "{\"code\":\"const secret" };
  setToolCallExpanded(streaming.toolCallId, true);
  t.after(() => setToolCallExpanded(streaming.toolCallId, false));
  const streamingText = textOf(renderCodemode(streaming));
  assert.match(streamingText, /Generating parameters/);
  assert.match(streamingText, /\{"code":"const secret/);
  assert.doesNotMatch(streamingText, /Tool calls/);

  const other = { type: "toolCall", toolCallId: "call-codemode-other", toolName: "codemode", input: { script: "x" } };
  setToolCallExpanded(other.toolCallId, true);
  t.after(() => setToolCallExpanded(other.toolCallId, false));
  // An argument this view does not understand is still an argument: no script box,
  // but the flat row shows it.
  const otherHtml = renderCodemode(other);
  assert.match(otherHtml, /<table/);
  assert.match(otherHtml, />x<\/td>/);
  assert.doesNotMatch(textOf(otherHtml), /"script": "x"/);
});

test("labels an MCP call server/tool and preserves a JSON result", (t) => {
  const block = {
    type: "toolCall",
    toolCallId: "call-mcp-1",
    toolName: "mcp__docs_v2__search",
    input: { query: "codemode" },
  };
  setToolCallExpanded(block.toolCallId, true);
  t.after(() => setToolCallExpanded(block.toolCallId, false));
  const html = renderMessage({
    role: "assistant",
    provider: "anthropic",
    model: "claude-test",
    content: [block],
  }, {
    toolResults: new Map([[block.toolCallId, {
      role: "toolResult",
      toolCallId: block.toolCallId,
      content: [{ type: "text", text: "{\"hits\":[{\"title\":\"Code mode\"}]}" }],
      details: { server: "docs.v2", tool: "search" },
    }]]),
  });
  const text = textOf(html);
  assert.match(text, /docs\.v2\/search/);
  assert.match(html, /title="mcp__docs_v2__search"/);
  assert.match(text, /\{"hits":\[\{"title":"Code mode"\}\]\}/);
});

test("keeps the registered name where no result names the server and tool", (t) => {
  // Sanitizing maps docs.v2/search.pages and docs_v2/search_pages to one name, so it is not split.
  const block = { type: "toolCall", toolCallId: "call-mcp-running", toolName: "mcp__docs_v2__search_pages", input: {} };
  const running = textOf(renderMessage({
    role: "assistant",
    provider: "anthropic",
    model: "claude-test",
    content: [block],
  }, { toolResults: new Map() }));
  assert.match(running, /mcp__docs_v2__search_pages/);
  assert.doesNotMatch(running, /docs_v2\//);

  // A codemode script's calls carry only that name, which is also what the script calls.
  const script = codemodeCall("call-codemode-mcp", "await tools.mcp__docs_v2__search_pages({})");
  setToolCallExpanded(script.toolCallId, true);
  t.after(() => setToolCallExpanded(script.toolCallId, false));
  const html = renderCodemode(script, {
    role: "toolResult",
    toolCallId: script.toolCallId,
    content: [{ type: "text", text: "Script completed\nWall time 0.1 seconds\nOutput:\n" }],
    details: { calls: [{ id: "call-codemode-mcp/1", name: "mcp__docs_v2__search_pages", args: "{}", status: "ok" }] },
  });
  assert.match(textOf(html), /mcp__docs_v2__search_pages\{\}/);
});

test("collapses the compaction summary to its title and token count, as pi's TUI does", () => {
  const summary = "## Goal\n\nShip the parser fix.\n\n<read-files>\nlib/read.ts\n</read-files>\n\n<modified-files>\nlib/changed.ts\n</modified-files>";
  const message = {
    role: "custom",
    customType: "compaction",
    content: summary,
    display: true,
    details: { tokensBefore: 123456, firstKeptEntryId: "kept0001" },
  };
  const html = renderMessage(message);

  assert.match(html, /<button type="button" aria-expanded="false" title="Expand"/);
  assert.match(html, /Conversation compacted/);
  assert.ok(html.includes(`Compacted from ${(123456).toLocaleString()} tokens`));
  assert.doesNotMatch(html, /Ship the parser fix|following summary|File context|lib\/read\.ts|lib\/changed\.ts/);
  assert.doesNotMatch(renderMessage({ ...message, details: undefined }), /Compacted from/);
  const rich = renderMessage({ ...message, details: { ...message.details, tokensAfter: 4567, method: "handoff", warning: "Freed too little context" } });
  assert.ok(rich.includes(`Compacted from ${(123456).toLocaleString()} to ${(4567).toLocaleString()} tokens`));
  assert.match(rich, /handoff/);
  assert.match(rich, /role="alert"[^>]*>Freed too little context/);
  assert.doesNotMatch(html, /role="alert"/);

  // What the toggle reveals.
  const details = renderToStaticMarkup(React.createElement(
    I18nProvider,
    null,
    React.createElement(CompactionSummaryDetails, { summary }),
  ));
  assert.match(details, /following summary/);
  assert.match(details, /Ship the parser fix/);
  assert.match(details, /File context: 1 read, 1 modified/);
  assert.match(details, /lib\/read\.ts/);
  assert.match(details, /lib\/changed\.ts/);
});

// ── A tool card's patch: two columns where there is room, one where there is not ──

const EDIT_PATCH = `--- a/src/demo.ts
+++ b/src/demo.ts
@@ -10,3 +10,3 @@
 const keep = true;
-const value = "old";
+const value = "new";
done();
`;

const TWO_COLUMN_GRID = "grid-template-columns:minmax(0, 1fr) minmax(0, 1fr)";

function renderPatchFiles(files, layout) {
  return renderToStaticMarkup(
    React.createElement(I18nProvider, null, React.createElement(PatchDiffFiles, { files, layout })),
  );
}

function countIn(haystack, needle) {
  return haystack.split(needle).length - 1;
}

test("an edit card draws the applied patch in one column unless double-wide diffs are enabled", () => {
  const block = { type: "toolCall", toolCallId: "call-edit-columns", toolName: "edit", input: { path: "src/demo.ts" } };
  const result = {
    role: "toolResult",
    toolCallId: block.toolCallId,
    toolName: "edit",
    content: [{ type: "text", text: "ok" }],
    details: { patch: EDIT_PATCH },
  };
  setToolCallExpanded(block.toolCallId, true);
  try {
    const html = renderMessage(
      { role: "assistant", provider: "anthropic", model: "claude-test", content: [block] },
      { toolResults: new Map([[block.toolCallId, result]]) },
    );
    assert.ok(!html.includes(TWO_COLUMN_GRID), "the card reaches the patch view in one column");
    assert.match(textOf(html), /const value = "new";/);
  } finally {
    clearExpandedToolCalls();
  }
});

test("the same patch in one column: no line twice, the removed line above what replaces it", () => {
  const stacked = renderPatchFiles(parseUnifiedPatch(EDIT_PATCH), "stacked");

  assert.ok(!stacked.includes("grid-template-columns"), "nothing stands beside anything");
  const text = textOf(stacked);
  assert.equal(countIn(text, "const keep = true;"), 1);
  assert.equal(countIn(text, 'const value = "old";'), 1);
  assert.equal(countIn(text, 'const value = "new";'), 1);
  assert.ok(text.indexOf('"old";') < text.indexOf('"new";'));

  // The two columns pay for themselves by printing every context line twice.
  const split = renderPatchFiles(parseUnifiedPatch(EDIT_PATCH), "split");
  assert.ok(split.includes(TWO_COLUMN_GRID));
  assert.equal(countIn(textOf(split), "const keep = true;"), 2);
});

test("a streaming edit marks only the last written line as the follow cursor, in either layout", () => {
  const files = [{ rows: [
    { type: "line", left: { type: "removed", lineNo: 1, text: "a" }, right: { type: "added", lineNo: 1, text: "x" } },
    { type: "line", left: { type: "removed", lineNo: 2, text: "b" }, right: { type: "added", lineNo: 2, text: "y" } },
    { type: "line", left: { type: "removed", lineNo: 3, text: "c" }, right: { type: "empty", lineNo: null, text: "" } },
  ] }];
  for (const layout of ["split", "stacked"]) {
    const html = renderToStaticMarkup(React.createElement(I18nProvider, null, React.createElement(PatchDiffFiles, { files, layout, followCursor: true })));
    assert.equal(countIn(html, "data-follow-cursor"), 1, layout);
    assert.match(html, /data-follow-cursor=""[^>]*>(?:(?!data-follow-cursor)[\s\S])*?>y</, layout);
    assert.equal(countIn(renderPatchFiles(files, layout), "data-follow-cursor"), 0, layout);
  }
});

test("one column names a file section by the file's own path, not by Before and After", () => {
  const files = parseUnifiedPatch(`--- a/one.ts
+++ b/one.ts
@@ -1 +1 @@
-a
+b
--- a/two.ts
+++ b/two.ts
@@ -1 +1 @@
-c
+d
`);
  const html = renderPatchFiles(files, "stacked");

  assert.ok(html.includes("b/one.ts"), "the first file names its section");
  assert.ok(html.includes("b/two.ts"), "the second file names its section");
  assert.ok(!html.includes(">Before<") && !html.includes(">After<"), "two labels over one column read as two columns");
});

test("the layout follows the double-wide setting and the viewport, taken once for both the patch input and the patch result", () => {
  const source = readFileSync(new URL("./MessageView.tsx", import.meta.url), "utf8");

  // The streamed edit and a result's diff share one ToolDiff, which renders through
  // the only SplitFilesView, so the streaming card and the finished one never differ.
  assert.match(source, /const layout: PatchDiffLayout = useWideDiffLayout\(\) \? "split" : "stacked";/);
  assert.equal(countIn(source, "<SplitFilesView"), 1);
  assert.equal(countIn(source, "<ToolDiff"), 1);
});

test("one column numbers a removed line by the old file and every other line by the new one", () => {
  const stacked = renderPatchFiles(parseUnifiedPatch(`--- a/src/demo.ts
+++ b/src/demo.ts
@@ -10,3 +10,4 @@
 const keep = true;
-const value = "old";
+const value = "new";
+const extra = 1;
 done();
@@ -30,1 +31,1 @@
-late
+LATE
`), "stacked");

  const gutter = [...stacked.matchAll(/width:42px[^>]*>(\d*)</g)].map((match) => match[1]);
  // done() is old line 12 but new line 13: the new file's number, as in the file viewer's gutter.
  assert.deepEqual(gutter, ["10", "11", "11", "12", "13", "30", "31"]);
  // The lines between the hunks stay marked, as in the two-column view.
  assert.equal(countIn(stacked, "⋯ 17 unchanged lines"), 1);
});

test("one column names a deleted file's section by its old path", () => {
  const html = renderPatchFiles(parseUnifiedPatch(`--- a/gone.ts
+++ /dev/null
@@ -1 +0,0 @@
-bye
--- a/kept.ts
+++ b/kept.ts
@@ -1 +1 @@
-a
+b
`), "stacked");

  assert.ok(html.includes(">a/gone.ts<"));
  assert.ok(!html.includes("/dev/null"));
});

test("highlights tool code and JSON, including streaming text within the live limit, leaving unknown and oversized text plain", async (t) => {
  const { loadPrismLanguages } = await jiti.import("@/lib/prism-languages");
  await loadPrismLanguages();
  const renderTool = (id, toolName, input, output, rawInput, details) => {
    const block = { type: "toolCall", toolCallId: id, toolName, input, ...(rawInput === undefined ? {} : { rawInput }) };
    setToolCallExpanded(id, true);
    t.after(() => setToolCallExpanded(id, false));
    return renderMessage({ role: "assistant", content: [block] }, {
      toolResults: new Map(output === undefined ? [] : [[id, {
        role: "toolResult", toolCallId: id, content: [{ type: "text", text: output }], details,
      }]]),
    });
  };
  for (const [language, code, token] of [
    ["js", "const value = 42;", "keyword"],
    ["py", "def value():\n    return 42", "keyword"],
  ]) {
    const html = renderTool(`eval-${language}`, "eval", { language, code });
    assert.match(html, new RegExp(`token ${token}`));
    assert.ok(textOf(html).includes(code));
  }
  assert.match(renderTool("codemode-highlight", "codemode", { code: "const x = 1;" }), /token keyword/);
  assert.match(renderTool("write-highlight", "write", { path: "x.ts", content: "const x = 1;" }), /token keyword/);
  assert.match(renderTool("read-highlight", "read", { path: "x.py" }, "def greet():\n  return 1"), /token keyword/);
  assert.match(renderTool("tsx-read", "read", { path: "App.tsx:22-50" }, "const view: JSX.Element = <main />;"), /language-tsx.*token tag/);
  const mjs = renderTool("mjs-read", "read", { path: "script.mjs" }, "export const x = 1;");
  assert.match(mjs, /language-javascript.*token keyword/);
  assert.equal(textOf(mjs).match(/script\.mjs/g)?.length, 1);
  const numberedRead = renderTool("numbered-read", "read", { path: "script.ts" },
    "[script.ts#ABCD]\n1:const x = 1;\n\n[…20ln elided; re-read needed ranges]", undefined,
    { rowPrefixes: true, displayContent: { text: "const x = 1;", startLine: 1 } });
  assert.match(numberedRead, /language-typescript.*token keyword/);
  assert.match(textOf(numberedRead), /const x = 1;/);
  assert.match(numberedRead, /Show raw/);
  assert.doesNotMatch(textOf(numberedRead), /#ABCD|1:const|re-read needed ranges/);
  const literal = "[notes.txt#ABCD]\n1:literal\n[content]";
  assert.ok(textOf(renderTool("raw-file-read", "read", { path: "notes.txt:raw" }, literal, undefined,
    { raw: true, rowPrefixes: false })).includes(literal));
  const write = renderTool("tsx-write", "write", { path: "App.tsx", content: "const view: JSX.Element = <main />;", extra: { mode: "replace" } },
    "[App.tsx#9E25]\nSuccessfully wrote 40 bytes to App.tsx\nNote: format-on-save changed the file.");
  assert.match(write, /language-tsx.*token tag/);
  assert.match(textOf(write), /"mode": "replace"/);
  assert.doesNotMatch(write, /9E25/);
  assert.match(write, /color:#16a34a">Successfully wrote 40 bytes to App\.tsx<\/span>/);
  assert.match(write, /format-on-save changed the file/);
  const grep = renderTool("grep-highlight", "grep", { pattern: "^foo[0-9]+$", path: "src; test;!vendor", case: false, skip: null });
  assert.match(grep, /<button[^>]*>.*language-regex.*<\/button>/s);
  assert.equal(textOf(grep).split("^foo[0-9]+$").length, 2);
  assert.match(grep, /data-state="off"[^>]*aria-label="Ignore case\."><svg/);
  assert.doesNotMatch(grep, /Respect gitignore rules/, "a flag at its default is not shown");
  const plain = renderTool("grep-defaults", "grep", { pattern: "foo", case: true, gitignore: true });
  assert.doesNotMatch(plain, /Ignore case|gitignore rules|tool-card-label-stack/);
  assert.match(grep, /class="tool-card-badge" title="Start on the first page; skip no matching files\."/);
  assert.match(grep, /padding-left:2ch">src<\/span><span[^>]*>test<\/span><span[^>]*>!vendor<\/span>/);
  assert.doesNotMatch(grep, /tool-path-list/);
  assert.doesNotMatch(grep, />(?:pattern|case|gitignore|skip)<\/td>/);
  assert.match(grep, /grep<\/span><span class="tool-card-badges">.*<\/span><\/span>/s);
  assert.match(grep, /<span class="tool-card-end-stack"><span class="tool-card-end-row">.*<\/span><span class="tool-card-badges"><span class="tool-card-badge" title="Start on the first page/s, "skip sits under the timer and caret");
  const offset = renderTool("grep-offset", "grep", { pattern: "foo", gitignore: false, skip: 20 });
  assert.match(offset, /data-state="on"[^>]*aria-label="Skip the first 20 matching files\."><svg.*<\/svg>20<\/span>/);
  assert.match(offset, /data-state="off"[^>]*aria-label="Do not use gitignore rules\."><svg/);
  const nullFlags = renderTool("grep-null-flags", "grep", { pattern: "foo", case: null, gitignore: null, skip: 0 });
  assert.match(nullFlags, /class="tool-card-badge" title="case: This flag takes true or false, not null\."/);
  assert.match(nullFlags, /class="tool-card-badge" title="gitignore: This flag takes true or false, not null\."/);
  assert.match(nullFlags, /class="tool-card-badge" title="Start on the first page; skip no matching files\."/);
  const recall = renderTool("recall-header", "recall", { query: "find the original rationale" }, "A memory");
  assert.equal(textOf(recall).match(/find the original rationale/g)?.length, 1);
  assert.match(recall, /A memory/);
  const json = '  {"ok":true,"items":[1,2]}  \n';
  const output = renderTool("json-highlight", "other", { nested: { x: 1 } }, json);
  assert.match(output, /language-json/);
  assert.match(output, /token property/);
  assert.ok(textOf(output).includes(json));
  assert.doesNotMatch(renderTool("invalid-json", "other", { x: 1 }, '{"ok":'), /omp-syntax/);
  assert.doesNotMatch(renderTool("unknown-file", "write", { path: "x.unknown", content: "const x = 1;" }), /omp-syntax/);
  assert.match(renderTool("streaming", "eval", {}, undefined, '{"code":"const x'), /omp-syntax/);
  assert.match(renderTool("streaming-large", "eval", {}, undefined, `{"code":"${"x".repeat(16_001)}`), /omp-syntax/);
  const overStreamingLimit = "x".repeat(MAX_STREAMING_HIGHLIGHT_CHARS + 1);
  assert.doesNotMatch(renderTool("streaming-large-rust", "write", {}, undefined, `{"path":"x.rs","content":"${overStreamingLimit}`), /omp-syntax/);
  assert.match(renderTool("streaming-rust-within-limit", "write", {}, undefined, '{"path":"x.rs","content":"fn main() {}'), /omp-syntax/);
  assert.doesNotMatch(renderTool("oversized-code", "eval", { language: "js", code: "x".repeat(100_001) }), /omp-syntax/);
  assert.match(renderTool("bash-highlight", "bash", { command: "echo $HOME" }), /omp-syntax/);
});

test("streaming eval shows the decoded source once its language is known, and holds back a half-arrived escape", (t) => {
  const render = (id, rawInput) => {
    setToolCallExpanded(id, true);
    t.after(() => setToolCallExpanded(id, false));
    return textOf(renderMessage({ role: "assistant", content: [{ type: "toolCall", toolCallId: id, toolName: "eval", input: {}, rawInput }] }, { isStreaming: true }));
  };
  const decoded = render("stream-eval-decoded", JSON.stringify({ language: "py", code: 'a = 1\nb = "x"' }).slice(0, -1));
  assert.ok(decoded.includes('a = 1'));
  assert.ok(decoded.includes('b = "x"'));
  assert.ok(!decoded.includes('"code"'));
  const split = render("stream-eval-split-escape", '{"language":"js","code":"let a = 1;\\');
  assert.ok(split.includes("let a = 1;"));
  assert.ok(!split.includes("\\"));
  const partialUnicode = render("stream-eval-split-unicode", '{"language":"js","code":"let a = 1;\\u00');
  assert.ok(partialUnicode.includes("let a = 1;"));
  assert.ok(!partialUnicode.includes("\\u00"));
  // without a language there is nothing to highlight with, so the JSON arrives as received
  assert.ok(render("stream-eval-no-language", '{"code":"a = 1').includes('"code"'));
});

test("formats JavaScript eval cells without rewriting invalid source or percent commands", async () => {
  assert.equal(await formatEvalJavaScript("if(ok){return {value:42}}"), "if (ok) {\n  return { value: 42 };\n}");
  assert.equal(await formatEvalJavaScript("const invalid={"), "const invalid={");
  assert.equal(await formatEvalJavaScript('%load "demo.js"'), '%load "demo.js"');
});

test("Read previews keep source metadata separate from the rendered document", () => {
  const url = "https://example.org/docs";
  const preview = readToolPreview(`URL: ${url}\nContent-Type: text/html\nMethod: native\nNotes: Extracted article\n\n---\n\n# Docs`, url, { kind: "url" }, true);
  assert.deepEqual(preview, { url, contentType: "text/html", method: "native", notes: "Extracted article", markdown: true, text: "# Docs" });
  const skill = readToolPreview("[Skill file: skills/example/SKILL.md]\n[skills/example/SKILL.md#ABCD]\n1:# Example\n2:\n3:- Step", "skill://example", { rowPrefixes: true }, true);
  assert.deepEqual(skill, { markdown: true, hash: "ABCD", sourcePath: "skills/example/SKILL.md", text: "# Example\n\n- Step" });
});

test("a ranged read's header does not repeat its path beside the hash", () => {
  const ranged = readToolPreview("[lib/a.ts#ABCD]\n10:const a = 1;", "lib/a.ts:10-20", { rowPrefixes: true }, true);
  assert.equal(ranged.hash, "ABCD");
  assert.equal(ranged.sourcePath, undefined);
  const elsewhere = readToolPreview("[lib/b.ts#ABCD]\n1:x", "lib/a.ts", { rowPrefixes: true }, true);
  assert.equal(elsewhere.sourcePath, "lib/b.ts");
});

test("a card title without a path reads as the call's subject, not its first argument", () => {
  const title = (toolName, input) => getToolPreview({ type: "toolCall", toolCallId: "t", toolName, input });
  assert.equal(title("ask", { html: "<form>\n<p>Pick <b>one</b></p></form>" }), "Pick one");
  assert.equal(title("task", { context: "# Goal\nlong shared text", tasks: [{ name: "A", task: "x" }, { name: "B", task: "y" }] }), "A, B");
  assert.equal(title("github", { args: '{"op":"issue_view","issue":"72"}' }), "issue_view · 72");
  assert.equal(title("vikunja", { action: "next", project: "sprites" }), "next · sprites");
  assert.equal(title("runtests", { paths: ["a.mjs", "b.mjs"] }), "a.mjs, b.mjs");
  assert.equal(title("unknown", { options: { deep: true }, label: "shown" }), "shown");
});

test("compact JSON arguments keep short nested values together without modifying streamed input", () => {
  const block = { input: { rows: [{ name: "alpha", counts: [1, 2] }] } };
  const compact = getToolCallInputText(block, true);
  assert.match(compact, /"counts": \[1, 2\]/);
  assert.deepEqual(JSON.parse(compact), block.input);
  assert.equal(getToolCallInputText({ ...block, rawInput: '{"rows":[' }, true), '{"rows":[');
});

test("eval measures from activation and replaces the estimate with SDK duration", (t) => {
  t.mock.method(Date, "now", () => 5500);
  const callId = "timed-eval";
  const message = { role: "assistant", timestamp: 1000, content: [
    { type: "toolCall", toolCallId: callId, toolName: "eval", input: { language: "js", code: "1", timeout: null } },
  ] };
  const snapshot = { role: "toolResult", toolCallId: callId, content: [] };
  const render = (result) => renderMessage(message, { toolResults: new Map(result ? [[callId, result]] : []) });
  assert.match(render(), /class="tool-card-time">—\/-<\/span>/);
  assert.match(render({ ...snapshot, liveTiming: { startedAt: 3000 } }), /class="tool-card-time">2\.5\/-<\/span>/);
  const ended = { ...snapshot, liveTiming: { startedAt: 3000, endedAt: 4600 } };
  assert.match(render(ended), /class="tool-card-time">1\.6\/-<\/span>/);
  assert.match(render({ ...ended, durationMs: 1300 }), /class="tool-card-time">1\.3\/-<\/span>/);
});

test("highlights mounted eval and read without losing ANSI console output", async (t) => {
  const { loadPrismLanguages } = await jiti.import("@/lib/prism-languages");
  await loadPrismLanguages();
  const renderMounted = (id, tool, args, output, inner, command = tool) => {
    setToolCallExpanded(id, true);
    t.after(() => setToolCallExpanded(id, false));
    return renderMessage({ role: "assistant", content: [{ type: "toolCall", toolCallId: id, toolName: "bash", input: { command } }] }, {
      toolResults: new Map([[id, { role: "toolResult", durationMs: 2200, content: [{ type: "text", text: output }],
        details: { wallTimeMs: 1, toolCommands: [{ tool, mode: "execute", exitCode: 0, args, inner }] } }]]),
    });
  };
  const evalCard = renderMounted("mounted-eval-code", "eval", { language: "py", code: "return 42", title: "Compute total", reset: true, timeout: 15 }, "");
  assert.match(evalCard, /token keyword/);
  assert.match(evalCard, /aria-label="Python"><span[^>]*class="catppuccin-file-icon".*>Compute total<\/span>/);
  assert.match(evalCard, /data-state="on"[^>]*aria-label="Start a fresh kernel for this language before running the cell\."><svg/);
  assert.match(evalCard, />2\.2\/15s<\/span>/);
  const unlimited = renderMounted("mounted-eval-unlimited", "eval", { language: "js", code: "1", timeout: 0 }, "1");
  assert.match(unlimited, />2\.2\/∞<\/span>/);
  assert.match(unlimited, /data-state="off"[^>]*aria-label="Reuse this language’s existing kernel\."><svg/);
  const nullTimeout = renderMounted("mounted-eval-null-timeout", "eval", { language: "js", code: "1", timeout: null }, "1");
  assert.match(nullTimeout, /class="tool-card-time">2\.2\/-<\/span>/);
  assert.doesNotMatch(nullTimeout, />timeout<\/td>/);
  const noReset = renderMounted("mounted-eval-no-reset", "eval", { language: "js", code: "1", reset: false }, "1");
  assert.match(noReset, /data-state="off"[^>]*aria-label="Reuse this language’s existing kernel\."><svg/);
  const nullReset = renderMounted("mounted-eval-null-reset", "eval", { language: "js", code: "1", reset: null }, "1");
  assert.match(nullReset, /class="tool-card-badge" title="reset: This flag takes true or false, not null\."/);
  assert.doesNotMatch(evalCard, />(?:title|language|reset|timeout)<\/td>/);
  const lsp = renderMounted("mounted-lsp", "lsp", { action: "references", file: "src/main.ts", line: 9, symbol: "root", timeout: 20 }, "Found 4 references");
  assert.match(lsp, />references · src\/main\.ts:9 · root<\/span>/);
  assert.doesNotMatch(lsp, />(?:action|file|line|symbol)<\/td>|shell-output-(?:label|panel)/);
  assert.match(lsp, />timeout<\/td>.*>20<\/td>/);
  assert.match(lsp, /Found 4 references/);
  assert.match(renderMounted("mounted-read-code", "read", { path: "x.js" }, "const x = 1;"), /token keyword/);
  const inner = { rowPrefixes: true, displayContent: { text: "const x = 1;", startLine: 1 } };
  const mountedRead = renderMounted("mounted-read-tags", "read", { path: "x.js" },
    "[x.js#ABCD]\n1:const x = 1;\n\n[10 more lines in file. Use x.js:2- to continue]", inner, "read x.js");
  assert.match(mountedRead, /token keyword/);
  assert.doesNotMatch(textOf(mountedRead), /#ABCD|1:const|more lines in file/);
  const pipedRead = renderMounted("mounted-read-pipe", "read", { path: "x.js" }, "17", inner, "read x.js | wc -l");
  assert.match(pipedRead, />17<\/span>/);
  assert.doesNotMatch(textOf(pipedRead), /const x = 1/);
  const ansi = renderMounted("mounted-read-ansi", "read", { path: "x.js" }, "\x1b[31mred\x1b[0m");
  assert.match(ansi, /color:/);
  assert.match(textOf(ansi), /red/);
});

test("flow lists tool icons in call order and cards in finish order, and only a running tool sparks", () => {
  const call = (id, toolName) => ({ type: "toolCall", toolCallId: id, toolName, input: { path: "x" } });
  const message = { role: "assistant", provider: "anthropic", model: "claude-test", content: [call("call-a", "read"), call("call-b", "grep"), call("call-c", "glob")] };
  const finished = (endedAt) => ({ role: "toolResult", content: [{ type: "text", text: "ok" }], liveTiming: { startedAt: 1, endedAt } });
  const toolResults = new Map([
    ["call-a", finished(30)],
    ["call-b", finished(20)],
    ["call-c", { role: "toolResult", content: [], liveTiming: { startedAt: 1 } }],
  ]);
  const html = renderMessage(message, { tokenDisplay: "flow", toolResults });
  const order = (pattern) => [...html.matchAll(pattern)].map((match) => match[1]);
  assert.deepEqual(order(/data-slide-id="(call-[a-z])"/g), ["call-b", "call-a", "call-c"]);
  assert.deepEqual(order(/data-slide-id="(call-[a-z]):0"/g), ["call-a", "call-b", "call-c"]);
  assert.equal(html.match(/class="token-flow-model-spark"/g)?.length, 1);
});
