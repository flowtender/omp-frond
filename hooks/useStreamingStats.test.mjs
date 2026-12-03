import assert from "node:assert/strict";
import test from "node:test";
import { getTokenEstimateText, hidesReasoning } from "./useStreamingStats.ts";

test("a summarized or redacted thinking block hides the rate; plain thinking and text do not", () => {
  assert.equal(hidesReasoning([{ type: "thinking", thinking: "x", summary: true }]), true);
  assert.equal(hidesReasoning([{ type: "thinking", thinking: "", redacted: true }, { type: "text", text: "a" }]), true);
  assert.equal(hidesReasoning([{ type: "thinking", thinking: "x", summary: false }, { type: "text", text: "a" }]), false);
  assert.equal(hidesReasoning([{ type: "thinking", thinking: "x" }]), false);
});

test("summarized and redacted thinking add nothing to the streamed token estimate", () => {
  assert.equal(getTokenEstimateText({ type: "thinking", thinking: "a summary", summary: true }), null);
  assert.equal(getTokenEstimateText({ type: "thinking", thinking: "", redacted: true }), null);
  assert.equal(getTokenEstimateText({ type: "thinking", thinking: "raw" }), "raw");
});

