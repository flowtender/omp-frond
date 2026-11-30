/** Sends rows to the estimate worker and returns their heights; a failed or unsupported worker yields no estimates, never main-thread work. */

import type { EstimateBlock, EstimateMetrics } from "./row-height-estimate";
import type { RowEstimateRequest, RowEstimateResponse } from "./row-height-estimate.worker";

export type RowEstimator = (
  metrics: EstimateMetrics & { fontFamily: string },
  rows: { key: string; blocks: EstimateBlock[] }[],
) => Promise<Record<string, number>>;

let worker: Worker | undefined;
let nextRequestId = 0;
const requests = new Map<number, (heights: Record<string, number>) => void>();

function stopWorker() {
  worker?.terminate();
  worker = undefined;
  for (const resolve of requests.values()) resolve({});
  requests.clear();
}

function startWorker(): Worker {
  const started = new Worker(new URL("./row-height-estimate.worker.ts", import.meta.url));
  started.onmessage = ({ data }: MessageEvent<RowEstimateResponse>) => {
    requests.get(data.id)?.(data.heights);
    requests.delete(data.id);
  };
  started.onerror = stopWorker;
  started.onmessageerror = stopWorker;
  return started;
}

export const estimateRowsInWorker: RowEstimator = (metrics, rows) => {
  const { promise, resolve } = Promise.withResolvers<Record<string, number>>();
  const id = nextRequestId++;
  requests.set(id, resolve);
  try {
    worker ??= startWorker();
    worker.postMessage({ id, metrics, rows } satisfies RowEstimateRequest);
  } catch {
    stopWorker();
  }
  return promise;
};
