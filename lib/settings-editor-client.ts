/** Reads, saves and clears the settings a dedicated editor owns through the settings route, globally or in a project's config. */

import type { SettingsEditorField, SettingsEditorResponse, SettingsValue } from "./settings-api";

async function settingsRequest<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, { cache: "no-store", ...init });
  const body = await response.json() as T & { error?: string };
  if (!response.ok || body.error) throw new Error(body.error ?? `HTTP ${response.status}`);
  return body;
}

/** The fields of editor `editor`; with `project`, what a session there sees and which values its own config sets. */
export async function loadEditorFields(editor: string, project?: string): Promise<SettingsEditorField[]> {
  const query = new URLSearchParams({ editor, ...(project ? { project } : {}) });
  return (await settingsRequest<SettingsEditorResponse>(`/api/settings?${query}`)).fields;
}

/** Saves `value` globally, or in the project's own config when `project` is given; the route applies the SDK's validation. */
export async function saveEditorSetting(path: string, value: SettingsValue, project?: string): Promise<void> {
  await settingsRequest("/api/settings", {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ path, value, ...(project ? { project } : {}) }),
  });
}

/** Removes the project's own value, or without `project` the saved global value, so the value underneath applies again. */
export async function clearEditorSetting(path: string, project?: string): Promise<void> {
  const query = new URLSearchParams({ path, ...(project ? { project } : {}) });
  await settingsRequest(`/api/settings?${query}`, { method: "DELETE" });
}
