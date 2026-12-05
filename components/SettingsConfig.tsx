"use client";

/** A React settings panel component that lets users edit OMP configuration across UI, model, role, skill, plugin, MCP, and access sections, with a global or current-project scope for omp settings and model roles. */

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { ModelsConfig } from "./ModelsConfig";
import { ModelRolesConfig } from "./ModelRolesConfig";
import { AgentsConfig } from "./AgentsConfig";
import { NewModelsBadge, useEnabledModels } from "./EnabledModelsSection";
import { SkillsConfig } from "./SkillsConfig";
import { PluginsConfig } from "./PluginsConfig";
import { AccessConfig } from "./AccessConfig";
import { SettingsScopeToggle } from "./SettingsScopeToggle";
import { UiSettings } from "./UiSettings";
import { ToolIconProvider } from "./ToolIconProvider";
import type { ToolEntry } from "@/lib/omp-types";
import { OptimizationsSettings } from "./OptimizationsSettings";
import { SearchableSelect } from "./SearchableSelect";
import { JsonSetting, KeyValueSetting } from "./StructuredSettings";
import { PlugGlyph } from "./PlugGlyph";
import { refreshOmpTheme, useTheme } from "@/hooks/useTheme";
import { isDisplaySettingPath, refreshDisplaySettings } from "@/hooks/useDisplaySettings";
import { useI18n } from "@/hooks/useI18n";
import { useMobileCloseRequest } from "@/hooks/useMobileCloseRequest";
import type { RuntimeSessionBinding } from "@/lib/agent-client";
import { useSessionReload } from "@/hooks/useSessionReload";
import { ConfigTrustNotice } from "./SettingsUi";
import { projectTrustReloadKey } from "./settings-ui-helpers";
import { useMcpOAuth } from "@/hooks/useMcpOAuth";
import { McpOAuthStatus } from "./McpOAuthStatus";
import { PromptsSettings } from "./PromptsSettings";
import { ApplyToChatOffer } from "./ApplyToChatOffer";
import { useApplyOffer } from "@/hooks/useApplyOffer";
import { loadMcpDrafts, mcpDraftProblem, newDraftKey, savedDraftKey, saveMcpDrafts, type McpDraft } from "@/lib/mcp-drafts";
import type { ProjectTrustStatus } from "@/lib/api-types";
import { focusModalPanel, listenForPanelEscape } from "@/lib/stacked-dialog";
import type {
  McpConfigResponse,
  McpScopeConfig,
  McpServerConfig,
  McpServerEntry,
  SettingsField,
  SettingsResponse,
  SettingsScope,
  SettingsValue,
  WebThemePalette,
} from "@/lib/settings-api";
import styles from "./SettingsConfig.module.css";

type SettingsSection = "ui" | "optimizations" | "models" | "roles" | "agents" | "themes" | "skills" | "plugins" | "mcp" | "prompts" | "access" | `settings:${string}`;

interface SettingsConfigProps {
  cwd?: string | null;
  sessionId: string | null;
  /** The open chat's name, so an offer to apply an edit says which chat it would change. */
  chatName?: string;
  runtimeId?: string;
  openingId?: string;
  onRuntimeIdentity?: RuntimeSessionBinding["onIdentity"];
  initialSection?: SettingsSection;
  projectTrust?: ProjectTrustStatus | null;
  onRequestProjectTrust?: () => void;
  quoteSelectionEnabled: boolean;
  onQuoteSelectionChange: (enabled: boolean) => void;
  /** The active session's tools, for per-tool settings. */
  tools: ToolEntry[] | null;
  onClose: () => void;
  onModelsChanged?: () => void;
  onReloaded?: (runtimeId: string | null) => void;
}

/** `translated` labels are i18n keys; the rest are product terms shown as is. */
const CORE_SECTIONS: Array<{ id: SettingsSection; label: string; icon: string; requiresCwd?: boolean; translated?: boolean }> = [
  { id: "ui", label: "settings.ui", icon: "ui", translated: true },
  { id: "optimizations", label: "settings.optimizations", icon: "optimizations", translated: true },
  { id: "models", label: "Models", icon: "model" },
  { id: "roles", label: "roles.title", icon: "roles", translated: true },
  { id: "agents", label: "agents.title", icon: "agents", requiresCwd: true, translated: true },
  { id: "themes", label: "Themes", icon: "theme" },
  { id: "skills", label: "Skills", icon: "skill", requiresCwd: true },
  { id: "plugins", label: "Plugins", icon: "plugin", requiresCwd: true },
  { id: "mcp", label: "MCP", icon: "mcp" },
  { id: "prompts", label: "settings.prompts", icon: "prompts", requiresCwd: true, translated: true },
  { id: "access", label: "Access", icon: "access" },
];

const ICON_PATHS: Record<string, React.ReactNode> = {
  ui: <><path d="M20 7h-9M14 17H5"/><circle cx="7" cy="7" r="3"/><circle cx="17" cy="17" r="3"/></>,
  optimizations: <><path d="M13 2 4 14h7l-1 8 9-12h-7z"/></>,
  model: <><rect x="4" y="4" width="16" height="16" rx="3"/><path d="M9 9h6v6H9zM9 1v3m6-3v3M9 20v3m6-3v3M1 9h3m16 0h3M1 15h3m16 0h3"/></>,
  roles: <><path d="M4 16a8 8 0 0 1 16 0M2.5 16h19v2.5h-19zM12 8v8M9 9.5V16m6-6.5V16"/></>,
  agents: <><circle cx="9" cy="8" r="3"/><path d="M3 20a6 6 0 0 1 12 0"/><circle cx="17" cy="9" r="2.4"/><path d="M16 14.2A5 5 0 0 1 21 19"/></>,
  theme: <><circle cx="12" cy="12" r="8"/><path d="M12 4a8 8 0 0 0 0 16z"/></>,
  skill: <><path d="m12 3 8 4-8 4-8-4 8-4Z"/><path d="m4 12 8 4 8-4M4 17l8 4 8-4"/></>,
  plugin: <PlugGlyph />,
  mcp: <><circle cx="6" cy="6" r="2"/><circle cx="18" cy="6" r="2"/><circle cx="12" cy="18" r="2"/><path d="M8 7.5 11 16m5-8.5L13 16M8 6h8"/></>,
  access: <><rect x="4" y="10" width="16" height="10" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3M12 14v2"/></>,
  prompts: <><path d="M5 4h14v16H5z"/><path d="M8 9h8M8 13h8M8 17h4"/></>,
  appearance: <><circle cx="12" cy="12" r="9"/><path d="M12 3v18M3 12h18"/></>,
  interaction: <><path d="M4 5h16v11H9l-5 4V5Z"/><path d="M8 9h8m-8 3h5"/></>,
  context: <><path d="M5 3h11l3 3v15H5z"/><path d="M15 3v4h4M8 11h8m-8 4h8"/></>,
  memory: <><path d="M9 4a3 3 0 0 0-3 3v1a3 3 0 0 0-1 5v1a3 3 0 0 0 3 3h1m6-13a3 3 0 0 1 3 3v1a3 3 0 0 1 1 5v1a3 3 0 0 1-3 3h-1M9 4v16m6-16v16"/></>,
  files: <><path d="M3 6h7l2 2h9v11H3z"/></>,
  shell: <><rect x="3" y="4" width="18" height="16" rx="2"/><path d="m7 9 3 3-3 3m6 0h4"/></>,
  tools: <><path d="m14 6 4-4 4 4-4 4M3 18l8-8m-6 4 5 5-3 3-5-5 3-3Z"/></>,
  tasks: <><path d="M9 6h11M9 12h11M9 18h11M4 6l1 1 2-2m-3 7 1 1 2-2m-3 7 1 1 2-2"/></>,
  providers: <><path d="M7 4h10v5H7zM4 15h6v5H4zm10 0h6v5h-6zM12 9v3m-5 0h10M7 12v3m10-3v3"/></>,
};

function SettingsIcon({ kind }: { kind: string }) {
  return <svg className={styles.navIcon} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">{ICON_PATHS[kind] ?? ICON_PATHS.tools}</svg>;
}

function conditionVisible(field: SettingsField, values: Map<string, SettingsValue>): boolean {
  switch (field.condition) {
    case undefined: return true;
    case "hasImageProtocol": return false;
    case "advisorEnabled": return values.get("advisor.enabled") === true;
    case "hindsightActive": return values.get("memory.backend") === "hindsight";
    case "mnemopiActive": return values.get("memory.backend") === "mnemopi";
    case "autolearnActive": return values.get("autolearn.enabled") === true;
    case "autoThinkingActive": return values.get("defaultThinkingLevel") === "auto";
    case "usageAwareFallbackEnabled": return values.get("retry.usageAwareFallback") === true;
    case "planModeEnabled": return values.get("plan.enabled") === true;
    case "unexpectedStopDetection": return values.get("features.unexpectedStopDetection") === true;
    default: return true;
  }
}

function TextSetting({ field, busy, onSave, onClear }: { field: SettingsField; busy: boolean; onSave: (value: SettingsValue) => void; onClear?: () => void }) {
  const { t } = useI18n();
  const [value, setValue] = useState(field.type === "secret" ? "" : String(field.value ?? ""));
  useEffect(() => {
    setValue(field.type === "secret" ? "" : String(field.value ?? ""));
  }, [field.path, field.type, field.value]);
  const persisted = field.type === "secret" ? "" : String(field.value ?? "");
  const commit = () => {
    if (value === persisted) return;
    if (value === "" && field.clearable) {
      if (onClear) onClear();
      else setValue(persisted);
      return;
    }
    if (field.type !== "secret" || value.length > 0) onSave(value);
  };
  return (
    <input
      className={styles.textInput}
      type={field.type === "secret" ? "password" : "text"}
      value={value}
      disabled={busy}
      placeholder={field.type === "secret" && field.configured ? "Configured — enter to replace" : field.clearable && !field.defaultValue ? t("settingsHidden.unsetPlaceholder") : undefined}
      onChange={(event) => setValue(event.target.value)}
      onBlur={commit}
      onKeyDown={(event) => { if (event.key === "Enter") event.currentTarget.blur(); }}
    />
  );
}

function ProviderLimitsSetting({ field, busy, onSave }: { field: SettingsField; busy: boolean; onSave: (value: SettingsValue) => void }) {
  const serialized = JSON.stringify(field.value ?? {}, null, 2);
  const [value, setValue] = useState(serialized);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => { setValue(serialized); setError(null); }, [serialized]);
  return (
    <div style={{ width: "100%" }}>
      <textarea
        className={styles.jsonEditor}
        style={{ minHeight: 92 }}
        value={value}
        disabled={busy}
        onChange={(event) => setValue(event.target.value)}
        onBlur={() => {
          if (value === serialized) return;
          try {
            onSave(JSON.parse(value) as Record<string, number>);
            setError(null);
          } catch (caught) {
            setError(caught instanceof Error ? caught.message : String(caught));
          }
        }}
      />
      {error && <div className={styles.error}>{error}</div>}
    </div>
  );
}

function NumberSetting({ field, busy, onSave, onClear }: { field: SettingsField; busy: boolean; onSave: (value: SettingsValue) => void; onClear?: () => void }) {
  const { t } = useI18n();
  const persisted = typeof field.value === "number" ? String(field.value) : "";
  const [value, setValue] = useState(persisted);
  useEffect(() => { setValue(persisted); }, [field.path, persisted]);
  const commit = () => {
    if (value.trim() === "" && field.clearable) {
      if (persisted !== "" && onClear) onClear();
      else setValue(persisted);
      return;
    }
    const parsed = Number(value);
    if (value.trim() === "" || !Number.isFinite(parsed)) { setValue(persisted); return; }
    if (String(parsed) !== persisted) onSave(parsed);
  };
  return (
    <input
      className={styles.textInput}
      type="number"
      value={value}
      disabled={busy}
      placeholder={typeof field.defaultValue === "number" ? String(field.defaultValue) : field.clearable ? t("settingsHidden.unsetPlaceholder") : undefined}
      onChange={(event) => setValue(event.target.value)}
      onBlur={commit}
      onKeyDown={(event) => { if (event.key === "Enter") event.currentTarget.blur(); }}
    />
  );
}

/** One entry per line, so entries such as regex patterns may contain commas. */
function ListSetting({ field, busy, onSave }: { field: SettingsField; busy: boolean; onSave: (value: SettingsValue) => void }) {
  const entries = Array.isArray(field.value) ? field.value : [];
  const persisted = entries.join("\n");
  const [value, setValue] = useState(persisted);
  useEffect(() => { setValue(persisted); }, [field.path, persisted]);
  return (
    <textarea
      className={styles.jsonEditor}
      style={{ minHeight: 72 }}
      value={value}
      disabled={busy}
      onChange={(event) => setValue(event.target.value)}
      onBlur={() => {
        const next = value.split("\n").map((line) => line.trim()).filter(Boolean);
        if (next.join("\n") !== persisted) onSave(next);
        else setValue(persisted);
      }}
    />
  );
}

function MultiSelectSetting({ field, busy, onSave }: { field: SettingsField; busy: boolean; onSave: (value: SettingsValue) => void }) {
  const selected = Array.isArray(field.value) ? field.value : [];
  const toggle = (value: string) => onSave(selected.includes(value) ? selected.filter((item) => item !== value) : [...selected, value]);
  const move = (index: number, delta: number) => {
    const target = index + delta;
    if (target < 0 || target >= selected.length) return;
    const next = [...selected];
    [next[index], next[target]] = [next[target], next[index]];
    onSave(next);
  };
  return (
    <div className={styles.multiSelect}>
      {field.options?.map((option) => {
        const index = selected.indexOf(option.value);
        return (
          <span key={option.value} className={styles.choice} data-selected={index >= 0} title={option.description}>
            <button type="button" className={styles.choiceToggle} disabled={busy} onClick={() => toggle(option.value)}>{option.label}</button>
            {field.ordered && index >= 0 && <span className={styles.reorder}><button type="button" disabled={busy || index === 0} onClick={() => move(index, -1)}>←</button><button type="button" disabled={busy || index === selected.length - 1} onClick={() => move(index, 1)}>→</button></span>}
          </span>
        );
      })}
    </div>
  );
}

function SettingControl({ field, busy, onSave, onClear }: { field: SettingsField; busy: boolean; onSave: (value: SettingsValue) => void | Promise<boolean>; onClear?: () => void }) {
  if (field.type === "boolean") return <button type="button" className={styles.switch} data-on={field.value === true} disabled={busy} aria-pressed={field.value === true} onClick={() => onSave(field.value !== true)} />;
  if (field.type === "select") {
    return <SearchableSelect value={String(field.value ?? "")} disabled={busy} ariaLabel={field.label} options={(field.options ?? []).map((option) => ({ value: option.value, label: option.label, description: option.description }))} onChange={(value) => onSave(typeof field.value === "number" || typeof field.defaultValue === "number" ? Number(value) : value)} />;
  }
  if (field.type === "multiselect") return <MultiSelectSetting field={field} busy={busy} onSave={onSave} />;
  if (field.type === "list") return <ListSetting field={field} busy={busy} onSave={onSave} />;
  if (field.type === "number") return <NumberSetting field={field} busy={busy} onSave={onSave} onClear={onClear} />;
  if (field.type === "providerLimits") return <ProviderLimitsSetting field={field} busy={busy} onSave={onSave} />;
  if (field.type === "keyvalue") return <KeyValueSetting field={field} busy={busy} onSave={onSave} />;
  if (field.type === "json") return <JsonSetting field={field} busy={busy} onSave={onSave} />;
  return <TextSetting field={field} busy={busy} onSave={onSave} onClear={onClear} />;
}

function SettingRow({ field, busy, error, onSave, onClear, usingGlobal, onUseGlobal, focused, projectScope, projectUntrusted }: {
  field: SettingsField;
  busy: boolean;
  error?: string;
  /** A save that reports whether it succeeded lets a write-only field forget what the user typed. */
  onSave: (value: SettingsValue) => void | Promise<boolean>;
  /** Given for a global field whose saved value can be removed, so the default applies again. */
  onClear?: () => void;
  /** Shown while editing a project: the project's config does not set this field, so the global value applies. */
  usingGlobal?: boolean;
  /** Given for a field the edited project's own config sets. */
  onUseGlobal?: () => void;
  /** Another page linked to this field: it is scrolled into view and outlined. */
  focused?: boolean;
  /** Editing a project: a global-only field is shown but cannot be changed. */
  projectScope: boolean;
  /** The edited project is not trusted: a field whose project value needs trust cannot be changed. */
  projectUntrusted?: boolean;
}) {
  const { t } = useI18n();
  const row = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (focused) row.current?.scrollIntoView({ block: "center" });
  }, [focused]);
  const trustLocked = projectScope && field.requiresProjectTrust === true && projectUntrusted === true;
  const locked = field.readOnly === true || (projectScope && field.globalOnly === true) || trustLocked;
  const wide = field.type === "keyvalue" || field.type === "json";
  return (
    <div ref={row} className={styles.settingRow} data-overridden={onUseGlobal !== undefined} data-focused={focused || undefined} data-wide={wide || undefined}>
      <div>
        <div className={styles.settingLabel}>{field.labelKey ? t(field.labelKey) : field.label}</div>
        <div className={styles.settingDescription}>{field.descriptionKey ? t(field.descriptionKey) : field.description}</div>
        {field.warningKey && <div className={styles.settingWarning}>{t(field.warningKey)}</div>}
        {field.envSource && <div className={styles.settingNote}>{t(field.readOnly ? "settingsHidden.envReadOnly" : "settingsHidden.envFallback", { name: field.envSource })}</div>}
        {error && <div className={styles.error}>{error}</div>}
        {projectScope && field.merges && <div className={styles.settingNote}>{t("settingsHidden.projectNote.merges")}</div>}
        {projectScope && field.requiresProjectTrust && <div className={styles.settingNote}>{t(trustLocked ? "settingsHidden.trustNeeded" : "settingsHidden.projectNote.trust")}</div>}
      </div>
      <div className={styles.settingControl}>
        {usingGlobal && !field.globalOnly && <span className={styles.globalBadge}>using global</span>}
        {onUseGlobal && <><span className={styles.projectBadge}>project</span><button type="button" className={styles.useGlobalBadge} disabled={busy} onClick={onUseGlobal}>use global</button></>}
        {field.hostDefault && !field.configured && <span className={styles.globalBadge}>{t("settingsHidden.hostDefault")}</span>}
        {onClear && <button type="button" className={styles.useGlobalBadge} disabled={busy} title={t("settingsHidden.resetHint")} onClick={onClear}>{t(field.hostDefault ? "settingsHidden.useHostDefault" : "settingsHidden.reset")}</button>}
        <SettingControl field={field} busy={busy || locked} onSave={onSave} onClear={onClear} />
      </div>
    </div>
  );
}

function ThemePreview({ palette }: { palette: WebThemePalette }) {
  const vars = palette.variables;
  return (
    <div className={styles.themePreview} style={{ background: vars["--bg"] }}>
      <div className={styles.themePreviewBar} style={{ background: vars["--accent"] }} />
      <div className={styles.themePreviewPanel} style={{ background: vars["--bg-panel"], borderColor: vars["--border"] }}>
        <div className={styles.themePreviewLine} style={{ background: vars["--text"] }} />
        <div className={styles.themePreviewLine} style={{ background: vars["--text-muted"] }} />
      </div>
    </div>
  );
}

/** Whether `field` is listed on the settings page for `tab`; the Theme group has its own page. */
const onTabPage = (field: SettingsField, tab: string | null) => field.tab === tab && !(tab === "appearance" && field.group === "Theme");

async function fetchSettings(query: string): Promise<SettingsResponse> {
  const response = await fetch(`/api/settings${query}`, { cache: "no-store" });
  const data = await response.json() as SettingsResponse & { error?: string };
  if (!response.ok || data.error) throw new Error(data.error ?? `HTTP ${response.status}`);
  return data;
}

async function sendSettingsRequest(url: string, init: RequestInit): Promise<{ value?: SettingsValue }> {
  const response = await fetch(url, init);
  const result = await response.json() as { value?: SettingsValue; error?: string };
  if (!response.ok || result.error) throw new Error(result.error ?? `HTTP ${response.status}`);
  return result;
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function SettingsConfig({ cwd, sessionId, chatName, runtimeId, openingId, onRuntimeIdentity, initialSection = "ui", projectTrust, onRequestProjectTrust, quoteSelectionEnabled, onQuoteSelectionChange, tools, onClose, onModelsChanged, onReloaded }: SettingsConfigProps) {
  const { t } = useI18n();
  const [selectedSection, setSection] = useState<SettingsSection>(initialSection);
  const section = !cwd && CORE_SECTIONS.some((item) => item.id === selectedSection && item.requiresCwd) ? "ui" : selectedSection;
  const [visitedProjectSections, setVisitedProjectSections] = useState(() => new Set([initialSection]));
  // Loaded with the dialog, not the Models section, so its entry can show the new-model count.
  const enabledModels = useEnabledModels(cwd, onModelsChanged);
  const refreshEnabledModels = enabledModels.refresh;
  // Role badges show in the Models tab and the chat's model picker.
  const rolesChanged = useCallback(() => {
    refreshEnabledModels();
    onModelsChanged?.();
  }, [refreshEnabledModels, onModelsChanged]);
  const [settings, setSettings] = useState<SettingsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [saving, setSaving] = useState<Set<string>>(new Set());
  const [saveErrors, setSaveErrors] = useState<Record<string, string>>({});
  const [needsReload, setNeedsReload] = useState(false);
  const [reloading, setReloading] = useState(false);
  const { theme, toggleTheme } = useTheme();
  const activeTab = section.startsWith("settings:") ? section.slice("settings:".length) : null;
  const searching = query.trim().length > 0;
  // Roles and the omp settings pages follow the scope toggle; every other page has one config of its own.
  const scopeAware = searching || activeTab !== null || section === "roles";
  const [scope, setScope] = useState<SettingsScope>("global");
  const scopedRoot = scopeAware && scope === "project" ? cwd ?? null : null;
  const scopedRootRef = useRef(scopedRoot);
  scopedRootRef.current = scopedRoot;
  const [projectSettings, setProjectSettings] = useState<SettingsResponse | null>(null);
  const [resettingProject, setResettingProject] = useState(false);
  const [focusedSetting, setFocusedSetting] = useState<string | null>(null);

  const loadSettings = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      setSettings(await fetchSettings(""));
    } catch (error) {
      setLoadError(errorText(error));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void loadSettings(); }, [loadSettings]);

  const loadProjectSettings = useCallback(async (root: string) => {
    try {
      const data = await fetchSettings(`?project=${encodeURIComponent(root)}`);
      if (scopedRootRef.current === root) setProjectSettings(data);
    } catch (error) {
      if (scopedRootRef.current === root) setLoadError(errorText(error));
    }
  }, []);
  useEffect(() => {
    setProjectSettings(null);
    if (scopedRoot) void loadProjectSettings(scopedRoot);
  }, [scopedRoot, loadProjectSettings]);

  const markSaving = useCallback((path: string, busy: boolean) => setSaving((current) => {
    const next = new Set(current);
    if (busy) next.add(path);
    else next.delete(path);
    return next;
  }), []);

  const saveSetting = useCallback(async (field: SettingsField, value: SettingsValue) => {
    markSaving(field.path, true);
    setSaveErrors((current) => { const next = { ...current }; delete next[field.path]; return next; });
    const project = scopedRoot;
    try {
      const result = await sendSettingsRequest("/api/settings", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ path: field.path, value, ...(project ? { project } : {}) }) });
      const update = (current: SettingsResponse | null) => current ? { ...current, fields: current.fields.map((item) => item.path === field.path ? { ...item, value: field.type === "secret" || field.writeOnly ? null : result.value ?? value, configured: true, ...(project ? { projectOverride: true } : {}) } : item) } : current;
      if (project) {
        setProjectSettings(update);
        setNeedsReload(true);
        return true;
      }
      setSettings(update);
      if (field.path === "theme.dark" || field.path === "theme.light") {
        await refreshOmpTheme(cwd);
        await loadSettings();
      } else if (isDisplaySettingPath(field.path)) {
        // Render-only settings take effect in the open transcript right away,
        // so the toggle is not a dead control until the next reload.
        await refreshDisplaySettings(cwd);
      } else {
        setNeedsReload(true);
      }
      return true;
    } catch (error) {
      setSaveErrors((current) => ({ ...current, [field.path]: errorText(error) }));
      return false;
    } finally {
      markSaving(field.path, false);
    }
  }, [cwd, loadSettings, markSaving, scopedRoot]);

  const pageOverridePaths = useMemo(() => projectSettings?.fields.filter((field) => onTabPage(field, activeTab) && field.projectOverride).map((field) => field.path) ?? [], [projectSettings, activeTab]);

  /** Removes the `paths` settings from the edited project's config. */
  const restoreGlobalValues = useCallback(async (project: string, paths: string[]) => {
    const query = new URLSearchParams({ project });
    for (const path of paths) query.append("path", path);
    await sendSettingsRequest(`/api/settings?${query}`, { method: "DELETE" });
    if (paths.includes("theme.dark") || paths.includes("theme.light")) await refreshOmpTheme(cwd);
    if (paths.some(isDisplaySettingPath)) await refreshDisplaySettings(cwd);
    setNeedsReload(true);
    await loadProjectSettings(project);
  }, [cwd, loadProjectSettings]);

  const restoreGlobalSetting = useCallback(async (field: SettingsField) => {
    if (!scopedRoot) return;
    markSaving(field.path, true);
    try {
      await restoreGlobalValues(scopedRoot, [field.path]);
    } catch (error) {
      setSaveErrors((current) => ({ ...current, [field.path]: errorText(error) }));
    } finally {
      markSaving(field.path, false);
    }
  }, [markSaving, scopedRoot, restoreGlobalValues]);

  /** Removes the saved global value, so the default (or an environment variable) applies again. */
  const clearSetting = useCallback(async (field: SettingsField) => {
    markSaving(field.path, true);
    setSaveErrors((current) => { const next = { ...current }; delete next[field.path]; return next; });
    try {
      await sendSettingsRequest(`/api/settings?${new URLSearchParams({ path: field.path })}`, { method: "DELETE" });
      setSettings((current) => current ? { ...current, fields: current.fields.map((item) => item.path === field.path ? { ...item, value: item.defaultValue, configured: false } : item) } : current);
      setNeedsReload(true);
    } catch (error) {
      setSaveErrors((current) => ({ ...current, [field.path]: errorText(error) }));
    } finally {
      markSaving(field.path, false);
    }
  }, [markSaving]);

  const resetProjectToGlobal = useCallback(async () => {
    if (!scopedRoot || pageOverridePaths.length === 0) return;
    setResettingProject(true);
    try {
      await restoreGlobalValues(scopedRoot, pageOverridePaths);
    } catch (error) {
      setLoadError(errorText(error));
    } finally {
      setResettingProject(false);
    }
  }, [pageOverridePaths, scopedRoot, restoreGlobalValues]);

  // A project-scoped tab shows what a session in the edited project sees.
  const shownSettings = scopedRoot ? projectSettings : settings;
  const values = useMemo(() => new Map(shownSettings?.fields.map((field) => [field.path, field.value]) ?? []), [shownSettings?.fields]);
  const visibleFields = useMemo(() => shownSettings?.fields.filter((field) => conditionVisible(field, values)) ?? [], [shownSettings?.fields, values]);
  const filteredFields = useMemo(() => {
    const normalized = query.trim().toLowerCase();
    if (normalized) return visibleFields.filter((field) => `${field.label} ${field.description} ${field.path} ${field.group ?? ""}`.toLowerCase().includes(normalized));
    if (!activeTab) return [];
    return visibleFields.filter((field) => onTabPage(field, activeTab));
  }, [activeTab, query, visibleFields]);

  const close = useCallback(() => { onModelsChanged?.(); onClose(); }, [onClose, onModelsChanged]);
  const dialogRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => focusModalPanel(document, dialogRef.current, {
    restoreTextEntry: !window.matchMedia?.("(pointer: coarse)").matches,
  }), []);
  useEffect(() => listenForPanelEscape(document, close), [close]);
  useMobileCloseRequest(true, close);

  const selectSection = (next: SettingsSection) => {
    setQuery("");
    setFocusedSetting(null);
    setSection(next);
    if (next === "skills" || next === "plugins" || next === "prompts") {
      setVisitedProjectSections((previous) => previous.has(next) ? previous : new Set(previous).add(next));
    }
  };
  const settingLabels = useMemo(() => new Map<string, string>(settings?.fields.map((field): [string, string] => [field.path, field.label]) ?? []), [settings?.fields]);
  /** Opens the page that lists `path` and outlines its row. */
  const openSetting = (path: string) => {
    const field = settings?.fields.find((item) => item.path === path);
    if (!field) return;
    selectSection(`settings:${field.tab}`);
    setFocusedSetting(path);
  };
  const sessionReload = useSessionReload({ sessionId, runtimeId, openingId, onRuntimeIdentity, onReloaded });
  const reloadActiveSession = useCallback(async () => {
    setReloading(true);
    try {
      // A kept cache leaves the notice up: the edits still wait for a reload.
      if (await sessionReload.reload()) setNeedsReload(false);
    } catch (error) {
      setLoadError(error instanceof Error ? error.message : String(error));
    } finally {
      setReloading(false);
    }
  }, [sessionReload]);
  const selectedTab = settings?.tabs.find((tab) => tab.id === activeTab);
  const pageTitle = query.trim() ? `Search · ${filteredFields.length}` : selectedTab ? selectedTab.labelKey ? t(selectedTab.labelKey) : selectedTab.label : "Settings";

  const renderFields = (fields: SettingsField[], groups: string[]) => {
    const orderedGroups = [...groups, ...fields.map((field) => field.group ?? "General").filter((group) => !groups.includes(group))];
    return [...new Set(orderedGroups)].map((group) => {
      const groupFields = fields.filter((field) => (field.group ?? "General") === group);
      if (!groupFields.length) return null;
      const first = groupFields[0];
      return <section className={styles.group} key={group}><h3 className={styles.groupTitle}>{first.groupKey ? t(first.groupKey) : group}</h3>{first.groupDescriptionKey && <p className={styles.groupDescription}>{t(first.groupDescriptionKey)}</p>}{groupFields.map((field) => <SettingRow key={field.path} field={field} busy={saving.has(field.path)} error={saveErrors[field.path]} onSave={(value) => saveSetting(field, value)} onClear={field.clearable && field.configured && !field.readOnly && scopedRoot === null ? () => void clearSetting(field) : undefined} projectScope={scopedRoot !== null} projectUntrusted={projectTrust?.trusted === false} usingGlobal={scopedRoot !== null && !field.projectOverride} onUseGlobal={scopedRoot && field.projectOverride ? () => void restoreGlobalSetting(field) : undefined} focused={field.path === focusedSetting} />)}</section>;
    });
  };

  const renderThemeSection = () => {
    if (!settings) return <div className={styles.empty}>{loading ? "Loading themes…" : loadError ?? "Themes unavailable"}</div>;
    return (
      <div className={styles.scrollContent}>
        <header className={styles.contentHeader}><h2 className={styles.contentTitle}>Themes</h2><p className={styles.contentDescription}>The web interface uses the same dark and light theme mappings as omp. Changes are persisted to <code>~/.omp/agent/config.yml</code> and applied here immediately.</p></header>
        <div className={styles.settingsBody}>
          <div className={styles.themeGrid}>{(["dark", "light"] as const).map((mode) => {
            const field = settings.fields.find((item) => item.path === `theme.${mode}`)!;
            const palette = settings.theme.palettes[mode];
            return <div className={styles.themeCard} key={mode}><ThemePreview palette={palette} /><div className={styles.themeCardBody}><div className={styles.themeCardHeader}><span className={styles.themeSlot}>{mode} mapping</span>{theme === mode && <span className={styles.themeActive}>Active on web</span>}</div><SearchableSelect value={String(field.value)} disabled={saving.has(field.path)} ariaLabel={`${mode} theme`} options={(field.options ?? []).map((option) => ({ value: option.value, label: option.label, description: option.description }))} onChange={(value) => void saveSetting(field, value)} />{theme !== mode && <button type="button" className={styles.closeButton} style={{ marginTop: 8 }} onClick={() => toggleTheme()}>Preview {mode}</button>}</div></div>;
          })}</div>
          {renderFields(settings.fields.filter((field) => field.tab === "appearance" && field.group === "Theme" && !field.path.startsWith("theme.")), ["Theme"])}
        </div>
      </div>
    );
  };

  const renderGenericSettings = () => {
    if (loading) return <div className={styles.empty}>Loading omp settings…</div>;
    if (loadError || !settings) return <div className={styles.empty}>{loadError ?? "Settings unavailable"}</div>;
    const overrideCount = scopedRoot && !searching ? pageOverridePaths.length : 0;
    return (
      <div className={styles.scrollContent}>
        <header className={styles.contentHeader}>
          <div className={styles.scopeHeader}><SettingsScopeToggle scope={scope} cwd={cwd ?? null} onChange={setScope} /></div>
          <h2 className={styles.contentTitle}>{pageTitle}</h2>
          <p className={styles.contentDescription}>
            {searching
              ? "Matching canonical /settings entries across every category."
              : scopedRoot
                ? <>Settings for sessions in this project. Settings without a project value use the global one. A change is saved to <code>.omp/config.yml</code> in the project and wins over the global value there.</>
                : "Canonical omp /settings values. Changes are saved immediately to the shared agent configuration."}
          </p>
          {overrideCount > 0 && (
            <button type="button" className={styles.scopeReset} style={{ marginTop: 14 }} disabled={resettingProject} onClick={() => void resetProjectToGlobal()}>
              {resettingProject ? "Resetting…" : "Reset page to global"}
            </button>
          )}
          {needsReload && sessionId && (
            <div className={styles.reloadNotice}>
              <span>Saved. Reload the active session to apply runtime settings.</span>
              <button type="button" onClick={() => void reloadActiveSession()} disabled={reloading}>
                {reloading ? "Reloading…" : "Reload session"}
              </button>
            </div>
          )}
        </header>
        <div className={styles.settingsBody}>
          {scopedRoot && !projectSettings
            ? <div className={styles.empty}>Loading project settings…</div>
            : filteredFields.length
              ? renderFields(filteredFields, selectedTab?.groups ?? [])
              : <div className={styles.empty}>No settings match this search.</div>}
        </div>
      </div>
    );
  };

  const projectSectionVisible = !searching && (section === "skills" || section === "plugins" || section === "prompts");

  return (
    <div className={styles.backdrop} onMouseDown={(event) => { if (event.target === event.currentTarget) close(); }}>
      <div ref={dialogRef} className={styles.window} role="dialog" aria-modal="true" aria-label={t("settings.title")} tabIndex={-1}>
        <aside className={styles.sidebar}>
          <div className={styles.brand}><div className={styles.eyebrow}>omp /settings</div><h1 className={styles.title}>{t("settings.title")}</h1></div>
          <div className={styles.searchWrap}><svg className={styles.searchIcon} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/></svg><input className={styles.search} value={query} placeholder="Search /settings" onChange={(event) => setQuery(event.target.value)} /></div>
          <nav className={styles.nav}>
            <div className={styles.navLabel}>Configuration</div>
            {CORE_SECTIONS.map((item) => {
              const label = item.translated ? t(item.label) : item.label;
              return <button key={item.id} type="button" className={styles.navButton} data-active={!searching && section === item.id} disabled={item.requiresCwd && !cwd} title={item.requiresCwd && !cwd ? `${label} requires a project` : label} onClick={() => selectSection(item.id)}><SettingsIcon kind={item.icon}/><span>{label}</span>{item.id === "models" && <NewModelsBadge controller={enabledModels} />}</button>;
            })}
            <div className={styles.navLabel}>OMP settings</div>
            {settings?.tabs.map((tab) => <button key={tab.id} type="button" className={styles.navButton} data-active={!searching && activeTab === tab.id} onClick={() => selectSection(`settings:${tab.id}`)}><SettingsIcon kind={tab.id}/><span>{tab.labelKey ? t(tab.labelKey) : tab.label}</span></button>)}
          </nav>
          <div className={styles.closeRail}><button type="button" className={styles.closeButton} onClick={close} aria-label={t("i18n.close")}><span>{t("i18n.close")}</span><span aria-hidden="true">×</span></button></div>
        </aside>
        <main className={styles.content}>
          {sessionReload.dialog}
          {cwd && visitedProjectSections.has("skills") && (
            <div className={styles.sectionHost} hidden={searching || section !== "skills"}>
              <SkillsConfig cwd={cwd} key={cwd} trust={projectTrust} embedded onClose={close} />
            </div>
          )}
          {cwd && visitedProjectSections.has("prompts") && (
            <div className={styles.sectionHost} hidden={searching || section !== "prompts"}>
              <PromptsSettings cwd={cwd} key={cwd} sessionId={sessionId} chatName={chatName} runtimeId={runtimeId} openingId={openingId} onRuntimeIdentity={onRuntimeIdentity} settingLabels={settingLabels} onOpenSetting={openSetting} />
            </div>
          )}
          {cwd && visitedProjectSections.has("plugins") && (
            <div className={styles.sectionHost} hidden={searching || section !== "plugins"}>
              <PluginsConfig cwd={cwd} key={cwd} trust={projectTrust} sessionId={sessionId} runtimeId={runtimeId} openingId={openingId} onRuntimeIdentity={onRuntimeIdentity} embedded onClose={close} onReloaded={onReloaded} />
            </div>
          )}
          {searching ? renderGenericSettings()
            : projectSectionVisible ? null
            : section === "ui" ? <ToolIconProvider cwd={cwd} sessionId={sessionId} openingId={openingId}><UiSettings quoteSelectionEnabled={quoteSelectionEnabled} onQuoteSelectionChange={onQuoteSelectionChange} tools={tools} /></ToolIconProvider>
            : section === "models" ? <ModelsConfig embedded onClose={close} onModelsChanged={onModelsChanged} enabledModels={enabledModels} />
            : section === "roles" ? <ModelRolesConfig cwd={cwd ?? null} scope={scopedRoot ? "project" : "global"} onScopeChange={setScope} session={runtimeId ?? sessionId} openingId={openingId} onClose={close} onRolesChanged={rolesChanged} />
            : section === "agents" ? (cwd ? <AgentsConfig cwd={cwd} key={cwd} trust={projectTrust} onClose={close} /> : null)
            : section === "themes" ? renderThemeSection()
            : section === "mcp" ? <McpSettings cwd={cwd} sessionId={sessionId} chatName={chatName} runtimeId={runtimeId} openingId={openingId} onRuntimeIdentity={onRuntimeIdentity} trust={projectTrust} onRequestProjectTrust={onRequestProjectTrust} />
            : section === "optimizations" ? <OptimizationsSettings />
            : section === "access" ? <AccessConfig />
            : renderGenericSettings()}
        </main>
      </div>
    </div>
  );
}

interface McpListItem {
  /** Identifies the entry across reloads: a saved server by name, an unsaved one by its draft. */
  key: string;
  entry: McpServerEntry;
  /** True for a server that is only a draft and not in the config file yet. */
  added: boolean;
}

const NEW_SERVER_JSON = JSON.stringify({ type: "stdio", command: "" }, null, 2);
const NO_DRAFTS: Record<string, McpDraft> = {};

function McpSettings({ cwd, sessionId, chatName, runtimeId, openingId, onRuntimeIdentity, trust, onRequestProjectTrust }: { cwd?: string | null; sessionId?: string | null; chatName?: string; runtimeId?: string; openingId?: string; onRuntimeIdentity?: RuntimeSessionBinding["onIdentity"]; trust?: ProjectTrustStatus | null; onRequestProjectTrust?: () => void }) {
  const { t } = useI18n();
  const [data, setData] = useState<McpConfigResponse | null>(null);
  const [scope, setScope] = useState<"user" | "project">("user");
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [stored, setStored] = useState<{ key: string; drafts: Record<string, McpDraft> }>({ key: "", drafts: {} });
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const applyOffer = useApplyOffer({ sessionId, runtimeId, openingId, chatName });
  const [toggling, setToggling] = useState<string | null>(null);
  const [authNote, setAuthNote] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const params = new URLSearchParams();
      if (cwd) params.set("cwd", cwd);
      if (openingId) params.set("openingId", openingId);
      if (sessionId) params.set("sessionId", sessionId);
      const suffix = params.size ? `?${params}` : "";
      const response = await fetch(`/api/mcp${suffix}`, { cache: "no-store" });
      const result = await response.json() as McpConfigResponse & { error?: string };
      if (!response.ok || result.error) throw new Error(result.error ?? `HTTP ${response.status}`);
      setData(result);
      setError(null);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    }
  }, [cwd, openingId, sessionId]);

  useEffect(() => { void load(); }, [load]);
  // A trust decision made while Settings is open changes which servers load.
  const trustKey = projectTrustReloadKey(trust);
  const loadedTrustKey = useRef(trustKey);
  useEffect(() => {
    if (loadedTrustKey.current === trustKey) return;
    loadedTrustKey.current = trustKey;
    void load();
  }, [trustKey, load]);
  const draftScope = `${scope}:${scope === "project" ? cwd ?? "" : ""}`;
  useEffect(() => { setStored((current) => current.key === draftScope ? current : { key: draftScope, drafts: loadMcpDrafts(scope, cwd) }); }, [draftScope, scope, cwd]);
  const drafts = stored.key === draftScope ? stored.drafts : NO_DRAFTS;
  const currentScope: McpScopeConfig | null = data ? (scope === "user" ? data.user : data.project) : null;
  const items = useMemo<McpListItem[]>(() => {
    const saved = (currentScope?.servers ?? []).map((entry, index) => ({
      key: entry.editable === false ? `external:${index}:${entry.name}` : savedDraftKey(entry.name),
      entry,
      added: false,
    }));
    const added = Object.entries(drafts).filter(([, draft]) => draft.added).map(([key, draft]) => ({
      key,
      entry: { name: draft.name, config: {}, enabled: true, editable: true } as McpServerEntry,
      added: true,
    }));
    return [...saved, ...added];
  }, [currentScope, drafts]);
  const item = items.find((candidate) => candidate.key === selectedKey) ?? items[0] ?? null;
  const server = item?.entry ?? null;
  const draft = item ? drafts[item.key] : undefined;
  const savedText = server ? JSON.stringify(server.config, null, 2) : "";
  const shownName = draft?.name ?? server?.name ?? "";
  const shownJson = draft?.json ?? savedText;
  const problem = draft ? mcpDraftProblem(draft.json) : null;
  const canSignIn = Boolean(item && !item.added && server?.config.url) && server?.config.type !== "stdio";
  const oauth = useMcpOAuth(
    { name: server?.name ?? "", scope, cwd, sessionId, openingId },
    useCallback(() => { void load(); }, [load]),
  );
  useEffect(() => { setAuthNote(null); }, [item?.key, scope]);
  const signOut = async () => {
    const result = await oauth.signOut();
    setAuthNote(result.message);
    if (result.ok) await load();
  };

  // Saved servers that no longer exist have nothing to edit, so their drafts go.
  useEffect(() => {
    if (!currentScope) return;
    const names = new Set(currentScope.servers.map((entry) => savedDraftKey(entry.name)));
    const kept = Object.fromEntries(Object.entries(drafts).filter(([key, candidate]) => candidate.added || names.has(key)));
    if (Object.keys(kept).length !== Object.keys(drafts).length) {
      setStored({ key: draftScope, drafts: kept });
      saveMcpDrafts(scope, cwd, kept);
    }
  }, [currentScope, drafts, draftScope, scope, cwd]);

  const holdDrafts = (next: Record<string, McpDraft>) => {
    setStored({ key: draftScope, drafts: next });
    saveMcpDrafts(scope, cwd, next);
  };
  const draftsWithout = (key: string) => Object.fromEntries(Object.entries(drafts).filter(([held]) => held !== key));
  const edit = (patch: Partial<Pick<McpDraft, "name" | "json">>) => {
    if (!item || server?.editable === false) return;
    const next = { name: shownName, json: shownJson, ...patch };
    const unchanged = !item.added && next.name === server!.name && next.json === savedText;
    const others = draftsWithout(item.key);
    holdDrafts(unchanged ? others : { ...others, [item.key]: item.added ? { ...next, added: true } : next });
  };
  const dropDraft = (key: string) => holdDrafts(draftsWithout(key));

  const updateServers = (servers: McpScopeConfig["servers"]) => {
    setData((current) => {
      if (!current) return current;
      const updated = { ...(scope === "user" ? current.user : current.project!), servers };
      return scope === "user" ? { ...current, user: updated } : { ...current, project: updated };
    });
  };
  const save = async () => {
    if (!currentScope || !item || server?.editable === false) return;
    setSaving(true);
    setError(null);
    try {
      const config = JSON.parse(shownJson) as McpServerConfig;
      const servers = items
        .filter((other) => !other.added && other.entry.editable !== false)
        .map((other) => other.key === item.key ? { name: shownName, config } : { name: other.entry.name, config: other.entry.config });
      if (item.added) servers.push({ name: shownName, config });
      const suffix = cwd ? `?cwd=${encodeURIComponent(cwd)}` : "";
      const response = await fetch(`/api/mcp${suffix}`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ scope, servers }) });
      const result = await response.json() as { error?: string };
      if (!response.ok || result.error) throw new Error(result.error ?? `HTTP ${response.status}`);
      dropDraft(item.key);
      setSelectedKey(savedDraftKey(shownName));
      applyOffer.offer();
      await load();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    } finally {
      setSaving(false);
    }
  };
  const toggleServer = async (entry: McpServerEntry) => {
    const key = `${scope}:${entry.name}`;
    setToggling(key);
    setError(null);
    try {
      const suffix = cwd ? `?cwd=${encodeURIComponent(cwd)}` : "";
      const response = await fetch(`/api/mcp${suffix}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ scope, name: entry.name, enabled: !entry.enabled }),
      });
      const result = await response.json() as { error?: string };
      if (!response.ok || result.error) throw new Error(result.error ?? `HTTP ${response.status}`);
      applyOffer.offer();
      await load();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    } finally {
      setToggling(null);
    }
  };
  const addServer = () => {
    if (!currentScope) return;
    let candidate = "new-server";
    let suffix = 2;
    while (items.some((other) => other.entry.name === candidate)) candidate = `new-server-${suffix++}`;
    const key = newDraftKey();
    holdDrafts({ ...drafts, [key]: { name: candidate, json: NEW_SERVER_JSON, added: true } });
    setSelectedKey(key);
  };
  const removeServer = () => {
    if (!currentScope || !item || server?.editable === false) return;
    if (!item.added) updateServers(currentScope.servers.filter((entry) => entry !== item.entry));
    dropDraft(item.key);
    setSelectedKey(null);
  };

  const draftNotice = !draft ? null
    : problem ? `Invalid: ${problem}. Held only in this browser, not in the MCP config; fix it to save.`
    : "Unsaved draft. Held only in this browser until you save.";

  return (
    <div className={styles.scrollContent}>
      <header className={styles.contentHeader}>
        <h2 className={styles.contentTitle}>MCP servers</h2>
        <p className={styles.contentDescription}>Edit native OMP MCP configuration files by scope and enable or disable their servers. Values that may contain credentials are redacted; leave a redaction unchanged to keep the stored value. A saved edit reaches the chat you have open only if you apply it; the chat&apos;s servers, with their status and Reconnect, are in the MCP panel on its toolbar.</p>
      </header>
      <ApplyToChatOffer
        target={applyOffer.target}
        onDone={applyOffer.dismiss}
        command="reload_mcp"
        onRuntimeIdentity={onRuntimeIdentity}
      />
      <div className={styles.settingsBody}>
        {!data ? <div className={styles.empty}>{error ?? "Loading MCP configuration…"}</div> : (
          <div className={styles.mcpLayout}>
            <aside className={styles.mcpList}>
              <div className={styles.scopeTabs}>
                <button type="button" className={styles.scopeButton} data-active={scope === "user"} onClick={() => { setScope("user"); setSelectedKey(null); }}>User · {data.user.servers.length}</button>
                <button type="button" className={styles.scopeButton} data-active={scope === "project"} disabled={!data.project} onClick={() => { setScope("project"); setSelectedKey(null); }}>Project · {data.project?.servers.length ?? 0}</button>
              </div>
              {scope === "project" && currentScope?.untrusted && (
                <ConfigTrustNotice message={t("trust.mcpServersInert")} trustLabel={t("trust.trustProject")} onTrust={onRequestProjectTrust} />
              )}
              {currentScope?.error ? <div className={styles.error} style={{ padding: 12 }}>{currentScope.error}</div> : (
                <div className={styles.serverRows}>
                  {items.length ? items.map((row) => {
                    const toggleKey = `${scope}:${row.entry.name}`;
                    const held = drafts[row.key];
                    return (
                      <div key={row.key} className={styles.serverRow} data-active={row.key === item?.key}>
                        <button type="button" className={styles.serverSelect} title={row.entry.source?.path} onClick={() => setSelectedKey(row.key)}>
                          <span className={styles.statusDot} data-off={!row.entry.enabled} />
                          <span className={styles.serverName}>{held?.name ?? row.entry.name}</span>
                          {row.entry.editable === false && <span className={styles.sourceBadge}>{row.entry.source?.provider ?? "external"}</span>}
                          {held && <span className={styles.sourceBadge}>draft</span>}
                        </button>
                        {!row.added && (
                          <button
                            type="button"
                            className={styles.serverToggle}
                            data-on={row.entry.enabled}
                            disabled={toggling === toggleKey}
                            aria-pressed={row.entry.enabled}
                            aria-label={`${row.entry.enabled ? "Disable" : "Enable"} ${row.entry.name}`}
                            title={`${row.entry.enabled ? "Disable" : "Enable"} ${row.entry.name}`}
                            onClick={() => void toggleServer(row.entry)}
                          >
                            {toggling === toggleKey ? "…" : row.entry.enabled ? "ON" : "OFF"}
                          </button>
                        )}
                      </div>
                    );
                  }) : <div className={styles.serverListEmpty}>No servers in this scope.</div>}
                </div>
              )}
              <button type="button" className={styles.addServer} disabled={Boolean(currentScope?.error)} onClick={addServer}>+ Add OMP server</button>
            </aside>
            <section className={styles.mcpEditor}>
              {server ? (
                <>
                  <div className={styles.editorHeader}>
                    <input className={styles.textInput} aria-label="Server name" value={shownName} readOnly={server.editable === false} onChange={(event) => edit({ name: event.target.value })} placeholder="server-name" />
                    {server.editable !== false && <button type="button" className={styles.dangerButton} onClick={removeServer}>Delete</button>}
                  </div>
                  {server.editable === false && <div className={styles.readOnlyNotice}>Configuration read-only · managed by {server.source?.provider ?? "an external provider"}. Status can be changed from the server list.</div>}
                  {draftNotice && <div className={styles.draftNotice} role="status">{draftNotice}</div>}
                  {canSignIn && (
                    <div className={styles.mcpAuth}>
                      <div className={styles.mcpAuthActions}>
                        <button type="button" className={styles.secondaryButton} data-pending={oauth.working} disabled={oauth.working} onClick={oauth.start}>{oauth.working ? "Signing in…" : server.signedIn ? "Sign in again" : "Sign in"}</button>
                        {oauth.working && (
                          <button type="button" className={styles.stopButton} onClick={oauth.cancel}>
                            <svg width="10" height="10" viewBox="0 0 10 10" fill="none" aria-hidden="true"><rect x="1.5" y="1.5" width="7" height="7" rx="1.5" fill="currentColor" /></svg>
                            Cancel
                          </button>
                        )}
                        {server.signedIn && <button type="button" className={styles.secondaryButton} disabled={oauth.working} onClick={() => void signOut()}>Sign out</button>}
                      </div>
                      {authNote && <div className={styles.saveState}>{authNote}</div>}
                      <McpOAuthStatus oauth={oauth} />
                    </div>
                  )}
                  <label className={styles.editorLabel} htmlFor="mcp-server-config">Single server configuration</label>
                  {server.editable !== false && (
                    <div className={styles.editorHelp} id="mcp-server-config-help">
                      Enter only this server&apos;s JSON object, without the <code>mcpServers</code> wrapper or server-name key. Set the name above.
                      <pre>{'{\n  "command": "gitnexus",\n  "args": ["mcp"]\n}'}</pre>
                    </div>
                  )}
                  <textarea id="mcp-server-config" aria-describedby={server.editable !== false ? "mcp-server-config-help" : undefined} className={styles.jsonEditor} value={shownJson} readOnly={server.editable === false} spellCheck={false} onChange={(event) => edit({ json: event.target.value })} />
                  <div className={styles.editorActions}>
                    <div>
                      {error && <div className={styles.error}>{error}</div>}
                      <div className={styles.saveState}>{server.source?.path ?? currentScope?.path}</div>
                    </div>
                    {server.editable !== false && <button type="button" className={styles.primaryButton} disabled={saving || problem !== null} onClick={() => void save()}>{saving ? "Saving…" : "Save MCP"}</button>}
                  </div>
                </>
              ) : <div className={styles.empty}>Add or select an MCP server.</div>}
            </section>
          </div>
        )}
      </div>
    </div>
  );
}
