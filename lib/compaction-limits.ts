/** Lists and writes omp's per-model compaction limits (`compaction.modelThresholds`), one entry at a time, in the global or a project's config. */

import type { Settings } from "@oh-my-pi/pi-coding-agent";
import {
  formatCompactionPointInput,
  parseCompactionPointInput,
  parseModelCompactionEntry,
} from "@oh-my-pi/pi-coding-agent/config/compaction-threshold";
import { isRecord } from "@oh-my-pi/pi-utils";
import type { CompactionLimit, ModelRoleScope } from "./api-types";
import { getLayerValue, getSegments, normalizeWritableValue, setSettingEntry } from "./omp-settings";
import { reloadProjectSettings } from "./omp-runtime";
import { removeProjectSettings, writeProjectSetting } from "./project-settings-file";

const PATH = "compaction.modelThresholds";

function layerLimits(layer: Record<string, unknown>, which: ModelRoleScope): CompactionLimit[] {
  const value = getLayerValue(layer, PATH);
  if (!isRecord(value)) return [];
  return Object.entries(value).flatMap(([key, entry]): CompactionLimit[] => {
    if (entry !== null && typeof entry !== "number" && typeof entry !== "string") return [];
    const pair = entry === null ? undefined : parseModelCompactionEntry(entry);
    return [{ key, entry, text: pair ? formatCompactionPointInput(pair) : entry === null ? "" : String(entry), layer: which }];
  });
}

/**
 * The limits `scope` shows: the global layer's own entries, or for a project the global and project entries
 * merged key by key (the project's entry wins a shared key), as a session in the project reads them.
 */
export function listCompactionLimits(settings: Settings, scope: ModelRoleScope): CompactionLimit[] {
  const merged = new Map(layerLimits(settings.getGlobalSettings(), "global").map((limit) => [limit.key, limit]));
  if (scope === "project") {
    for (const limit of layerLimits(settings.getProjectSettings(), "project")) merged.set(limit.key, limit);
  }
  return [...merged.values()].sort((a, b) => a.key.localeCompare(b.key));
}

/**
 * The entry omp stores for what a user typed: a token count (`90000`, `90k`, `1m`), a fixed trigger (`f400k`) or a
 * percentage (`80%`) in omp's own notation. Text it cannot read is kept as typed, so the setting's validation names
 * the problem. Empty input means no entry.
 */
function entryFromInput(input: string): number | string | undefined {
  const text = input.trim();
  if (text === "") return undefined;
  try {
    return parseCompactionPointInput(text) ?? undefined;
  } catch {
    return text;
  }
}

/**
 * Writes one limit, or removes it when `input` is empty, leaving every other entry and layer as it is. `project`
 * names the project whose `.omp/config.yml` is written; without it the global config is. Throws the SDK's validation
 * message (`validateModelCompactionThresholds`) for a key or value omp rejects.
 */
export async function writeCompactionLimit(settings: Settings, project: string | undefined, key: string, input: string): Promise<void> {
  const entry = entryFromInput(input);
  if (!project) {
    setSettingEntry(settings, PATH, key, entry);
    await settings.flush();
    return;
  }
  const segments = [...getSegments(PATH), key];
  if (entry === undefined) {
    await removeProjectSettings(project, [segments]);
  } else {
    normalizeWritableValue(PATH, { [key]: entry });
    await writeProjectSetting(project, segments, entry);
  }
  await reloadProjectSettings(project);
}
