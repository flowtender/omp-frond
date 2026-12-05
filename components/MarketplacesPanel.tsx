"use client";

/** Lists, adds, refreshes and removes omp marketplaces, and browses one marketplace's catalog to install, upgrade and uninstall its plugins. */

import { useCallback, useEffect, useMemo, useState } from "react";
import { useI18n } from "@/hooks/useI18n";
import type {
  InstalledMarketplacePluginInfo,
  InstalledPluginInfo,
  MarketplaceInfo,
  MarketplacePluginInfo,
  MarketplacePluginsResponse,
  MarketplacePluginUpdateInfo,
  MarketplacesResponse,
} from "@/lib/api-types";
import {
  ConfigButton,
  ConfigDetailStack,
  ConfigDetailTitle,
  ConfigEmptyState,
  ConfigField,
  ConfigScopeSwitch,
  ConfigScopeTag,
} from "./SettingsUi";
import {
  filterCatalog,
  installedMarketplaceEntries,
  marketplacePluginId,
  marketplaceUpdate,
  type ChatApply,
} from "./marketplace-helpers";

type Translate = (key: string, params?: Record<string, string | number>) => string;
type RegistryScope = "user" | "project";

const MARKETPLACES_URL = "/api/plugins/marketplaces";
const MARKETPLACE_PLUGINS_URL = "/api/plugins/marketplaces/plugins";

/** A change to one marketplace plugin, as the catalog or the installed list asks for it. */
export type MarketplacePluginChange =
  | { action: "install"; name: string; marketplace: string; scope: RegistryScope }
  | { action: "upgrade"; update: MarketplacePluginUpdateInfo }
  | { action: "uninstall"; plugin: InstalledMarketplacePluginInfo };

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

async function requestJson<T>(url: string, body?: unknown): Promise<T> {
  const res = await fetch(url, body === undefined ? undefined : {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = (await res.json()) as T & { error?: string };
  if (!res.ok || data.error) throw new Error(data.error ?? `HTTP ${res.status}`);
  return data;
}

function catalogUrl(cwd: string, marketplace: string): string {
  return `${MARKETPLACE_PLUGINS_URL}?${new URLSearchParams({ cwd, marketplace })}`;
}

/**
 * The installed marketplace plugins whose catalog now publishes a newer version. Empty while a catalog cannot be
 * read: the Marketplaces pane reports that, and the installed list stays usable without its badges.
 */
export async function fetchMarketplaceUpdates(cwd: string): Promise<MarketplacePluginUpdateInfo[]> {
  try {
    return (await requestJson<MarketplacePluginsResponse>(`${MARKETPLACE_PLUGINS_URL}?${new URLSearchParams({ cwd })}`)).updates;
  } catch {
    return [];
  }
}

/** Installs, upgrades or uninstalls one marketplace plugin through omp's marketplace manager; answers the message to show. */
export async function changeMarketplacePlugin(cwd: string, change: MarketplacePluginChange, t: Translate): Promise<string> {
  switch (change.action) {
    case "install": {
      const id = marketplacePluginId(change.name, change.marketplace);
      await requestJson(MARKETPLACE_PLUGINS_URL, { cwd, action: "install", name: change.name, marketplace: change.marketplace, scope: change.scope });
      return t("plugins.marketplace.installed", { id });
    }
    case "upgrade": {
      const { pluginId, scope, from, to } = change.update;
      await requestJson(MARKETPLACE_PLUGINS_URL, { cwd, action: "upgrade", id: pluginId, scope });
      return t("plugins.marketplace.upgraded", { id: pluginId, from, to });
    }
    case "uninstall": {
      const { id, scope } = change.plugin;
      await requestJson(MARKETPLACE_PLUGINS_URL, { cwd, action: "uninstall", id, scope });
      return t("plugins.marketplace.uninstalled", { id });
    }
  }
}

/** `message` with what became of the open chat, which a plugin change reaches through a session reload. */
export function withChatNote(message: string, apply: ChatApply, t: Translate): string {
  if (apply === "applied") return `${message} ${t("i18n.sessionReloaded")}`;
  if (apply === "pending") return `${message} ${t("agents.reloadRequired")}`;
  return message;
}

function scopeTagLabel(scope: RegistryScope, t: Translate): string {
  return scope === "project" ? t("skills.scope.project") : t("skills.scope.global");
}

function CatalogPlugin({
  plugin,
  marketplace,
  entries,
  updates,
  scope,
  busyKey,
  onChange,
}: {
  plugin: MarketplacePluginInfo;
  marketplace: string;
  entries: InstalledMarketplacePluginInfo[];
  updates: readonly MarketplacePluginUpdateInfo[];
  scope: RegistryScope;
  busyKey: string | null;
  onChange: (key: string, change: MarketplacePluginChange) => void;
}) {
  const { t } = useI18n();
  const id = marketplacePluginId(plugin.name, marketplace);
  const installedHere = entries.some((entry) => entry.scope === scope);
  const meta = [plugin.author?.name, plugin.category, plugin.license].filter(Boolean).join(" · ");
  const installKey = `install:${id}:${scope}`;

  return (
    <div className="marketplace-plugin">
      <div className="marketplace-plugin-head">
        <span className="marketplace-plugin-name">{plugin.name}</span>
        {plugin.version && <span className="marketplace-plugin-version">{plugin.version}</span>}
        {!installedHere && (
          <ConfigButton
            size="small"
            variant="primary"
            className="is-pushed-right"
            disabled={busyKey !== null}
            onClick={() => onChange(installKey, { action: "install", name: plugin.name, marketplace, scope })}
          >
            {busyKey === installKey ? t("i18n.installing") : t("i18n.install")}
          </ConfigButton>
        )}
      </div>
      {plugin.description && <div className="marketplace-plugin-description">{plugin.description}</div>}
      {meta && <div className="marketplace-plugin-meta">{meta}</div>}
      {entries.map((entry) => {
        const update = marketplaceUpdate(updates, id, entry.scope);
        const upgradeKey = `upgrade:${id}:${entry.scope}`;
        const uninstallKey = `uninstall:${id}:${entry.scope}`;
        return (
          <div key={entry.scope} className="marketplace-plugin-installed">
            <ConfigScopeTag scope={entry.scope === "project" ? "project" : "global"}>{scopeTagLabel(entry.scope, t)}</ConfigScopeTag>
            <span className="marketplace-plugin-installed-version">
              {entry.version ? t("i18n.installedVersion", { version: entry.version }) : t("i18n.unknown")}
            </span>
            {update && (
              <span className="marketplace-badge">{t("plugins.updateAvailable", { from: update.from, to: update.to })}</span>
            )}
            <span className="config-detail-actions">
              {update && (
                <ConfigButton
                  size="small"
                  disabled={busyKey !== null}
                  onClick={() => onChange(upgradeKey, { action: "upgrade", update })}
                >
                  {busyKey === upgradeKey ? t("plugins.upgrading") : t("plugins.upgrade")}
                </ConfigButton>
              )}
              <ConfigButton
                size="small"
                variant="danger"
                disabled={busyKey !== null}
                onClick={() => onChange(uninstallKey, { action: "uninstall", plugin: entry })}
              >
                {busyKey === uninstallKey ? t("plugins.uninstalling") : t("plugins.uninstall")}
              </ConfigButton>
            </span>
          </div>
        );
      })}
    </div>
  );
}

function MarketplaceBrowser({
  cwd,
  marketplace,
  projectTrusted,
  installed,
  onBack,
  onPluginsChanged,
}: {
  cwd: string;
  marketplace: string;
  projectTrusted: boolean;
  installed: readonly InstalledPluginInfo[];
  onBack: () => void;
  onPluginsChanged: () => Promise<ChatApply>;
}) {
  const { t } = useI18n();
  const [catalog, setCatalog] = useState<MarketplacePluginsResponse | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [requestedScope, setScope] = useState<RegistryScope>("user");
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const scope = projectTrusted ? requestedScope : "user";

  const loadCatalog = useCallback(async () => {
    try {
      setCatalog(await requestJson<MarketplacePluginsResponse>(catalogUrl(cwd, marketplace)));
      setLoadError(null);
    } catch (err) {
      setLoadError(errorText(err));
    }
  }, [cwd, marketplace]);

  useEffect(() => {
    void loadCatalog();
  }, [loadCatalog]);

  const shown = useMemo(() => (catalog ? filterCatalog(catalog.plugins, query) : []), [catalog, query]);

  const change = useCallback(async (key: string, pluginChange: MarketplacePluginChange) => {
    setBusyKey(key);
    setError(null);
    setMessage(null);
    try {
      const done = await changeMarketplacePlugin(cwd, pluginChange, t);
      setMessage(done);
      const apply = await onPluginsChanged();
      setMessage(withChatNote(done, apply, t));
      await loadCatalog();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusyKey(null);
    }
  }, [cwd, loadCatalog, onPluginsChanged, t]);

  return (
    <ConfigDetailStack className="is-fill">
      <div className="config-add-source-title-row">
        <ConfigDetailTitle>{marketplace}</ConfigDetailTitle>
        <ConfigButton size="small" onClick={onBack}>{t("plugins.marketplace.allMarketplaces")}</ConfigButton>
      </div>

      <ConfigField label={t("plugins.marketplace.installTo")}>
        <ConfigScopeSwitch
          value={scope}
          label={t("plugins.marketplace.installTo")}
          size="small"
          options={[
            { value: "user", label: scopeTagLabel("user", t) },
            { value: "project", label: scopeTagLabel("project", t), disabled: !projectTrusted },
          ]}
          disabledReason={t("trust.pluginsNotLoaded")}
          onChange={setScope}
        />
      </ConfigField>

      <input
        type="search"
        value={query}
        aria-label={t("i18n.search")}
        className="config-add-source-input"
        placeholder={t("plugins.marketplace.searchPlaceholder")}
        onChange={(event) => setQuery(event.target.value)}
      />

      {message && <div className="marketplace-message">{message}</div>}
      {error && <div role="alert" className="config-add-source-error">{error}</div>}

      {loadError ? (
        <div role="alert" className="config-add-source-error">{loadError}</div>
      ) : !catalog ? (
        <ConfigEmptyState>{t("i18n.loading")}</ConfigEmptyState>
      ) : catalog.plugins.length === 0 ? (
        <ConfigEmptyState>{t("plugins.marketplace.emptyCatalog")}</ConfigEmptyState>
      ) : shown.length === 0 ? (
        <ConfigEmptyState>{t("plugins.marketplace.noMatches")}</ConfigEmptyState>
      ) : (
        <div className="marketplace-plugin-list">
          {shown.map((plugin) => (
            <CatalogPlugin
              key={plugin.name}
              plugin={plugin}
              marketplace={marketplace}
              entries={installedMarketplaceEntries(installed, marketplacePluginId(plugin.name, marketplace))}
              updates={catalog.updates}
              scope={scope}
              busyKey={busyKey}
              onChange={(key, pluginChange) => void change(key, pluginChange)}
            />
          ))}
        </div>
      )}
    </ConfigDetailStack>
  );
}

export function MarketplacesPanel({
  cwd,
  projectTrusted,
  installed,
  onCatalogChanged,
  onPluginsChanged,
}: {
  cwd: string;
  /** The project's plugins are trusted, so a plugin can be installed into the project's registry. */
  projectTrusted: boolean;
  installed: readonly InstalledPluginInfo[];
  /** A marketplace was refreshed: the available updates may differ. */
  onCatalogChanged: () => Promise<void>;
  /** A plugin was installed, upgraded or uninstalled: reload the installed list and apply the change to the open chat. */
  onPluginsChanged: () => Promise<ChatApply>;
}) {
  const { t } = useI18n();
  const [marketplaces, setMarketplaces] = useState<MarketplaceInfo[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [browsing, setBrowsing] = useState<string | null>(null);
  const [source, setSource] = useState("");
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    requestJson<MarketplacesResponse>(MARKETPLACES_URL)
      .then((next) => setMarketplaces(next.marketplaces))
      .catch((err) => setLoadError(errorText(err)));
  }, []);

  const run = useCallback(async (key: string, work: () => Promise<string>) => {
    setBusyKey(key);
    setError(null);
    setMessage(null);
    try {
      setMessage(await work());
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusyKey(null);
    }
  }, []);

  const post = useCallback(async (body: { action: "add"; source: string } | { action: "remove" | "update"; name?: string }) => {
    const next = await requestJson<MarketplacesResponse>(MARKETPLACES_URL, body);
    setMarketplaces(next.marketplaces);
    return next;
  }, []);

  const add = () => void run("add", async () => {
    const next = await post({ action: "add", source: source.trim() });
    setSource("");
    return t("plugins.marketplace.added", { name: next.marketplace?.name ?? source.trim() });
  });

  const refresh = (name?: string) => void run(`update:${name ?? ""}`, async () => {
    await post({ action: "update", name });
    await onCatalogChanged();
    return name ? t("plugins.marketplace.refreshed", { name }) : t("plugins.marketplace.refreshedAll");
  });

  const remove = (name: string) => void run(`remove:${name}`, async () => {
    await post({ action: "remove", name });
    await onCatalogChanged();
    return t("plugins.marketplace.removed", { name });
  });

  if (browsing) {
    return (
      <MarketplaceBrowser
        cwd={cwd}
        marketplace={browsing}
        projectTrusted={projectTrusted}
        installed={installed}
        onBack={() => setBrowsing(null)}
        onPluginsChanged={onPluginsChanged}
      />
    );
  }

  return (
    <ConfigDetailStack className="is-fill">
      <div className="config-add-source-title-row">
        <ConfigDetailTitle>{t("plugins.marketplace.title")}</ConfigDetailTitle>
        <ConfigButton
          size="small"
          onClick={() => refresh()}
          disabled={busyKey !== null || !marketplaces?.length}
        >
          {busyKey === "update:" ? t("plugins.marketplace.refreshing") : t("plugins.marketplace.refreshAll")}
        </ConfigButton>
      </div>

      <ConfigField label={t("plugins.marketplace.addLabel")}>
        <div className="marketplace-add-row">
          <input
            id="marketplace-source"
            value={source}
            aria-label={t("plugins.marketplace.addLabel")}
            className="config-add-source-input"
            placeholder="owner/repo"
            onChange={(event) => setSource(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && busyKey === null && source.trim()) add();
            }}
          />
          <ConfigButton variant="primary" onClick={add} disabled={busyKey !== null || !source.trim()}>
            {busyKey === "add" ? t("plugins.marketplace.adding") : t("plugins.marketplace.add")}
          </ConfigButton>
        </div>
        <div className="marketplace-hint">{t("plugins.marketplace.sourceHint")}</div>
      </ConfigField>

      {message && <div className="marketplace-message">{message}</div>}
      {error && <div role="alert" className="config-add-source-error">{error}</div>}

      {loadError ? (
        <div role="alert" className="config-add-source-error">{loadError}</div>
      ) : !marketplaces ? (
        <ConfigEmptyState>{t("i18n.loading")}</ConfigEmptyState>
      ) : marketplaces.length === 0 ? (
        <ConfigEmptyState>{t("plugins.marketplace.empty")}</ConfigEmptyState>
      ) : (
        <div className="marketplace-list">
          {marketplaces.map((entry) => (
            <div key={entry.name} className="marketplace-row">
              <div className="marketplace-row-info">
                <div className="marketplace-row-name">{entry.name}</div>
                <div className="marketplace-row-source">{entry.sourceUri}</div>
                <div className="marketplace-row-meta">
                  {t("plugins.marketplace.meta", {
                    type: entry.sourceType,
                    date: new Date(entry.updatedAt).toLocaleString(),
                  })}
                </div>
              </div>
              <div className="config-detail-actions">
                <ConfigButton size="small" variant="primary" onClick={() => setBrowsing(entry.name)} disabled={busyKey !== null}>
                  {t("plugins.marketplace.browse")}
                </ConfigButton>
                <ConfigButton size="small" onClick={() => refresh(entry.name)} disabled={busyKey !== null}>
                  {busyKey === `update:${entry.name}` ? t("plugins.marketplace.refreshing") : t("i18n.refresh")}
                </ConfigButton>
                <ConfigButton size="small" variant="danger" onClick={() => remove(entry.name)} disabled={busyKey !== null}>
                  {busyKey === `remove:${entry.name}` ? t("plugins.marketplace.removing") : t("plugins.marketplace.remove")}
                </ConfigButton>
              </div>
            </div>
          ))}
        </div>
      )}
    </ConfigDetailStack>
  );
}
