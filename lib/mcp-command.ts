/** Routes bare `/mcp` to Settings when no third-party command or prompt template owns that name. */

/** Source path accepted for legacy built-in MCP commands. */
export const MCP_EXTENSION_PATH = "builtin:mcp";

export const MCP_COMMAND_NAME = "mcp";

/** Command metadata read from the session's command list. */
export interface McpCommandCandidate {
  name: string;
  source?: string;
  sourceInfo?: { path?: string };
}

/** Whether a command uses the legacy built-in MCP name and source path. */
export function isBuiltinMcpCommand(command: McpCommandCandidate): boolean {
  return command.name === MCP_COMMAND_NAME && command.sourceInfo?.path === MCP_EXTENSION_PATH;
}

/** Matches extension MCP command names, including numbered names, but excludes prompt templates. */
export function isMcpExtensionCommand(command: McpCommandCandidate): boolean {
  if (command.source === "prompt") return false;
  return command.name === MCP_COMMAND_NAME || /^mcp:\d+$/.test(command.name);
}

/** Classifies a prompt for the legacy MCP registration protocol. */
export function mcpPromptPreparation(message: string, commands: readonly McpCommandCandidate[]): "wait" | "register" | "none" {
  if (!message.startsWith("/")) return "wait";
  const space = message.indexOf(" ");
  const name = space === -1 ? message.slice(1) : message.slice(1, space);
  const command = commands.find((candidate) => candidate.name === name);
  if (!command) return "wait";
  return isBuiltinMcpCommand(command) ? "register" : "none";
}

/** Whether a composer message is `/mcp` alone, with no subcommand. */
export function isBareMcpCommand(message: string): boolean {
  return message.trim() === `/${MCP_COMMAND_NAME}`;
}

/**
 * Whether a bare `/mcp` opens Settings › MCP instead of being sent, given the
 * session's command list: when omp's native built-in or the legacy built-in
 * owns `/mcp`, or when no command has that exact name. Third-party commands,
 * prompt templates, and subcommands keep their existing dispatch.
 */
export function bareMcpOpensSettings(commands: readonly McpCommandCandidate[]): boolean {
  if (commands.some((command) =>
    (command.name === MCP_COMMAND_NAME && command.source === "builtin") || isBuiltinMcpCommand(command)
  )) return true;
  return !commands.some((command) => command.name === MCP_COMMAND_NAME);
}
