/** Snapshots the skills a chat starts without into its session file and hides them from that chat's settings overlay. */

import type { Settings } from "@oh-my-pi/pi-coding-agent";
import type { SessionManager } from "@oh-my-pi/pi-coding-agent/session/session-manager";
import { cfgDisabledExtensions } from "@oh-my-pi/pi-coding-agent/extensibility/settings";
import { isRecord } from "@oh-my-pi/pi-utils";
import { ModelPresetError } from "./model-presets";

/** The `customType` of the session entry that holds a chat's disabled skills; the latest entry on the branch wins. */
export const CHAT_DISABLED_SKILLS_ENTRY = "disabled-skills";

/** The names as the browser sends them, validated and without duplicates. */
export function parseChatDisabledSkillsInput(input: unknown): string[] {
  if (!Array.isArray(input) || input.some((name) => typeof name !== "string" || name.trim() === "")) {
    throw new ModelPresetError("disabledSkills must be a list of skill names", 400);
  }
  return [...new Set((input as string[]).map((name) => name.trim()))];
}

/** The latest valid list on `branch`, or undefined when the chat was started without one. */
export function readChatDisabledSkills(branch: readonly { type: string; customType?: string; data?: unknown }[]): string[] | undefined {
  for (let index = branch.length - 1; index >= 0; index--) {
    const entry = branch[index];
    if (entry.type !== "custom" || entry.customType !== CHAT_DISABLED_SKILLS_ENTRY || !isRecord(entry.data)) continue;
    try {
      return parseChatDisabledSkillsInput(entry.data.skills);
    } catch (error) {
      if (!(error instanceof ModelPresetError)) throw error;
    }
  }
  return undefined;
}

export function appendChatDisabledSkills(sessionManager: Pick<SessionManager, "appendCustomEntry">, skills: readonly string[]): void {
  sessionManager.appendCustomEntry(CHAT_DISABLED_SKILLS_ENTRY, { skills });
}

/**
 * Gives `chat` the disabled-extension list it inherits plus `skill:<name>` for
 * each of `skills`. omp's project layer replaces the global list instead of
 * merging, so the inherited list is read first and kept whole. Earlier skills
 * are dropped first, so a later list replaces an earlier one.
 */
export function applyChatDisabledSkills(chat: Settings, skills: readonly string[]): void {
  cfgDisabledExtensions.clearOverride(chat);
  if (skills.length === 0) return;
  cfgDisabledExtensions.override(chat, [...new Set([...cfgDisabledExtensions.get(chat), ...skills.map((name) => `skill:${name}`)])]);
}
