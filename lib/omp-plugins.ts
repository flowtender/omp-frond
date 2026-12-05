/**
 * Reads installed omp plugins with their effective state and switches them on or off through the SDK's plugin managers.
 * An untrusted project contributes no plugins, registry or overrides.
 */
import { readFile } from "node:fs/promises";
import { getEnabledPlugins, PluginManager } from "@oh-my-pi/pi-coding-agent/extensibility/plugins";
import {
  getInstalledPluginsRegistryPath,
  getMarketplacesCacheDir,
  getMarketplacesRegistryPath,
  getPluginsCacheDir,
  MarketplaceManager,
} from "@oh-my-pi/pi-coding-agent/extensibility/plugins/marketplace";
import {
  clearPluginRootsAndCaches,
  resolveActiveProjectRegistryPath,
  resolveOrDefaultProjectRegistryPath,
} from "@oh-my-pi/pi-coding-agent/discovery/helpers";
import { setInstalledPluginEnabled } from "@oh-my-pi/pi-coding-agent/extensibility/plugins/toggle";
import { getAgentDir, getProjectPluginOverridesPath } from "@oh-my-pi/pi-utils";
import type { InstalledPluginInfo, InstalledPluginsResponse } from "@/lib/api-types";

async function readProjectDisabled(cwd: string): Promise<ReadonlySet<string>> {
  try {
    const overrides = JSON.parse(await readFile(getProjectPluginOverridesPath(cwd), "utf8"));
    return new Set(Array.isArray(overrides?.disabled) ? overrides.disabled : []);
  } catch {
    return new Set();
  }
}

/** The SDK's marketplace manager over the user registries; a project registry path adds the project scope. */
export function createMarketplaceManager(projectInstalledRegistryPath?: string): MarketplaceManager {
  return new MarketplaceManager({
    marketplacesRegistryPath: getMarketplacesRegistryPath(),
    installedRegistryPath: getInstalledPluginsRegistryPath(),
    projectInstalledRegistryPath,
    marketplacesCacheDir: getMarketplacesCacheDir(),
    pluginsCacheDir: getPluginsCacheDir(),
    clearPluginRootsCache: clearPluginRootsAndCaches,
  });
}

export async function readInstalledPlugins(
  cwd: string,
  { projectTrusted }: { projectTrusted: boolean },
): Promise<InstalledPluginsResponse> {
  // The SDK cannot exclude the project layer: `getEnabledPlugins` always reads `<cwd>/.omp/plugin-overrides.json`
  // and walks up from cwd for a project root. An untrusted project gets the agent directory as cwd, which has no anchor.
  const scopedCwd = projectTrusted ? cwd : getAgentDir();
  const marketplace = createMarketplaceManager(projectTrusted ? await resolveOrDefaultProjectRegistryPath(cwd) : undefined);
  // Listing from the agent directory keeps project overrides out of `enabled`, which is then the lock's own value.
  const [npmPlugins, marketplacePlugins, enabledPlugins, projectDisabled] = await Promise.all([
    new PluginManager(getAgentDir()).list(),
    marketplace.listInstalledPlugins(),
    getEnabledPlugins(scopedCwd),
    projectTrusted ? readProjectDisabled(cwd) : new Set<string>(),
  ]);
  const userEnabled = new Set(enabledPlugins.filter((plugin) => plugin.scope === "user").map((plugin) => plugin.name));

  const plugins: InstalledPluginInfo[] = npmPlugins.map((plugin) => ({
    kind: "npm",
    name: plugin.name,
    version: plugin.version,
    path: plugin.path,
    globalEnabled: plugin.enabled,
    projectDisabled: projectDisabled.has(plugin.name),
    effective: userEnabled.has(plugin.name),
  }));
  for (const { id, scope, entries, shadowedBy } of marketplacePlugins) {
    const [entry] = entries;
    const entryEnabled = entry?.enabled !== false;
    plugins.push({
      kind: "marketplace",
      id,
      scope,
      version: entry?.version,
      installPath: entry?.installPath,
      entryEnabled,
      ...(shadowedBy ? { shadowedBy } : {}),
      effective: entryEnabled && !shadowedBy,
    });
  }
  return { plugins };
}

/** Drops the SDK's cached plugin roots and enabled-plugin lists; call after every plugin change. */
export async function clearPluginCaches(cwd: string): Promise<void> {
  const projectRegistryPath = await resolveActiveProjectRegistryPath(cwd);
  clearPluginRootsAndCaches(projectRegistryPath ? [projectRegistryPath] : undefined);
}

/**
 * Switches an installed plugin as `omp plugin enable|disable` does: a marketplace id in the given registry scope,
 * any other name in the user runtime lock, where `scope` does not apply.
 */
export async function setPluginEnabled(
  cwd: string,
  { name, enabled, scope, projectTrusted }: { name: string; enabled: boolean; scope: "user" | "project"; projectTrusted: boolean },
): Promise<void> {
  const marketplace = createMarketplaceManager(projectTrusted ? await resolveOrDefaultProjectRegistryPath(cwd) : undefined);
  await setInstalledPluginEnabled(name, {
    enabled,
    scope,
    marketplaceIds: new Set((await marketplace.listInstalledPlugins()).map((plugin) => plugin.id)),
    marketplace,
    npm: new PluginManager(getAgentDir()),
  });
}
