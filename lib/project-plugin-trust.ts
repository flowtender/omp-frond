/**
 * Lists a project's config folders and decides whether its plugin registry and overrides may be read and changed.
 *
 * omp-frond's session trust gate looks at code-bearing folders (`.omp/tools`, `.mcp.json`, …) and lets a folder
 * that only ships a `settings.json` through. A folder that configures plugins needs an explicit decision first:
 * changing a plugin in a folder the user never trusted would make the panel a remote editor of project configuration.
 */
import { existsSync } from "node:fs";
import { join } from "node:path";
import { getConfigDirName } from "@oh-my-pi/pi-utils";
import type { ProjectTrustStatus } from "@/lib/api-types";

/** The legacy pi folder, which omp-frond still reads project extensions and settings from. */
const LEGACY_PROJECT_CONFIG_DIR = ".pi";

/** The project's config folders: the fork's own, then the legacy pi folder. */
export function projectConfigDirs(cwd: string): string[] {
  return [join(cwd, getConfigDirName()), join(cwd, LEGACY_PROJECT_CONFIG_DIR)];
}

/** The project's settings files, the fork config folder first. */
export function projectSettingsCandidates(cwd: string): string[] {
  return projectConfigDirs(cwd).map((dir) => join(dir, "settings.json"));
}

export function projectPluginsTrusted(cwd: string, status: ProjectTrustStatus): boolean {
  if (!status.trusted) return false;
  if (status.decision === true) return true;
  return !projectSettingsCandidates(cwd).some((candidate) => existsSync(candidate));
}
