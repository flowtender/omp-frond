/** Formats a complete eval cell in one request, JavaScript in a Web Worker and Python on the server, and caches the answer for the cell's source and settings. */

import { formatEvalPython, type PythonFormatRequest } from "./eval-code-format";

export type EvalLanguage = "js" | "python";

const MAX_CACHE_ENTRIES = 200;
const cache = new Map<string, string>();
const pending = new Map<string, Promise<string>>();

let worker: Worker | undefined;
let nextRequestId = 0;
const workerRequests = new Map<number, { source: string; resolve: (formatted: string) => void }>();

/** Drops the worker and gives every waiting cell its source back; the next request starts a new worker. */
function stopWorker() {
  worker?.terminate();
  worker = undefined;
  for (const { source, resolve } of workerRequests.values()) resolve(source);
  workerRequests.clear();
}

function startWorker(): Worker {
  const started = new Worker(new URL("./eval-format.worker.ts", import.meta.url));
  started.onmessage = ({ data }: MessageEvent<{ id: number; formatted: string }>) => {
    const request = workerRequests.get(data.id);
    if (!request) return;
    workerRequests.delete(data.id);
    request.resolve(typeof data.formatted === "string" ? data.formatted : request.source);
  };
  started.onerror = stopWorker;
  started.onmessageerror = stopWorker;
  return started;
}

function formatJavaScript(source: string): Promise<string> {
  if (/^\s*%/.test(source)) return Promise.resolve(source);
  const { promise, resolve } = Promise.withResolvers<string>();
  const id = nextRequestId++;
  workerRequests.set(id, { source, resolve });
  try {
    worker ??= startWorker();
    worker.postMessage({ id, source });
  } catch {
    stopWorker();
  }
  return promise;
}

function keyFor(source: string, language: EvalLanguage, { cwd, formatter }: PythonFormatRequest): string {
  return language === "js" ? JSON.stringify([language, source]) : JSON.stringify([language, formatter, cwd ?? "", source]);
}

/** The cell's formatted source if it has been formatted, undefined until then. */
export function peekWholeEvalCode(source: string, language: EvalLanguage, request: PythonFormatRequest): string | undefined {
  return cache.get(keyFor(source, language, request));
}

/** Formats one complete cell. Concurrent calls for the same cell share one request; a cell the formatter rejects resolves to its own source. */
export function formatWholeEvalCode(source: string, language: EvalLanguage, request: PythonFormatRequest): Promise<string> {
  const key = keyFor(source, language, request);
  const cached = cache.get(key);
  if (cached !== undefined) return Promise.resolve(cached);
  const inFlight = pending.get(key);
  if (inFlight) return inFlight;
  const result = (language === "js" ? formatJavaScript(source) : formatEvalPython(source, request))
    .catch(() => source)
    .then((formatted) => {
      pending.delete(key);
      cache.set(key, formatted);
      if (cache.size > MAX_CACHE_ENTRIES) cache.delete(cache.keys().next().value!);
      return formatted;
    });
  pending.set(key, result);
  return result;
}
