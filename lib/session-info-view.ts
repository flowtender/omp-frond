/** Turns omp's session stats and `/session` details into the label and value rows of the Session panel. */

import type { SessionInfoDetails, SessionStatsInfo } from "./omp-types";

type Translate = (key: string, params?: Record<string, string | number>) => string;
export type PanelRow = [label: string, value: string];

const NANO_AIU_PER_CREDIT = 1e9;

/** One row per listed build; a gap in the numbering (omp leaves out the middle of a long history) becomes a "N more" row. */
export function sessionBuildRows(details: SessionInfoDetails, t: Translate): PanelRow[] {
  const rows: PanelRow[] = [];
  const single = details.builds.at(-1)?.n === 1;
  let previous = 0;
  for (const build of details.builds) {
    if (build.n > previous + 1 && previous > 0) {
      rows.push([t("session.buildsHidden", { from: previous + 1, to: build.n - 1 }), t("session.buildsHiddenCount", { count: build.n - previous - 1 })]);
    }
    rows.push([single ? t("session.build") : t("session.buildN", { n: build.n }), build.label]);
    previous = build.n;
  }
  if (details.runningBuild) rows.push([t("session.runningBuild"), details.runningBuild]);
  return rows;
}

/** Most turns first, then by name, as omp sorts them. */
function byCountThenName(counts: Record<string, number>): Array<[string, number]> {
  return Object.entries(counts).sort(([aName, aCount], [bName, bCount]) => bCount - aCount || aName.localeCompare(bName));
}

/** `3 (old text missing 2, no match 1)`: the total, then the kinds with their counts. */
export function editRejectionsValue(rejections: Record<string, number>): string {
  const kinds = byCountThenName(rejections);
  const total = kinds.reduce((sum, [, count]) => sum + count, 0);
  return `${total} (${kinds.map(([kind, count]) => `${kind.replaceAll("_", " ")} ${count}`).join(", ")})`;
}

/** The model ids that served the replies, `id ×2` when one served several. */
export function routedModelsValue(models: Record<string, number>): string {
  return byCountThenName(models).map(([id, count]) => (count > 1 ? `${id} ×${count}` : id)).join(", ");
}

/** The credit and premium-request rows of omp's Cost section; none when the session was billed in neither. */
export function creditRows(stats: SessionStatsInfo, t: Translate, locale: string): PanelRow[] {
  const rows: PanelRow[] = [];
  const { aiu, credits } = stats;
  if (aiu) {
    rows.push([t("session.aiCredits"), `${(aiu.nano / NANO_AIU_PER_CREDIT).toFixed(4)}${aiu.unknownCalls > 0 ? "+" : ""}`]);
    if (aiu.unknownCalls > 0) rows.push([t("session.callsWithoutBilling"), aiu.unknownCalls.toLocaleString(locale)]);
  }
  const premium = Math.round(((stats.premiumRequests ?? 0) + Number.EPSILON) * 100) / 100;
  if (premium > 0) rows.push([t("session.premiumRequests"), premium.toLocaleString(locale)]);
  if (credits) {
    const credit = (value: number) => value.toLocaleString(locale, { maximumFractionDigits: 4 });
    rows.push(
      [t("session.credits"), credit(credits.cost)],
      [t("session.committedCredits"), credit(credits.committedCost)],
      [t("session.committedAcu"), credit(credits.acuCost)],
    );
  }
  return rows;
}
