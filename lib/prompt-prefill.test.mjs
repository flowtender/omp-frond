import assert from "node:assert/strict";
import test from "node:test";
import { promptPrefillAverage, readPromptPrefillFrame } from "./prompt-prefill.ts";

const sample = (id, processed, time_ms, cache = 8192) => JSON.stringify({
  id, prompt_progress: { total: 26624, cache, processed, time_ms },
});

test("prefill throughput excludes the reused prefix and uses server time between samples", () => {
  const first = readPromptPrefillFrame(sample("chat-1", 17280, 3000));
  const second = readPromptPrefillFrame(sample("chat-1", 20480, 4000), first);
  assert.equal(second.progress.processed - second.progress.cached, 12288);
  assert.equal(second.progress.total - second.progress.cached, 18432);
  assert.equal(second.progress.recentTps, 3200);
  assert.equal(promptPrefillAverage(second.progress), 3072);
  assert.equal(readPromptPrefillFrame(sample("chat-1", 20480, 4000), second), undefined);
  assert.equal(readPromptPrefillFrame(sample("retry", 20480, 4000), second).progress.recentTps, undefined);
  assert.equal(readPromptPrefillFrame(sample("chat-1", 23552, 4000), second).progress.recentTps, undefined);
});

test("terminal usage supplies exact counts even if the engine skipped live progress", () => {
  const final = readPromptPrefillFrame(JSON.stringify({
    id: "short-prompt", usage: { prompt_tokens: 20100, prompt_tokens_details: { cached_tokens: 19600 } },
    timings: { prompt_ms: 250 },
  })).final;
  assert.equal(final.processed - final.cached, 500);
  assert.equal(promptPrefillAverage(final), 2000);

  const cached = readPromptPrefillFrame(JSON.stringify({
    id: "warm", usage: { prompt_tokens: 20100, prompt_tokens_details: { cached_tokens: 20100 } },
  })).final;
  assert.equal(cached.processed - cached.cached, 0);
  assert.equal(promptPrefillAverage(cached), undefined);
});

test("invalid or unrelated frames never show fabricated prompt counts", () => {
  for (const data of ["[DONE]", '{"prompt_progress":', sample("chat-1", 10, 2000),
    sample("chat-1", 99999, 2000), '{"id":"chat-1","usage":{"prompt_tokens":3}}']) {
    assert.equal(readPromptPrefillFrame(data), undefined);
  }
});
