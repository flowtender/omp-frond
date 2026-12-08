import assert from "node:assert/strict";
import test from "node:test";
import { Window } from "happy-dom";
import { createJiti } from "jiti";

const jiti = createJiti(import.meta.url, { jsx: { runtime: "automatic" }, tsconfigPaths: true });
const { act, createElement } = await jiti.import("react");
const { createRoot } = await jiti.import("react-dom/client");
const { I18nProvider } = await jiti.import("@/hooks/useI18n");
const { ChatTranscript } = await jiti.import("./ChatTranscript.tsx");
const { MessageView } = await jiti.import("./MessageView.tsx");
const { ModelTokenFlow } = await jiti.import("./ModelTokenFlow.tsx");
const { ProcessDetailsGroup } = await jiti.import("./ProcessDetailsGroup.tsx");
const { StreamingTranscript } = await jiti.import("./StreamingTranscript.tsx");
const { setCombineTokenInput } = await jiti.import("@/hooks/useTokenDisplay");
const { setStickyPrompt } = await jiti.import("@/hooks/useStickyPrompt");
const { ChatAnimationsContext } = await jiti.import("@/hooks/useChatAnimations");
const { FlowWidthContext } = await jiti.import("@/hooks/useFlowWidth");
const { buildChatTranscript } = await jiti.import("@/lib/chat-transcript");
const { setExpansionPreference } = await jiti.import("@/lib/expansion-preference");
const { createStreamingStore } = await jiti.import("@/lib/streaming-message");
const { TranscriptRowHeightsProvider, createTranscriptRowHeights } = await jiti.import("@/hooks/useTranscriptRowHeights");

const user = { role: "user", content: "inspect the project", timestamp: 1000 };
const reply = (text, extra = {}) => ({ role: "assistant", provider: "test", model: "test", stopReason: "stop", content: [{ type: "text", text }], ...extra });
const work = (text) => reply(text, { stopReason: "toolUse", content: [{ type: "text", text }, { type: "toolCall", toolCallId: text, toolName: "read", input: { path: "example.txt" } }] });

function withTranscriptDom(run, { processPreference = "automatic", onlyPinnedRows = false, intersectionObserver } = {}) {
  const window = new Window({ url: "http://localhost" });
  const { document } = window;
  // No intersections are delivered: only rows pinned by the real renderer mount.
  const IntersectionObserver = intersectionObserver ?? (onlyPinnedRows ? class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } : undefined);
  const ResizeObserver = class {
    observe() {}
    disconnect() {}
  };
  const globals = { window, document, navigator: window.navigator, Element: window.Element, Event: window.Event, MutationObserver: window.MutationObserver, getComputedStyle: window.getComputedStyle.bind(window), IntersectionObserver, ResizeObserver, IS_REACT_ACT_ENVIRONMENT: true };
  const previous = Object.keys(globals).map((key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)]);
  for (const [key, value] of Object.entries(globals)) Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
  const host = document.createElement("div");
  host.setAttribute("data-chat-transcript-scroll", "");
  document.body.append(host);
  const root = createRoot(host);
  const rowHeights = createTranscriptRowHeights();
  try {
    setExpansionPreference("process", processPreference);
    return run({ host, render(element) { act(() => root.render(createElement(I18nProvider, null, createElement(TranscriptRowHeightsProvider, { value: rowHeights }, element)))); } });
  } finally {
    act(() => root.unmount());
    window.happyDOM.abort();
    for (const [key, descriptor] of previous) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else delete globalThis[key];
    }
  }
}

function renderTranscript(messages, { processPreference, onlyPinnedRows, cacheMissMarker = false, sessionEventNotices = {}, combineInput = false, ...overrides } = {}) {
  const noticeVisibility = {
    cache_miss: cacheMissMarker, model_usage: false, model_change: false, thinking_level_change: false, service_tier_change: false,
    ...sessionEventNotices,
  };
  return withTranscriptDom(({ host, render }) => {
    act(() => setCombineTokenInput(combineInput));
    render(createElement(ChatTranscript, {
      transcript: buildChatTranscript(messages, {}, noticeVisibility),
      showTokenFlow: overrides.tokenDisplay === "flow",
      messages, entryIds: messages.map((_, idx) => `entry-${idx}`), messageKeys: messages.map((_, idx) => `message-${idx}`),
      toolResultsMap: new Map(), modelNames: {}, messageCwd: "/project", sessionId: "fixture",
      sessionBusy: false, isStreaming: false, isCompacting: false, loading: false, restoringScroll: false,
      visibleCount: 100, hasEarlierMessages: false, earlierTurnCount: 0,
      hideCost: false, tokenDisplay: "text", noticeVisibility,
      ...overrides,
    }));
    return host.innerHTML;
  }, { processPreference, onlyPinnedRows });
}

test("preserves every completed reply across autonomous continuations", () => {
  for (const continuation of [
    [],
    [{ role: "custom", customType: "advisor", display: true, content: "check again" }],
    [{ role: "custom", customType: "irc:incoming", display: true, content: "peer feedback" }],
    [{ role: "custom", customType: "session-stop-continuation", display: false, content: "hidden restart" }],
    [{ role: "custom", customType: "extension-defined", display: true, content: "extension feedback" }],
  ]) {
    const html = renderTranscript([user, work("first process commentary"), reply("first completed reply"), ...continuation, work("later process commentary"), reply("later completed reply")]);
    assert.ok(html.includes("first completed reply"), JSON.stringify(continuation));
    assert.ok(html.includes("later completed reply"));
    assert.ok(html.indexOf("first completed reply") < html.indexOf("later completed reply"));
    assert.ok(html.includes("first process commentary"));
    assert.ok(html.includes("later process commentary"));
    assert.ok(!html.includes("hidden restart"));
  }
});

test("keeps earlier replies visible while the unfinished tail remains expanded", () => {
  const messages = [user, work("completed process commentary"), reply("completed checkpoint"), work("unfinished process commentary")];
  for (const state of [{}, { sessionBusy: true, isStreaming: true }]) {
    const html = renderTranscript(messages, state);
    assert.ok(html.includes("completed checkpoint"));
    assert.ok(html.includes("completed process commentary"));
    assert.ok(html.includes("unfinished process commentary"));
  }
});

test("preserves partial replies on error, truncation, and interruption", () => {
  for (const stopReason of ["error", "length", "aborted", undefined]) {
    const html = renderTranscript([user, reply("useful partial reply", { stopReason }), work("retry commentary"), reply("recovered reply")]);
    assert.ok(html.includes("useful partial reply"), String(stopReason));
    assert.ok(html.includes("recovered reply"));
    assert.ok(html.includes("retry commentary"));
  }
});

test("chat boxes on both sides of a tool call stay visible in output order", () => {
  const message = work("before tool");
  message.content.push({ type: "text", text: "after tool" });
  const html = renderTranscript([user, message, reply("real reply")]);
  assert.ok(html.indexOf("before tool") < html.indexOf("after tool"));
  assert.ok(html.indexOf("after tool") < html.indexOf("real reply"));
  assert.doesNotMatch(html, /example\.txt/);
});

test("expands unanswered process details and retains an earlier reply before an empty error", () => {
  const html = renderTranscript([user, reply("earlier reply"), work("unfinished commentary"), reply("", { stopReason: "error", errorMessage: "provider unavailable" })]);
  assert.ok(html.includes("earlier reply"));
  assert.ok(html.includes("unfinished commentary"));
  assert.ok(html.includes("provider unavailable"));
});

test("preserves replies in a history page that starts midway through work", () => {
  const html = renderTranscript([work("older process commentary"), reply("older reply"), work("newer process commentary"), reply("newer reply")]);
  assert.ok(html.includes("older reply"));
  assert.ok(html.includes("newer reply"));
  assert.ok(html.includes("older process commentary"));
  assert.ok(html.includes("newer process commentary"));
});

test("does not attach one reply's written files to the next reply", () => {
  const write = reply("", { stopReason: "toolUse", content: [{ type: "toolCall", toolCallId: "write", toolName: "write", input: { path: "/project/checkpoint.txt", content: "result" } }] });
  const result = { role: "toolResult", toolCallId: "write", toolName: "write", content: [{ type: "text", text: "wrote file" }] };
  const html = renderTranscript([user, write, result, reply("first reply"), work("later read"), reply("second reply")], { toolResultsMap: new Map([["write", result]]) });
  assert.ok(html.indexOf("checkpoint.txt") > html.indexOf("first reply"));
  assert.ok(html.lastIndexOf("checkpoint.txt") < html.indexOf("second reply"));
});

test("reveals only the searched process segment without hiding either reply", () => {
  const thinking = (text) => reply("", { stopReason: "toolUse", content: [{ type: "thinking", thinking: text }] });
  const html = renderTranscript([user, thinking("matched process commentary"), reply("first reply"), thinking("unmatched process commentary"), reply("second reply")], {
    searchEntryId: "entry-1",
  });
  assert.ok(html.includes("matched process commentary"));
  assert.ok(!html.includes("unmatched process commentary"));
  assert.ok(html.includes("first reply"));
  assert.ok(html.includes("second reply"));
});

test("process preference overrides the automatic default", () => {
  const hidden = reply("", { content: [{ type: "thinking", thinking: "process thinking" }] });
  const messages = [user, hidden, reply("final answer")];
  assert.ok(renderTranscript(messages, { processPreference: "expanded" }).includes("process thinking"));
  assert.ok(!renderTranscript(messages, { processPreference: "collapsed" }).includes("process thinking"));
});

test("leaves unfinished process steps visible with no fold toggles", () => {
  const thought = reply("", { content: [{ type: "thinking", thinking: "unfinished thought" }] });
  const options = { tokenDisplay: "flow", processPreference: "collapsed" };
  const pending = renderTranscript([user, thought], options);
  assert.match(pending, /unfinished thought/);
  assert.doesNotMatch(pending, /token-flow-fold-toggle/);
  const finished = renderTranscript([user, thought, reply("answer")], options);
  assert.doesNotMatch(finished, /unfinished thought/);
  assert.equal((finished.match(/class="token-flow-handoff-icon token-flow-fold-toggle"/g) ?? []).length, 2);
});

test("manual process choice survives an answer and later preference changes", () => {
  withTranscriptDom(({ host, render }) => {
    const renderGroup = (defaultExpanded) => render(createElement(ProcessDetailsGroup, {
      messageCount: 1, toolCallCount: 0, failureCount: 0, defaultExpanded,
      t: (key) => key, renderDetails: () => "process details",
    }));
    const button = () => host.querySelector("button");
    renderGroup(true);
    assert.equal(button().getAttribute("aria-expanded"), "true");
    assert.match(host.textContent, /process details/);
    act(() => button().click());
    renderGroup(false);
    act(() => setExpansionPreference("process", "expanded"));
    assert.equal(button().getAttribute("aria-expanded"), "false");
    assert.doesNotMatch(host.textContent, /process details/);
    act(() => button().click());
    act(() => setExpansionPreference("process", "collapsed"));
    assert.equal(button().getAttribute("aria-expanded"), "true");
    assert.match(host.textContent, /process details/);
  });
});

test("collapsed process header reports failed calls and hides the count when open", () => {
  const messages = [user, work("failed work"), reply("answer")];
  const toolResultsMap = new Map([["failed work", { role: "toolResult", toolCallId: "failed work", isError: true, content: [] }]]);
  assert.ok(renderTranscript(messages, { toolResultsMap }).includes("1 failed"));
  assert.ok(!renderTranscript(messages, { toolResultsMap, processPreference: "expanded" }).includes("1 failed"));
});

test("cache-miss markers show under their step while omp's display.cacheMissMarker is on", () => {
  const marker = (reprocessedTokens) => ({ transcriptNotices: [{ kind: "cache_miss", reprocessedTokens }] });
  const messages = [user, { ...work("step"), ...marker(1500) }, reply("answer", marker(25_400))];

  const folded = renderTranscript(messages, { cacheMissMarker: true });
  assert.match(folded, /cache miss 1\.5K tokens/, "the folded header counts the step's miss, not the answer's");
  assert.equal((folded.match(/Cache miss · 25K tokens/g) ?? []).length, 1);
  assert.doesNotMatch(folded, /Cache miss · 1\.5K tokens/);

  const open = renderTranscript(messages, { cacheMissMarker: true, processPreference: "expanded" });
  assert.doesNotMatch(open, /cache miss 1\.5K tokens/);
  assert.match(open, /Cache miss · 1\.5K tokens/);
  assert.equal((open.match(/Cache miss · 25K tokens/g) ?? []).length, 1);

  const off = renderTranscript(messages, { cacheMissMarker: false, processPreference: "expanded" });
  assert.doesNotMatch(off, /cache miss/i);
});

test("session-event notices show under their message only for the kinds switched on", () => {
  const notices = [
    { kind: "model_change", role: "default", model: "anthropic/claude-a" },
    { kind: "thinking_level_change", level: "high" },
    { kind: "model_usage", purpose: "naming-call", model: "anthropic/claude-b", totalTokens: 1500 },
    { kind: "service_tier_change", serviceTier: {} },
  ];
  const messages = [{ ...user, transcriptNotices: notices }, reply("answer")];

  const off = renderTranscript(messages);
  assert.doesNotMatch(off, /claude-a|Thinking level|naming-call|Service tier/);

  const some = renderTranscript(messages, { sessionEventNotices: { model_change: true, model_usage: true } });
  assert.match(some, /anthropic\/claude-a/);
  assert.match(some, /naming-call/);
  assert.match(some, /1\.5K tokens/);
  assert.doesNotMatch(some, /Thinking level/);
});

test("flow shows one set of counts when a reply's thinking and answer are split", () => {
  const usage = { input: 374, output: 120, cacheRead: 16, cacheWrite: 0, cost: { total: 0.125 } };
  const messages = [user, reply("answer", { usage, content: [{ type: "thinking", thinking: "review" }, { type: "text", text: "answer" }] })];
  const options = { processPreference: "expanded" };
  const flow = renderTranscript(messages, { ...options, tokenDisplay: "flow" });
  assert.equal((flow.match(/New input: 374/g) ?? []).length, 1);
  assert.match(flow, /Cache Read: 16/);
  assert.doesNotMatch(flow, /Cache Write/, "a zero cache write is not drawn");
  const withWrites = [{ ...messages[1], usage: { ...usage, cacheWrite: 52 } }];
  assert.ok(flow.indexOf("New input: 374") < flow.indexOf("review"));
  assert.equal((flow.match(/data-transcript-block="response"/g) ?? []).length, 2);
  const folded = renderTranscript(messages, { tokenDisplay: "flow" });
  assert.equal((folded.match(/New input: 374/g) ?? []).length, 1);
  assert.equal((folded.match(/data-transcript-block="response"/g) ?? []).length, 1);
  assert.doesNotMatch(folded, /review/);
  assert.match(renderTranscript([user, ...withWrites], { ...options, tokenDisplay: "flow" }), /title="Cache Write: 52"/);
  assert.doesNotMatch(flow, /374 in/);
  assert.match(renderTranscript(messages, options), /374 in · 120 out · 16 cache R/);
  const off = renderTranscript(messages, { ...options, tokenDisplay: "off" });
  assert.doesNotMatch(off, /374 in|New input: 374/);
  assert.match(off, /\$0\.1250/);
});

test("combines input and cache writes on individual requests in text and flow", () => {
  const usage = { input: 374, output: 120, cacheRead: 16, cacheWrite: 52, cost: { total: 0 } };
  const answer = reply("answer", { usage });
  const withThinking = { ...answer, content: [{ type: "thinking", thinking: "review" }, ...answer.content] };
  for (const message of [answer, withThinking]) {
    const messages = [user, message];
    const options = { processPreference: "expanded" };
    const text = renderTranscript(messages, options);
    assert.match(text, /374 in · 120 out · 16 cache R · 52 cache W/);
    const combinedText = renderTranscript(messages, { ...options, combineInput: true });
    assert.match(combinedText, /426 in · 120 out · 16 cache R/);
    assert.doesNotMatch(combinedText, /cache W/);

    const flow = renderTranscript(messages, { ...options, tokenDisplay: "flow" });
    assert.match(flow, /New input: 374/);
    assert.match(flow, /Cache Write: 52/);
    const combinedFlow = renderTranscript(messages, { ...options, tokenDisplay: "flow", combineInput: true });
    assert.match(combinedFlow, /title="Input: 426"/);
    assert.match(combinedFlow, /Cache Read: 16/);
    assert.doesNotMatch(combinedFlow, /Cache Write/);
  }
});

test("collapsed details move cache reads to the right and can combine input and writes", () => {
  withTranscriptDom(({ host, render }) => {
    const renderGroup = (tokenDisplay) => render(createElement(ProcessDetailsGroup, {
      messageCount: 1, requestCount: 2, toolCallCount: 0, failureCount: 0,
      tokenDisplay, usage: { input: 374, output: 120, cacheRead: 16, cacheWrite: 52 }, missingUsage: true,
      edges: { from: "left", to: "left", arrow: true, openTo: "right", openArrow: false, closeFrom: "right" },
      t: (key) => key, renderDetails: () => null,
    }));
    for (const mode of ["flow", "text"]) {
      act(() => setCombineTokenInput(false));
      renderGroup(mode);
      const totals = host.querySelector(mode === "flow" ? ".token-flow-fold-center" : ".transcript-fold-totals");
      const reads = mode === "flow" ? host.querySelector(".token-flow-fold-input") : totals;
      assert.match(totals.textContent, /New input: .*≥374/);
      assert.match(totals.textContent, /Cache Write: .*≥52/);
      assert.match(reads.textContent, /Cache Read: .*≥16/);
      if (mode === "flow") assert.doesNotMatch(totals.textContent, /Cache Read/);

      act(() => setCombineTokenInput(true));
      assert.match(totals.textContent, /Input: .*≥426/);
      assert.doesNotMatch(totals.textContent, /Cache Write|New input/);
      assert.match(reads.textContent, /Cache Read: .*≥16/);
    }
  });
});

test("tool results and appended steering are input boxes, not model output", () => {
  const usage = { input: 40, output: 8, cacheRead: 0, cacheWrite: 0, cost: { total: 0 } };
  const call = (toolCallId, toolName) => ({ type: "toolCall", toolCallId, toolName, input: { path: `${toolCallId}.txt`, pattern: "match" } });
  const batch = reply("", {
    stopReason: "toolUse", usage, content: [
      { type: "thinking", thinking: "Check both files" },
      { type: "text", text: "I’ll inspect both." },
      call("first", "read"),
      call("second", "grep"),
    ],
  });
  const steering = { role: "user", content: "Only summarize.", attribution: "user" };
  const result = (toolCallId) => ({ role: "toolResult", toolCallId, content: [{ type: "text", text: "Observed result" }] });
  const messages = [user, batch, steering, result("first"), result("second"), reply("Summary", { usage })];
  const html = renderTranscript(messages, {
    tokenDisplay: "flow", processPreference: "expanded",
  });
  const sequence = Array.from(html.matchAll(/data-token-flow=""|data-token-handoff="([^"]+)"|data-transcript-block="([^"]+)"/g), (match) => match[1] ?? match[2] ?? "model")
    .filter((kind) => kind !== "process" && kind !== "process-end");
  assert.deepEqual(sequence, ["context", "model", "response", "response", "tools", "context", "context", "context", "model", "response", "user"]);
  assert.match(html, /data-token-handoff="process".*data-token-handoff="tools".*data-token-handoff="process-end"/s);
  assert.match(html, /data-token-handoff="tools"[^>]*aria-label="2 tool calls".*?title="read".*?data-tool-icon="read".*?title="grep".*?data-tool-icon="grep"/s);
  const folded = renderTranscript(messages, { tokenDisplay: "flow" });
  assert.match(folded, /inspect both.*Only summarize.*Summary/s);
  assert.doesNotMatch(folded, /Observed result|data-token-handoff="tools"/);
  assert.doesNotMatch(renderTranscript(messages), /data-token-handoff/);
});

test("shows the request, compaction and user handoff times without a false user handoff before compaction", () => {
  const usage = { input: 40, output: 8, cacheRead: 0, cacheWrite: 0, cost: { total: 0 } };
  const started = new Date();
  started.setHours(12, 0, 0, 0);
  const stamp = (minutes) => started.getTime() + minutes * 60_000;
  const localTime = (minutes) => new Date(stamp(minutes)).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  const messages = [
    user,
    reply("Before compaction", { usage, timestamp: stamp(0), durationMs: 60_000 }),
    { role: "custom", customType: "compaction", display: true, content: "Earlier context", timestamp: stamp(2) },
    reply("After compaction", { usage, timestamp: stamp(3), durationMs: 60_000, content: [
      { type: "thinking", thinking: "review" }, { type: "text", text: "After compaction" },
    ] }),
  ];
  for (const preference of ["expanded", "collapsed"]) {
    const options = { tokenDisplay: "flow", processPreference: preference };
    const html = renderTranscript(messages, options);
    // A time belongs to the row it sits in; the open process row has none.
    const rows = Array.from(html.matchAll(/data-token-(?:flow=""|handoff="([^"]+)")(?:(?!data-token-)[\s\S])*?class="token-flow-time">([^<]+)/g),
      ([, kind, time]) => [kind ?? "model", time]);
    assert.deepEqual(rows, preference === "expanded"
      ? [["model", localTime(0)], ["compaction", localTime(2)], ["model", localTime(3)], ["user", localTime(4)]]
      : [["model", localTime(0)], ["user", localTime(4)]]);
    assert.ok(html.indexOf("After compaction") < html.indexOf('data-token-handoff="user"'));
    assert.doesNotMatch(renderTranscript(messages, { ...options, sessionBusy: true }), /data-token-handoff="user"/);
  }
});

test("fold totals count every hidden request once, separate from visible requests and unknown usage", () => {
  const usage = (input, output, cacheRead, cacheWrite) => ({ input, output, cacheRead, cacheWrite, cost: { total: 0 } });
  const messages = [user, reply("I’ll check.", { usage: usage(90, 80, 70, 60) }),
    reply("", { stopReason: "toolUse", usage: usage(12, 9, 6, 3), content: [{ type: "thinking", thinking: "hidden reasoning" }] }),
    reply("", { stopReason: "toolUse", content: [] }),
    reply("Found it", { usage: usage(24, 18, 12, 6) })];
  const folded = renderTranscript(messages, { tokenDisplay: "flow" });
  assert.match(folded, /New input: 90/);
  for (const label of ["New input: 36", "Output: 27", "Cache Read: 18", "Cache Write: 9"]) assert.ok(folded.includes(label), label);
  assert.match(folded, /some requests did not report token usage/);
  assert.match(folded, /token-flow-fold-body/);
  assert.match(folded, /token-flow-fold-toggle-slot-bottom[^>]*><button[^>]*aria-expanded="false"/);
  assert.doesNotMatch(folded, /New input: 12|New input: 24|hidden reasoning/);
  const expanded = renderTranscript(messages, { tokenDisplay: "flow", processPreference: "expanded" });
  assert.doesNotMatch(expanded, /New input: 36/);
  assert.doesNotMatch(expanded, /token-flow-fold-body/);
  assert.match(expanded, /New input: 12.*New input: Not reported.*New input: 24/s);
  assert.doesNotMatch(renderTranscript(messages, { tokenDisplay: "off" }), /New input:|transcript-fold-totals/);
});

test("mounts the entire split reply for a search hit outside the viewport", () => {
  const messages = Array.from({ length: 24 }, (_, index) => [
    { ...user, content: `Question ${index}` },
    reply(`Answer ${index}`, {
      usage: { input: 12, output: 3, cacheRead: 0, cacheWrite: 0, cost: { total: 0 } },
      content: [{ type: "thinking", thinking: `Reasoning ${index}` }, { type: "text", text: `Answer ${index}` }],
    }),
  ]).flat();
  const options = { tokenDisplay: "flow", onlyPinnedRows: true };
  assert.doesNotMatch(renderTranscript(messages, options), /Answer 3</);
  const jumped = renderTranscript(messages, {
    ...options, searchEntryId: "entry-7", searchBlock: messages[7].content[1],
  });
  assert.match(jumped, /data-search-target="true"[^>]*>[\s\S]*?Answer 3</);
  assert.match(jumped, /Answer 23</);
});

test("keeps a search or restore target outside the render window mounted", () => {
  const messages = Array.from({ length: 24 }, (_, index) => [
    { ...user, content: `Question ${index}` },
    reply(`Answer ${index}`),
  ]).flat();
  const options = { visibleCount: 10, onlyPinnedRows: true };
  const plain = renderTranscript(messages, options);
  assert.match(plain, /Answer 23</);
  assert.doesNotMatch(plain, /Question 3</);

  const searched = renderTranscript(messages, { ...options, searchEntryId: "entry-7", searchBlock: messages[7].content[0] });
  assert.match(searched, /data-search-target="true"[^>]*>[\s\S]*?Answer 3</);
  assert.match(searched, /Answer 23</);

  const restored = renderTranscript(messages, { ...options, restoreEntryId: "entry-6" });
  assert.match(restored, /data-chat-scroll-anchor=""[^>]*data-entry-id="entry-6"|data-entry-id="entry-6"[^>]*data-chat-scroll-anchor=""/);
  assert.match(restored, /Question 3</);
  assert.match(restored, /Answer 23</);
});

test("renders one model row while awaiting the first assistant snapshot", () => {
  withTranscriptDom(({ host, render }) => {
    const store = createStreamingStore();
    const noticeVisibility = { cache_miss: false, model_usage: false, model_change: false, thinking_level_change: false, service_tier_change: false };
    const renderReply = (waitingForModel) => render(createElement(StreamingTranscript, {
      store, onCommit: () => {}, displayOptions: {}, waitingForModel, keyEpoch: 0,
      autoFollowPaused: false,
      model: { provider: "test", modelId: "pending-model" },
      transcript: buildChatTranscript([], {}, noticeVisibility), messages: [], entryIds: [], messageKeys: [],
      toolResultsMap: new Map(), modelNames: {}, messageCwd: "/project", sessionId: "fixture",
      sessionBusy: false, isStreaming: false, isCompacting: false, loading: false, restoringScroll: false,
      visibleCount: 100, hasEarlierMessages: false, earlierTurnCount: 0,
      hideCost: false, tokenDisplay: "flow", showTokenFlow: true, noticeVisibility,
    }));
    renderReply(false);
    assert.equal(host.innerHTML, "");
    renderReply(true);
    assert.match(host.innerHTML, /Token display: test\/pending-model/);
    assert.match(host.innerHTML, /New input: Not reported/);
    act(() => store.dispatch({ type: "snapshot", message: reply("first chunk", { model: "serving-model" }) }));
    assert.match(host.innerHTML, /Token display: test\/serving-model/);
    assert.match(host.textContent, /first chunk/);
    assert.equal(host.querySelectorAll("[data-token-flow]").length, 1);
  });
});

test("token flow displays cache-aware prompt progress and keeps final diagnostics through a history refresh", () => {
  withTranscriptDom(({ host, render }) => {
    const store = createStreamingStore();
    const noticeVisibility = { cache_miss: false, model_usage: false, model_change: false, thinking_level_change: false, service_tier_change: false };
    const completed = reply("answer", { timestamp: 2000 });
    const renderChat = (messages, waitingForModel, chatStore = store) => render(createElement(StreamingTranscript, {
      store: chatStore, onCommit: () => {}, displayOptions: {}, waitingForModel, keyEpoch: 0,
      autoFollowPaused: false, model: { provider: "test", modelId: "test" },
      transcript: buildChatTranscript(messages, {}, noticeVisibility), messages, entryIds: [],
      messageKeys: messages.map((_, index) => `live:0::${index}`),
      toolResultsMap: new Map(), modelNames: {}, sessionId: "fixture", sessionBusy: false, isStreaming: false,
      loading: false, restoringScroll: false, isCompacting: false, visibleCount: 100, hasEarlierMessages: false,
      earlierTurnCount: 0, hideCost: false, tokenDisplay: "flow", showTokenFlow: true, noticeVisibility,
    }));
    const inputRate = () => host.querySelector(".token-flow-rate-input")?.textContent;
    renderChat([], true);
    assert.equal(inputRate(), undefined);
    const progress = { total: 26624, cached: 8192, processed: 20480, elapsedMs: 4000, recentTps: 3200 };
    act(() => store.dispatch({ type: "prompt_prefill", progress }));
    assert.match(host.textContent, /12,288\/18,432/);
    assert.match(host.textContent, /66\.7%/);
    assert.equal(inputRate(), "3,200.0 t/s");
    assert.match(host.querySelector(".token-flow-prefill-details dl").textContent, /Cache Read8,192.*Estimated time left1\.92 s/);
    act(() => {
      store.dispatch({ type: "prefill_settled", timestamp: 2000, prefill: { total: 26624, cached: 8192, processed: 26624, elapsedMs: 5000 } });
      store.dispatch({ type: "end" });
      renderChat([completed], false);
    });
    assert.equal(inputRate(), "3,686.4 t/s");
    assert.doesNotMatch(host.querySelector(".token-flow-prefill-details dl").textContent, /Estimated time left/);
    renderChat([{ ...completed }], false);
    assert.equal(inputRate(), "3,686.4 t/s");
    renderChat([completed], false, createStreamingStore());
    assert.equal(inputRate(), undefined);
  });
});

test("keeps the reply's DOM when the streamed message commits", () => {
  withTranscriptDom(({ host, render }) => {
    const store = createStreamingStore();
    const noticeVisibility = { cache_miss: false, model_usage: false, model_change: false, thinking_level_change: false, service_tier_change: false };
    const streamed = reply("final words", { timestamp: 1234 });
    const renderTranscript = (messages) => render(createElement(StreamingTranscript, {
      store, onCommit: () => {}, displayOptions: {}, waitingForModel: false, keyEpoch: 0,
      autoFollowPaused: false,
      model: null,
      transcript: buildChatTranscript(messages, {}, noticeVisibility), messages, entryIds: [],
      messageKeys: messages.map((_, index) => `live:0::${index}`),
      toolResultsMap: new Map(), modelNames: {}, messageCwd: "/project", sessionId: "fixture",
      sessionBusy: false, isStreaming: false, isCompacting: false, loading: false, restoringScroll: false,
      visibleCount: 100, hasEarlierMessages: false, earlierTurnCount: 0,
      hideCost: false, tokenDisplay: "flow", showTokenFlow: true, noticeVisibility,
    }));
    renderTranscript([]);
    act(() => store.dispatch({ type: "snapshot", message: streamed }));
    const card = host.querySelector(".chat-reply-card");
    assert.ok(card);
    // message_end appends the reply and ends the stream in one render.
    act(() => {
      renderTranscript([streamed]);
      store.dispatch({ type: "end" });
    });
    assert.equal(host.querySelector(".chat-reply-card"), card);
    assert.equal(host.querySelectorAll(".chat-reply-card").length, 1);
  });
});

function withToolWire(run) {
  withTranscriptDom(({ host, render }) => {
    const window = host.ownerDocument.defaultView;
    const width = { subscribe: () => () => {}, get: () => 480 };
    const clocks = new WeakMap();
    // happy-dom does not run CSS animations. Supply the clock only when we deliver the browser event.
    window.HTMLElement.prototype.getAnimations = function () {
      return clocks.has(this) ? [clocks.get(this)] : [];
    };
    window.Element.prototype.animate = () => ({ cancel() {} });
    const clockEvent = (overlay, type) => {
      assert.ok(overlay);
      if (type === "animationstart") clocks.set(overlay, { animationName: "chat-wire-draw", ready: Promise.resolve(), startTime: 0 });
      act(() => overlay.dispatchEvent(new window.AnimationEvent(type, { animationName: "chat-wire-draw", bubbles: true })));
    };
    const renderRows = (message, { model, streaming = true, call = true, arriving = true } = {}) => render(
      createElement(ChatAnimationsContext, { value: 800 },
        createElement(FlowWidthContext, { value: width },
          model && createElement(ModelTokenFlow, { message: model, modelNames: {}, streaming }),
          call && createElement(MessageView, {
            message, toolArrival: arriving, tokenDisplay: "flow", sessionId: "wire-test",
            transcriptPart: { kind: "call", start: 1, end: 2 }, modelNames: {},
          }),
        ),
      ),
    );
    run({
      renderRows, clockEvent,
      modelOverlay: () => host.querySelector("[data-token-flow] > .token-flow-draw"),
      handoffOverlay: () => host.querySelector('[data-token-handoff="tools"] > .token-flow-draw'),
      handoffRow: () => host.querySelector('[data-token-handoff="tools"]'),
    });
  });
}

test("a live tool wire waits for both model rails even when the reply commits between them", () => {
  withToolWire(({ renderRows, clockEvent, modelOverlay, handoffOverlay, handoffRow }) => {
    const timestamp = 6700;
    const message = { ...work("ordered handoff"), timestamp };
    const waiting = reply("", { timestamp });
    renderRows(message, { model: waiting });
    const input = modelOverlay();
    clockEvent(input, "animationstart");
    assert.equal(handoffOverlay(), null);
    renderRows(message, { model: message, streaming: false, arriving: false });
    assert.equal(modelOverlay(), input, "committing must not cut off the model input");
    assert.equal(handoffOverlay(), null);
    clockEvent(input, "animationend");
    const output = modelOverlay();
    assert.notEqual(output, input);
    clockEvent(output, "animationstart");
    assert.equal(handoffOverlay(), null);
    clockEvent(output, "animationend");
    const handoff = handoffOverlay();
    clockEvent(handoff, "animationstart");
    assert.ok(handoff.querySelector(".token-flow-draw-line"));
    clockEvent(handoff, "animationend");
    assert.equal(handoffOverlay(), null);
    assert.equal(handoffRow().hasAttribute("data-flow-draw"), false);
  });
});

test("a tool wire can start after its model unmounts and cannot replay after a mid-draw remount", () => {
  withToolWire(({ renderRows, clockEvent, handoffOverlay, handoffRow }) => {
    const message = { ...work("remounted handoff"), timestamp: 6800 };
    renderRows(message, { model: message });
    assert.equal(handoffOverlay(), null);
    renderRows(message, { model: message, call: false });
    renderRows(message, { model: message });
    assert.equal(handoffOverlay(), null, "a waiting mount must not consume the draw");
    renderRows(message);
    assert.ok(handoffOverlay(), "unmounting the predecessor unblocks the tool wire");
    renderRows(message, { call: false });
    renderRows(message);
    const handoff = handoffOverlay();
    clockEvent(handoff, "animationstart");
    assert.ok(handoff.querySelector(".token-flow-draw-line"), "an overlay removed before its clock starts does not consume the draw");
    renderRows(message, { arriving: false });
    assert.equal(handoffOverlay(), handoff, "committing the call row does not restart its draw");
    renderRows(message, { call: false });
    renderRows(message);
    assert.equal(handoffOverlay(), null);
    assert.equal(handoffRow().hasAttribute("data-flow-draw"), false);
  });
});

test("moving a started tool wire never draws it again, and history renders it static", () => {
  withToolWire(({ renderRows, clockEvent, handoffOverlay, handoffRow }) => {
    const message = { ...work("moved handoff"), timestamp: 6900 };
    renderRows(message);
    const handoff = handoffOverlay();
    clockEvent(handoff, "animationstart");
    assert.ok(handoff.querySelector(".token-flow-draw-line"));
    // Moving the same DOM node can replace its CSS clock without a React remount.
    clockEvent(handoff, "animationstart");
    assert.equal(handoffOverlay(), null);
    assert.equal(handoffRow().hasAttribute("data-flow-draw"), false);
    renderRows({ ...work("historical handoff"), timestamp: 6901 }, { arriving: false });
    assert.ok(handoffRow().querySelector('[data-flow-rail="handoff"][d]'));
    assert.equal(handoffOverlay(), null);
    assert.equal(handoffRow().hasAttribute("data-flow-draw"), false);
  });
});

test("entrances wait for visibility only while auto-follow is on", () => {
  for (const trigger of ["visible", "pause", "already paused"]) {
    const intersections = new Map();
    class IntersectionObserver {
      constructor(callback) { this.callback = callback; }
      observe(element) {
        this.element = element;
        intersections.set(element, () => this.callback([{ isIntersecting: true }]));
      }
      unobserve(element) { intersections.delete(element); }
      disconnect() { this.unobserve(this.element); }
    }

    withTranscriptDom(({ host, render }) => {
      const animations = new WeakMap();
      host.ownerDocument.defaultView.HTMLElement.prototype.animate = function () {
        const animation = {
          playState: "running",
          play() { this.playState = "running"; },
          pause() { this.playState = "paused"; },
          cancel() { this.playState = "idle"; },
        };
        animations.set(this, animation);
        return animation;
      };
      const store = createStreamingStore();
      const messages = [reply("new reply")];
      const renderReply = (autoFollowPaused) => render(createElement(ChatAnimationsContext, { value: 800 }, createElement(StreamingTranscript, {
        store, onCommit: () => {}, displayOptions: {}, waitingForModel: false, model: null, autoFollowPaused,
        transcript: buildChatTranscript(messages, {}, {}), messages, entryIds: [], messageKeys: ["reply"], keyEpoch: 0,
        toolResultsMap: new Map(), modelNames: {}, sessionId: `entrance-${trigger}`,
        sessionBusy: false, isStreaming: false, isCompacting: false, loading: false, restoringScroll: false,
        visibleCount: 100, hasEarlierMessages: false, earlierTurnCount: 0,
        hideCost: false, tokenDisplay: "text", showTokenFlow: false, noticeVisibility: {},
      })));

      renderReply(trigger === "already paused");
      const row = host.querySelector('[data-chat-arrival="assistant"]');
      const animation = animations.get(row);
      if (trigger !== "already paused") {
        assert.equal(animation.playState, "paused", trigger);
        if (trigger === "pause") renderReply(true);
        else intersections.get(row)();
      }
      assert.equal(animation.playState, "running", trigger);
      assert.equal(animations.get(row), animation, trigger);
    }, { intersectionObserver: IntersectionObserver });
  }
});

test("floats only the newest prompt, and only while the setting is on", () => {
  const messages = [user, reply("first"), { ...user, content: "newest prompt" }, reply("second")];
  withTranscriptDom(({ host, render }) => {
    const noticeVisibility = { cache_miss: false, model_usage: false, model_change: false, thinking_level_change: false, service_tier_change: false };
    const promptRef = { current: null };
    const renderRows = () => render(createElement(ChatTranscript, {
      transcript: buildChatTranscript(messages, {}, noticeVisibility), showTokenFlow: false, latestPromptRef: promptRef,
      messages, entryIds: messages.map((_, idx) => `entry-${idx}`), messageKeys: messages.map((_, idx) => `message-${idx}`),
      toolResultsMap: new Map(), modelNames: {}, messageCwd: "/project", sessionId: "fixture",
      sessionBusy: false, isStreaming: false, isCompacting: false, loading: false, restoringScroll: false,
      visibleCount: 100, hasEarlierMessages: false, earlierTurnCount: 0,
      hideCost: false, tokenDisplay: "text", noticeVisibility,
    }));
    renderRows();
    const stuck = host.querySelectorAll("[data-transcript-sticky]");
    assert.equal(stuck.length, 1);
    assert.match(stuck[0].textContent, /newest prompt/);
    assert.equal(stuck[0].previousElementSibling, promptRef.current);
    act(() => setStickyPrompt(false));
    assert.equal(host.querySelectorAll("[data-transcript-sticky]").length, 0);
    assert.ok(promptRef.current);
    act(() => setStickyPrompt(true));
  });
});
