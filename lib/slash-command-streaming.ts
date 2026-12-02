/** Names of the built-in slash commands the composer runs at once while a response streams. Imported by the server's command list and the composer. */

const STREAMING_BUILTIN_SLASH_COMMANDS: Record<string, true> = { session: true, models: true, copy: true };

export function isStreamingBuiltinSlashCommand(name: string): boolean {
  return Object.hasOwn(STREAMING_BUILTIN_SLASH_COMMANDS, name);
}
