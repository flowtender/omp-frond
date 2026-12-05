/** Names of the built-in slash commands the composer runs at once while a response streams. Imported by the server's command list and the composer. */

/**
 * `bare`: only without arguments, since with them the command changes the session. `session` and `delete` take arguments because
 * their delete is refused while streaming, by the hook and omp's handler. The commands that open a panel or queue a message run at once.
 */
const STREAMING_BUILTIN_SLASH_COMMANDS: Record<string, "any" | "bare"> = {
  session: "any", delete: "any", copy: "any", model: "bare", models: "bare", queue: "any", tree: "any", new: "any",
  settings: "any", setup: "any", providers: "any", login: "any", logout: "any", extensions: "any", status: "any", agents: "any",
};

export function isStreamingBuiltinSlashCommand(name: string, hasArgs = false): boolean {
  if (!Object.hasOwn(STREAMING_BUILTIN_SLASH_COMMANDS, name)) return false;
  return !hasArgs || STREAMING_BUILTIN_SLASH_COMMANDS[name] === "any";
}
