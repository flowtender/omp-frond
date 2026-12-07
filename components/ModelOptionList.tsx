"use client";

/** A provider-grouped list of models with each provider's subscription usage, a filter box and a save-as-default star, for popups that pick a model. */

import { useState } from "react";
import { useI18n } from "@/hooks/useI18n";
import { useIsMobile } from "@/hooks/useIsMobile";
import type { ProviderUsageOverview, ProviderUsageSummary } from "@/lib/provider-usage-types";
import { ProviderUsageCompact } from "./ProviderUsageStats";
import { SelectorRow } from "./SelectorRow";

export interface ModelOption {
  provider: string;
  modelId: string;
  name: string;
}

const MODEL_FILTER_THRESHOLD = 8;

export function filterModelOptions(options: ModelOption[], query: string): ModelOption[] {
  const normalizedQuery = query.trim().toLocaleLowerCase();
  if (!normalizedQuery) return options;

  return options.filter((option) => (
    `${option.name} ${option.modelId} ${option.provider}/${option.modelId}`
      .toLocaleLowerCase()
      .includes(normalizedQuery)
  ));
}

/**
 * A filter box once the list is long, then the models grouped by provider, each
 * with an optional save-as-default star. Renders into a flex column that bounds
 * its height; its filter text resets when it unmounts. Options arrive in pi's
 * /model order (orderSelectorModels()); never re-sort them, or a models.json
 * provider loses the order its file gives.
 */
export function ModelOptionList({ options, value, onChoose, defaultValue, onSetDefault, providerUsage }: {
  options: ModelOption[];
  value?: { provider: string; modelId: string } | null;
  onChoose: (option: ModelOption) => void;
  /** The model new sessions start with; its row gets a filled star. */
  defaultValue?: { provider: string; modelId: string } | null;
  /** Shows a star on every row that saves it as the default. */
  onSetDefault?: (option: ModelOption) => void;
  /** Subscription usage shown beside each provider's heading. */
  providerUsage?: ProviderUsageOverview;
}) {
  const { t } = useI18n();
  const isMobile = useIsMobile();
  const [filter, setFilter] = useState("");
  const filteredOptions = filterModelOptions(options, filter);
  const showFilter = options.length > MODEL_FILTER_THRESHOLD;
  const usages = providerUsage ? [providerUsage.active, ...providerUsage.others] : [];
  const modelsByProvider: { provider: string; options: ModelOption[]; usage?: ProviderUsageSummary | null }[] = [];

  for (const option of filteredOptions) {
    const group = modelsByProvider.find((item) => item.provider === option.provider);
    if (group) group.options.push(option);
    else modelsByProvider.push({ provider: option.provider, options: [option], usage: usages.find((usage) => usage?.provider === option.provider) });
  }

  return (
    <>
      {showFilter && (
        <div style={{ flexShrink: 0, padding: "6px 8px", borderBottom: "1px solid var(--border)" }}>
          <input
            value={filter}
            onChange={(event) => setFilter(event.target.value)}
            placeholder={t("chat.filterModels")}
            aria-label={t("chat.filterModels")}
            // On phones, focusing the filter opens the on-screen keyboard,
            // which shrinks the viewport and pushes the list off-screen
            // before the user has decided to filter. Tap to filter instead.
            autoFocus={!isMobile}
            autoComplete="off"
            spellCheck={false}
            style={{
              boxSizing: "border-box",
              width: "100%",
              minWidth: isMobile ? 0 : 220,
              padding: "5px 8px",
              border: "1px solid var(--border)",
              borderRadius: 5,
              outline: "none",
              background: "var(--bg)",
              color: "var(--text)",
              fontFamily: "var(--font-mono)",
              fontSize: 11,
            }}
          />
        </div>
      )}
      <div style={{ minHeight: 0, overflowY: "auto" }}>
        {modelsByProvider.length === 0 ? (
          <div style={{ padding: "8px 12px", color: "var(--text-dim)", fontSize: 12, whiteSpace: "nowrap" }}>
            {filter.trim() ? t("chat.noMatchingModels") : t("modelWidget.noModels")}
          </div>
        ) : modelsByProvider.map((group, index) => (
          <div key={group.provider}>
            {modelsByProvider.length > 1 && (
              <div style={{ display: "flex", alignItems: "center", gap: 8, padding: "6px 12px 4px", borderTop: index > 0 ? "1px solid var(--border)" : "none", color: "var(--text-dim)", fontSize: 10 }}>
                <span style={{ fontWeight: 600, letterSpacing: 0, textTransform: "uppercase" }}>{group.provider}</span>
                {group.usage && (
                  <span style={{ marginLeft: "auto", display: "flex", alignItems: "center", gap: 8, fontVariantNumeric: "tabular-nums" }}>
                    <ProviderUsageCompact usage={group.usage} mobile />
                  </span>
                )}
              </div>
            )}
            {group.options.map((option) => (
              <SelectorRow
                key={`${option.provider}:${option.modelId}`}
                active={option.modelId === value?.modelId && option.provider === value?.provider}
                onSelect={() => onChoose(option)}
                star={onSetDefault ? {
                  isDefault: option.modelId === defaultValue?.modelId && option.provider === defaultValue?.provider,
                  saveLabel: t("chat.saveDefaultModel"),
                  defaultLabel: t("chat.defaultModel"),
                  onSave: () => onSetDefault(option),
                } : undefined}
              >
                <span title={option.name} style={{ minWidth: 0, overflow: "hidden", textOverflow: "ellipsis" }}>{option.name}</span>
              </SelectorRow>
            ))}
          </div>
        ))}
      </div>
    </>
  );
}
