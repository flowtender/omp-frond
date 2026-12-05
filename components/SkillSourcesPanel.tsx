"use client";

/** Edits omp's skills.* discovery settings (master switch, source folders, ignore, allow and load-on-demand lists) globally or per project. */

import { useCallback, useEffect, useRef, useState } from "react";
import { useI18n } from "@/hooks/useI18n";
import { shortenPath } from "@/lib/display-path";
import type { SettingsEditorField, SettingsScope, SettingsValue } from "@/lib/settings-api";
import { clearEditorSetting, loadEditorFields, saveEditorSetting } from "@/lib/settings-editor-client";
import { announceSkillsChanged } from "@/lib/skills-changed";
import { ConfigButton, ConfigDetailHeader, ConfigDetailHeaderInfo, ConfigDetailStack, ConfigDetailTitle, ConfigSaveTarget, ConfigScopeTag, ConfigSectionTitle, ConfigSwitch } from "./SettingsUi";

const MASTER = "skills.enabled";

/** Source folders in the order omp lists them; the label is the folder, the hint says whose it is. */
const SOURCES = [
  { path: "skills.enablePiUser", folder: "~/.omp/agent/skills", hint: "skills.sources.piUser" },
  { path: "skills.enablePiProject", folder: ".omp/skills", hint: "skills.sources.piProject" },
  { path: "skills.enableClaudeProject", folder: ".claude/skills", hint: "skills.sources.claudeProject" },
  { path: "skills.enableAgentsUser", folder: "~/.agents/skills", hint: "skills.sources.agentsUser" },
  { path: "skills.enableAgentsProject", folder: ".agents/skills", hint: "skills.sources.agentsProject" },
] as const;

const LISTS = [
  { path: "skills.customDirectories", label: "skills.sources.customDirectories", hint: "skills.sources.customDirectoriesHint" },
  { path: "skills.includeSkills", label: "skills.sources.includeSkills", hint: "skills.sources.includeSkillsHint" },
  { path: "skills.ignoredSkills", label: "skills.sources.ignoredSkills", hint: "skills.sources.ignoredSkillsHint" },
  { path: "skills.manualSkills", label: "skills.sources.manualSkills", hint: "skills.sources.manualSkillsHint" },
] as const;

function lines(value: SettingsValue): string {
  return Array.isArray(value) ? value.join("\n") : "";
}

/** One entry per line; blank lines and surrounding spaces are dropped. */
function parseLines(text: string): string[] {
  return text.split("\n").map((line) => line.trim()).filter(Boolean);
}

function ListEditor({ field, busy, label, onSave }: { field: SettingsEditorField; busy: boolean; label: string; onSave: (value: string[]) => void }) {
  const persisted = lines(field.value);
  const [text, setText] = useState(persisted);
  useEffect(() => { setText(persisted); }, [persisted]);
  return (
    <textarea
      className="config-setting-textarea"
      aria-label={label}
      rows={3}
      spellCheck={false}
      value={text}
      disabled={busy || field.readOnly}
      onChange={(event) => setText(event.target.value)}
      onBlur={() => {
        const next = parseLines(text);
        if (next.join("\n") === persisted) setText(persisted);
        else onSave(next);
      }}
    />
  );
}

function SettingRow({ field, label, hint, scope, busy, error, children, onClear }: {
  field: SettingsEditorField;
  label: string;
  hint: string;
  scope: SettingsScope;
  busy: boolean;
  error?: string;
  children: React.ReactNode;
  onClear: () => void;
}) {
  const { t } = useI18n();
  // Editing a project: its own value can be removed so the global one applies; editing globally: a saved value can be reset to omp's default.
  const clearLabel = scope === "project" ? (field.projectOverride ? t("skills.sources.useGlobal") : null) : field.configured ? t("settingsHidden.reset") : null;
  return (
    <div className="config-setting-row">
      <div className="config-setting-text">
        <div className="config-setting-label">{label}</div>
        <div className="config-setting-hint">{hint}</div>
        {error && <div className="config-setting-error" role="alert">{error}</div>}
      </div>
      <div className="config-setting-control">
        {scope === "project" && <ConfigScopeTag scope={field.projectOverride ? "project" : "global"}>{t(field.projectOverride ? "skills.scope.project" : "skills.scope.global")}</ConfigScopeTag>}
        {clearLabel && <ConfigButton size="small" variant="ghost" disabled={busy} onClick={onClear}>{clearLabel}</ConfigButton>}
        {children}
      </div>
    </div>
  );
}

export function SkillSourcesPanel({ cwd, projectResourcesLoaded, onChanged }: {
  cwd: string;
  projectResourcesLoaded: boolean;
  /** Called after a value was saved or cleared, so the skill list shown beside this panel loads again. */
  onChanged: () => void;
}) {
  const { t } = useI18n();
  const [scope, setScope] = useState<SettingsScope>("global");
  const [fields, setFields] = useState<Map<string, SettingsEditorField> | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const scopeRef = useRef(scope);
  scopeRef.current = scope;

  const load = useCallback(async (target: SettingsScope) => {
    try {
      const loaded = await loadEditorFields("skills", target === "project" ? cwd : undefined);
      if (scopeRef.current === target) {
        setFields(new Map(loaded.map((field) => [field.path, field])));
        setLoadError(null);
      }
    } catch (caught) {
      if (scopeRef.current === target) setLoadError(caught instanceof Error ? caught.message : String(caught));
    }
  }, [cwd]);

  useEffect(() => {
    setFields(null);
    void load(scope);
  }, [scope, load]);

  const apply = useCallback(async (path: string, change: () => Promise<void>) => {
    setBusy(path);
    setErrors((current) => { const next = { ...current }; delete next[path]; return next; });
    try {
      await change();
      await load(scopeRef.current);
      announceSkillsChanged();
      onChanged();
    } catch (caught) {
      setErrors((current) => ({ ...current, [path]: caught instanceof Error ? caught.message : String(caught) }));
    } finally {
      setBusy(null);
    }
  }, [load, onChanged]);

  const project = scope === "project" ? cwd : undefined;
  const save = (path: string, value: SettingsValue) => void apply(path, () => saveEditorSetting(path, value, project));
  const clear = (path: string) => void apply(path, () => clearEditorSetting(path, project));
  const master = fields?.get(MASTER);

  const row = (path: string, label: string, hint: string, kind: "switch" | "list") => {
    const field = fields?.get(path);
    if (!field) return null;
    return (
      <SettingRow key={path} field={field} label={label} hint={hint} scope={scope} busy={busy !== null} error={errors[path]} onClear={() => clear(path)}>
        {kind === "switch"
          ? <ConfigSwitch checked={field.value === true} label={label} disabled={busy !== null || field.readOnly} onChange={(checked) => save(path, checked)} />
          : <ListEditor field={field} busy={busy !== null} label={label} onSave={(value) => save(path, value)} />}
      </SettingRow>
    );
  };

  return (
    <ConfigDetailStack>
      <ConfigDetailHeader>
        <ConfigDetailHeaderInfo><ConfigDetailTitle>{t("skills.sources.title")}</ConfigDetailTitle></ConfigDetailHeaderInfo>
      </ConfigDetailHeader>
      <p className="config-setting-hint">{t("skills.sources.description")}</p>
      <ConfigSaveTarget
        value={scope}
        label={t("config.saveTo")}
        options={[
          { value: "global", label: t("skills.scope.global") },
          { value: "project", label: t("skills.scope.project"), disabled: !projectResourcesLoaded },
        ]}
        path={scope === "project" ? `${shortenPath(cwd)}/.omp/config.yml` : "~/.omp/agent/config.yml"}
        disabledReason={t("skills.sources.projectUnavailable")}
        onChange={setScope}
      />
      {loadError && <div className="config-setting-error" role="alert">{loadError}</div>}
      {!fields && !loadError && <div className="config-sidebar-message">{t("i18n.loading")}</div>}
      {fields && (
        <>
          {row(MASTER, t("skills.sources.enabled"), t("skills.sources.enabledHint"), "switch")}
          {master?.value === false && <div className="config-setting-hint is-warning">{t("skills.sources.offNote")}</div>}
          <ConfigSectionTitle>{t("skills.sources.folders")}</ConfigSectionTitle>
          {SOURCES.map(({ path, folder, hint }) => row(path, folder, t(hint), "switch"))}
          <ConfigSectionTitle>{t("skills.sources.filters")}</ConfigSectionTitle>
          {LISTS.map(({ path, label, hint }) => row(path, t(label), t(hint), "list"))}
        </>
      )}
    </ConfigDetailStack>
  );
}
