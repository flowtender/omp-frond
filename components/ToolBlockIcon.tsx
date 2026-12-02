/** Picks a tool's icon kind and color from its name, or its custom icon from the chat's index, and renders the glyph as a themed mask. */

import type { McpToolLabel } from "@/lib/mcp-tool-display";
import { lookupToolIcon, TOOL_ICON_COLORS as CUSTOM_ICON_COLORS } from "@/lib/tool-icon-index";
import { useToolIcons } from "./ToolIconProvider";

type ToolIconKind = "read" | "write" | "glob" | "grep" | "edit" | "bash" | "todo" | "eval" | "task" | "browser" | "image"
  | "lsp" | "retain" | "recall" | "reflect" | "memory_edit" | "mcp" | "gitnexus-impact" | "changes" | "runtests" | "typecheck" | "gitshow" | "upstream" | "wait" | "ask" | "github" | "debug" | "generic";

const TOOL_ICON_COLORS: Record<ToolIconKind, string> = {
  read: "var(--accent)",
  write: "var(--warning)",
  glob: "var(--accent-hover)",
  grep: "var(--accent)",
  edit: "var(--warning)",
  bash: "var(--success)",
  todo: "var(--warning)",
  eval: "var(--accent-hover)",
  task: "var(--accent)",
  browser: "var(--accent-hover)",
  image: "var(--success)",
  lsp: "var(--accent)",
  retain: "var(--warning)",
  recall: "var(--accent)",
  reflect: "var(--accent-hover)",
  memory_edit: "var(--warning)",
  mcp: "var(--accent-hover)",
  "gitnexus-impact": "var(--accent)",
  changes: "var(--warning)",
  runtests: "var(--success)",
  typecheck: "var(--accent)",
  debug: "var(--accent-hover)",
  gitshow: "var(--accent-hover)",
  upstream: "var(--accent-hover)",
  wait: "var(--warning)",
  ask: "var(--accent)",
  github: "var(--text-muted)",
  generic: "var(--text-dim)",
};

function toolNameHasPart(toolName: string, part: string): boolean {
  const normalized = toolName.trim().toLowerCase();
  return normalized === part ||
    normalized.endsWith(`.${part}`) ||
    normalized.endsWith(`_${part}`) ||
    normalized.split(/[.\s:_-]+/).includes(part);
}

function getToolIconKind(toolName: string, mcpLabel?: McpToolLabel | null): ToolIconKind {
  const normalized = toolName.trim().toLowerCase();
  if (normalized.startsWith("mcp__")) {
    const isImpact = mcpLabel
      ? mcpLabel.server === "gitnexus" && mcpLabel.tool === "impact"
      : normalized === "mcp__gitnexus_impact" || normalized === "mcp__gitnexus__impact";
    return isImpact ? "gitnexus-impact" : "mcp";
  }
  switch (normalized) {
    case "lsp":
    case "retain":
    case "recall":
    case "reflect":
    case "memory_edit":
    case "wait":
    case "ask":
    case "github":
    case "debug":
      return normalized;
    // this project's own tools in .omp/tools; "impact" is the same blast-radius idea as GitNexus's
    case "impact":
      return "gitnexus-impact";
    case "changes":
    case "runtests":
    case "typecheck":
    case "gitshow":
    case "upstream":
      return normalized;
  }
  if (normalized.includes("str_replace") || normalized.includes("replace_editor") || toolNameHasPart(normalized, "edit")) return "edit";
  if (toolNameHasPart(normalized, "read") || toolNameHasPart(normalized, "cat")) return "read";
  if (toolNameHasPart(normalized, "write") || toolNameHasPart(normalized, "save")) return "write";
  if (toolNameHasPart(normalized, "glob") || toolNameHasPart(normalized, "find")) return "glob";
  if (toolNameHasPart(normalized, "grep") || toolNameHasPart(normalized, "search")) return "grep";
  if (toolNameHasPart(normalized, "bash") || toolNameHasPart(normalized, "shell") || toolNameHasPart(normalized, "exec")) return "bash";
  if (toolNameHasPart(normalized, "todo")) return "todo";
  if (toolNameHasPart(normalized, "eval")) return "eval";
  if (toolNameHasPart(normalized, "task") || toolNameHasPart(normalized, "agent")) return "task";
  if (toolNameHasPart(normalized, "browser") || toolNameHasPart(normalized, "web_search") || toolNameHasPart(normalized, "fetch")) return "browser";
  if (toolNameHasPart(normalized, "image") || toolNameHasPart(normalized, "inspect_image")) return "image";
  return "generic";
}

export function ToolBlockIcon({ toolName, mcpLabel, isError }: {
  toolName: string;
  mcpLabel?: McpToolLabel | null;
  isError: boolean;
}) {
  const kind = getToolIconKind(toolName, mcpLabel);
  const custom = lookupToolIcon(useToolIcons(), toolName, mcpLabel?.server);
  const color = isError ? "var(--danger)" : custom?.color ? CUSTOM_ICON_COLORS[custom.color] : TOOL_ICON_COLORS[kind];
  // the glyph is an alpha mask over currentColor, so it follows the theme like inline strokes did
  const mask = `url("${custom?.url ?? `/tool-icons/${kind}.svg`}") center / contain no-repeat`;

  return (
    <span
      aria-hidden="true"
      data-tool-icon={kind}
      data-tool-icon-custom={custom ? "" : undefined}
      style={{
        display: "inline-block",
        width: 14,
        height: 14,
        flexShrink: 0,
        backgroundColor: "currentColor",
        mask,
        WebkitMask: mask,
        color,
      }}
    />
  );
}
