"use client";

/** Renders provider usage windows and free-reset counts as compact text or stacked bars, tooltip lines, and popover rows. */

import type { ProviderUsageSummary, ProviderUsageWindow } from "@/lib/provider-usage-types";
import { formatResetCountdown, usageLevelColor } from "@/lib/session-stats-format";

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
function ResetCount({ usage }: { usage: ProviderUsageSummary }) {
  return usage.resets ? <span style={{ flexShrink: 0, color: "var(--text-dim)" }}>{`↺${usage.resets.bankedCount}`}</span> : null;
}

/**
 * One thin bar per window, stacked: the fill is the used fraction, in the window's colour until 70% and 90% turn it to
 * warning and danger; a text-coloured tick marks how much of the window has elapsed.
 */
export function ProviderUsageBars({ usage, now, title }: { usage: ProviderUsageSummary; now: number; title?: string }) {
  return (
    <span style={{ display: "flex", alignItems: "center", gap: 6, flexShrink: 0 }} title={title}>
      <span style={{ display: "flex", flexDirection: "column", gap: 2 }}>
        {windowsOf(usage).map((window) => {
          const percent = percentOf(window);
          const color = percent >= 90 ? "var(--danger)" : percent >= 70 ? "var(--warning)" : WINDOW_COLOR[window.id];
          const elapsed = window.resetsAt === undefined
            ? null
            : Math.min(100, Math.max(0, 100 - ((window.resetsAt - now) / WINDOW_MS[window.id]) * 100));
          return (
            <span key={window.id} className="provider-usage-bar" aria-label={`${window.id} ${percent}%`} role="img">
              <span className="provider-usage-bar-fill" style={{ width: `${Math.min(100, percent)}%`, background: color }} />
              {elapsed !== null && <span className="provider-usage-bar-tick" style={{ left: `${elapsed}%` }} />}
            </span>
          );
        })}
      </span>
      <ResetCount usage={usage} />
    </span>
  );
}

/** The stats bar's compact readout: `5h 36% 4h · 7d 19% 5d ↺1`. */
export function ProviderUsageCompact({ usage, mobile, now }: { usage: ProviderUsageSummary; mobile: boolean; now: number }) {
  return (
    <>
      {windowsOf(usage).map((window) => (
        <span key={window.id} style={{ display: "flex", alignItems: "center", gap: 4, flexShrink: 0, color: usageLevelColor(percentOf(window)) }}>
          <span style={{ color: "var(--text-dim)" }}>{window.id}</span>
          {`${percentOf(window)}%`}
          {!mobile && window.resetsAt !== undefined && (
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

/** Rows for the Tokens section of the session popover. */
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
