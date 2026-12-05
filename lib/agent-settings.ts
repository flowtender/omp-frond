/** Lists the agents omp discovers with their per-agent task.* settings, and writes one agent's entry at a time in the global or a project's config. */

import type { AuthStorage, ModelRegistry, Settings } from "@oh-my-pi/pi-coding-agent";
import { resolveCredentialIdentityKey } from "@oh-my-pi/pi-ai/auth-storage";
import {
  formatCompactionPointInput,
  parseCompactionPointInput,
  parseModelCompactionEntry,
} from "@oh-my-pi/pi-coding-agent/config/compaction-threshold";
import { SERVICE_TIER_INHERIT_OPTIONS } from "@oh-my-pi/pi-coding-agent/config/service-tier";
import { discoverAgents } from "@oh-my-pi/pi-coding-agent/task/discovery";
import { isRecord } from "@oh-my-pi/pi-utils";
import type {
  AgentAccount,
  AgentModelChoice,
  AgentServiceTierChoice,
  AgentSettingsEntry,
  AgentSettingValue,
  AgentSource,
  AgentTextProperty,
  ModelRoleScope,
} from "./api-types";
import { listRoleModelPool } from "./model-roles";
import { getLayerValue, getSegments, getSetting, normalizeWritableValue, setSettingEntry, setSettingMember } from "./omp-settings";
import { reloadProjectSettings } from "./omp-runtime";
import { removeProjectSettings, writeProjectSetting } from "./project-settings-file";

/** The record setting behind each text property; every one is keyed by agent name. */
export const AGENT_TEXT_SETTINGS: Record<AgentTextProperty, string> = {
  model: "task.agentModelOverrides",
  prewalk: "task.agentPrewalk",
  prewalkAuto: "task.agentPrewalkAuto",
  advisor: "task.agentAdvisor",
  requestBudget: "task.agentSoftRequestBudget",
  serviceTier: "task.agentServiceTierOverrides",
  compactionLimit: "task.agentCompactionThresholdOverrides",
};

const DISABLED_AGENTS = "task.disabledAgents";
const ACCOUNT_POOLS = "task.agentAccountPools";
const REQUEST_BUDGET_DEFAULT = "task.softRequestBudget";

const SOURCE_ORDER: Record<AgentSource, number> = { project: 0, user: 1, bundled: 2 };

export function isAgentTextProperty(value: unknown): value is AgentTextProperty {
  return typeof value === "string" && Object.hasOwn(AGENT_TEXT_SETTINGS, value);
}

/** The `agent` entry of the record setting `path` in `layer`, when the layer holds one. */
function layerEntry(layer: Record<string, unknown>, path: string, agent: string): unknown {
  const record = getLayerValue(layer, path);
  return isRecord(record) && Object.hasOwn(record, agent) ? record[agent] : undefined;
}

/** Whether omp discovers an agent named `name` for `cwd`: only those get settings entries, as in omp's own `/agents` hub. */
export async function isDiscoveredAgent(cwd: string, name: string): Promise<boolean> {
  return (await discoverAgents(cwd)).agents.some((agent) => agent.name === name);
}

/** A stored entry as the panel's text, or `undefined` when the entry is unset, a `null` clearing entry, or not text omp reads. */
function entryText(property: AgentTextProperty, entry: unknown): string | undefined {
  let text: string | undefined;
  switch (property) {
    case "model":
      text = Array.isArray(entry) ? entry.filter((part) => typeof part === "string").join(",") : typeof entry === "string" ? entry : undefined;
      break;
    case "prewalk":
    case "prewalkAuto":
    case "advisor":
      // omp normalizes early boolean toggles to on/off when it loads a layer; a hand-written value may still be one.
      text = typeof entry === "boolean" ? (entry ? "on" : "off") : typeof entry === "string" ? entry : undefined;
      break;
    case "requestBudget":
      text = typeof entry === "number" ? String(entry) : undefined;
      break;
    case "serviceTier":
      text = typeof entry === "string" ? entry : undefined;
      break;
    case "compactionLimit": {
      const pair = typeof entry === "number" || typeof entry === "string" ? parseModelCompactionEntry(entry) : undefined;
      text = pair ? formatCompactionPointInput(pair) : typeof entry === "string" ? entry : undefined;
      break;
    }
  }
  const trimmed = text?.trim();
  return trimmed ? trimmed : undefined;
}

/**
 * The entry omp stores for what a user typed, or `undefined` for empty input (no entry). Text omp's own validator
 * must judge (a budget that is not a count, a compaction point it cannot read) is kept as typed, so the SDK's
 * message names the problem.
 */
function entryFromInput(property: AgentTextProperty, input: string): unknown {
  const text = input.trim();
  if (text === "") return undefined;
  switch (property) {
    case "requestBudget":
      return /^\d+$/.test(text) ? Number(text) : text;
    case "compactionLimit":
      try {
        return parseCompactionPointInput(text) ?? undefined;
      } catch {
        return text;
      }
    default:
      return text;
  }
}

function agentDefault(value: boolean | string | undefined): string | undefined {
  if (value === true) return "on";
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

/**
 * The agents omp discovers for `cwd` (bundled, user and project), project first, with the `task.*` settings of `scope`.
 * Global shows the global config's own values; project shows those and the project's merged entry by entry, each tagged
 * with the layer that holds it.
 */
export async function listAgentSettings(settings: Settings, cwd: string, scope: ModelRoleScope): Promise<AgentSettingsEntry[]> {
  const { agents } = await discoverAgents(cwd);
  const global = settings.getGlobalSettings();
  const project = scope === "project" ? settings.getProjectSettings() : undefined;
  const globalDisabled = getLayerValue(global, DISABLED_AGENTS);
  const projectDisabled = project ? getLayerValue(project, DISABLED_AGENTS) : undefined;
  const disabledLayer: ModelRoleScope = Array.isArray(projectDisabled) ? "project" : "global";
  const disabledList = Array.isArray(projectDisabled) ? projectDisabled : Array.isArray(globalDisabled) ? globalDisabled : [];

  return agents
    .toSorted((a, b) => SOURCE_ORDER[a.source] - SOURCE_ORDER[b.source] || a.name.localeCompare(b.name))
    .map((agent): AgentSettingsEntry => {
      const values: Partial<Record<AgentTextProperty, AgentSettingValue>> = {};
      for (const [property, path] of Object.entries(AGENT_TEXT_SETTINGS) as [AgentTextProperty, string][]) {
        const own = project && entryText(property, layerEntry(project, path, agent.name));
        const inherited = entryText(property, layerEntry(global, path, agent.name));
        if (own) values[property] = { text: own, layer: "project" };
        else if (inherited) values[property] = { text: inherited, layer: "global" };
      }

      const accountPools: AgentSettingsEntry["accountPools"] = {};
      for (const [layer, source] of [["global", global], ["project", project]] as const) {
        const pools = source ? layerEntry(source, ACCOUNT_POOLS, agent.name) : undefined;
        if (!isRecord(pools)) continue;
        for (const [provider, keys] of Object.entries(pools)) {
          if (Array.isArray(keys)) accountPools[provider] = { keys: keys.filter((key) => typeof key === "string"), layer };
        }
      }

      const defaults: AgentSettingsEntry["defaults"] = {};
      const model = agent.model?.join(",");
      if (model) defaults.model = model;
      const prewalk = agentDefault(agent.prewalk);
      if (prewalk) defaults.prewalk = prewalk;
      const advisor = agentDefault(agent.advisor);
      if (advisor) defaults.advisor = advisor;

      return {
        name: agent.name,
        description: agent.description,
        source: agent.source,
        ...(agent.filePath ? { filePath: agent.filePath } : {}),
        disabled: disabledList.includes(agent.name),
        disabledLayer,
        defaults,
        values,
        accountPools,
      };
    });
}

/** The models an agent setting can name: the ones the Model roles pickers list. */
export async function listAgentModelChoices(modelRegistry: ModelRegistry, settings: Settings): Promise<AgentModelChoice[]> {
  return (await listRoleModelPool(modelRegistry, settings)).map((model) => ({
    selector: `${model.provider}/${model.id}`,
    provider: model.provider,
    name: model.name || model.id,
  }));
}

/** The OAuth accounts an agent's account pool can name: every stored, enabled login that has an identity key. */
export function listAgentAccounts(authStorage: AuthStorage): AgentAccount[] {
  return authStorage.credentials.list().flatMap(({ provider, credential, disabledCause }): AgentAccount[] => {
    if (disabledCause !== null || credential.type !== "oauth") return [];
    const identityKey = resolveCredentialIdentityKey(provider, credential);
    if (!identityKey) return [];
    return [{ provider, identityKey, ...(credential.orgName ? { orgName: credential.orgName } : {}) }];
  });
}

export function listAgentServiceTiers(): AgentServiceTierChoice[] {
  return SERVICE_TIER_INHERIT_OPTIONS.map(({ value, label, description }) => ({ value, label, description: description ?? "" }));
}

export function agentRequestBudgetDefault(settings: Settings): number {
  return getSetting<number>(settings, REQUEST_BUDGET_DEFAULT) ?? 0;
}

/**
 * Writes entry `segments` of the project's `.omp/config.yml`, or removes it when `value` is `undefined`. A value the
 * setting rejects throws its SDK message before the file is touched.
 */
async function writeProjectEntry(project: string, path: string, segments: readonly string[], checked: unknown, value: unknown): Promise<void> {
  if (value === undefined) {
    await removeProjectSettings(project, [[...getSegments(path), ...segments]]);
  } else {
    normalizeWritableValue(path, checked);
    await writeProjectSetting(project, [...getSegments(path), ...segments], value);
  }
  await reloadProjectSettings(project);
}

/**
 * Sets (or with empty `input` removes) one agent's value for `property`, leaving every other agent and layer as it is.
 * `project` names the project whose `.omp/config.yml` is written; without it the global config is. Throws the SDK's
 * validation message for a value omp rejects.
 */
export async function writeAgentSetting(settings: Settings, project: string | undefined, agent: string, property: AgentTextProperty, input: string): Promise<void> {
  const path = AGENT_TEXT_SETTINGS[property];
  const entry = entryFromInput(property, input);
  if (!project) {
    setSettingEntry(settings, path, agent, entry);
    await settings.flush();
    return;
  }
  await writeProjectEntry(project, path, [agent], { [agent]: entry }, entry);
}

/** Adds or removes `agent` in the global `task.disabledAgents`, leaving the list's other names as they are. */
export async function writeAgentEnabled(settings: Settings, agent: string, enabled: boolean): Promise<void> {
  setSettingMember(settings, DISABLED_AGENTS, agent, !enabled);
  await settings.flush();
}

/**
 * Sets the identity keys one agent may use for `provider`, or with no keys removes the provider from its pool so it
 * may use any account again (an empty list in omp's pool means no account at all). Other providers, agents and layers
 * stay as they are.
 */
export async function writeAgentAccountPool(settings: Settings, project: string | undefined, agent: string, provider: string, keys: readonly string[]): Promise<void> {
  if (!project) {
    const stored = layerEntry(settings.getGlobalSettings(), ACCOUNT_POOLS, agent);
    const pools: Record<string, unknown> = isRecord(stored) ? { ...stored } : {};
    if (keys.length > 0) pools[provider] = [...keys];
    else delete pools[provider];
    setSettingEntry(settings, ACCOUNT_POOLS, agent, Object.keys(pools).length > 0 ? pools : undefined);
    await settings.flush();
    return;
  }
  await writeProjectEntry(project, ACCOUNT_POOLS, [agent, provider], { [agent]: { [provider]: [...keys] } }, keys.length > 0 ? [...keys] : undefined);
}
