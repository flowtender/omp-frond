import assert from "node:assert/strict";
import test from "node:test";
import { buildChatTranscript } from "./chat-transcript.ts";

const noticeVisibility = { cache_miss: false, model_usage: false, model_change: false, thinking_level_change: false, service_tier_change: false };
const assistant = (content) => ({ role: "assistant", content, provider: "p", model: "m", timestamp: 2 });
const messages = [
  { role: "user", content: "hi", timestamp: 1 },
  assistant([{ type: "thinking", thinking: "hmm" }, { type: "text", text: "answer" }]),
];

test("the streaming model request stays a row when its reply text arrives", () => {
  const folded = buildChatTranscript(messages, {}, noticeVisibility);
  assert.equal(folded.rows.some((row) => row.kind === "model" && row.index === 1), false);

  const live = buildChatTranscript(messages, {}, noticeVisibility, 1);
  assert.equal(live.rows.some((row) => row.kind === "model" && row.index === 1), true);
  assert.equal(live.foldedRequests.has(1), false);
});
