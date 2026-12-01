"use client";

/** Measures the chat column, the transcript's sides and the composer's top edge, in the column's own coordinates, as their layout changes. */

import { useEffect, useState, type RefObject } from "react";

export interface DockGeometry {
  width: number;
  height: number;
  /** Null while the transcript or the composer is not mounted. */
  contentLeft: number | null;
  contentRight: number | null;
  composerTop: number | null;
}

const sameGeometry = (a: DockGeometry, b: DockGeometry) =>
  a.width === b.width && a.height === b.height && a.contentLeft === b.contentLeft
  && a.contentRight === b.contentRight && a.composerTop === b.composerTop;

export function useDockGeometry(columnRef: RefObject<HTMLElement | null>): DockGeometry | null {
  const [geometry, setGeometry] = useState<DockGeometry | null>(null);

  useEffect(() => {
    const column = columnRef.current;
    if (!column) return;
    const observed = new Set<Element>([column]);
    let frame = 0;
    let trackedContent: Element | null = null;
    let trackedComposer: Element | null = null;

    const measure = () => {
      const box = column.getBoundingClientRect();
      trackedContent = column.querySelector("[data-transcript-content]");
      trackedComposer = column.querySelector("[data-chat-composer]");
      // The transcript and composer resize independently of the column.
      for (const element of [trackedContent, trackedComposer]) {
        if (element && !observed.has(element)) { observed.add(element); resizes.observe(element); }
      }
      const contentBox = trackedContent?.getBoundingClientRect();
      const composerBox = trackedComposer?.getBoundingClientRect();
      const next: DockGeometry = {
        width: Math.round(box.width),
        height: Math.round(box.height),
        contentLeft: contentBox ? Math.round(contentBox.left - box.left) : null,
        contentRight: contentBox ? Math.round(contentBox.right - box.left) : null,
        composerTop: composerBox ? Math.round(composerBox.top - box.top) : null,
      };
      setGeometry((current) => (current && sameGeometry(current, next) ? current : next));
    };

    const resizes = new ResizeObserver(measure);
    resizes.observe(column);
    // The transcript and composer mount and unmount with the chat; only a change of either needs a new measure.
    const mutations = new MutationObserver(() => {
      if (column.querySelector("[data-transcript-content]") === trackedContent
        && column.querySelector("[data-chat-composer]") === trackedComposer) return;
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(measure);
    });
    mutations.observe(column, { childList: true, subtree: true });
    measure();
    return () => {
      cancelAnimationFrame(frame);
      mutations.disconnect();
      resizes.disconnect();
    };
  }, [columnRef]);

  return geometry;
}
