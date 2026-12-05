"use client";

/** Lists the installed omp plugins and standalone extensions, installs npm plugins, and opens the marketplaces pane. */

import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import type { RuntimeSessionBinding } from "@/lib/agent-client";
import { useSessionReload } from "@/hooks/useSessionReload";
import type {
  InstalledPluginInfo,
  MarketplacePluginUpdateInfo,
  PluginScope,
  PluginsResponse,
  PluginStandaloneExtensionInfo,
  PluginExtensionSettings,
  PluginUpgradeResult,
  ProjectTrustStatus,
} from "@/lib/api-types";
import { useI18n } from "@/hooks/useI18n";
import { shortenPath } from "@/lib/display-path";
import {
  getLastSettingsSelection,
  setLastSettingsSelection,
} from "@/lib/settings-navigation";
import {
  ConfigAddSourcePanel,
  ConfigButton,
  ConfigDetail,
  ConfigDetailActions,
  ConfigDetailGrid,
  ConfigDetailGridRow,
  ConfigDetailHeader,
  ConfigDetailHeaderInfo,
  ConfigDetailStack,
  ConfigEmptyState,
  ConfigFooter,
  ConfigListAction,
  ConfigPanelShell,
  ConfigSaveTarget,
  ConfigScopeTag,
  ConfigSidebar,
  ConfigSidebarGroupLabel,
  ConfigSidebarGroupStatus,
  ConfigSidebarGroupSwitch,
  ConfigSidebarItem,
  ConfigSidebarList,
  ConfigSidebarText,
  ConfigSplitView,
  ConfigStatusDot,
  ConfigSwitch,
  ConfigTrustNotice,
} from "./SettingsUi";
import { itemsToSwitch, projectTrustReloadKey } from "./settings-ui-helpers";
import { ExtensionSourcePane } from "./ExtensionSourcePane";
import {
  MarketplacesPanel,
  changeMarketplacePlugin,
  fetchMarketplaceUpdates,
  withChatNote,
  type MarketplacePluginChange,
} from "./MarketplacesPanel";
import { marketplaceUpdate, type ChatApply } from "./marketplace-helpers";

type PluginStatus = "loaded" | "disabled" | "shadowed" | "disabledByProject";
type PluginAction = "install" | "uninstall" | "upgrade" | "disable" | "enable";
/** What the detail side shows: the selected resource, the npm add form or the marketplaces. */
type Pane = "resource" | "add" | "marketplaces";
type Translate = ReturnType<typeof useI18n>["t"];

const REGISTRATION_KINDS = ["hooks", "commands", "tools", "shortcuts", "flags"] as const;

const PLUGIN_SOURCE_EXAMPLES = ["@scope/omp-plugin", "github:user/repo", "pkg[feature]"];

/** Where omp installs npm and git plugins: the user's plugin tree. */
const NPM_INSTALL_LOCATION = "~/.omp/plugins";

function normalizePluginSourceInput(value: string): string {
  const match = value.trim().match(/^\$?\s*omp\s+plugin\s+(?:add|install)\s+(\S+)\s*$/);
  return match?.[1] ?? value;
}

/** The name omp switches, uninstalls and upgrades a plugin by. */
function pluginSource(plugin: InstalledPluginInfo): string {
  return plugin.kind === "npm" ? plugin.name : plugin.id;
}

/** npm plugins are user-wide and listed with the global ones; a marketplace plugin sits in its own registry's scope. */
function pluginScope(plugin: InstalledPluginInfo): PluginScope {
  return plugin.kind === "marketplace" && plugin.scope === "project" ? "project" : "global";
}

/** What the plugin's own switch changes: the runtime lock for npm plugins, the registry entry for marketplace ones. */
function pluginEnabled(plugin: InstalledPluginInfo): boolean {
  return plugin.kind === "npm" ? plugin.globalEnabled : plugin.entryEnabled;
}

/** The effective state, and for a plugin that is not loaded, the first layer that keeps it out. */
export function pluginStatus(plugin: InstalledPluginInfo): PluginStatus {
  if (plugin.effective) return "loaded";
  if (!pluginEnabled(plugin)) return "disabled";
  if (plugin.kind === "npm" && plugin.projectDisabled) return "disabledByProject";
  if (plugin.kind === "marketplace" && plugin.shadowedBy) return "shadowed";
  return "disabled";
}

function packageKey(plugin: InstalledPluginInfo): string {
  return `${pluginScope(plugin)}\0${pluginSource(plugin)}`;
}

type ExtensionListAction = "override-extensions" | "use-global-extensions";

/** Distinct from `packageKey` by its prefix, so one `selected` state holds either. */
function extensionKey(extension: Pick<PluginStandaloneExtensionInfo, "path" | "scope">): string {
  return `extension\0${extension.scope}\0${extension.path}`;
}

function firstResourceKey(data: PluginsResponse): string | null {
  const firstPackage = data.plugins[0];
  if (firstPackage) return packageKey(firstPackage);
  const firstExtension = data.standaloneExtensions[0];
  return firstExtension ? extensionKey(firstExtension) : null;
}

/** The plugins a scope's group switch would change: those not already in the requested state. */
export function packagesToSwitch(plugins: InstalledPluginInfo[], enabled: boolean): InstalledPluginInfo[] {
  return itemsToSwitch(plugins, enabled, pluginEnabled);
}

function scopeLabel(scope: PluginScope, t: Translate): string {
  return scope === "project" ? t("skills.scope.project") : t("skills.scope.global");
}

/** A plugin status as shown; English keeps the lower-case value. */
function statusLabel(status: PluginStatus, t: Translate): string {
  return t(`plugins.status.${status}`);
}

/** The plugin's kind and the scope it lives in. */
function kindLabel(plugin: InstalledPluginInfo, t: Translate): string {
  if (plugin.kind === "npm") return t("plugins.kind.npm");
  return t(plugin.scope === "project" ? "plugins.kind.marketplaceProject" : "plugins.kind.marketplaceUser");
}

/** What a sidebar row adds to the plugin's name: why it is not loaded when the cause is not its own switch, else an available update, else its kind (the narrow sidebar has no room for more than one). */
function sidebarHint(plugin: InstalledPluginInfo, update: MarketplacePluginUpdateInfo | undefined, t: Translate): string {
  const status = pluginStatus(plugin);
  if (status === "shadowed" || status === "disabledByProject") return statusLabel(status, t);
  return update ? t("plugins.updateBadge") : kindLabel(plugin, t);
}

/** The upgrade the catalog offers for a marketplace plugin. */
function pluginUpdate(plugin: InstalledPluginInfo, updates: readonly MarketplacePluginUpdateInfo[]): MarketplacePluginUpdateInfo | undefined {
  return plugin.kind === "marketplace" ? marketplaceUpdate(updates, plugin.id, plugin.scope) : undefined;
}

function versionSummary(plugin: InstalledPluginInfo, t: Translate): string {
  return plugin.version ? t("i18n.installedVersion", { version: plugin.version }) : t("i18n.unknown");
}

function findInstalledPackage(plugins: InstalledPluginInfo[], source: string): InstalledPluginInfo | undefined {
  const trimmed = source.trim();
  const withoutNpmPrefix = trimmed.startsWith("npm:") ? trimmed.slice(4) : trimmed;
  return plugins.find((plugin) => pluginSource(plugin) === trimmed)
    ?? plugins.find((plugin) => pluginSource(plugin) === withoutNpmPrefix)
    ?? plugins.find((plugin) => pluginSource(plugin).endsWith(trimmed));
}

function statusColor(status: PluginStatus): string {
  return status === "loaded" ? "var(--accent)" : "var(--text-dim)";
}

function AddPluginPanel({
  source,
  busy,
  actionError,
  onSourceChange,
  onInstall,
}: {
  source: string;
  busy: boolean;
  actionError: string | null;
  onSourceChange: (value: string) => void;
  onInstall: () => void;
}) {
  const { t } = useI18n();

  return (
    <ConfigAddSourcePanel
      title={t("i18n.addPlugin")}
      catalogs={[{
        href: "https://github.com/can1357/oh-my-pi#plugins",
        label: "oh-my-pi plugins",
        icon: (
          <svg width="28" height="28" viewBox="0 0 800 800" aria-hidden="true" focusable="false">
            <path
              fill="#000"
              fillRule="evenodd"
              d="M165.29 165.29H517.36V400H400V517.36H282.65V634.72H165.29ZM282.65 282.65V400H400V282.65Z"
            />
            <path fill="#000" d="M517.36 400H634.72V634.72H517.36Z" />
          </svg>
        ),
      }]}
      target={
        <ConfigSaveTarget
          value="global"
          label={t("config.saveTo")}
          options={[{ value: "global", label: scopeLabel("global", t) }]}
          path={NPM_INSTALL_LOCATION}
          onChange={() => undefined}
        >
          <div style={{ fontSize: 11, color: "var(--text-dim)" }}>{t("plugins.installUserOnly")}</div>
        </ConfigSaveTarget>
      }
      inputLabel={t("config.source")}
      inputId="plugin-source"
      placeholder="npm:@scope/package"
      value={source}
      canSubmit={!busy && Boolean(source.trim())}
      normalizeValue={normalizePluginSourceInput}
      onValueChange={onSourceChange}
      onSubmit={onInstall}
      examplesLabel={t("config.examples")}
      examples={PLUGIN_SOURCE_EXAMPLES}
      error={actionError}
    >
      <ConfigButton
        variant="primary"
        onClick={onInstall}
        disabled={busy || !source.trim()}
        className="is-pushed-right"
      >
        {busy ? t("i18n.installing") : t("i18n.install")}
      </ConfigButton>
    </ConfigAddSourcePanel>
  );
}

function PackageDetail({
  pkg,
  busyKey,
  actionError,
  actionMessage,
  sessionId,
  onAction,
  update,
  onMarketplaceChange,
  onReloadSession,
}: {
  pkg: InstalledPluginInfo;
  update: MarketplacePluginUpdateInfo | undefined;
  busyKey: string | null;
  actionError: string | null;
  actionMessage: string | null;
  sessionId: string | null;
  onAction: (action: PluginAction, pkg: InstalledPluginInfo) => void;
  onMarketplaceChange: (key: string, change: MarketplacePluginChange) => void;
  onReloadSession: () => void;
}) {
  const { t } = useI18n();
  const key = packageKey(pkg);
  const busy = (busyKey?.endsWith(key) || busyKey?.startsWith("bulk:")) ?? false;
  const reloadBusy = busyKey === "reload";
  const enabled = pluginEnabled(pkg);
  const status = pluginStatus(pkg);
  const installedPath = pkg.kind === "npm" ? pkg.path : pkg.installPath;
  const reloadReasonId = useId();
  const upgrade = () => {
    if (pkg.kind === "npm") onAction("upgrade", pkg);
    else if (update) onMarketplaceChange(`upgrade:${key}`, { action: "upgrade", update });
  };
  const uninstall = () => {
    if (pkg.kind === "npm") onAction("uninstall", pkg);
    else onMarketplaceChange(`uninstall:${key}`, { action: "uninstall", plugin: pkg });
  };

  return (
    <ConfigDetailStack>
      <div className="config-detail-heading">
        <ConfigDetailHeader className="is-top-aligned">
          <ConfigDetailHeaderInfo>
            <ConfigScopeTag scope={pluginScope(pkg)}>{kindLabel(pkg, t)}</ConfigScopeTag>
            <span
              style={{
                fontFamily: "var(--font-mono)",
                fontSize: 12,
                color: "var(--text)",
                overflow: "hidden",
                textOverflow: "ellipsis",
                whiteSpace: "nowrap",
              }}
            >
              {pluginSource(pkg)}
            </span>
          </ConfigDetailHeaderInfo>

          <ConfigDetailActions>
            {(pkg.kind === "npm" || update) && (
              <ConfigButton
                size="small"
                onClick={upgrade}
                disabled={busy || reloadBusy}
              >
                {busyKey === `upgrade:${key}` ? t("plugins.upgrading") : t("plugins.upgrade")}
              </ConfigButton>
            )}
            <ConfigButton
              size="small"
              onClick={onReloadSession}
              disabled={!sessionId || reloadBusy || busy}
              aria-describedby={sessionId ? undefined : reloadReasonId}
            >
               {reloadBusy ? t("i18n.reloading") : t("i18n.reloadSession")}
            </ConfigButton>
            <ConfigButton
              variant="danger"
              size="small"
              onClick={uninstall}
              disabled={busy || reloadBusy}
            >
              {busyKey === `uninstall:${key}` ? t("plugins.uninstalling") : t("plugins.uninstall")}
            </ConfigButton>
            <ConfigSwitch
              checked={enabled}
              loading={busy || reloadBusy}
              onChange={() => onAction(enabled ? "disable" : "enable", pkg)}
              label={enabled ? t("i18n.disablePackage") : t("i18n.enablePackage")}
            />
          </ConfigDetailActions>
        </ConfigDetailHeader>
        {!sessionId && (
          <div id={reloadReasonId} className="config-detail-heading-note">
            {t("i18n.openSessionToReload")}
          </div>
        )}
      </div>

      <ConfigDetailGrid>
        <ConfigDetailGridRow
          label={t("i18n.status")}
          tone="plain"
          style={{ color: statusColor(status), textTransform: "capitalize" }}
        >
          {statusLabel(status, t)}
        </ConfigDetailGridRow>
        <ConfigDetailGridRow label={t("i18n.version")} tone="plain">
          {versionSummary(pkg, t)}
        </ConfigDetailGridRow>
        {update && (
          <ConfigDetailGridRow label={t("plugins.updateAvailableLabel")} tone="plain">
            {update.from} → {update.to}
          </ConfigDetailGridRow>
        )}
        <ConfigDetailGridRow label={t("i18n.installedPath")} tone={installedPath ? "muted" : "error"} mono>
          {installedPath ? shortenPath(installedPath) : t("i18n.notFound")}
        </ConfigDetailGridRow>
      </ConfigDetailGrid>
      {status === "disabledByProject" && (
        <div style={{ fontSize: 11, color: "var(--text-dim)" }}>{t("plugins.projectOverrideNote")}</div>
      )}
      {status === "shadowed" && (
        <div style={{ fontSize: 11, color: "var(--text-dim)" }}>{t("plugins.shadowedNote")}</div>
      )}

      {actionMessage && (
        <div style={{ fontSize: 12, color: "#16a34a" }}>
          {actionMessage}
        </div>
      )}
      {actionError && (
        <div style={{ fontSize: 12, color: "#ef4444", whiteSpace: "pre-wrap" }}>
          {actionError}
        </div>
      )}
    </ConfigDetailStack>
  );
}

function ExtensionDetail({
  extension,
  listSettings,
  cwd,
  busyKey,
  actionError,
  actionMessage,
  sessionId,
  onToggle,
  onListAction,
  onReloadSession,
}: {
  extension: PluginStandaloneExtensionInfo;
  /** The `disabledExtensions` list the switch edits. */
  listSettings: PluginExtensionSettings;
  cwd: string;
  busyKey: string | null;
  actionError: string | null;
  actionMessage: string | null;
  sessionId: string | null;
  onToggle: (extension: PluginStandaloneExtensionInfo) => void;
  onListAction: (action: ExtensionListAction) => void;
  onReloadSession: () => void;
}) {
  const { t } = useI18n();
  const busy = busyKey === `extension:${extensionKey(extension)}`;
  const listBusy = busyKey === "extension-list";
  const projectList = listSettings.layer === "project";
  const reloadBusy = busyKey === "reload";
  const reloadReasonId = useId();
  const status = extension.enabled ? "loaded" : "disabled";

  return (
    <ConfigDetailStack>
      <div className="config-detail-heading">
        <ConfigDetailHeader className="is-top-aligned">
          <ConfigDetailHeaderInfo>
            <ConfigScopeTag scope={extension.scope}>{scopeLabel(extension.scope, t)}</ConfigScopeTag>
            <span
              style={{
                fontFamily: "var(--font-mono)",
                fontSize: 12,
                color: "var(--text)",
                overflow: "hidden",
                textOverflow: "ellipsis",
                whiteSpace: "nowrap",
              }}
            >
              {extension.name}
            </span>
          </ConfigDetailHeaderInfo>

          <ConfigDetailActions>
            <ConfigButton
              size="small"
              onClick={onReloadSession}
              disabled={!sessionId || reloadBusy || busy}
              aria-describedby={sessionId ? undefined : reloadReasonId}
            >
               {reloadBusy ? t("i18n.reloading") : t("i18n.reloadSession")}
            </ConfigButton>
            <ConfigSwitch
              checked={extension.enabled}
              loading={busy || reloadBusy || listBusy}
              onChange={() => onToggle(extension)}
              label={extension.enabled ? t("plugins.disableExtension") : t("plugins.enableExtension")}
            />
          </ConfigDetailActions>
        </ConfigDetailHeader>
        {!sessionId && (
          <div id={reloadReasonId} className="config-detail-heading-note">
            {t("i18n.openSessionToReload")}
          </div>
        )}
      </div>

      <ConfigDetailGrid>
        <ConfigDetailGridRow
          label={t("i18n.status")}
          tone="plain"
          style={{ color: statusColor(status), textTransform: "capitalize" }}
        >
          {statusLabel(status, t)}
        </ConfigDetailGridRow>
        <ConfigDetailGridRow label={t("i18n.installedPath")} tone="muted" mono>
          {shortenPath(extension.path)}
        </ConfigDetailGridRow>
        <ConfigDetailGridRow label={t("plugins.extensionList")} tone="muted" mono>
          {shortenPath(listSettings.path)}
        </ConfigDetailGridRow>
        {REGISTRATION_KINDS
          .filter((kind) => extension.registrations[kind].length > 0)
          .map((kind) => (
            <ConfigDetailGridRow key={kind} label={t(`plugins.registers.${kind}`)} mono>
              {extension.registrations[kind].join(", ")}
            </ConfigDetailGridRow>
          ))}
      </ConfigDetailGrid>
      <div style={{ fontSize: 11, color: "var(--text-dim)" }}>
        {t(projectList ? "plugins.extensionListProject" : "plugins.extensionListGlobal")}
      </div>
      <div>
        <ConfigButton
          size="small"
          disabled={busy || reloadBusy || listBusy}
          onClick={() => onListAction(projectList ? "use-global-extensions" : "override-extensions")}
        >
          {t(projectList ? "plugins.extensionUseGlobal" : "plugins.extensionOverride")}
        </ConfigButton>
      </div>
      {REGISTRATION_KINDS.some((kind) => extension.registrations[kind].length > 0) && (
        <div style={{ fontSize: 11, color: "var(--text-dim)" }}>{t("plugins.registersNote")}</div>
      )}
      {extension.description && (
        <div style={{ fontSize: 12, color: "var(--text-muted)", whiteSpace: "pre-wrap" }}>
          {extension.description}
        </div>
      )}

      <ExtensionSourcePane cwd={cwd} extension={extension} />

      {actionMessage && (
        <div style={{ fontSize: 12, color: "#16a34a" }}>
          {actionMessage}
        </div>
      )}
      {actionError && (
        <div style={{ fontSize: 12, color: "#ef4444", whiteSpace: "pre-wrap" }}>
          {actionError}
        </div>
      )}
    </ConfigDetailStack>
  );
}

export function PluginsConfig({
  cwd,
  sessionId,
  runtimeId,
  openingId,
  onRuntimeIdentity,
  onClose,
  onReloaded,
  embedded = false,
  trust,
}: {
  cwd: string;
  sessionId: string | null;
  runtimeId?: string;
  openingId?: string;
  onRuntimeIdentity?: RuntimeSessionBinding["onIdentity"];
  onClose: () => void;
  onReloaded?: (runtimeId: string | null) => void;
  embedded?: boolean;
  /** The page's trust status for `cwd`; a new decision loads the list again. */
  trust?: ProjectTrustStatus | null;
}) {
  const { t } = useI18n();
  const [data, setData] = useState<PluginsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(() => getLastSettingsSelection("plugins", cwd));
  const [pane, setPane] = useState<Pane>("resource");
  const [updates, setUpdates] = useState<MarketplacePluginUpdateInfo[]>([]);
  const [installSource, setInstallSource] = useState("");
  // npm and git plugins install for the user only, so the install form has no scope to choose.
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionMessage, setActionMessage] = useState<string | null>(null);
  // What the last group switch left undone, shown under that scope's heading.
  const [groupStatus, setGroupStatus] = useState<{ scope: PluginScope; error: string } | null>(null);

  const packages = useMemo(() => data?.plugins ?? [], [data?.plugins]);
  const selectedPackage = packages.find((pkg) => packageKey(pkg) === selected) ?? null;
  const extensions = useMemo(() => data?.standaloneExtensions ?? [], [data?.standaloneExtensions]);
  const selectedExtension = extensions.find((extension) => extensionKey(extension) === selected) ?? null;
  const projectResourcesLoaded = data?.projectResourcesLoaded ?? true;

  const groupedResources = useMemo(() => {
    return (["project", "global"] as PluginScope[])
      .map((scope) => ({
        scope,
        packages: packages.filter((pkg) => pluginScope(pkg) === scope),
        extensions: extensions.filter((extension) => extension.scope === scope),
      }))
      .filter((group) => group.packages.length > 0 || group.extensions.length > 0);
  }, [packages, extensions]);

  const loadPlugins = useCallback(async () => {
    setLoading(true);
    setError(null);
    setGroupStatus(null);
    try {
      const pendingUpdates = fetchMarketplaceUpdates(cwd);
      const res = await fetch(`/api/plugins?cwd=${encodeURIComponent(cwd)}`);
      const next = (await res.json()) as PluginsResponse & { error?: string };
      if (!res.ok || next.error) throw new Error(next.error ?? `HTTP ${res.status}`);
      setData(next);
      setUpdates(await pendingUpdates);
      setPane((current) => (current === "resource" && firstResourceKey(next) === null ? "add" : current));
      setSelected((current) => {
        const stillThere = next.plugins.some((pkg) => packageKey(pkg) === current)
          || next.standaloneExtensions.some((extension) => extensionKey(extension) === current);
        return current && stillThere ? current : firstResourceKey(next);
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, [cwd]);

  useEffect(() => {
    void loadPlugins();
  }, [cwd]); // eslint-disable-line react-hooks/exhaustive-deps

  // Whether project packages load, and the Project scope can be chosen, follows
  // the folder's trust, which can change while this section stays mounted
  // (hidden) in Settings: trusting from Settings › MCP. A new decision loads the
  // list again in place, keeping the selection; the first
  // load is the effect above.
  const trustKey = projectTrustReloadKey(trust);
  const loadedTrustKeyRef = useRef(trustKey);
  useEffect(() => {
    if (loadedTrustKeyRef.current === trustKey) return;
    loadedTrustKeyRef.current = trustKey;
    void loadPlugins();
  }, [trustKey, loadPlugins]);

  useEffect(() => {
    if (selected) setLastSettingsSelection("plugins", selected, cwd);
  }, [cwd, selected]);

  const sessionReload = useSessionReload({ sessionId, runtimeId, openingId, onRuntimeIdentity, onReloaded });

  // A marketplace change reaches the open chat as omp's `/marketplace` does: through a plugin reload, which asks
  // first while the chat's prompt cache is warm.
  const applyPluginChange = useCallback(async (): Promise<ChatApply> => {
    await loadPlugins();
    if (!sessionId) return "no-chat";
    return (await sessionReload.reload()) ? "applied" : "pending";
  }, [loadPlugins, sessionId, sessionReload]);

  const refreshUpdates = useCallback(async () => {
    setUpdates(await fetchMarketplaceUpdates(cwd));
  }, [cwd]);

  const runMarketplaceChange = useCallback(async (key: string, change: MarketplacePluginChange) => {
    setBusyKey(key);
    setActionError(null);
    setActionMessage(null);
    setGroupStatus(null);
    try {
      const done = await changeMarketplacePlugin(cwd, change, t);
      setActionMessage(done);
      setActionMessage(withChatNote(done, await applyPluginChange(), t));
    } catch (err) {
      setActionError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusyKey(null);
    }
  }, [applyPluginChange, cwd, t]);

  const runAction = useCallback(async (action: PluginAction, pkg: InstalledPluginInfo) => {
    const key = packageKey(pkg);
    setBusyKey(`${action}:${key}`);
    setActionError(null);
    setActionMessage(null);
    setGroupStatus(null);
    try {
      const res = await fetch("/api/plugins", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, source: pluginSource(pkg), scope: pluginScope(pkg), cwd }),
      });
      const next = (await res.json()) as PluginsResponse & { upgrade?: PluginUpgradeResult; error?: string };
      if (!res.ok || next.error) throw new Error(next.error ?? `HTTP ${res.status}`);
      setData(next);
      if (action === "uninstall") {
        const nextKey = firstResourceKey(next);
        setSelected(nextKey);
        if (nextKey === null) setPane("add");
        setActionMessage(t("i18n.packageRemoved"));
      } else if (action === "upgrade" && next.upgrade) {
        setActionMessage(next.upgrade.changed
          ? t("plugins.upgraded", { from: next.upgrade.from, to: next.upgrade.to })
          : t("plugins.upToDate", { version: next.upgrade.to }));
      } else {
        const messages = {
          install: t("i18n.packageInstalled"),
          upgrade: t("i18n.packageUpdated"),
          disable: t("i18n.packageDisabled"),
          enable: t("i18n.packageEnabled"),
        } satisfies Record<Exclude<PluginAction, "uninstall">, string>;
        setActionMessage(messages[action]);
      }
    } catch (err) {
      setActionError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusyKey(null);
    }
  }, [cwd, t]);

  const toggleExtension = useCallback(async (extension: PluginStandaloneExtensionInfo) => {
    const action = extension.enabled ? "disable" : "enable";
    setBusyKey(`extension:${extensionKey(extension)}`);
    setActionError(null);
    setActionMessage(null);
    setGroupStatus(null);
    try {
      const res = await fetch("/api/plugins", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, extension: extension.name, scope: extension.scope, cwd }),
      });
      const next = (await res.json()) as PluginsResponse & { error?: string };
      if (!res.ok || next.error) throw new Error(next.error ?? `HTTP ${res.status}`);
      setData(next);
      setActionMessage(t(action === "enable" ? "plugins.extensionEnabled" : "plugins.extensionDisabled"));
    } catch (err) {
      setActionError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusyKey(null);
    }
  }, [cwd, t]);

  const switchExtensionList = useCallback(async (action: ExtensionListAction) => {
    setBusyKey("extension-list");
    setActionError(null);
    setActionMessage(null);
    setGroupStatus(null);
    try {
      const res = await fetch("/api/plugins", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, cwd }),
      });
      const next = (await res.json()) as PluginsResponse & { error?: string };
      if (!res.ok || next.error) throw new Error(next.error ?? `HTTP ${res.status}`);
      setData(next);
      setActionMessage(t(action === "override-extensions" ? "plugins.extensionOverridden" : "plugins.extensionUsesGlobal"));
    } catch (err) {
      setActionError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusyKey(null);
    }
  }, [cwd, t]);

  // Behaves like the plugin switch, for every plugin of one scope: the
  // confirmation appears in the plugin detail and the session is reloaded by
  // hand. Plugins the route refuses keep their state and are named under the
  // scope's heading.
  const setGroupPackages = useCallback(async (
    scope: PluginScope,
    groupPackages: InstalledPluginInfo[],
    enabled: boolean,
  ) => {
    const targets = packagesToSwitch(groupPackages, enabled);
    setActionError(null);
    setActionMessage(null);
    setGroupStatus(null);
    if (targets.length === 0) return;
    const action = enabled ? "enable" : "disable";
    setBusyKey(`bulk:${scope}`);
    try {
      // omp's route toggles one plugin per request; run the group through it
      // and track the outcome of each.
      const results: Array<{ source: string; error?: string }> = [];
      let latest: PluginsResponse | null = null;
      for (const pkg of targets) {
        const source = pluginSource(pkg);
        try {
          const res = await fetch("/api/plugins", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ action, source, scope: pluginScope(pkg), cwd }),
          });
          const next = (await res.json()) as PluginsResponse & { error?: string };
          if (!res.ok || next.error) throw new Error(next.error ?? `HTTP ${res.status}`);
          latest = next;
          results.push({ source });
        } catch (err) {
          results.push({ source, error: err instanceof Error ? err.message : String(err) });
        }
      }
      if (latest) setData(latest);
      const failures = results.filter((result) => result.error);
      if (failures.length < results.length) {
        const message = enabled ? t("plugins.bulkEnabled") : t("plugins.bulkDisabled");
        setActionMessage(sessionId ? `${message} ${t("agents.reloadRequired")}` : message);
      }
      if (failures.length > 0) {
        setGroupStatus({
          scope,
          error: [
            t("plugins.bulkFailed", { count: failures.length, total: results.length }),
            ...failures.map((failure) => `${failure.source}: ${failure.error}`),
          ].join("\n"),
        });
      }
    } catch (err) {
      setGroupStatus({ scope, error: err instanceof Error ? err.message : String(err) });
    } finally {
      setBusyKey(null);
    }
  }, [cwd, sessionId, t]);

  const installPlugin = useCallback(async () => {
    const source = normalizePluginSourceInput(installSource).trim();
    if (!source) return;
    setInstallSource(source);
    setBusyKey(`install:${source}`);
    setActionError(null);
    setActionMessage(null);
    setGroupStatus(null);
    try {
      const res = await fetch("/api/plugins", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "install", source, cwd }),
      });
      const next = (await res.json()) as PluginsResponse & { error?: string };
      if (!res.ok || next.error) throw new Error(next.error ?? `HTTP ${res.status}`);
      setData(next);
      const installed = findInstalledPackage(next.plugins, source);
      setSelected(installed ? packageKey(installed) : firstResourceKey(next));
      setPane("resource");
      setInstallSource("");
      setActionMessage(t("i18n.packageInstalled"));
    } catch (err) {
      setActionError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusyKey(null);
    }
  }, [cwd, installSource, t]);

  const reloadSession = useCallback(async () => {
    if (!sessionId) return;
    setBusyKey("reload");
    setActionError(null);
    setActionMessage(null);
    setGroupStatus(null);
    try {
      if (!await sessionReload.reload()) return;
      await loadPlugins();
      setActionMessage(t("i18n.sessionReloaded"));
    } catch (err) {
      setActionError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusyKey(null);
    }
  }, [loadPlugins, sessionId, sessionReload, t]);

  const addBusy = busyKey?.startsWith("install:") ?? false;
  const footerBusy = loading || busyKey !== null;

  return (
    <ConfigPanelShell embedded={embedded} title={t("common.plugins")} subtitle={shortenPath(cwd)} closeLabel={t("i18n.close")} onClose={onClose}>

        {sessionReload.dialog}
        {!projectResourcesLoaded && <ConfigTrustNotice message={t("trust.pluginsNotLoaded")} />}

        <ConfigSplitView>
          <ConfigSidebar>
            <ConfigSidebarList>
              {loading ? (
                <div className="config-sidebar-message">
                  {t("i18n.loading")}
                </div>
              ) : error ? (
                <div className="config-sidebar-message is-error">
                  {error}
                </div>
              ) : groupedResources.length === 0 ? (
                <div className="config-sidebar-message is-empty">
                  {t("i18n.noPlugins")}
                </div>
              ) : (
                <>
                  {groupedResources.map((group) => {
                    const enabledCount = group.packages.filter(pluginEnabled).length;
                    const allEnabled = enabledCount === group.packages.length;
                    return (
                      <div key={group.scope} className="config-sidebar-group">
                        <ConfigSidebarGroupLabel
                          aside={group.packages.length > 0 ? (
                            <ConfigSidebarGroupSwitch
                              enabled={enabledCount}
                              total={group.packages.length}
                              disabled={footerBusy}
                              loading={busyKey === `bulk:${group.scope}`}
                              label={t(allEnabled ? "plugins.groupSwitchOn" : "plugins.groupSwitchOff", { group: scopeLabel(group.scope, t) })}
                              onChange={(enabled) => void setGroupPackages(group.scope, group.packages, enabled)}
                            />
                          ) : undefined}
                        >
                          {scopeLabel(group.scope, t)}
                        </ConfigSidebarGroupLabel>
                        {groupStatus?.scope === group.scope && (
                          <ConfigSidebarGroupStatus error={groupStatus.error} />
                        )}
                        {group.packages.map((pkg) => {
                          const key = packageKey(pkg);
                          const update = pluginUpdate(pkg, updates);
                          const isSelected = pane === "resource" && selected === key;
                          return (
                            <ConfigSidebarItem
                              key={key}
                              active={isSelected}
                              title={pluginSource(pkg)}
                              onClick={() => {
                                setSelected(key);
                                setPane("resource");
                                setActionError(null);
                                setActionMessage(null);
                              }}
                            >
                              <ConfigStatusDot active={pkg.effective} color={statusColor(pluginStatus(pkg))} />
                              <ConfigSidebarText className={`is-grow${pkg.effective ? "" : " is-muted"}`}>
                                {pluginSource(pkg)}
                              </ConfigSidebarText>
                              <ConfigSidebarText className={`is-muted${update ? " is-accent" : ""}`}>
                                {sidebarHint(pkg, update, t)}
                              </ConfigSidebarText>
                            </ConfigSidebarItem>
                          );
                        })}
                        {group.extensions.map((extension) => {
                          const key = extensionKey(extension);
                          const sameName = group.extensions.some((other) => other !== extension && other.name === extension.name);
                          return (
                            <ConfigSidebarItem
                              key={key}
                              active={pane === "resource" && selected === key}
                              title={extension.path}
                              onClick={() => {
                                setSelected(key);
                                setPane("resource");
                                setActionError(null);
                                setActionMessage(null);
                              }}
                            >
                              <ConfigStatusDot
                                active={extension.enabled}
                                color={statusColor(extension.enabled ? "loaded" : "disabled")}
                              />
                              <ConfigSidebarText className={`is-grow${extension.enabled ? "" : " is-muted"}`}>
                                {sameName ? extension.relativePath : extension.name}
                              </ConfigSidebarText>
                            </ConfigSidebarItem>
                          );
                        })}
                      </div>
                    );
                  })}
                </>
              )}
            </ConfigSidebarList>
            <ConfigListAction
                active={pane === "add"}
                onClick={() => {
                  setPane("add");
                  setActionError(null);
                  setActionMessage(null);
                }}
              >
                 {t("i18n.addPlugin")}
            </ConfigListAction>
            <ConfigListAction
                active={pane === "marketplaces"}
                icon={<path d="M3 9l1.5-5h15L21 9M4 9v11h16V9M9 20v-6h6v6M3 9a3 3 0 0 0 6 0 3 3 0 0 0 6 0 3 3 0 0 0 6 0" />}
                onClick={() => {
                  setPane("marketplaces");
                  setActionError(null);
                  setActionMessage(null);
                }}
              >
                 {t("plugins.marketplace.title")}
            </ConfigListAction>
          </ConfigSidebar>

          <ConfigDetail>
            <ConfigDetailStack className="is-fill">
              {pane === "add" ? (
              <AddPluginPanel
                source={installSource}
                busy={addBusy}
                actionError={actionError}
                onSourceChange={setInstallSource}
                onInstall={installPlugin}
              />
            ) : pane === "marketplaces" ? (
              <MarketplacesPanel
                cwd={cwd}
                projectTrusted={projectResourcesLoaded}
                installed={packages}
                onCatalogChanged={refreshUpdates}
                onPluginsChanged={applyPluginChange}
              />
            ) : loading ? null : selectedPackage ? (
              <PackageDetail
                key={packageKey(selectedPackage)}
                pkg={selectedPackage}
                busyKey={busyKey}
                update={pluginUpdate(selectedPackage, updates)}
                actionError={actionError}
                actionMessage={actionMessage}
                sessionId={sessionId}
                onAction={runAction}
                onMarketplaceChange={runMarketplaceChange}
                onReloadSession={reloadSession}
              />
              ) : selectedExtension && data ? (
              <ExtensionDetail
                key={extensionKey(selectedExtension)}
                extension={selectedExtension}
                listSettings={data.extensionSettings}
                cwd={cwd}
                busyKey={busyKey}
                actionError={actionError}
                actionMessage={actionMessage}
                sessionId={sessionId}
                onToggle={toggleExtension}
                onListAction={switchExtensionList}
                onReloadSession={reloadSession}
              />
              ) : (
                <ConfigEmptyState>{t("i18n.selectPackage")}</ConfigEmptyState>
              )}
            </ConfigDetailStack>
          </ConfigDetail>
        </ConfigSplitView>

        <ConfigFooter>
          {!embedded && <ConfigButton onClick={onClose}>{t("i18n.close")}</ConfigButton>}
          <ConfigButton variant="secondary" onClick={() => void loadPlugins()} disabled={footerBusy}>
             {t("i18n.refresh")}
          </ConfigButton>
        </ConfigFooter>
    </ConfigPanelShell>
  );
}
