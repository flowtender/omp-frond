/** Records which base prompt source a chat's system prompt was built from, and lists the context files and skills omp built into it. */

import path from "path";
import { discoverSystemPromptOverride } from "@oh-my-pi/pi-coding-agent/system-prompt";
import { formatModelString } from "@oh-my-pi/pi-coding-agent/config/model-resolver";
import { cfgSystemPromptTemplates } from "@oh-my-pi/pi-coding-agent/session/settings";
import { compileModelPatterns, matchModelPattern } from "@oh-my-pi/pi-coding-agent/utils/model-patterns";
import { expandTilde } from "@oh-my-pi/pi-utils";
import type { PromptBaseSource, PromptProvenance } from "./api-types";
import type { AgentSessionLike } from "./omp-types";
import { renderPromptPreview } from "./prompt-preview";
import { readIfPresent } from "./prompt-sources";

/** The members of omp's `SystemPromptSources` the inspector shows. */
export interface PromptSourcesLike {
  readonly sources: ReadonlyArray<{ kind: "instruction-files" | "skills"; label: string; path?: string }>;
}

/** The members of a live session whose rebuilds the tracker follows. */
type TrackedSession = Pick<AgentSessionLike, "settings" | "model" | "systemPromptSources" | "agent">;

/** Whether omp renders `content` as a template; omp drops a template that fails and uses its bundled prompt. */
async function rendersAsTemplate(cwd: string, content: string): Promise<boolean> {
  return (await renderPromptPreview({ cwd, kind: "template", draft: content })).ok;
}

/**
 * The base prompt a build started now would use: omp's own choice of `SYSTEM.md` or `SYSTEM_TEMPLATE.md`
 * (`discoverSystemPromptOverride`), else the `systemPromptTemplates` file for `model`. A template that is
 * missing, empty or does not render makes omp use its bundled prompt, and `fallback` records which.
 */
export async function resolvePromptBase(cwd: string, session: TrackedSession): Promise<PromptBaseSource> {
  const override = await discoverSystemPromptOverride(cwd);
  if (override) {
    if (override.kind === "text") return { kind: "file", path: override.path, template: false };
    const renders = await rendersAsTemplate(cwd, override.content ?? "");
    return renders ? { kind: "file", path: override.path, template: true } : { kind: "bundled", fallback: { path: override.path, reason: "invalid" } };
  }

  const stored = cfgSystemPromptTemplates.get(session.settings);
  const patterns = compileModelPatterns(
    Object.fromEntries(Object.entries(stored).map(([pattern, file]) => [pattern, { pattern, file }])),
    (entry) => entry,
  );
  const matched = session.model ? matchModelPattern(patterns, formatModelString(session.model)) : undefined;
  if (!matched) return { kind: "bundled" };
  const file = path.resolve(expandTilde(matched.file));
  const content = await readIfPresent(file);
  if (content === null) return { kind: "bundled", fallback: { path: file, reason: "missing" } };
  if (!content.trim()) return { kind: "bundled", fallback: { path: file, reason: "empty" } };
  return (await rendersAsTemplate(cwd, content))
    ? { kind: "model-template", path: file, pattern: matched.pattern }
    : { kind: "bundled", fallback: { path: file, reason: "invalid" } };
}

/**
 * Holds the base prompt source found when a chat's prompt was built, so a file saved afterwards is not
 * credited to a prompt that never read it. omp replaces `systemPromptSources` and the agent's prompt on
 * every rebuild; once either is a different object the held source is stale and is found again.
 */
export class PromptBaseTracker {
  #held: { stamp: readonly unknown[]; base: PromptBaseSource } | undefined;

  constructor(
    private readonly session: TrackedSession,
    private readonly cwd: () => string,
  ) {}

  #stamp(): readonly unknown[] {
    return [this.session.systemPromptSources, this.session.agent.state?.systemPrompt];
  }

  /** Finds the source now and holds it for the prompt the session carries now; call right after a build. */
  async capture(): Promise<PromptBaseSource> {
    const stamp = this.#stamp();
    const base = await resolvePromptBase(this.cwd(), this.session);
    this.#held = { stamp, base };
    return base;
  }

  async current(): Promise<PromptBaseSource> {
    const held = this.#held;
    const stamp = this.#stamp();
    if (held && held.stamp.every((part, index) => part === stamp[index])) return held.base;
    return this.capture();
  }
}

export async function readPromptProvenance(tracker: PromptBaseTracker, built: PromptSourcesLike | undefined): Promise<PromptProvenance> {
  return {
    base: await tracker.current(),
    sources: (built?.sources ?? []).map(({ kind, label, path }) => ({ kind, label, ...(path ? { path } : {}) })),
  };
}
