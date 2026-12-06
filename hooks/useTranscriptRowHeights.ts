"use client";

/** Gives each transcript on screen its own row-height cache and warmup queue, created by the component that owns its scroll container and read by its rows. */

import { createContext, useContext, useEffect, useState } from "react";
import { createRowHeightCache, type RowHeightCache } from "@/lib/row-height-cache";
import { createRowWarmup, type RowWarmup } from "@/lib/row-warmup";

export interface TranscriptRowHeights {
  cache: RowHeightCache;
  warmup: RowWarmup;
}

const TranscriptRowHeightsContext = createContext<TranscriptRowHeights | null>(null);
export const TranscriptRowHeightsProvider = TranscriptRowHeightsContext.Provider;

export function createTranscriptRowHeights(): TranscriptRowHeights {
  const cache = createRowHeightCache();
  return { cache, warmup: createRowWarmup(cache) };
}

/** The row heights of the transcript the caller renders in. */
export function useTranscriptRowHeights(): TranscriptRowHeights {
  return useContext(TranscriptRowHeightsContext)!;
}

/** Row heights owned by the caller's transcript: pending heights are saved when the page hides or the transcript closes, and warming resumes when it shows. */
export function useOwnTranscriptRowHeights(): TranscriptRowHeights {
  const [rowHeights] = useState(createTranscriptRowHeights);
  useEffect(() => {
    const { cache, warmup } = rowHeights;
    const onVisibility = () => {
      if (document.visibilityState === "hidden") void cache.saveRowHeights();
      else warmup.resume();
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      void cache.saveRowHeights();
    };
  }, [rowHeights]);
  return rowHeights;
}
