/** Loads the skills an omp session sees for a working directory, with install info, warnings, and per-skill model-invocation flags for the skills panel. */

import { readFileSync } from "fs";
import { getAgentDir, parseFrontmatter } from "@oh-my-pi/pi-utils";
import { loadSkills } from "@oh-my-pi/pi-coding-agent/extensibility/skills";
import { resolveAgentDir } from "@/bin/web-auth-store";
import type { SkillInfo, SkillsResponse } from "@/lib/api-types";
import { annotateSkillsWithInstallInfo } from "@/lib/skill-lock";
import { getProjectTrustStatus } from "@/lib/project-trust";
import { getOmpRuntime, getSettingsForCwd } from "@/lib/omp-runtime";
import type { Settings } from "@oh-my-pi/pi-coding-agent";
import { getSetting, getSkillsSettings } from "@/lib/omp-settings";

/**
 * Skills exactly as an omp session would see them.
 *
 * `loadSkills` is the same entry point `createAgentSession` uses, so the panel
 * lists `.omp/skills`, `~/.omp/agent/skills`, `.claude/skills`, plugin skills
 * and `.agents/skills` with omp's own precedence and collision warnings.
 */
export async function loadSkillsWithInstallInfo(cwd: string): Promise<SkillsResponse> {
  const agentDir = getAgentDir();
  const settings = await getSettingsForCwd(cwd);
  const { trusted } = await getProjectTrustStatus(cwd, resolveAgentDir());
  const { skills, warnings } = await loadSkills({ cwd, ...getSkillsSettings(settings) });

  const infos: SkillInfo[] = skills.map((skill) => ({
    name: skill.name,
    description: skill.description,
    filePath: skill.filePath,
    baseDir: skill.baseDir,
    disableModelInvocation: readDisableModelInvocation(skill.filePath),
    sourceInfo: {
      ...(skill.source ? { source: skill.source } : {}),
      ...(skill._source?.level ? { scope: skill._source.level } : {}),
    },
  }));

  return {
    skills: annotateSkillsWithInstallInfo(infos, { cwd, agentDir }),
    diagnostics: warnings.map((warning) => ({
      type: "warning" as const,
      message: warning.message,
      path: warning.skillPath,
    })),
    projectResourcesLoaded: trusted,
    disabledSkills: disabledSkillNames(trusted ? settings : (await getOmpRuntime()).settings.grantAuthority()),
  };
}

/** The skills the effective `disabledExtensions` hides; an untrusted project's own layer does not count, as in its sessions. */
function disabledSkillNames(settings: Settings): string[] {
  const ids = getSetting(settings, "disabledExtensions");
  return Array.isArray(ids) ? ids.flatMap((id) => typeof id === "string" && id.startsWith("skill:") ? [id.slice("skill:".length)] : []) : [];
}

/**
 * omp's `Skill` does not carry the raw frontmatter, and the toggle in the panel
 * edits exactly one key, so read it back from the file the skill came from.
 */
function readDisableModelInvocation(filePath: string): boolean {
  try {
    const { frontmatter } = parseFrontmatter(readFileSync(filePath, "utf8"));
    return Boolean(frontmatter["disable-model-invocation"]);
  } catch {
    return false;
  }
}
