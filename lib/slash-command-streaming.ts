/** Names of the built-in slash commands the composer runs at once while a response streams. Imported by the server's command list and the composer. */

/** `bare`: only without arguments, since with them the command changes the session. `session` takes arguments because its delete and pin are refused while streaming, by the hook and omp's handler. */
const STREAMING_BUILTIN_SLASH_COMMANDS: Record<string, "any" | "bare"> = { session: "any", copy: "any", model: "bare", models: "bare" };

export function isStreamingBuiltinSlashCommand(name: string, hasArgs = false): boolean {
  if (!Object.hasOwn(STREAMING_BUILTIN_SLASH_COMMANDS, name)) return false;
  return !hasArgs || STREAMING_BUILTIN_SLASH_COMMANDS[name] === "any";
}
