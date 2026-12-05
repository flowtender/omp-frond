// omp 18.2 replaced the path-keyed `settings.get("a.b")` / `settings-schema`
// surface with a registry of typed `Setting` handles (`config/registry`).
// omp-frond addresses settings by their dotted path — the browser sends paths,
// and the settings panel is generated from the schema — so this module is the
// single place that turns a path into a handle. Importing `all-settings`
// registers every domain, exactly as omp's own settings panel does.
import { orderedSettings } from "@oh-my-pi/pi-coding-agent/config/all-settings";
import { type AnySetting, lookup, type Setting } from "@oh-my-pi/pi-coding-agent/config/registry";
import { cfgSkills, type SkillsSettings } from "@oh-my-pi/pi-coding-agent/extensibility/settings";
import type { Settings } from "@oh-my-pi/pi-coding-agent";
import { isRecord } from "@oh-my-pi/pi-utils";
import { SETTING_TABS, type AnyUiMetadata, type SettingTab } from "@oh-my-pi/pi-coding-agent/config/settings-defs";

export { SETTING_TABS, TAB_GROUPS, type SettingTab } from "@oh-my-pi/pi-coding-agent/config/settings-defs";
export { SETTINGS_PAGES } from "@oh-my-pi/pi-coding-agent/ui/overlays/settings/pages";

export type SettingPath = string;

// Registration happens on import; touching the ordered list keeps a bundler
// from dropping the side-effect-only import.
orderedSettings();

export function findSetting(path: SettingPath): AnySetting | undefined {
  return lookup(path);
}

function requireSetting(path: SettingPath): AnySetting {
  const setting = lookup(path);
  if (!setting) throw new Error(`Unknown setting: ${path}`);
  return setting;
}

/** Effective value (environment included), `undefined` for an unknown path. */
export function getSetting<T = unknown>(settings: Settings, path: SettingPath): T | undefined {
  return lookup(path)?.get(settings) as T | undefined;
}

/** Persists `value` to the global config layer. */
export function setSetting(settings: Settings, path: SettingPath, value: unknown): void {
  requireSetting(path).set(settings, value);
}

/** Removes `path` from the global config layer, so lower layers or the default apply. */
export function unsetSetting(settings: Settings, path: SettingPath): void {
  requireSetting(path).unset(settings);
}

/**
 * Persists one entry of record setting `path` to the global config, leaving its other entries as they are;
 * `undefined` removes the entry. Throws the SDK's validation message when the entry does not fit.
 */
export function setSettingEntry(settings: Settings, path: SettingPath, key: string, value: unknown): void {
  (requireSetting(path) as Setting<Record<string, unknown>>).setEntry(settings, key, value);
}

/**
 * Adds (`member`) or removes `item` in list setting `path` of the global config, leaving its other items as they are.
 * Throws the SDK's validation message when the resulting list does not fit.
 */
export function setSettingMember(settings: Settings, path: SettingPath, item: string, member: boolean): void {
  (requireSetting(path) as Setting<string[]>).setMember(settings, item, { member });
}

export function isSettingConfigured(settings: Settings, path: SettingPath): boolean {
  return lookup(path)?.isConfigured(settings) ?? false;
}

/** The environment variable whose value is in effect for `path` in `settings`, and whether it outranks configured layers. */
export function getEnvOverride(settings: Settings, path: SettingPath): { name: string; outranksConfig: boolean } | undefined {
  const setting = requireSetting(path);
  if (!setting.envName || setting.provenance(settings) !== "env") return undefined;
  return { name: setting.envName, outranksConfig: !setting.envFallback };
}

/** Whether protocol hosts (RPC, ACP) start `path` from its default unless a config layer sets it. */
export function hasHostDefault(path: SettingPath): boolean {
  return (lookup(path)?.definition.protocolDefault?.length ?? 0) > 0;
}

/**
 * `value` as omp stores it: normalized by the setting's definition, then checked by its
 * `assertWritable`, the same steps `Setting.set` takes. Throws when the setting rejects it.
 */
export function normalizeWritableValue(path: SettingPath, value: unknown): unknown {
  const setting = requireSetting(path);
  const normalized = setting.definition.normalize ? setting.definition.normalize(value) : value;
  setting.assertWritable(normalized);
  return normalized;
}

export function getSkillsSettings(settings: Settings): SkillsSettings {
  return cfgSkills.get(settings);
}

export function getDefault(path: SettingPath): unknown {
  return lookup(path)?.default;
}

export function getType(path: SettingPath): string | undefined {
  return lookup(path)?.type;
}

export function getEnumValues(path: SettingPath): readonly string[] | undefined {
  return lookup(path)?.enumValues;
}

export function getUi(path: SettingPath): AnyUiMetadata | undefined {
  return lookup(path)?.ui;
}

export function hasUi(path: SettingPath): boolean {
  return lookup(path)?.ui !== undefined;
}

export function isCredential(path: SettingPath): boolean {
  return lookup(path)?.isCredential ?? false;
}

/** Paths shown on `tab`, in omp's settings-panel order. */
export function getPathsForTab(tab: SettingTab): SettingPath[] {
  return orderedSettings().filter((setting) => setting.ui?.tab === tab).map((setting) => setting.id);
}

export function isSettingTab(value: string | null): value is SettingTab {
  return value !== null && (SETTING_TABS as readonly string[]).includes(value);
}

/** The dotted path split as the settings files nest it. */
export function getSegments(path: SettingPath): readonly string[] {
  return requireSetting(path).segments;
}

/** The value `layer` (from `settings.getGlobalSettings()` or `getProjectSettings()`) holds for `path`, if any. */
export function getLayerValue(layer: Record<string, unknown>, path: SettingPath): unknown {
  let node: unknown = layer;
  for (const segment of lookup(path)?.segments ?? []) {
    if (!isRecord(node)) return undefined;
    node = node[segment];
  }
  return node ?? undefined;
}

/** Whether `projectLayer` (from `settings.getProjectSettings()`) sets `path`. */
export function isSetInProjectLayer(projectLayer: Record<string, unknown>, path: SettingPath): boolean {
  return getLayerValue(projectLayer, path) !== undefined;
}
