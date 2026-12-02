/** Lists the builtin and user-level custom tools omp offers before any session exists, for the Settings tool list. */

import { getAgentDir } from "@oh-my-pi/pi-coding-agent";
import { discoverCustomToolPaths, loadCustomTools } from "@oh-my-pi/pi-coding-agent/extensibility/custom-tools";
import { BUILTIN_TOOL_HELP, BUILTIN_TOOL_NAMES } from "@oh-my-pi/pi-coding-agent/tools/builtin-names";
import type { ToolEntry } from "@/lib/omp-types";

/**
 * Builtins are active when omp's defaults turn them on; `detected` tools depend on
 * the machine and stay off. Custom tools come only from user-level paths, the same
 * set an untrusted project's session loads, so no project code runs. Extension and
 * MCP tools exist only inside a session and are absent here.
 */
export async function listSessionlessTools(): Promise<ToolEntry[]> {
  const builtins: ToolEntry[] = BUILTIN_TOOL_NAMES.map((name) => ({
    name,
    description: BUILTIN_TOOL_HELP[name].summary,
    active: BUILTIN_TOOL_HELP[name].defaultState === "on",
  }));

  const agentDir = getAgentDir();
  const discovered = await discoverCustomToolPaths([], agentDir, agentDir);
  const userPaths = discovered.filter((tool) => tool.source?.level !== "project");
  const { tools } = await loadCustomTools(userPaths, agentDir, [...BUILTIN_TOOL_NAMES]);
  const custom: ToolEntry[] = tools.map(({ tool }) => ({
    name: tool.name,
    description: tool.description,
    active: true,
  }));

  return [...builtins, ...custom];
}
