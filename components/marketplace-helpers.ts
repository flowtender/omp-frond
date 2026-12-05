/** Searches a marketplace catalog and matches its plugins with the installed marketplace plugins and the available updates. */

import type {
  InstalledMarketplacePluginInfo,
  InstalledPluginInfo,
  MarketplacePluginInfo,
  MarketplacePluginUpdateInfo,
} from "@/lib/api-types";

/** What happened to the open chat after a plugin change: reloaded, left for the user to reload (they kept its prompt cache), or there is no chat. */
export type ChatApply = "applied" | "pending" | "no-chat";

/** The id omp keeps an installed marketplace plugin under. */
export function marketplacePluginId(name: string, marketplace: string): string {
  return `${name}@${marketplace}`;
}

/** The plugins whose name, description, author, category, keywords or tags contain every word of `query`. */
export function filterCatalog(plugins: readonly MarketplacePluginInfo[], query: string): readonly MarketplacePluginInfo[] {
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return plugins;
  return plugins.filter((plugin) => {
    const text = [plugin.name, plugin.description, plugin.author?.name, plugin.category, ...(plugin.keywords ?? []), ...(plugin.tags ?? [])]
      .filter(Boolean)
      .join("\n")
      .toLowerCase();
    return words.every((word) => text.includes(word));
  });
}

/** The registry entries of one marketplace plugin, one per scope it is installed in. */
export function installedMarketplaceEntries(installed: readonly InstalledPluginInfo[], id: string): InstalledMarketplacePluginInfo[] {
  return installed.filter((plugin): plugin is InstalledMarketplacePluginInfo => plugin.kind === "marketplace" && plugin.id === id);
}

/** The upgrade the catalog offers for the plugin `id` installed in `scope`, if any. */
export function marketplaceUpdate(
  updates: readonly MarketplacePluginUpdateInfo[],
  id: string,
  scope: "user" | "project",
): MarketplacePluginUpdateInfo | undefined {
  return updates.find((update) => update.pluginId === id && update.scope === scope);
}
