"use client";

/** Renders provider usage windows and free-reset counts as compact text or stacked bars, pinned-provider readouts, tooltip lines, and popover rows. */

import type { UsageStyle } from "@/hooks/useUsageDisplay";
import type { ProviderUsageSummary, ProviderUsageWindow } from "@/lib/provider-usage-types";
import { formatResetCountdown, usageLevelColor } from "@/lib/session-stats-format";
import { ProviderIcon } from "./ProviderIcon";

type Translate = (key: string, params?: Record<string, string | number>) => string;

function windowsOf(usage: ProviderUsageSummary): ProviderUsageWindow[] {
  return [usage.fiveHour, usage.sevenDay].filter((window): window is ProviderUsageWindow => window !== undefined);
}

function percentOf(window: ProviderUsageWindow): number {
  return Math.round(window.usedFraction * 100);
}

const WINDOW_MS: Record<ProviderUsageWindow["id"], number> = { "5h": 5 * 3_600_000, "7d": 7 * 86_400_000 };
const WINDOW_COLOR: Record<ProviderUsageWindow["id"], string> = { "5h": "var(--syntax-function)", "7d": "var(--syntax-string)" };

/** The free-reset count, shown after either readout. */
export function ResetCount({ usage }: { usage: ProviderUsageSummary }) {
  return usage.resets ? <span style={{ flexShrink: 0, color: "var(--text-dim)" }}>{`↺${usage.resets.bankedCount}`}</span> : null;
}

/**
 * One thin bar for a window: the fill is the used fraction, in the window's colour until 70% and 90% turn it to
 * warning and danger; a text-coloured tick marks how much of the window has elapsed.
 */
export function ProviderUsageBar({ window, now }: { window: ProviderUsageWindow; now: number }) {
  const percent = percentOf(window);
  const color = percent >= 90 ? "var(--danger)" : percent >= 70 ? "var(--warning)" : WINDOW_COLOR[window.id];
  const elapsed = window.resetsAt === undefined
    ? null
    : Math.min(100, Math.max(0, 100 - ((window.resetsAt - now) / WINDOW_MS[window.id]) * 100));
  return (
    <span className="provider-usage-bar" aria-label={`${window.id} ${percent}%`} role="img">
      <span className="provider-usage-bar-fill" style={{ width: `${Math.min(100, percent)}%`, background: color }} />
      {elapsed !== null && <span className="provider-usage-bar-tick" style={{ left: `${elapsed}%` }} />}
    </span>
  );
}

/** Bars for every window, 5h above 7d. */
export function ProviderUsageBars({ usage, now }: { usage: ProviderUsageSummary; now: number }) {
  return (
    <span style={{ display: "flex", flexDirection: "column", gap: 2, width: 58, flexShrink: 0 }}>
      {windowsOf(usage).map((window) => <ProviderUsageBar key={window.id} window={window} now={now} />)}
    </span>
  );
}

/** The stats bar's compact readout: `5h 36% 4h · 7d 19% 5d ↺1`; countdowns need `now` and are left out on mobile. */
export function ProviderUsageCompact({ usage, mobile, now }: { usage: ProviderUsageSummary; mobile: boolean; now?: number }) {
  return (
    <>
      {windowsOf(usage).map((window) => (
        <span key={window.id} style={{ display: "flex", alignItems: "center", gap: 4, flexShrink: 0, color: usageLevelColor(percentOf(window)) }}>
          <span style={{ color: "var(--text-dim)" }}>{window.id}</span>
          {`${percentOf(window)}%`}
          {!mobile && now !== undefined && window.resetsAt !== undefined && (
            <span style={{ color: "var(--text-dim)" }}>{formatResetCountdown(window.resetsAt - now, true)}</span>
          )}
        </span>
      ))}
      <ResetCount usage={usage} />
    </>
  );
}

/** One line per window for the stats button's tooltip. */
export function providerUsageTooltipParts(usage: ProviderUsageSummary, t: Translate, now: number): string[] {
  const parts = windowsOf(usage).map((window) => window.resetsAt === undefined
    ? `${window.id}: ${percentOf(window)}%`
    : `${window.id}: ${percentOf(window)}% (${t("providerUsage.resetsIn", { time: formatResetCountdown(window.resetsAt - now) })})`);
  if (usage.resets) parts.push(`${t("providerUsage.freeResets")}: ${usage.resets.bankedCount}`);
  return parts;
}

/** A pinned provider's readout beside the active model's: its icon, then bars or the compact text. */
export function PinnedProviderUsage({ usage, usageStyle, mobile, now, t }: {
  usage: ProviderUsageSummary;
  usageStyle: UsageStyle;
  mobile: boolean;
  now: number;
  t: Translate;
}) {
  return (
    <span title={[usage.provider, ...providerUsageTooltipParts(usage, t, now)].join("  |  ")}
      style={{ display: "flex", alignItems: "center", gap: "inherit", flexShrink: 0 }}>
      <ProviderIcon id={usage.provider} size={12} />
      {usageStyle === "bars"
        ? <><ProviderUsageBars usage={usage} now={now} /><ResetCount usage={usage} /></>
        : <ProviderUsageCompact usage={usage} mobile={mobile} now={now} />}
    </span>
  );
}

/** Rows for a provider's block in the Usage column of the session popover. */
export function providerUsageRows(usage: ProviderUsageSummary, t: Translate, locale: string, now: number): string[][] {
  const rows = windowsOf(usage).map((window) => [
    window.id,
    window.resetsAt === undefined
      ? `${percentOf(window)}%`
      : `${percentOf(window)}% · ${t("providerUsage.resetsIn", { time: formatResetCountdown(window.resetsAt - now) })}`,
  ]);
  const resets = usage.resets;
  if (!resets) return rows;
  rows.push([
    t("providerUsage.freeResets"),
    resets.redeemableCount === resets.bankedCount
      ? String(resets.bankedCount)
      : t("providerUsage.freeResetsUsable", { count: resets.bankedCount, usable: resets.redeemableCount }),
  ]);
  if (resets.unavailableReason) rows.push(["", resets.unavailableReason]);
  for (const expiry of resets.expiries) {
    const date = new Date(expiry).toLocaleString(locale, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
    rows.push([t("providerUsage.resetExpires"), `${date} (${formatResetCountdown(expiry - now)})`]);
  }
  return rows;
}
