/** Snapshots a chat's model roles into its session file and applies them as that chat's settings overlay. */

import type { Settings } from "@oh-my-pi/pi-coding-agent";
import { cfgModelRoles, type ModelPreset } from "@oh-my-pi/pi-coding-agent/config/model-settings";
import type { SessionManager } from "@oh-my-pi/pi-coding-agent/session/session-manager";
import { cfgDefaultThinkingLevel } from "@oh-my-pi/pi-coding-agent/session/settings";
import { isRecord } from "@oh-my-pi/pi-utils";
import { ModelPresetError, PRESET_THINKING_LEVELS, parseModelPresetInput } from "./model-presets";

/** The `customType` of the session entry that holds a chat's roles; the latest entry on the branch wins. */
export const CHAT_MODEL_ROLES_ENTRY = "model-roles";

/** A chat's pinned roles. `presetName` names the preset they were copied from, when there was one. */
export interface ChatModelRoles extends ModelPreset {
  presetName?: string;
}

/** The snapshot as the browser sends it: a role map, an optional thinking level and an optional preset name. */
export function parseChatModelRolesInput(input: unknown): ChatModelRoles {
  if (!isRecord(input)) throw new ModelPresetError("modelRoles must be an object", 400);
  const { presetName, modelRoles, defaultThinkingLevel } = input;
  if (presetName !== undefined && typeof presetName !== "string") {
    throw new ModelPresetError("presetName must be a string", 400);
  }
  return { ...parseModelPresetInput(modelRoles, defaultThinkingLevel), ...(presetName ? { presetName } : {}) };
}

/** The latest valid snapshot on `branch`, or undefined when the chat was started without one. */
export function readChatModelRoles(branch: readonly { type: string; customType?: string; data?: unknown }[]): ChatModelRoles | undefined {
  for (let index = branch.length - 1; index >= 0; index--) {
    const entry = branch[index];
    if (entry.type !== "custom" || entry.customType !== CHAT_MODEL_ROLES_ENTRY) continue;
    try {
      return parseChatModelRolesInput(entry.data);
    } catch (error) {
      if (!(error instanceof ModelPresetError)) throw error;
    }
  }
  return undefined;
}

/** The role a `set_chat_model_roles` command lands the chat on, and the level to run it at (absent: the roles' own rules decide). */
export function parseActiveRoleInput(command: { activeRole?: unknown; activeThinkingLevel?: unknown }): { role: string; thinkingLevel?: string } {
  const { activeRole, activeThinkingLevel } = command;
  if (activeRole !== undefined && (typeof activeRole !== "string" || activeRole.trim() === "")) {
    throw new ModelPresetError("activeRole must be a role id", 400);
  }
  if (activeThinkingLevel !== undefined && (typeof activeThinkingLevel !== "string" || !PRESET_THINKING_LEVELS.has(activeThinkingLevel))) {
    throw new ModelPresetError("activeThinkingLevel is not a thinking level", 400);
  }
  return { role: activeRole ?? "default", ...(activeThinkingLevel ? { thinkingLevel: activeThinkingLevel } : {}) };
}

export function appendChatModelRoles(sessionManager: Pick<SessionManager, "appendCustomEntry">, roles: ChatModelRoles): void {
  sessionManager.appendCustomEntry(CHAT_MODEL_ROLES_ENTRY, roles);
}

/**
 * Gives `chat`'s overrides exactly `roles`, as omp's `--preset` seeds them: a role
 * the snapshot leaves out is hidden from the layers below instead of falling
 * through, and a snapshot without a thinking level leaves the layers below in
 * charge of it. Earlier overrides are dropped first, so a later snapshot replaces
 * an earlier one.
 */
export function applyChatModelRoles(chat: Settings, roles: ChatModelRoles): void {
  resetChatModelRoles(chat);
  const whole: Record<string, string | null> = {};
  for (const role of Object.keys(chat.getModelRoles())) {
    if (!Object.hasOwn(roles.modelRoles, role)) whole[role] = null;
  }
  chat.overrideModelRolesWhole({ ...whole, ...roles.modelRoles });
  if (roles.defaultThinkingLevel !== undefined) cfgDefaultThinkingLevel.override(chat, roles.defaultThinkingLevel);
}

/** Drops the roles and thinking level `applyChatModelRoles` set, so the layers below decide again. */
export function resetChatModelRoles(chat: Settings): void {
  cfgModelRoles.clearOverride(chat);
  cfgDefaultThinkingLevel.clearOverride(chat);
}

/**
 * The chat's own settings layer: reads fall through to `settings` live, while the
 * chat's writes stay in it and never reach a config file. Nothing is written to
 * any config file for `roles` either. Subagents derive their settings from the
 * chat's, so they run on the same roles.
 */
export function overlayChatModelRoles(settings: Settings, roles?: ChatModelRoles): Settings {
  const overlay = settings.overlay();
  if (roles) applyChatModelRoles(overlay, roles);
  return overlay;
}

/** What the chat wrote to its own settings layer, as text that compares equal while it is unchanged. */
export function chatLocalSettings(chat: Settings): string {
  return JSON.stringify(chat.overlayLayers().global);
}
