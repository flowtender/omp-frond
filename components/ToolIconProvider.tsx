"use client";

/** Supplies the chat's custom tool-icon index to every tool icon beneath it. */

import { createContext, useContext, type ReactNode } from "react";
import { useToolIconIndex } from "@/hooks/useToolIconIndex";
import { EMPTY_TOOL_ICON_INDEX, type ToolIconIndex } from "@/lib/tool-icon-index";

const ToolIconContext = createContext<ToolIconIndex>(EMPTY_TOOL_ICON_INDEX);

/** The index of the nearest provider; empty outside one, so icons fall back to the built-in set. */
export function useToolIcons(): ToolIconIndex {
  return useContext(ToolIconContext);
}

export function ToolIconProvider({ cwd, sessionId, openingId, children }: {
  cwd?: string | null;
  sessionId?: string | null;
  openingId?: string;
  children: ReactNode;
}) {
  const index = useToolIconIndex({ cwd, sessionId, openingId });
  return <ToolIconContext value={index}>{children}</ToolIconContext>;
}
