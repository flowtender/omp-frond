/** Reads and edits omp's `disabledExtensions` through the SDK's config layers: global `config.yml`, or a project's own `.omp/config.yml`. */

import { join } from "node:path";
import { getOmpRuntime, getSettingsForCwd, reloadProjectSettings } from "./omp-runtime";
import { getSegments, getSetting, isSetInProjectLayer, setSetting, unsetSetting } from "./omp-settings";
import { projectConfigPath, removeProjectSettings, writeProjectSetting } from "./project-settings-file";

/**
 * omp merges the layers by replacement: a project's `disabledExtensions`
 * replaces the global list, an empty one included. The project layer therefore
 * counts as an override only while its key is present, and it is created
 * explicitly from the inherited list, never by a single toggle, so one project
 * disable cannot bring back extensions disabled globally.
 */

const SETTING_PATH = "disabledExtensions";

export type ExtensionSettingsLayer = "global" | "project";

export interface ExtensionSettingsState {
  /** The list omp applies in this project. */
  disabledIds: Set<string>;
  /** The layer that list comes from, and so the one a toggle edits. */
  layer: ExtensionSettingsLayer;
  /** The config file of that layer. */
  path: string;
}

export function extensionDisabledId(name: string): string {
  return `extension-module:${name}`;
}

function stringIds(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === "string") : [];
}

export async function readExtensionSettings(cwd: string): Promise<ExtensionSettingsState> {
  const settings = await getSettingsForCwd(cwd);
  const overridden = isSetInProjectLayer(settings.getProjectSettings(), SETTING_PATH);
  return {
    disabledIds: new Set(stringIds(getSetting(settings, SETTING_PATH))),
    layer: overridden ? "project" : "global",
    path: overridden ? projectConfigPath(cwd) : join(settings.getAgentDir(), "config.yml"),
  };
}

/** Adds or removes one extension's id in the list of `layer`, leaving its other ids as they are. */
export async function setExtensionDisabled(
  cwd: string,
  layer: ExtensionSettingsLayer,
  name: string,
  disabled: boolean,
): Promise<void> {
  const id = extensionDisabledId(name);
  const apply = (ids: string[]) => (disabled ? [...new Set([...ids, id])] : ids.filter((entry) => entry !== id));

  if (layer === "project") {
    const settings = await getSettingsForCwd(cwd);
    await writeProjectSetting(cwd, getSegments(SETTING_PATH), apply(stringIds(settings.getProjectSettings()[SETTING_PATH])));
    await reloadProjectSettings(cwd);
    return;
  }
  const { settings } = await getOmpRuntime();
  const next = apply(stringIds(settings.getGlobalSettings()[SETTING_PATH]));
  if (next.length > 0) setSetting(settings, SETTING_PATH, next);
  else unsetSetting(settings, SETTING_PATH);
  await settings.flush();
}

/** Gives the project its own list, starting from the one it inherits. */
export async function createProjectExtensionOverride(cwd: string, inherited: ReadonlySet<string>): Promise<void> {
  await writeProjectSetting(cwd, getSegments(SETTING_PATH), [...inherited]);
  await reloadProjectSettings(cwd);
}

/** Removes the project's list, so the global one applies again. */
export async function removeProjectExtensionOverride(cwd: string): Promise<void> {
  await removeProjectSettings(cwd, [getSegments(SETTING_PATH)]);
  await reloadProjectSettings(cwd);
}
