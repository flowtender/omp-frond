/** Reads and writes omp's `disabledProviders` and `modelProviderOrder` in the global config layer through the SDK's settings. */

import type { Settings } from "@oh-my-pi/pi-coding-agent";
import { getLayerValue, setSetting, unsetSetting } from "./omp-settings";
import { withMember } from "./ordered-list";

/**
 * Both settings are global-only here. A `disabledProviders` entry scoped to
 * paths (`{ path, providers }`) is something this editor cannot reproduce, so
 * a list holding one is reported as locked instead of being rewritten around it.
 */

export interface ProviderPreferences {
  /** Provider ids switched off. */
  disabled: string[];
  /** Provider ids in the order omp ranks them ahead of its built-in order. */
  order: string[];
  /** The global `disabledProviders` holds path-scoped entries, so toggling is refused. */
  disabledLocked: boolean;
}

function globalList(settings: Settings, path: string): unknown[] {
  const value = getLayerValue(settings.getGlobalSettings(), path);
  return Array.isArray(value) ? value : [];
}

function stringIds(list: readonly unknown[]): string[] {
  return list.filter((entry): entry is string => typeof entry === "string");
}

export function readProviderPreferences(settings: Settings): ProviderPreferences {
  const disabled = globalList(settings, "disabledProviders");
  return {
    disabled: stringIds(disabled),
    order: stringIds(globalList(settings, "modelProviderOrder")),
    disabledLocked: disabled.some((entry) => typeof entry !== "string"),
  };
}

function writeList(settings: Settings, path: string, ids: readonly string[]): void {
  if (ids.length > 0) setSetting(settings, path, [...ids]);
  else unsetSetting(settings, path);
}

/** Adds or removes `provider` in the global `disabledProviders`, leaving its other ids as they are. */
export async function setProviderDisabled(settings: Settings, provider: string, disabled: boolean): Promise<void> {
  const { disabled: current, disabledLocked } = readProviderPreferences(settings);
  if (disabledLocked) throw new Error("disabledProviders holds entries scoped to paths; edit them in config.yml");
  writeList(settings, "disabledProviders", withMember(current, provider, disabled));
  await settings.flush();
}

export async function setProviderOrder(settings: Settings, order: readonly string[]): Promise<void> {
  writeList(settings, "modelProviderOrder", [...new Set(order)]);
  await settings.flush();
}
