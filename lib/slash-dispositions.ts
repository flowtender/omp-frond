/** Classifies every omp builtin slash command as run by omp, replaced by a frond UI, or refused as not implemented. */

import type { SlashCommandInfo } from "./omp-types";

/** Names the message a refusal adds after "/<name> is not implemented in frond". */
export type SlashRefusalHint = "closeTab" | "restartWorker" | "collab" | "join" | "leave";

/**
 * - `omp`: omp's text mode runs it (the builtin has a `handle`).
 * - `frond`: a frond UI answers it in place of omp's. A mapping is not an
 *   implementation of omp's command; `note` says how the frond UI differs.
 * - `unsupported`: only omp's TUI implements it, so frond refuses it.
 */
export type SlashDisposition =
  | { kind: "omp"; aliases?: string[] }
  | { kind: "frond"; aliases?: string[]; note: string }
  | { kind: "unsupported"; aliases?: string[]; hint?: SlashRefusalHint };

const OMP: SlashDisposition = { kind: "omp" };
const UNSUPPORTED: SlashDisposition = { kind: "unsupported" };

/**
 * Keyed by omp's registry name (`BUILTIN_SLASH_COMMANDS_INTERNAL`); `aliases`
 * repeat the registry's. `lib/slash-dispositions.test.mjs` fails when an omp
 * upgrade adds a command that is missing here, or when an entry's kind
 * contradicts the registry.
 */
export const SLASH_DISPOSITIONS: Readonly<Record<string, SlashDisposition>> = Object.freeze({
  // Run by omp's text mode.
  security: OMP,
  model: { kind: "omp", aliases: ["models"] },
  switch: OMP,
  fast: OMP,
  ultrafast: OMP,
  slow: OMP,
  skillful: OMP,
  "extended-context": OMP,
  computer: OMP,
  ratchet: OMP,
  prewalk: OMP,
  modelpreset: OMP,
  effort: OMP,
  advisor: OMP,
  export: OMP,
  trace: OMP,
  dump: OMP,
  share: OMP,
  browser: OMP,
  todo: OMP,
  jobs: OMP,
  usage: OMP,
  stats: OMP,
  changelog: OMP,
  tools: OMP,
  context: OMP,
  mcp: OMP,
  commit: OMP,
  ssh: OMP,
  fresh: OMP,
  compact: OMP,
  shake: OMP,
  retry: OMP,
  memory: OMP,
  rename: OMP,
  move: OMP,
  wt: { kind: "omp", aliases: ["worktree"] },
  "add-dir": OMP,
  "remove-dir": OMP,
  dirs: OMP,
  marketplace: OMP,
  plugins: { kind: "omp", aliases: ["plugin"] },
  "reload-plugins": OMP,
  force: { kind: "omp", aliases: ["force:"] },
  pin: OMP,
  unpin: OMP,
  "forget-approvals": OMP,

  // Answered by a frond UI.
  fork: { kind: "frond", note: "Forks into a new browser session; omp's pane, window and tab placements are not offered." },
  goal: { kind: "frond", note: "Driven by frond's own goal runtime, because omp implements /goal only in the TUI." },
  copy: { kind: "frond", note: "Copies the last assistant message at once; omp's TUI opens a picker for text and code blocks." },
  session: { kind: "frond", note: "Bare /session and /session info open frond's stats panel; /session delete asks on the sidebar row first, then omp runs it; /session pin runs in omp's text handler." },
  handoff: { kind: "frond", note: "Runs as `/compact handoff` through frond's compact controls; the whole argument is the focus, as in omp." },
  settings: { kind: "frond", note: "Opens frond's settings." },
  setup: { kind: "frond", aliases: ["providers"], note: "/setup opens Settings › Models and /providers opens Settings › Model roles; frond has no web-search provider setup." },
  login: { kind: "frond", note: "Opens Settings › Models, where providers are signed in; a provider argument is ignored." },
  logout: { kind: "frond", note: "Opens Settings › Models, where providers are signed out; a provider argument is ignored." },
  extensions: { kind: "frond", aliases: ["status"], note: "Opens Settings › Plugins, which lists plugins and extensions with their enablement." },
  agents: { kind: "frond", note: "Opens Settings › Agents, which edits the per-agent task.* settings." },
  tree: { kind: "frond", note: "Opens the branch navigator; a chat without branches gets a notice." },
  new: { kind: "frond", note: "Starts a new chat in the active project, as the new-chat button does." },
  delete: { kind: "frond", note: "Runs as /session delete: the sidebar row asks first, then omp deletes the session." },
  queue: { kind: "frond", note: "Queues the message as a follow-up while a run streams, and sends it at once otherwise." },

  // Implemented only in omp's TUI.
  plan: UNSUPPORTED,
  "plan-review": UNSUPPORTED,
  vibe: UNSUPPORTED,
  "guided-goal": UNSUPPORTED,
  loop: UNSUPPORTED,
  collab: { kind: "unsupported", hint: "collab" },
  join: { kind: "unsupported", hint: "join" },
  leave: { kind: "unsupported", hint: "leave" },
  open: UNSUPPORTED,
  schedule: UNSUPPORTED,
  hotkeys: UNSUPPORTED,
  git: UNSUPPORTED,
  local: UNSUPPORTED,
  hub: { kind: "unsupported", aliases: ["subagents"] },
  branch: { kind: "unsupported", aliases: ["rewind"] },
  clear: UNSUPPORTED,
  resume: UNSUPPORTED,
  btw: UNSUPPORTED,
  tan: UNSUPPORTED,
  omfg: UNSUPPORTED,
  cleanse: UNSUPPORTED,
  debug: UNSUPPORTED,
  exit: { kind: "unsupported", hint: "closeTab" },
  quit: { kind: "unsupported", aliases: ["q"], hint: "closeTab" },
  restart: { kind: "unsupported", hint: "restartWorker" },
  skills: UNSUPPORTED,
  live: UNSUPPORTED,
  record: UNSUPPORTED,
  pause: UNSUPPORTED,
});

/** A command frond refuses, as the palette and the refusal notice describe it. */
export interface RefusedSlashCommand {
  /** The name as typed, which is an alias when the user typed one. */
  name: string;
  hint?: SlashRefusalHint;
}

const UNSUPPORTED_HINT_BY_TOKEN: ReadonlyMap<string, SlashRefusalHint | undefined> = new Map(
  Object.entries(SLASH_DISPOSITIONS).flatMap(([name, disposition]) => (
    disposition.kind === "unsupported"
      ? [name, ...(disposition.aliases ?? [])].map((token) => [token, disposition.hint] as const)
      : []
  )),
);

/** The hint a refusal of `token` (an unsupported builtin's name or alias) carries, if any. */
export function unsupportedSlashHint(token: string): SlashRefusalHint | undefined {
  return UNSUPPORTED_HINT_BY_TOKEN.get(token);
}

/** The text after the slash up to the first whitespace, or null when `text` is not a slash command. */
export function slashCommandToken(text: string): string | null {
  return /^\/(\S+)/.exec(text.trimStart())?.[1] ?? null;
}

/**
 * The unsupported builtin `text` invokes, or null. The name is matched exactly,
 * as omp does. A discovered extension, custom, file, skill, MCP or prompt
 * command of the same name wins: omp's text mode skips TUI-only builtins, so
 * that command is what the name runs. `commands` is the palette; an empty list
 * means it is not loaded yet.
 */
export function findRefusedSlashCommand(text: string, commands: readonly SlashCommandInfo[]): RefusedSlashCommand | null {
  const token = slashCommandToken(text);
  if (token === null || !UNSUPPORTED_HINT_BY_TOKEN.has(token)) return null;
  if (commands.some((command) => command.source !== "builtin" && command.name === token)) return null;
  return { name: token, hint: UNSUPPORTED_HINT_BY_TOKEN.get(token) };
}

type Translate = (key: string, params?: Record<string, string | number>) => string;

/** The hint's sentence, or null when the command has none. */
export function slashRefusalHintMessage(hint: SlashRefusalHint | undefined, t: Translate): string | null {
  if (!hint) return null;
  return t(`slash.hint.${hint}`, hint === "restartWorker" ? { label: t("worker.restart") } : undefined);
}

/** "/<name> is not implemented in frond", followed by the hint when there is one. */
export function slashRefusalMessage(refused: RefusedSlashCommand, t: Translate): string {
  const hint = slashRefusalHintMessage(refused.hint, t);
  return hint
    ? t("slash.notImplementedWithHint", { name: refused.name, hint })
    : t("slash.notImplemented", { name: refused.name });
}
