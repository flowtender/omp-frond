/** Estimates a streaming reply's token count from its blocks and smooths its tokens-per-second rate while it streams. */

import { useEffect, useMemo, useRef, useState } from "react";
import { smoothStreamRate, streamRateKey, streamRateStart, streamTokensPerSecond, type StreamRateStart } from "@/lib/stream-token-rate";
import type { AssistantContentBlock, AssistantMessage } from "@/lib/types";

// CJK chars ~1 token each (GLM/DeepSeek/GPT-o200k); other chars ~4 chars/token.
const CJK_PATTERN = /[\u3000-\u30ff\u3400-\u9fff\uf900-\ufaff\u{20000}-\u{2fa1f}\uac00-\ud7af]/u;
const RATE_SAMPLE_MS = 300;

function estimateTokens(text: string): number {
  let cjk = 0;
  let rest = 0;
  for (const ch of text) {
    if (CJK_PATTERN.test(ch)) cjk++;
    else rest++;
  }
  return cjk + rest / 4;
}

interface TokenEstimateCacheEntry {
  text: string;
  tokens: number;
}

export function getTokenEstimateText(block: AssistantContentBlock): string | null {
  if (block.type === "text") return block.text;
  if (block.type === "thinking") return block.summary === true || block.redacted === true ? null : block.thinking;
  if (block.type === "toolCall") return block.rawInput ?? JSON.stringify(block.input ?? {}) ?? "";
  return null;
}

/** A summarized or redacted thinking block hides most of what the model generated, so its text says nothing about the token rate. */
export function hidesReasoning(content: readonly AssistantContentBlock[]): boolean {
  return content.some((block) => block.type === "thinking" && (block.summary === true || block.redacted === true));
}

function isHighSurrogate(codeUnit: number): boolean {
  return codeUnit >= 0xd800 && codeUnit <= 0xdbff;
}

function isLowSurrogate(codeUnit: number): boolean {
  return codeUnit >= 0xdc00 && codeUnit <= 0xdfff;
}

function estimateUpdatedTokens(previous: TokenEstimateCacheEntry | undefined, text: string): number {
  if (!previous || !text.startsWith(previous.text)) return estimateTokens(text);

  let baseTokens = previous.tokens;
  let suffixStart = previous.text.length;
  // A streamed delta can complete a surrogate pair that was counted as two
  // non-CJK code points in the previous update.
  if (
    suffixStart > 0
    && suffixStart < text.length
    && isHighSurrogate(previous.text.charCodeAt(suffixStart - 1))
    && isLowSurrogate(text.charCodeAt(suffixStart))
  ) {
    baseTokens -= 1 / 4;
    suffixStart--;
  }
  return baseTokens + estimateTokens(text.slice(suffixStart));
}

/** Tokens streamed so far across all of the reply's blocks, and their smoothed rate; zero and null once it stops streaming. */
export function useStreamingStats(message: AssistantMessage, isStreaming: boolean) {
  const [tps, setTps] = useState<number | null>(null);
  const cacheRef = useRef<Map<number, TokenEstimateCacheEntry>>(new Map());
  const estimatedTokens = useMemo(() => {
    if (!isStreaming) {
      cacheRef.current = new Map();
      return 0;
    }
    const next = new Map<number, TokenEstimateCacheEntry>();
    let total = 0;
    message.content.forEach((block, index) => {
      const text = getTokenEstimateText(block);
      if (text === null) return;
      const tokens = estimateUpdatedTokens(cacheRef.current.get(index), text);
      next.set(index, { text, tokens });
      total += tokens;
    });
    cacheRef.current = next;
    return total;
  }, [message.content, isStreaming]);
  const estimateRef = useRef(estimatedTokens);
  estimateRef.current = estimatedTokens;
  const rateKey = streamRateKey(message);

  useEffect(() => {
    setTps(null);
    if (!isStreaming) return;
    let start: StreamRateStart | null = null;
    let smoothed: number | null = null;
    let sampledAt = 0;
    const id = setInterval(() => {
      const tokens = estimateRef.current;
      if (tokens === 0) return;
      const now = Date.now();
      start ??= streamRateStart(rateKey, tokens, now);
      const rate = streamTokensPerSecond(start, tokens, now);
      if (rate === null) return;
      smoothed = smoothStreamRate(smoothed, rate, now - sampledAt);
      sampledAt = now;
      setTps(Math.round(smoothed * 10) / 10);
    }, RATE_SAMPLE_MS);
    return () => clearInterval(id);
  }, [isStreaming, rateKey]);

  return { estimatedTokens, tps, rateHidden: hidesReasoning(message.content) };
}
