/** Reports whether a sticky transcript row is floating at the top of the scroller, by watching the empty marker ChatTranscript places at the row's place in the flow. */

import { useEffect, useState, type RefObject } from "react";

export function useStuckRow(rowRef: RefObject<HTMLElement | null>, enabled: boolean): boolean {
  const [stuck, setStuck] = useState(false);
  useEffect(() => {
    const row = rowRef.current;
    const marker = row?.previousElementSibling;
    const root = row?.closest("[data-chat-transcript-scroll]");
    if (!enabled || !row || !marker || !root || typeof IntersectionObserver === "undefined") {
      setStuck(false);
      return;
    }
    // The row sticks once its place in the flow passes the offset it floats at.
    const offset = Math.ceil(parseFloat(getComputedStyle(row).top) || 0);
    const observer = new IntersectionObserver(([entry]) => {
      setStuck(!entry.isIntersecting && entry.boundingClientRect.top < (entry.rootBounds?.top ?? 0));
    }, { root, rootMargin: `${-offset - 1}px 0px 0px 0px` });
    observer.observe(marker);
    return () => observer.disconnect();
  }, [rowRef, enabled]);
  return stuck;
}
