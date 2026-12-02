/** Draws a batch of tool calls as handoff icons: a running call sparks, a failed call is tinted, and an icon-only call opens its card on click. */

import { ranToolNames } from "@/lib/inline-tool-display";
import { useToolExpansionPreference, useToolExpansionPreferences } from "@/lib/expansion-preference";
import { mcpToolLabel } from "@/lib/mcp-tool-display";
import { setToolCallExpanded, toolCallFailureCount, useToolCallExpanded } from "@/lib/tool-call-expansion";
import type { ToolCallContent, ToolResultMessage } from "@/lib/types";
import { ReorderSlide } from "./ReorderSlide";
import { SparkOutline } from "./SparkOutline";
import { ToolBlockIcon } from "./ToolBlockIcon";

export interface ToolCallEntry {
  block: ToolCallContent;
  originalIndex: number;
}

export function toolMotion(timing: ToolResultMessage["liveTiming"], arrived?: boolean, failed?: boolean) {
  if (timing && timing.endedAt === undefined) return "running";
  if (timing || arrived) return failed ? "failed" : "done";
}

function ToolCallIcon({ block, ranName, slot, result }: { block: ToolCallContent; ranName: string; slot: number; result?: ToolResultMessage }) {
  const iconOnly = useToolExpansionPreference(block.toolName) === "icon";
  const expanded = useToolCallExpanded(block.toolCallId) === true;
  const running = result?.liveTiming !== undefined && result.liveTiming.endedAt === undefined;
  const shared = {
    className: "token-flow-handoff-icon",
    title: ranName,
    "data-slide-id": `${block.toolCallId}:${slot}`,
    "data-chat-tool-state": toolMotion(result?.liveTiming),
  };
  const glyph = (
    <>
      <span className="sr-only">{ranName}</span>
      <ToolBlockIcon toolName={ranName} mcpLabel={mcpToolLabel(ranName)} isError={toolCallFailureCount(block, result) > 0} />
      {running && <SparkOutline />}
    </>
  );
  return iconOnly
    ? <button type="button" {...shared} aria-expanded={expanded} onClick={() => setToolCallExpanded(block.toolCallId, !expanded)}>{glyph}</button>
    : <span {...shared}>{glyph}</span>;
}

/** `iconOnly` keeps just the calls whose tool is in icon-only mode, for a line that stands where their cards would be. */
export function ToolCallIcons({ items, toolResults, iconOnly, className }: {
  items: readonly ToolCallEntry[];
  toolResults?: Map<string, ToolResultMessage>;
  iconOnly?: boolean;
  className: string;
}) {
  const modes = useToolExpansionPreferences(items.map(({ block }) => block.toolName));
  const shown = iconOnly ? items.filter((_, index) => modes[index] === "icon") : items;
  if (shown.length === 0) return null;
  const icons = shown.flatMap(({ block }) => {
    const result = toolResults?.get(block.toolCallId);
    return ranToolNames(block.toolName, result)
      .map((ranName, slot) => <ToolCallIcon key={`${block.toolCallId}:${slot}`} block={block} ranName={ranName} slot={slot} result={result} />);
  });
  return <ReorderSlide className={className} order={shown.map(({ block }) => block.toolCallId).join()}>{icons}</ReorderSlide>;
}
