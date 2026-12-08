/** Reads provider-reported prompt progress and final input timing from OpenAI-compatible stream frames. */

export interface PromptPrefill {
  total: number;
  cached: number;
  processed: number;
  elapsedMs?: number;
  recentTps?: number;
}

export interface PromptPrefillFrame {
  responseId: string;
  progress?: PromptPrefill;
  final?: PromptPrefill;
}

function record(value: unknown): Record<string, unknown> | undefined {
  return value !== null && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
}

function count(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

function elapsed(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : undefined;
}

export function promptProgressRequested(extraBody: unknown): boolean {
  return record(extraBody)?.return_progress === true;
}

export function readPromptPrefillFrame(data: string, previous?: PromptPrefillFrame): PromptPrefillFrame | undefined {
  if (!data.includes('"prompt_progress"') && !data.includes('"prompt_tokens_details"')) return;
  let chunk: Record<string, unknown> | undefined;
  try {
    chunk = record(JSON.parse(data));
  } catch {
    return;
  }
  const responseId = chunk?.id;
  if (typeof responseId !== "string" || !responseId) return;
  const progress = record(chunk?.prompt_progress);
  const last = previous?.responseId === responseId ? previous.progress : undefined;
  if (progress) {
    const { total, cache: cached, processed } = progress;
    const elapsedMs = elapsed(progress.time_ms);
    if (!count(total) || !count(cached) || !count(processed) || total === 0 || cached > processed || processed > total) return;
    const samePrompt = last?.total === total && last.cached === cached;
    if (samePrompt && last.processed === processed && last.elapsedMs === elapsedMs) return;
    const deltaMs = samePrompt && last.elapsedMs !== undefined && elapsedMs !== undefined ? elapsedMs - last.elapsedMs : 0;
    const recentTps = last && deltaMs > 0 && processed >= last.processed ? (processed - last.processed) * 1000 / deltaMs : undefined;
    return { responseId, progress: { total, cached, processed, elapsedMs, recentTps } };
  }
  const usage = record(chunk?.usage);
  const total = usage?.prompt_tokens;
  const cached = record(usage?.prompt_tokens_details)?.cached_tokens;
  if (!count(total) || !count(cached) || total === 0 || cached > total) return;
  return {
    responseId,
    final: { total, cached, processed: total, elapsedMs: elapsed(record(chunk?.timings)?.prompt_ms) },
  };
}

export function promptPrefillAverage({ processed, cached, elapsedMs }: PromptPrefill): number | undefined {
  return processed > cached && elapsedMs ? (processed - cached) * 1000 / elapsedMs : undefined;
}
