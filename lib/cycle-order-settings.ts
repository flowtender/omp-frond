/** Moves one role within omp's `cycleOrder`, writing the global config or a project's own `.omp/config.yml`. */

import { getKnownRoleIds, MODEL_ROLES, type ModelRole } from "@oh-my-pi/pi-coding-agent/config/model-roles";
import { getOmpRuntime, getSettingsForCwd, reloadProjectSettings } from "./omp-runtime";
import { getDefault, getLayerValue, getSegments, getSetting, setSetting } from "./omp-settings";
import { moveInOrder } from "./ordered-list";
import { writeProjectSetting } from "./project-settings-file";

const SETTING_PATH = "cycleOrder";

export type CycleOrderTarget = { layer: "global" } | { layer: "project"; cwd: string };

function stringIds(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === "string") : [];
}

/**
 * Swaps `role` with its neighbour in the cycle the target layer holds.
 *
 * The cycle is the list of roles omp's Ctrl+P visits; a role outside it has no
 * place to move to. A project write starts from the list the project inherits,
 * since a project's list replaces the global one. Returns false when the role
 * is not in the list or already sits at that end.
 */
export async function moveCycleRole(target: CycleOrderTarget, role: string, delta: -1 | 1): Promise<boolean> {
  const { settings: global } = await getOmpRuntime();
  const scoped = target.layer === "project" ? await getSettingsForCwd(target.cwd) : global;
  const current = target.layer === "project"
    ? stringIds(getSetting(scoped, SETTING_PATH))
    : stringIds(getLayerValue(global.getGlobalSettings(), SETTING_PATH) ?? getDefault(SETTING_PATH));
  const shown = new Set(getKnownRoleIds(scoped).filter((id) => !MODEL_ROLES[id as ModelRole]?.hidden));
  const next = moveInOrder(current, role, delta, shown);
  if (!next) return false;

  if (target.layer === "project") {
    await writeProjectSetting(target.cwd, getSegments(SETTING_PATH), next);
    await reloadProjectSettings(target.cwd);
  } else {
    setSetting(global, SETTING_PATH, next);
    await global.flush();
  }
  return true;
}
