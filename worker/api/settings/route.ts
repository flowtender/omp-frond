/** Omp settings (?project=, ?editor=), including frond-placed ones | DELETE a project's own values, or clear global ones. */

import type { Settings } from "@oh-my-pi/pi-coding-agent";
import {
  getDefault,
  getEnumValues,
  getPathsForTab,
  getSegments,
  getEnvOverride,
  getType,
  getUi,
  hasHostDefault,
  hasUi,
  isCredential,
  isSetInProjectLayer,
  SETTING_TABS,
  TAB_GROUPS,
  SETTINGS_PAGES,
  findSetting,
  getSetting,
  getLayerValue,
  isSettingConfigured,
  normalizeWritableValue,
  setSetting,
  unsetSetting,
  type SettingPath,
} from "@/lib/omp-settings";
import { applyGlobalAccountPolicies, getOmpRuntime, getSettingsForCwd, reloadProjectSettings } from "@/lib/omp-runtime";
import { requireAllowedCwd } from "@/lib/file-access";
import { getAvailableWebThemes, getWebThemeConfig } from "@/lib/omp-theme";
import { removeProjectSettings, writeProjectSetting } from "@/lib/project-settings-file";
import { enLocale } from "@/lib/i18n/messages/en";
import { CATALOGUE_GROUPS, EDITOR_SETTINGS, catalogueEntry, catalogueIds, catalogueKeys, isEditorSetting, type CatalogueEntry } from "@/lib/settings-catalogue";
import { loadAccountPolicies, structuredSetting, type StructuredSetting } from "@/lib/structured-settings";
import type {
  SettingsEditorResponse,
  SettingsField,
  SettingsFieldType,
  SettingsOption,
  SettingsResponse,
  SettingsValue,
} from "@/lib/settings-api";


// Without `?project=`, GET and PATCH use the persisted global layer. With a
// project root, GET returns what a session there sees and marks what the
// project's own config sets; PATCH and DELETE write that project's `.omp/config.yml`.

/** The global settings the live `AuthStorage` takes its account policy from (`applyGlobalAccountPolicies`). */
const AUTH_POLICY_PATHS: Record<string, true> = { "auth.accountPolicies": true, "retry.usageReservePct": true };

/** Refuses a global `retry.usageReservePct` (`undefined`: back to its default) that omp would reject with the global account policies, before it is saved. */
async function checkReserveAgainstPolicies(settings: Settings, usageReservePct: unknown): Promise<void> {
  const accountPolicies = getLayerValue(settings.getGlobalSettings(), "auth.accountPolicies");
  if (accountPolicies !== undefined) await loadAccountPolicies(accountPolicies, usageReservePct ?? getDefault("retry.usageReservePct"));
}

async function validateCwd(cwd: string | null | undefined): Promise<string | undefined> {
  return cwd ? requireAllowedCwd(cwd) : undefined;
}

function errorResponse(error: unknown, status = 400) {
  const message = error instanceof Error ? error.message : String(error);
  return Response.json({ error: message }, { status: message === "Access denied" ? 403 : status });
}

function optionsFor(path: SettingPath, runtimeThemes: string[]): SettingsOption[] | undefined {
  const ui = getUi(path);
  const choices = structuredSetting(path)?.choices;
  if (choices) return choices.map((value) => ({ value, label: value }));
  if (ui?.options === "runtime") {
    return path === "theme.dark" || path === "theme.light"
      ? runtimeThemes.map((value) => ({ value, label: value }))
      : [];
  }
  if (Array.isArray(ui?.options)) return ui.options.map((option) => ({ ...option }));
  const values = getEnumValues(path);
  return values?.map((value) => ({ value, label: value }));
}

function fieldTypeFor(path: SettingPath): SettingsFieldType | null {
  const schemaType = getType(path);
  const ui = getUi(path);
  if (!ui && !catalogueEntry(path) && !isEditorSetting(path)) return null;
  const structured = structuredSetting(path);
  if (structured) return structured.type;
  if (schemaType === "boolean") return "boolean";
  if (schemaType === "enum") return "select";
  if (schemaType === "string") return isCredential(path) ? "secret" : ui?.options ? "select" : "text";
  if (schemaType === "number") return ui?.options ? "select" : "number";
  // Rule-object lists (bash.patterns) have no structured editor; a string-list editor would replace the rules with strings.
  if (schemaType === "array") return findSetting(path)?.definition.pathScoped?.itemType === "object" ? null : ui?.options ? "multiselect" : "list";
  if (schemaType === "record") return path === "providers.maxInFlightRequests" ? "providerLimits" : "text";
  return null;
}

function serializableValue(value: unknown): SettingsValue {
  return value === undefined ? null : value as SettingsValue;
}

function validateSettingValue(path: SettingPath, value: unknown): SettingsValue {
  const schemaType = getType(path);
  const ui = getUi(path);
  if (!fieldTypeFor(path)) throw new Error("Setting has no editor in /settings");

  if (schemaType === "boolean") {
    if (typeof value !== "boolean") throw new Error("Expected a boolean");
    return value;
  }
  if (schemaType === "string") {
    if (typeof value !== "string") throw new Error("Expected text");
    const allowed = optionsFor(path, []);
    if (ui && ui.options !== "runtime" && allowed?.length && !allowed.some((option) => option.value === value)) {
      throw new Error("Invalid option");
    }
    return value;
  }
  if (schemaType === "enum") {
    if (typeof value !== "string" || !getEnumValues(path)?.includes(value)) throw new Error("Invalid option");
    return value;
  }
  if (schemaType === "number") {
    if (typeof value !== "number" || !Number.isFinite(value)) throw new Error("Expected a finite number");
    const allowed = Array.isArray(ui?.options) ? ui.options.map((option) => Number(option.value)) : [];
    if (allowed.length && !allowed.includes(value)) throw new Error("Invalid option");
    return value;
  }
  if (schemaType === "array") {
    if (!Array.isArray(value) || value.some((item) => typeof item !== "string")) throw new Error("Expected a string list");
    const allowed = Array.isArray(ui?.options) ? new Set(ui.options.map((option) => option.value)) : null;
    if (ui?.options && (!allowed || value.some((item) => !allowed.has(item)))) throw new Error("Invalid list option");
    return [...new Set(value)] as string[];
  }
  if (schemaType === "record" && path === "providers.maxInFlightRequests") {
    if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Expected provider limits");
    const result: Record<string, number> = {};
    for (const [provider, limit] of Object.entries(value)) {
      if (!provider.trim() || typeof limit !== "number" || !Number.isFinite(limit) || limit <= 0) {
        throw new Error("Provider limits must be positive numbers");
      }
      result[provider.trim()] = Math.floor(limit);
    }
    return result;
  }
  throw new Error("Unsupported setting type");
}

/** What the persisted global layer sets for `path`, else the default: independent of any project scope the shared Settings has. */
function globalValue(globalLayer: Record<string, unknown>, path: SettingPath): SettingsValue {
  return serializableValue(getLayerValue(globalLayer, path) ?? getDefault(path));
}

function refuseEnvOverride(settings: Settings, path: SettingPath): void {
  const env = getEnvOverride(settings, path);
  if (env?.outranksConfig) throw new Error(`The ${env.name} environment variable sets this value; unset it to change it here`);
}

type FieldState = Pick<SettingsField, "value" | "defaultValue" | "configured" | "projectOverride" | "envSource" | "readOnly">;

/** What a merged setting's project field holds when the project sets nothing: no entries, not the global ones. */
function noEntries(path: SettingPath): SettingsValue {
  return getType(path) === "array" ? [] : {};
}

/** The value and state `path` shows on a page; an environment variable in effect replaces the stored value. */
function fieldState(path: SettingPath, settings: Settings, globalLayer: Record<string, unknown> | null, projectLayer: Record<string, unknown> | null): FieldState {
  const secret = isCredential(path);
  const env = getEnvOverride(settings, path);
  // A project's entries add to the global ones; showing the merged value would copy the global entries into the project on save.
  const ownEntries = projectLayer !== null && structuredSetting(path)?.merges === true;
  return {
    value: secret
      ? null
      : ownEntries ? serializableValue(getLayerValue(projectLayer, path) ?? noEntries(path))
      : globalLayer && !env ? globalValue(globalLayer, path) : serializableValue(getSetting(settings, path)),
    defaultValue: secret ? null : serializableValue(getDefault(path)),
    configured: env?.outranksConfig ? true : globalLayer && !secret ? getLayerValue(globalLayer, path) !== undefined : isSettingConfigured(settings, path),
    ...(projectLayer ? { projectOverride: isSetInProjectLayer(projectLayer, path) } : {}),
    ...(env ? { envSource: env.name, readOnly: env.outranksConfig } : {}),
  };
}

/** The flags a structured field carries so the page treats it as it must. */
function structuredFlags(path: SettingPath): Partial<SettingsField> {
  const structured: StructuredSetting | undefined = structuredSetting(path);
  if (!structured) return {};
  return {
    ...(isCredential(path) ? { writeOnly: true } : {}),
    ...(structured.merges ? { merges: true } : {}),
  };
}

const ADVANCED_GROUPS = Object.entries(CATALOGUE_GROUPS)
  .filter(([, group]) => group.page === "advanced")
  .map(([id]) => enLocale.messages[`settingsHidden.group.${id}`]);

/** A field for a setting frond places itself; its English text comes from the English locale and clients translate by key. */
function catalogueField(path: SettingPath, entry: CatalogueEntry, state: FieldState): SettingsField {
  const keys = catalogueKeys(path);
  const groupKey = `settingsHidden.group.${entry.group}`;
  const groupDescriptionKey = `settingsHidden.groupDescription.${entry.group}`;
  const messages = enLocale.messages;
  return {
    path,
    tab: entry.page,
    group: messages[groupKey],
    label: messages[keys.label],
    description: messages[keys.description],
    type: fieldTypeFor(path)!,
    ...state,
    options: optionsFor(path, []),
    condition: entry.condition,
    labelKey: keys.label,
    descriptionKey: keys.description,
    groupKey,
    groupDescriptionKey,
    ...(entry.globalOnly ? { globalOnly: true, warningKey: `settingsHidden.warning.${entry.globalOnly}` } : {}),
    ...(hasHostDefault(path) ? { hostDefault: true } : {}),
    ...structuredFlags(path),
    clearable: true,
  };
}

function isExposed(path: string): boolean {
  return findSetting(path) !== undefined && (hasUi(path) || catalogueEntry(path) !== undefined || isEditorSetting(path));
}

/** `?editor=<id>`: the value and state of the settings a dedicated editor owns. */
function editorResponse(editor: string, settings: Settings, globalLayer: Record<string, unknown> | null, projectLayer: Record<string, unknown> | null): SettingsEditorResponse | null {
  if (!Object.hasOwn(EDITOR_SETTINGS, editor)) return null;
  return {
    fields: EDITOR_SETTINGS[editor].map((path) => ({
      path,
      type: fieldTypeFor(path)!,
      ...fieldState(path, settings, globalLayer, projectLayer),
    })),
  };
}

export async function GET(req: Request) {
  try {
    const params = new URL(req.url).searchParams;
    const project = await validateCwd(params.get("project"));
    const settings = await getSettingsForCwd(project);
    const projectLayer = project ? settings.getProjectSettings() : null;
    const globalLayer = project ? null : settings.getGlobalSettings();
    const editor = params.get("editor");
    if (editor) {
      const response = editorResponse(editor, settings, globalLayer, projectLayer);
      return response ? Response.json(response) : Response.json({ error: "Unknown editor" }, { status: 400 });
    }
    const [availableThemes, theme] = await Promise.all([
      getAvailableWebThemes(),
      getWebThemeConfig(settings),
    ]);
    const themeNames = availableThemes.map(({ name }) => name);
    const fields: SettingsField[] = [];

    for (const tab of SETTING_TABS) {
      for (const path of getPathsForTab(tab)) {
        const fieldType = fieldTypeFor(path);
        const ui = getUi(path);
        if (!fieldType || !ui) continue;
        fields.push({
          path,
          tab,
          group: ui.group,
          label: ui.label,
          description: ui.description,
          type: fieldType,
          ...fieldState(path, settings, globalLayer, projectLayer),
          options: optionsFor(path, themeNames),
          ordered: ui.ordered === true,
          condition: ui.condition,
        });
      }
    }
    for (const path of catalogueIds()) {
      fields.push(catalogueField(path, catalogueEntry(path)!, fieldState(path, settings, globalLayer, projectLayer)));
    }

    const response: SettingsResponse = {
      tabs: [
        ...SETTING_TABS.map((id) => ({ id, label: SETTINGS_PAGES[id].label, groups: [...TAB_GROUPS[id]] })),
        { id: "advanced", label: enLocale.messages["settingsHidden.page.advanced"], labelKey: "settingsHidden.page.advanced", groups: ADVANCED_GROUPS },
      ],
      fields,
      availableThemes,
      theme,
    };
    return Response.json(response);
  } catch (error) {
    return errorResponse(error, 500);
  }
}

export async function PATCH(req: Request) {
  try {
    const body = await req.json() as { path?: string; value?: unknown; project?: string };
    if (!body.path || !isExposed(body.path)) {
      return Response.json({ error: "Unknown setting" }, { status: 400 });
    }
    const path = body.path as SettingPath;
    const project = await validateCwd(body.project);
    // A project's config is a file in the repository: no credential, path or endpoint goes there.
    if (project && isCredential(path)) throw new Error("Credentials can only be saved globally");
    if (project && catalogueEntry(path)?.globalOnly) throw new Error("This setting can only be saved globally");
    const runtime = await getOmpRuntime();
    const settings = project ? await getSettingsForCwd(project) : runtime.settings;
    const structured = structuredSetting(path);
    const value = structured
      ? await structured.validate(body.value, {
        usageReservePct: getSetting(settings, "retry.usageReservePct"),
        storedCredentials: (provider) => runtime.authStorage.credentials.list(provider).filter((stored) => stored.disabledCause === null).map((stored) => stored.credential),
      }) as SettingsValue
      : validateSettingValue(path, body.value);
    if (
      (path === "theme.dark" || path === "theme.light")
      && (typeof value !== "string" || !(await getAvailableWebThemes()).some(({ name }) => name === value))
    ) {
      throw new Error("Unknown omp theme");
    }
    refuseEnvOverride(settings, path);
    if (project) {
      await writeProjectSetting(project, getSegments(path), normalizeWritableValue(path, value));
      await reloadProjectSettings(project);
      // A merged setting answers with the project's own entries, as GET shows them.
      const saved = structured?.merges ? value : getSetting(await getSettingsForCwd(project), path);
      return Response.json({ success: true, value: isCredential(path) ? null : serializableValue(saved) });
    }
    if (path === "retry.usageReservePct") await checkReserveAgainstPolicies(settings, value);
    setSetting(settings, path, value);
    await settings.flush();
    if (Object.hasOwn(AUTH_POLICY_PATHS, path)) await applyGlobalAccountPolicies();
    return Response.json({ success: true, value: isCredential(path) ? null : globalValue(settings.getGlobalSettings(), path) });
  } catch (error) {
    return errorResponse(error);
  }
}

/**
 * `?path=<setting>` (repeatable): clears the global value, so the default applies again.
 * With `?project=<root>`: removes those settings from the project's own config, so the global value applies there again.
 */
export async function DELETE(req: Request) {
  try {
    const params = new URL(req.url).searchParams;
    const project = await validateCwd(params.get("project"));
    const paths = params.getAll("path");
    if (paths.length === 0) return Response.json({ error: "path is required" }, { status: 400 });
    if (!paths.every(isExposed)) return Response.json({ error: "Unknown setting" }, { status: 400 });
    if (project) {
      await removeProjectSettings(project, paths.map(getSegments));
      await reloadProjectSettings(project);
    } else {
      const { settings } = await getOmpRuntime();
      if (paths.includes("retry.usageReservePct") && !paths.includes("auth.accountPolicies")) await checkReserveAgainstPolicies(settings, undefined);
      for (const path of paths) unsetSetting(settings, path);
      await settings.flush();
      if (paths.some((path) => Object.hasOwn(AUTH_POLICY_PATHS, path))) await applyGlobalAccountPolicies();
    }
    return Response.json({ success: true });
  } catch (error) {
    return errorResponse(error);
  }
}
