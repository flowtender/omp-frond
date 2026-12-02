/** Reads the slash command typed in the composer and says what its arguments look like: the hint, subcommands still possible, and the subcommand already chosen. */

import type { SlashCommandInfo } from "./omp-types";

export type SlashSubcommand = NonNullable<SlashCommandInfo["subcommands"]>[number];

export interface SlashArgumentHelp {
  command: SlashCommandInfo;
  /** Text after the command name, with the whitespace between removed. */
  typed: string;
  /** Subcommands the typed text can still become; empty once one is chosen. */
  candidates: SlashSubcommand[];
  /** The subcommand the typed text starts with, followed by a space. */
  subcommand?: SlashSubcommand;
}

function findSlashCommand(commands: SlashCommandInfo[], name: string): SlashCommandInfo | undefined {
  const lowered = name.toLowerCase();
  return commands.find((command) => command.name.toLowerCase() === lowered)
    ?? commands.find((command) => command.aliases?.some((alias) => alias.toLowerCase() === lowered));
}

/**
 * Help for the arguments of `value` once its command name is complete, which
 * is when a space follows it. Null for text that is not a single-line slash
 * command with a known name.
 */
export function resolveSlashArgumentHelp(value: string, commands: SlashCommandInfo[]): SlashArgumentHelp | null {
  const match = /^\/(\S+)[ \t]+([^\n]*)$/.exec(value);
  if (!match) return null;
  const command = findSlashCommand(commands, match[1]);
  if (!command) return null;

  const typed = match[2];
  const typedLower = typed.toLowerCase();
  const subcommands = command.subcommands ?? [];
  // Names may hold a space ("mm list"), so the longest chosen name wins.
  const subcommand = subcommands
    .filter((sub) => typedLower.startsWith(`${sub.name.toLowerCase()} `))
    .sort((a, b) => b.name.length - a.name.length)[0];
  const candidates = subcommand
    ? []
    : subcommands.filter((sub) => sub.name.toLowerCase().startsWith(typedLower));
  return { command, typed, candidates, subcommand };
}

/** `value` with the subcommand being typed replaced by `subcommand`, followed by a space. */
export function completeSlashSubcommand(value: string, subcommand: SlashSubcommand): string {
  const commandEnd = value.search(/[ \t]/);
  return `${value.slice(0, commandEnd)} ${subcommand.name} `;
}

/** Whether the typed text already spells out `subcommand`, so completing it would change nothing. */
export function isSubcommandSpelledOut(help: SlashArgumentHelp, subcommand: SlashSubcommand): boolean {
  return help.typed.toLowerCase() === subcommand.name.toLowerCase();
}
