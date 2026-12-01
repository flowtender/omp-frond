/** Decides which composer `/mcp` commands the built-in handles: bare `/mcp` opens Settings and reconnecting subcommands run on the worker, unless a third-party command or prompt template owns the name. */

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

/** The first word of `/mcp <args>`, lowercased. */
function mcpVerb(args: string): string {
  return args.trim().split(/\s/, 1)[0]?.toLowerCase() ?? "";
}

/** `/mcp` subcommands that change which servers exist or run; the session reconnects after one succeeds. */
const MCP_RECONNECT_VERBS: Record<string, true> = { add: true, remove: true, rm: true, enable: true, disable: true, reload: true };

/** Whether `/mcp <args>` is one of the subcommands that make the session reconnect its MCP servers. */
export function isMcpReconnectCommand(args: string): boolean {
  return Object.hasOwn(MCP_RECONNECT_VERBS, mcpVerb(args));
}

/** `/mcp` subcommands that sign a server in or out or reconnect it; omp's text mode cannot run them for a browser, so Settings › MCP does. */
const MCP_SETTINGS_VERBS: Record<string, true> = { reauth: true, unauth: true, reconnect: true };

/** Whether `/mcp <args>` is a subcommand whose work Settings › MCP does instead. */
export function isMcpSettingsCommand(args: string): boolean {
  return Object.hasOwn(MCP_SETTINGS_VERBS, mcpVerb(args));
}
