"use client";

/** The preset widget's popup body: each role's current and pending model and reasoning level, the presets that fill them, and Reset and Apply. */

import { Fragment, useState, type ReactNode } from "react";
import type { ModelPresetView } from "@/lib/api-types";
import type { ProviderUsageOverview } from "@/lib/provider-usage-types";
import {
  buildApplication,
  changedCell,
  chooseActiveRole,
  choosePreset,
  clampLevel,
  editRole,
  nextLevel,
  type PendingRoles,
  type RoleCell,
  type RoleEditContext,
  type RoleRow,
  type ThinkingChoice,
} from "@/lib/model-role-edits";
import { useI18n } from "@/hooks/useI18n";
import { compactModelName } from "@/lib/model-display-name";
import { ModelOptionList, type ModelOption } from "./ModelOptionList";
import { modelIconProviders, ProviderIcon } from "./ProviderIcon";
import { roleColorVar, RoleTag } from "./RoleTag";
import { ThinkingGlyph } from "./ThinkingGlyph";

export const THINKING_LEVEL_DESC_KEYS: Record<ThinkingChoice, string> = {
  auto: "chat.thinkingAuto", off: "chat.thinkingOff", minimal: "chat.thinkingMinimal", low: "chat.thinkingLow",
  medium: "chat.thinkingMedium", high: "chat.thinkingHigh", xhigh: "chat.thinkingXhigh", max: "chat.thinkingMax",
};

/** The provider's and the model's icons; a provider without an icon gets its initials. */
export function ModelIcons({ provider, modelId, size = 14 }: { provider: string; modelId: string; size?: number }) {
  const ids = modelIconProviders(provider, modelId);
  return (
    <span style={{ display: "inline-flex", alignItems: "center", gap: 3, flexShrink: 0 }}>
      {(ids.length > 0 ? ids : [provider]).map((id) => <ProviderIcon key={id} id={id} size={size} />)}
    </span>
  );
}

/** The name omp's status line shows for a model: its catalog name, compacted. */
export function modelDisplayName(options: readonly ModelOption[], cell: Pick<RoleCell, "provider" | "modelId">): string {
  return compactModelName(options.find((option) => option.provider === cell.provider && option.modelId === cell.modelId)?.name ?? cell.modelId);
}

interface ModelRoleEditorProps {
  ctx: RoleEditContext;
  pending: PendingRoles;
  onPending: (next: PendingRoles) => void;
  modelOptions: ModelOption[];
  /** Concrete reasoning levels each model offers, keyed `provider:modelId`. */
  modelThinkingLevels: Record<string, string[]>;
  defaultModel?: { provider: string; modelId: string } | null;
  onSetDefaultModel?: (provider: string, modelId: string) => void;
  /** Subscription usage the model list shows beside each provider. */
  providerUsage?: ProviderUsageOverview;
  applying: boolean;
  onApply: () => void;
  onReset: () => void;
}

export function ModelRoleEditor({
  ctx, pending, onPending, modelOptions, modelThinkingLevels, defaultModel, onSetDefaultModel, providerUsage, applying, onApply, onReset,
}: ModelRoleEditorProps) {
  const { t } = useI18n();
  const [choosing, setChoosing] = useState<string | null>(null);
  const usablePresets = ctx.presets.filter((preset) => !preset.invalid);
  const application = buildApplication(ctx, pending);
  const activeRole = pending.activeRole ?? ctx.activeRole;
  const levelsOf = (cell: Pick<RoleCell, "provider" | "modelId">) => modelThinkingLevels[`${cell.provider}:${cell.modelId}`] ?? null;
  const levelTitle = (level: ThinkingChoice) => t(THINKING_LEVEL_DESC_KEYS[level]);
  const blocked = application !== null && application.activeCell === null;

  if (choosing) {
    const row = ctx.rows.find((candidate) => candidate.role === choosing);
    const selected = row ? changedCell(ctx, pending, row) : undefined;
    const shown = selected === undefined ? row?.current : selected;
    return (
      <div role="listbox" aria-label={t("modelWidget.pick", { role: row?.name ?? choosing })} style={{ display: "flex", flexDirection: "column", minHeight: 0, flex: 1 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 8, padding: "6px 8px", borderBottom: "1px solid var(--border)", flexShrink: 0 }}>
          <button type="button" className="role-widget-cell" onClick={() => setChoosing(null)} aria-label={t("modelWidget.back")} title={t("modelWidget.back")}>
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <polyline points="15 18 9 12 15 6" />
            </svg>
          </button>
          {row && <RoleTag tag={row.tag} color={row.color} />}
          <span style={{ color: "var(--text-muted)", fontSize: 11 }}>{t("modelWidget.pick", { role: row?.name ?? choosing })}</span>
        </div>
        <ModelOptionList
          options={modelOptions}
          value={shown ? { provider: shown.provider, modelId: shown.modelId } : null}
          defaultValue={defaultModel}
          onSetDefault={onSetDefaultModel ? (option) => onSetDefaultModel(option.provider, option.modelId) : undefined}
          providerUsage={providerUsage}
          onChoose={(option) => {
            const level = clampLevel(shown?.level ?? "auto", levelsOf({ provider: option.provider, modelId: option.modelId }));
            onPending(editRole(ctx, pending, choosing, { provider: option.provider, modelId: option.modelId, level }));
            setChoosing(null);
          }}
        />
      </div>
    );
  }

  const renderSelected = (row: RoleRow): ReactNode => {
    const selection = changedCell(ctx, pending, row);
    const base = selection === undefined ? row.current : selection;
    const pickLabel = t("modelWidget.pick", { role: row.name });
    const modelLabel = selection ? `${pickLabel}: ${modelDisplayName(modelOptions, selection)}` : pickLabel;
    return (
      <span style={{ display: "inline-flex", alignItems: "center", gap: 2, minWidth: 0 }}>
        <button type="button" className="role-widget-cell" onClick={() => setChoosing(row.role)} title={modelLabel} aria-label={modelLabel} disabled={applying} style={{ minWidth: 0, justifyContent: "flex-start", gap: 5 }}>
          {selection ? (
            <>
              <ModelIcons provider={selection.provider} modelId={selection.modelId} />
              <span className="role-widget-model">{modelDisplayName(modelOptions, selection)}</span>
            </>
          ) : (
            <span style={{ color: "var(--text-dim)", width: selection === null ? undefined : 14, textAlign: "center" }}>{selection === null ? t("modelWidget.noModel") : "·"}</span>
          )}
        </button>
        {base && (
          <button
            type="button"
            className="role-widget-cell"
            onClick={() => onPending(editRole(ctx, pending, row.role, { ...base, level: nextLevel(base.level, levelsOf(base)) }))}
            title={t("modelWidget.cycle", { role: row.name, level: levelTitle(base.level) })}
            aria-label={t("modelWidget.cycle", { role: row.name, level: levelTitle(base.level) })}
            style={{ opacity: selection ? 1 : 0.4 }}
            disabled={applying}
          >
            <ThinkingGlyph level={base.level} />
          </button>
        )}
      </span>
    );
  };

  const describeCurrent = (row: RoleRow, separator: string): string => {
    const model = `${modelDisplayName(modelOptions, row.current)}${separator}${levelTitle(row.current.level)}`;
    if (!row.inherited) return model;
    return row.inherited.role ? t("roles.unsetDefaultsTo", { role: row.inherited.role, model }) : t("roles.unsetDefaultsToModel", { model });
  };

  const applyHint = blocked ? t("modelWidget.blocked") : undefined;
  return (
    <div style={{ display: "flex", flexDirection: "column", minHeight: 0, flex: 1 }}>
      <div className="role-widget-body" style={{ overflowY: "auto", minHeight: 0, flex: 1 }}>
        <div style={{ flex: "1 1 auto", minWidth: 0, padding: "8px 10px" }}>
          <div className="role-widget-grid">
            <span />
            <span className="role-widget-heading">{t("modelWidget.current")}</span>
            <span />
            <span className="role-widget-heading">{t("modelWidget.selected")}</span>
            {ctx.rows.map((row) => {
              const isActive = activeRole === row.role;
              const ink = roleColorVar(row.color);
              const changed = changedCell(ctx, pending, row) !== undefined;
              return (
                <Fragment key={row.role}>
                  <button
                    type="button"
                    className="role-widget-cell"
                    aria-pressed={isActive}
                    onClick={() => onPending(chooseActiveRole(ctx, pending, row.role))}
                    title={t("modelWidget.activate", { role: row.name })}
                    aria-label={t("modelWidget.activate", { role: row.name })}
                    disabled={applying}
                    style={{ gap: 6, justifySelf: "start" }}
                  >
                    <span aria-hidden="true" style={{ width: 8, height: 8, borderRadius: "50%", flexShrink: 0, border: `1.5px solid ${ink}`, background: isActive ? ink : "transparent" }} />
                    <RoleTag tag={row.tag} color={row.color} title={row.name} />
                  </button>
                  <span
                    style={{ display: "inline-flex", alignItems: "center", gap: 5, padding: "2px 3px", minWidth: 0, opacity: row.inherited ? 0.6 : 1 }}
                    title={describeCurrent(row, " · ")}
                    aria-label={`${row.name}: ${describeCurrent(row, ", ")}`}
                  >
                    <ModelIcons provider={row.current.provider} modelId={row.current.modelId} />
                    <span className="role-widget-model" style={row.inherited ? { fontStyle: "italic" } : undefined}>{modelDisplayName(modelOptions, row.current)}</span>
                    <span style={{ display: "inline-flex", flexShrink: 0 }}><ThinkingGlyph level={row.current.level} /></span>
                  </span>
                  <span aria-hidden="true" style={{ color: "var(--text-dim)", fontSize: 12, textAlign: "center", visibility: changed ? "visible" : "hidden" }}>→</span>
                  {renderSelected(row)}
                </Fragment>
              );
            })}
          </div>
        </div>
        {usablePresets.length > 0 || (ctx.snapshot && !ctx.snapshot.presetName) ? (
          <div className="role-widget-presets" role="group" aria-label={t("modelWidget.presets")}>
            <span className="role-widget-heading">{t("modelWidget.presets")}</span>
            {ctx.snapshot && !ctx.snapshot.presetName && (
              <span className="role-widget-chip" data-static="" title={t("modelWidget.customTitle")}>✓ {t("modelWidget.custom")}</span>
            )}
            {usablePresets.map((preset: ModelPresetView) => {
              const current = ctx.snapshot?.presetName === preset.name;
              return (
                <button
                  key={preset.name}
                  type="button"
                  className="role-widget-chip"
                  aria-pressed={pending.preset === preset.name}
                  title={current ? t("modelWidget.currentPreset", { name: preset.name }) : preset.name}
                  disabled={applying}
                  onClick={() => onPending(choosePreset(pending, preset.name))}
                >
                  {current ? "✓ " : ""}{preset.name}
                </button>
              );
            })}
          </div>
        ) : null}
      </div>
      <div style={{ display: "flex", justifyContent: "flex-end", gap: 6, padding: "6px 10px", borderTop: "1px solid var(--border)", flexShrink: 0 }}>
        <button type="button" className="role-widget-button" onClick={onReset} disabled={applying || (pending.preset === null && pending.activeRole === null && Object.keys(pending.edits).length === 0)}>
          {t("modelWidget.reset")}
        </button>
        <button type="button" className="role-widget-button" data-primary="" onClick={onApply} disabled={applying || application === null || blocked} title={applyHint}>
          {applying ? t("modelWidget.applying") : t("modelWidget.apply")}
        </button>
      </div>
    </div>
  );
}
