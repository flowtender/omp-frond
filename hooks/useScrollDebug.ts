"use client";

/** Logs scroll faults to the console, with the code that last wrote the scroll offset, when `localStorage["omp-frond:scroll-debug"]` is "1". */

import { useEffect, useRef, type RefObject } from "react";
import { createScrollWatch, type ScrollSample } from "@/lib/scroll-watch";

const STORAGE_KEY = "omp-frond:scroll-debug";
const KEPT_SAMPLES = 40;
const KEPT_WRITES = 20;
const REPORTED_SAMPLES = 12;
/** Writes older than this are not blamed for a fault. */
const BLAME_WINDOW_MS = 250;

export interface ScrollDebugState {
  following: boolean;
  userIntent: boolean;
  /** Anything that helps explain the fault: the flags behind `following`, whether a run is streaming. */
  context: Record<string, unknown>;
}

interface ScrollWrite {
  time: number;
  api: string;
  args: unknown[];
  stack: string;
}

const callers = () => (new Error().stack ?? "").split("\n").slice(3, 9).map((line) => line.trim()).join("\n");

/** Wraps every API that moves `container`'s offset so a fault can name its writer; returns the undo. */
function recordWrites(container: HTMLElement, record: (api: string, args: unknown[]) => void): () => void {
  const topDescriptor = Object.getOwnPropertyDescriptor(Element.prototype, "scrollTop")!;
  const originalScrollIntoView = Element.prototype.scrollIntoView;
  for (const api of ["scrollTo", "scrollBy"] as const) {
    const original = container[api] as (...args: unknown[]) => void;
    Object.defineProperty(container, api, {
      configurable: true,
      value: (...args: unknown[]) => { record(api, args); return original.apply(container, args); },
    });
  }
  Object.defineProperty(container, "scrollTop", {
    configurable: true,
    get: () => topDescriptor.get!.call(container),
    set: (value: number) => { record("scrollTop=", [value]); topDescriptor.set!.call(container, value); },
  });
  Element.prototype.scrollIntoView = function (this: Element, ...args: []) {
    if (container.contains(this)) record("scrollIntoView", args);
    return originalScrollIntoView.apply(this, args);
  };
  return () => {
    for (const property of ["scrollTo", "scrollBy", "scrollTop"]) Reflect.deleteProperty(container, property);
    Element.prototype.scrollIntoView = originalScrollIntoView;
  };
}

export function useScrollDebug(containerRef: RefObject<HTMLElement | null>, read: () => ScrollDebugState) {
  const readRef = useRef(read);
  readRef.current = read;

  useEffect(() => {
    if (localStorage.getItem(STORAGE_KEY) !== "1") return;
    const watch = createScrollWatch();
    const samples: (ScrollSample & { context: Record<string, unknown> })[] = [];
    const writes: ScrollWrite[] = [];
    let patched: HTMLElement | null = null;
    let undo: (() => void) | undefined;
    let frame = 0;

    const sample = () => {
      frame = requestAnimationFrame(sample);
      const container = containerRef.current;
      if (container !== patched) {
        undo?.();
        patched = container;
        undo = container ? recordWrites(container, (api, args) => {
          writes.push({ time: performance.now(), api, args, stack: callers() });
          if (writes.length > KEPT_WRITES) writes.shift();
        }) : undefined;
      }
      if (!container) return;
      const { following, userIntent, context } = readRef.current();
      const current = {
        time: performance.now(),
        scrollTop: container.scrollTop,
        scrollHeight: container.scrollHeight,
        clientHeight: container.clientHeight,
        following,
        userIntent,
        context,
      };
      samples.push(current);
      if (samples.length > KEPT_SAMPLES) samples.shift();
      for (const anomaly of watch.observe(current)) {
        console.warn(`[scroll-debug] ${anomaly.kind}`, {
          ...anomaly,
          recentWrites: writes.filter((write) => current.time - write.time <= BLAME_WINDOW_MS),
          recentSamples: samples.slice(-REPORTED_SAMPLES),
        });
      }
    };
    frame = requestAnimationFrame(sample);
    return () => {
      cancelAnimationFrame(frame);
      undo?.();
    };
  }, [containerRef]);
}
