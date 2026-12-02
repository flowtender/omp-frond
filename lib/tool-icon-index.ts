/** Types and lookup for the tool-icon index the server builds, shared by the service that fills it and the browser that reads it. */

/** Theme colours a custom icon may ask for; an arbitrary CSS value never reaches a style attribute. */
export const TOOL_ICON_COLORS = {
  accent: "var(--accent)",
  "accent-hover": "var(--accent-hover)",
  success: "var(--success)",
  warning: "var(--warning)",
  "text-muted": "var(--text-muted)",
  "text-dim": "var(--text-dim)",
} as const;

export type ToolIconColorName = keyof typeof TOOL_ICON_COLORS;

export function isToolIconColorName(value: unknown): value is ToolIconColorName {
  return typeof value === "string" && Object.hasOwn(TOOL_ICON_COLORS, value);
}

/** An icon the browser loads by URL; `color` is absent when the tool keeps its built-in colour. */
export interface ToolIconRef {
  url: string;
  color?: ToolIconColorName;
}

/**
 * Where the browser finds a custom icon, in the order it asks:
 * the tool's exact name, the MCP server a result names, then the first matching name pattern.
 */
export interface ToolIconIndex {
  exact: Record<string, ToolIconRef>;
  mcpServers: Record<string, ToolIconRef>;
  globs: Array<{ pattern: string; icon: ToolIconRef }>;
}

export const EMPTY_TOOL_ICON_INDEX: ToolIconIndex = { exact: {}, mcpServers: {}, globs: [] };

/** Whether `pattern`, in which `*` matches any run of characters, matches all of `text`. */
export function globMatches(pattern: string, text: string): boolean {
  const source = pattern.split("*").map((part) => part.replace(/[.+?^${}()|[\]\\]/g, "\\$&")).join("[\\s\\S]*");
  return new RegExp(`^${source}$`).test(text);
}

export function lookupToolIcon(index: ToolIconIndex, toolName: string, mcpServer?: string): ToolIconRef | undefined {
  if (Object.hasOwn(index.exact, toolName)) return index.exact[toolName];
  if (mcpServer && Object.hasOwn(index.mcpServers, mcpServer)) return index.mcpServers[mcpServer];
  return index.globs.find(({ pattern }) => globMatches(pattern, toolName))?.icon;
}
