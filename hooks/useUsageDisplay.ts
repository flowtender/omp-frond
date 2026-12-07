/** Per-browser settings for how subscription usage is drawn, where it and context usage appear, and which other providers stay shown. */

import { createLocalSettingsStore } from "./createLocalSettingsStore";

export const USAGE_STYLES = ["bars", "text"] as const;
export const USAGE_PLACEMENTS = ["composer", "header"] as const;

export type UsageStyle = (typeof USAGE_STYLES)[number];
export type UsagePlacement = (typeof USAGE_PLACEMENTS)[number];

export interface UsageDisplaySettings {
  usageStyle: UsageStyle;
  usagePlacement: UsagePlacement;
  contextPlacement: UsagePlacement;
  /** Providers whose usage shows beside the active model's, whichever model is active. */
  pinnedProviders: string[];
}

const DEFAULTS: UsageDisplaySettings = { usageStyle: "bars", usagePlacement: "composer", contextPlacement: "composer", pinnedProviders: [] };

function pick<T extends string>(options: readonly T[], value: unknown, fallback: T): T {
  return options.includes(value as T) ? value as T : fallback;
}

function parse(raw: string | null): UsageDisplaySettings {
  const stored = raw ? JSON.parse(raw) as Partial<Record<keyof UsageDisplaySettings, unknown>> : {};
  return {
    usageStyle: pick(USAGE_STYLES, stored.usageStyle, DEFAULTS.usageStyle),
    usagePlacement: pick(USAGE_PLACEMENTS, stored.usagePlacement, DEFAULTS.usagePlacement),
    contextPlacement: pick(USAGE_PLACEMENTS, stored.contextPlacement, DEFAULTS.contextPlacement),
    pinnedProviders: Array.isArray(stored.pinnedProviders)
      ? stored.pinnedProviders.filter((provider): provider is string => typeof provider === "string")
      : DEFAULTS.pinnedProviders,
  };
}

const store = createLocalSettingsStore({ key: "omp-usage-display", defaults: DEFAULTS, parse });

export const setUsageDisplaySettings = store.setSettings;
export const useUsageDisplaySettings = store.useSettings;
