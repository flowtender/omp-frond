"use client";

/** A React hook that formats an eval cell: finished pieces while it streams, then the whole cell once it is complete. */

import { useEffect, useMemo, useReducer, useRef } from "react";
import { javascriptChunkFormatter, pythonChunkFormatter, type PythonFormatRequest } from "@/lib/eval-code-format";
import { formatWholeEvalCode, peekWholeEvalCode, type EvalLanguage } from "@/lib/eval-whole-format";

/**
 * The cell's source, formatted as far as answers have arrived. While `streaming`, each finished piece is formatted and
 * the piece being written stays as written. Once the cell is complete it is formatted whole, off the main thread; until
 * that answer arrives the cell keeps what it showed (the formatted pieces if it streamed, its raw source if it was
 * already complete). Anything the formatter rejects stays as written.
 */
export function useFormattedEvalCode(
  source: string,
  language: EvalLanguage,
  streaming: boolean,
  enabled: boolean,
  { cwd, formatter: pythonFormatter }: PythonFormatRequest,
): string {
  const request = useMemo(() => ({ cwd, formatter: pythonFormatter }), [cwd, pythonFormatter]);
  const chunker = useMemo(() => language === "js" ? javascriptChunkFormatter : pythonChunkFormatter(request), [language, request]);
  const streamed = useRef(streaming);
  // Only a cell that streamed has finished pieces to show; one that arrived complete waits for its whole-cell answer.
  const { complete, tail } = useMemo(
    () => streaming || streamed.current ? chunker.split(source) : { complete: [], tail: source },
    [chunker, source, streaming],
  );
  const [, answered] = useReducer((count: number) => count + 1, 0);

  useEffect(() => {
    if (streaming) streamed.current = true;
    if (!enabled) return;
    let active = true;
    const done = () => { if (active) answered(); };
    if (streaming) {
      for (const chunk of complete) {
        if (chunker.peek(chunk) === undefined) void chunker.format(chunk).then(done);
      }
    } else if (peekWholeEvalCode(source, language, request) === undefined) {
      void formatWholeEvalCode(source, language, request).then(done);
    }
    return () => { active = false; };
  }, [source, language, request, chunker, complete, streaming, enabled]);

  if (!enabled) return source;
  if (!streaming) {
    const whole = peekWholeEvalCode(source, language, request);
    if (whole !== undefined) return whole;
    if (!streamed.current) return source;
  }
  return complete.map((chunk) => chunker.peek(chunk) ?? chunk).join("") + tail;
}
