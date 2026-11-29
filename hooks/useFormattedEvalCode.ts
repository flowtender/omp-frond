"use client";

/** A React hook that formats an eval cell one finished piece at a time, so code that is still streaming keeps the layout of what has already arrived. */

import { useEffect, useMemo, useReducer } from "react";
import type { ChunkFormatter } from "@/lib/eval-code-format";

/**
 * The cell's source with each finished piece formatted. The piece being written stays as written until it finishes;
 * once `streaming` is over, the rest is formatted too. A piece the formatter rejects stays as written.
 * `formatter` must keep its identity between renders.
 */
export function useFormattedEvalCode(source: string, streaming: boolean, enabled: boolean, formatter: ChunkFormatter): string {
  const { complete, tail } = useMemo(() => formatter.split(source), [formatter, source]);
  const chunks = useMemo(() => streaming || !tail ? complete : [...complete, tail], [complete, tail, streaming]);
  const [, answered] = useReducer((count: number) => count + 1, 0);

  useEffect(() => {
    if (!enabled) return;
    let active = true;
    for (const chunk of chunks) {
      if (formatter.peek(chunk) !== undefined) continue;
      void formatter.format(chunk).then(() => { if (active) answered(); });
    }
    return () => { active = false; };
  }, [chunks, enabled, formatter]);

  if (!enabled) return source;
  return chunks.map((chunk) => formatter.peek(chunk) ?? chunk).join("") + (streaming ? tail : "");
}
