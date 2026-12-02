"use client";

/** A React hook that loads the custom tool-icon index for a chat's folder and session, and reloads it when either changes. */

import { useEffect, useState } from "react";
import { EMPTY_TOOL_ICON_INDEX, type ToolIconIndex } from "@/lib/tool-icon-index";

export function useToolIconIndex({ cwd, sessionId, openingId }: {
  cwd?: string | null;
  sessionId?: string | null;
  openingId?: string;
}): ToolIconIndex {
  const [index, setIndex] = useState<ToolIconIndex>(EMPTY_TOOL_ICON_INDEX);

  useEffect(() => {
    const params = new URLSearchParams();
    if (cwd) params.set("cwd", cwd);
    if (sessionId) params.set("sessionId", sessionId);
    if (openingId) params.set("openingId", openingId);
    const controller = new AbortController();
    void (async () => {
      try {
        const res = await fetch(`/api/tool-icons?${params}`, { cache: "no-store", signal: controller.signal });
        if (res.ok) setIndex(await res.json() as ToolIconIndex);
        else setIndex(EMPTY_TOOL_ICON_INDEX);
      } catch {
        // Icons are decoration: the built-in ones stay until the next load.
      }
    })();
    return () => controller.abort();
  }, [cwd, sessionId, openingId]);

  return index;
}
