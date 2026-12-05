"use client";

/** Settings › Model roles › Compaction limits: edits omp's per-model compaction limits (compaction.modelThresholds), one entry at a time. */

import { useCallback, useEffect, useRef, useState } from "react";
import { useI18n } from "@/hooks/useI18n";
import type { CompactionLimit, CompactionLimitsResponse, ModelRoleScope } from "@/lib/api-types";
import { shortenPath } from "@/lib/display-path";
import { ConfigButton, ConfigDetailStack, ConfigDetailTitle, ConfigScopeTag } from "./SettingsUi";

async function limitsRequest(init?: RequestInit, query?: URLSearchParams): Promise<CompactionLimit[]> {
  const response = await fetch(`/api/compaction-limits${query ? `?${query}` : ""}`, { cache: "no-store", ...init });
  const body = await response.json() as Partial<CompactionLimitsResponse> & { error?: string };
  if (!response.ok || body.error || !body.limits) throw new Error(body.error ?? `HTTP ${response.status}`);
  return body.limits;
}

function LimitRow({ limit, scope, busy, onSave, onRemove }: {
  limit: CompactionLimit;
  scope: ModelRoleScope;
  busy: boolean;
  onSave: (input: string) => void;
  onRemove: () => void;
}) {
  const { t } = useI18n();
  const [text, setText] = useState(limit.text);
  useEffect(() => { setText(limit.text); }, [limit.text]);
  // A global entry listed under a project is saved as the project's own value; only a project entry can be removed there.
  const inherited = scope === "project" && limit.layer === "global";
  return (
    <div className="compaction-limit-row">
      <code className="compaction-limit-key">{limit.key}</code>
      <input
        className="config-setting-input"
        aria-label={t("compactionLimits.limitFor", { model: limit.key })}
        spellCheck={false}
        value={text}
        disabled={busy}
        onChange={(event) => setText(event.target.value)}
        onBlur={() => { if (text.trim() === limit.text) setText(limit.text); else onSave(text); }}
        onKeyDown={(event) => { if (event.key === "Enter") event.currentTarget.blur(); }}
      />
      {scope === "project" && <ConfigScopeTag scope={limit.layer}>{t(limit.layer === "project" ? "compactionLimits.project" : "compactionLimits.global")}</ConfigScopeTag>}
      <ConfigButton size="small" variant="ghost" disabled={busy || inherited} title={inherited ? t("compactionLimits.inherited") : undefined} onClick={onRemove}>
        {t("compactionLimits.remove")}
      </ConfigButton>
    </div>
  );
}

export function CompactionLimitsPane({ cwd, scope, onChanged }: {
  cwd: string | null;
  scope: ModelRoleScope;
  /** Called after a limit was saved or removed, so the role cards show where omp now compacts. */
  onChanged: () => void;
}) {
  const { t } = useI18n();
  const [limits, setLimits] = useState<CompactionLimit[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [newKey, setNewKey] = useState("");
  const [newLimit, setNewLimit] = useState("");
  const scopeRef = useRef(scope);
  scopeRef.current = scope;
  const project = scope === "project" ? cwd : null;

  useEffect(() => {
    setLimits(null);
    setError(null);
    const query = new URLSearchParams({ scope, ...(project ? { cwd: project } : {}) });
    limitsRequest(undefined, query).then((loaded) => {
      if (scopeRef.current === scope) setLimits(loaded);
    }).catch((caught: unknown) => {
      if (scopeRef.current === scope) setError(caught instanceof Error ? caught.message : String(caught));
    });
  }, [scope, project]);

  const write = useCallback(async (key: string, input: string): Promise<boolean> => {
    setBusy(true);
    setError(null);
    try {
      setLimits(await limitsRequest({
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ scope, key, input, ...(cwd ? { cwd } : {}) }),
      }));
      onChanged();
      return true;
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
      return false;
    } finally {
      setBusy(false);
    }
  }, [cwd, onChanged, scope]);

  const add = async () => {
    if (await write(newKey.trim(), newLimit)) {
      setNewKey("");
      setNewLimit("");
    }
  };

  return (
    <ConfigDetailStack>
      <div>
        <ConfigDetailTitle>{t("compactionLimits.title")}</ConfigDetailTitle>
        <p className="config-setting-hint">{t("compactionLimits.description")}</p>
        <p className="config-setting-hint">{t("compactionLimits.formats")}</p>
        <p className="config-setting-hint is-warning">{t("compactionLimits.extendedWindow")}</p>
        <p className="config-setting-hint">{t("compactionLimits.savedTo", { path: scope === "project" && cwd ? `${shortenPath(cwd)}/.omp/config.yml` : "~/.omp/agent/config.yml" })}</p>
      </div>
      {error && <div className="config-setting-error" role="alert">{error}</div>}
      {!limits && !error && <div className="config-sidebar-message">{t("i18n.loading")}</div>}
      {limits && limits.length === 0 && <div className="config-sidebar-message is-empty">{t("compactionLimits.empty")}</div>}
      {limits?.map((limit) => (
        <LimitRow key={limit.key} limit={limit} scope={scope} busy={busy} onSave={(input) => void write(limit.key, input)} onRemove={() => void write(limit.key, "")} />
      ))}
      <div className="compaction-limit-row">
        <input
          className="config-setting-input compaction-limit-key-input"
          aria-label={t("compactionLimits.model")}
          placeholder={t("compactionLimits.modelPlaceholder")}
          spellCheck={false}
          value={newKey}
          disabled={busy}
          onChange={(event) => setNewKey(event.target.value)}
        />
        <input
          className="config-setting-input"
          aria-label={t("compactionLimits.limit")}
          placeholder={t("compactionLimits.limitPlaceholder")}
          spellCheck={false}
          value={newLimit}
          disabled={busy}
          onChange={(event) => setNewLimit(event.target.value)}
          onKeyDown={(event) => { if (event.key === "Enter") void add(); }}
        />
        <ConfigButton size="small" variant="primary" disabled={busy || newKey.trim() === "" || newLimit.trim() === ""} onClick={() => void add()}>
          {t("compactionLimits.add")}
        </ConfigButton>
      </div>
    </ConfigDetailStack>
  );
}
