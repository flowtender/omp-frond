/** Web Worker that prices transcript rows from their text with OffscreenCanvas text metrics, so estimating a long conversation never blocks the main thread. */

import { estimateRowHeight, type EstimateBlock, type EstimateMetrics } from "./row-height-estimate";

export interface RowEstimateRequest {
  id: number;
  metrics: EstimateMetrics & { fontFamily: string };
  rows: { key: string; blocks: EstimateBlock[] }[];
}

export interface RowEstimateResponse {
  id: number;
  /** Row key to estimated height; empty when the worker has no text metrics. */
  heights: Record<string, number>;
}

const scope = self as unknown as {
  onmessage: ((event: MessageEvent<RowEstimateRequest>) => unknown) | null;
  postMessage(message: RowEstimateResponse): void;
};

scope.onmessage = ({ data: { id, metrics, rows } }) => {
  const heights: Record<string, number> = {};
  if (typeof OffscreenCanvas !== "undefined") {
    const context = new OffscreenCanvas(1, 1).getContext("2d");
    if (context) {
      context.font = `${metrics.fontSize}px ${metrics.fontFamily}`;
      const measure = (text: string) => context.measureText(text).width;
      for (const { key, blocks } of rows) heights[key] = estimateRowHeight(blocks, metrics, measure);
    }
  }
  scope.postMessage({ id, heights });
};
