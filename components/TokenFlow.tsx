/** A React component that renders a token-usage flow diagram, showing input, output, and cache token counts around a model icon, with optional live animation and collapsible fold support. */

import { useState, type ReactNode, type Ref } from "react";
import { useI18n } from "@/hooks/useI18n";
import { useCombineTokenInput } from "@/hooks/useTokenDisplay";
import type { AgentUsage } from "@/lib/types";
import { createPlayedKeys } from "@/lib/played-keys";
import { ProviderIcon, modelIconProviders } from "./ProviderIcon";
import { CacheGlyph } from "./CacheGlyph";
import { SparkOutline } from "./SparkOutline";
import { WireDraw } from "./WireDraw";
import { WireSpark } from "./WireSpark";

type TokenTotals = Pick<AgentUsage, "input" | "output" | "cacheRead" | "cacheWrite">;

export function TokenFlow({ usage, provider, model, modelName, estimatedOutput, tokensPerSecond, time, live }: {
  usage?: AgentUsage;
  provider: string;
  model: string;
  modelName: string;
  estimatedOutput?: number;
  tokensPerSecond?: number | null;
  time?: string | null;
  live?: "waiting" | "output";
}) {
  const { t, locale } = useI18n();
  const [inputDrawn, setInputDrawn] = useState(false);
  const [outputDrawn, setOutputDrawn] = useState(false);
  return (
    <div className="token-flow" data-token-flow="" data-transcript-port="model" data-flow-live={live}
      data-flow-input-drawn={live && inputDrawn ? "" : undefined} data-flow-output-drawn={live === "output" && outputDrawn ? "" : undefined}
      role="group" aria-label={`${t("settings.tokenDisplay")}: ${modelName}`}>
      <svg className="token-flow-wire" aria-hidden="true" width="100%" height="100%">
        <path data-flow-rail="input" pathLength="100" onAnimationEnd={live ? () => setInputDrawn(true) : undefined} />
        <path data-flow-rail="output" pathLength="100" onAnimationEnd={live === "output" ? () => setOutputDrawn(true) : undefined} />
        <path data-flow-arrow="" />
      </svg>
      {live && !inputDrawn && <WireDraw rail="input" />}
      {live === "output" && inputDrawn && <WireDraw rail="output" />}
      {live === "waiting" && inputDrawn && <WireSpark rail="input" />}
      {live === "output" && inputDrawn && <WireSpark rail="output" delay={1} />}
      <InputCounts usage={usage} />
      <ModelMark icon={modelIconProviders(provider, model).at(-1)} title={modelName} active={Boolean(live)} />
      <OutputCounts usage={usage} estimatedOutput={estimatedOutput} />
      {tokensPerSecond != null && <span className="token-flow-rate">{tokensPerSecond.toLocaleString(locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 })} t/s</span>}
      <FlowTime time={time} />
    </div>
  );
}

/**
 * A collapsed run of requests: the wire drops into a bracket pair around the AI icon.
 * Input and cache writes sit above the icon, output below it, and cache reads to its right.
 * The toggle (children) sits on the wire entering the bracket.
 */
export function TokenFlowFold({ usage, missing, models, hasRequests, outputRows, inputRows, children, bottomToggle, measure, bodyRef }: {
  usage?: TokenTotals;
  missing: boolean;
  models: { provider: string; model: string }[];
  /** A gap can hold only the steps after a request that already showed its own row; it has no totals. */
  hasRequests: boolean;
  outputRows: ReactNode[];
  inputRows: ReactNode[];
  children?: ReactNode;
  bottomToggle?: ReactNode;
  measure?: boolean;
  bodyRef?: Ref<HTMLDivElement>;
}) {
  const { t, locale } = useI18n();
  // A fold spanning several models has no single icon to show.
  const icons = new Set(models.map(({ provider, model }) => modelIconProviders(provider, model).at(-1)));
  const statRows = (rows: ReactNode[]) => rows.map((row, index) => <span key={index} className="token-flow-fold-stat">{row}</span>);
  return (
    <div className="token-flow token-flow-fold" data-transcript-port={measure ? undefined : "fold"} role="group" aria-label={t("chat.processDetails")}>
      {!measure && <svg className="token-flow-wire" aria-hidden="true" width="100%" height="100%"><path /></svg>}
      {!measure && <div className="token-flow-fold-toggle-slot">{children}</div>}
      <div ref={bodyRef} className="token-flow-fold-body">
        <div className="token-flow-fold-side token-flow-fold-output">{statRows(outputRows)}</div>
        <div className="token-flow-fold-center">
          {hasRequests && <InputCounts usage={usage} partial={missing} fold />}
          <ModelMark icon={icons.size === 1 ? [...icons][0] : undefined} />
          {hasRequests && <OutputCounts usage={usage} partial={missing} />}
        </div>
        <div className="token-flow-fold-side token-flow-fold-input">
          {hasRequests && <FlowCount label={t("session.cacheRead")} cache="R" count={usage?.cacheRead} locale={locale} partial={missing} />}
          {statRows(inputRows)}
        </div>
      </div>
      {!measure && <div className="token-flow-fold-toggle-slot token-flow-fold-toggle-slot-bottom">{bottomToggle}</div>}
    </div>
  );
}

/** Tool handoffs that have drawn their wire in, so a row that remounts while its calls run does not draw it again. */
const drawnHandoffs = createPlayedKeys(512);

/** `drawIn` keys a handoff that arrived live: its wire draws in once the live model row's own wires are drawn. */
export function TokenFlowHandoff({ kind, label, time, drawIn, children }: {
  kind: "tools" | "user" | "compaction" | "process" | "process-end";
  label: string;
  time: string | null;
  drawIn?: string;
  children?: ReactNode;
}) {
  const [drawing, setDrawing] = useState(() => drawIn !== undefined && !drawnHandoffs.has(drawIn));
  const finishDrawing = () => {
    setDrawing(false);
    if (drawIn !== undefined) drawnHandoffs.add(drawIn);
  };
  return (
    <div className="token-flow token-flow-handoff" data-token-handoff={kind} data-transcript-port={kind === "process" || kind === "process-end" ? kind : "handoff"}
      data-flow-draw={drawing ? "" : undefined} role="group" aria-label={label}>
      <svg className="token-flow-wire" aria-hidden="true" width="100%" height="100%"><path data-flow-rail="handoff" onAnimationEnd={drawing ? finishDrawing : undefined} /></svg>
      {drawing && <WireDraw rail="handoff" />}
      <div className="token-flow-handoff-icons">{children ?? (
        <span className="token-flow-handoff-icon" title={label} aria-hidden="true">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
            {kind === "user" ? <><circle cx="12" cy="8" r="3.5" /><path d="M5 20v-2a4 4 0 0 1 4-4h6a4 4 0 0 1 4 4v2" /></> : (
              <path d="m7.5 8 2.7-4.5a2 2 0 0 1 3.5 0L17 9m-4-1 4 1 1-4m.5 6.5 2.6 4.5a2 2 0 0 1-1.7 3H14m2.8-3L14 19l2.8 3m-6.3-3H5a2 2 0 0 1-1.7-3L6 11m1 4-1-4-4 1" />
            )}
          </svg>
        </span>
      )}</div>
      <FlowTime time={time} />
    </div>
  );
}

export function FoldTokenTotals({ usage, missing }: {
  usage?: TokenTotals;
  missing: boolean;
}) {
  const { t, locale } = useI18n();
  const combineInput = useCombineTokenInput();
  return (
    <span className="transcript-fold-totals">
      <InputTokenCount usage={usage} partial={missing} combine={combineInput} />
      <FlowCount label={t("session.output")} shortLabel={t("chat.tokenFlowOut")} count={usage?.output} locale={locale} partial={missing} />
      {!combineInput && <FlowCount label={t("session.cacheWrite")} cache="W" count={usage?.cacheWrite} locale={locale} partial={missing} />}
      <FlowCount label={t("session.cacheRead")} cache="R" count={usage?.cacheRead} locale={locale} partial={missing} />
    </span>
  );
}

function InputTokenCount({ usage, partial, combine }: { usage?: TokenTotals; partial?: boolean; combine: boolean }) {
  const { t, locale } = useI18n();
  const count = combine && usage ? usage.input + usage.cacheWrite : usage?.input;
  return <FlowCount label={t(combine ? "session.input" : "chat.newInputTokens")} shortLabel={t("chat.tokenFlowIn")} count={count} locale={locale} partial={partial} />;
}

/** Input and cache writes sit above the wire; unfolded requests show cache reads below it. */
function InputCounts({ usage, partial, fold = false }: { usage?: TokenTotals; partial?: boolean; fold?: boolean }) {
  const { t, locale } = useI18n();
  const combineInput = useCombineTokenInput();
  return (
    <div className="token-flow-counts">
      <span className="token-flow-sum">
        <InputTokenCount usage={usage} partial={partial} combine={combineInput} />
        {!combineInput && Boolean(usage?.cacheWrite) && <>
          <span aria-hidden="true">+</span>
          <FlowCount label={t("session.cacheWrite")} cache="W" count={usage?.cacheWrite} locale={locale} partial={partial} />
        </>}
      </span>
      {!fold && <FlowCount row={2} label={t("session.cacheRead")} cache="R" count={usage?.cacheRead} locale={locale} partial={partial} />}
    </div>
  );
}

/** Tokens coming out of the model: output below the wire. */
function OutputCounts({ usage, estimatedOutput, partial }: { usage?: TokenTotals; estimatedOutput?: number; partial?: boolean }) {
  const { t, locale } = useI18n();
  return (
    <div className="token-flow-counts">
      <FlowCount row={2} label={t("session.output")} shortLabel={t("chat.tokenFlowOut")} count={usage?.output ?? estimatedOutput} estimated={estimatedOutput !== undefined} locale={locale} partial={partial} />
    </div>
  );
}

function ModelMark({ icon, title, active }: { icon?: string; title?: string; active?: boolean }) {
  return (
    <span className="token-flow-model" title={title} aria-hidden="true">
      {icon ? <ProviderIcon id={icon} size={24} /> : (
        <svg width="24" height="24" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinejoin="round">
          <path d="M8 1.5 14 5v6l-6 3.5L2 11V5zM2 5l6 3.5L14 5M8 8.5v6" />
        </svg>
      )}
      {active && <SparkOutline />}
    </span>
  );
}

function FlowTime({ time }: { time?: string | null }) {
  return time ? <span className="token-flow-time">{time}</span> : null;
}

function FlowCount({ row, label, shortLabel, cache, count, estimated, locale, partial }: {
  /** Grid row above (1) or below (2) the wire; a hidden neighbour must not move this count. */
  row?: 1 | 2;
  label: string;
  shortLabel?: string;
  cache?: "R" | "W";
  count?: number;
  estimated?: boolean;
  locale: string;
  partial?: boolean;
}) {
  const { t } = useI18n();
  if (cache && !count) return null;
  const formatted = count?.toLocaleString(locale) ?? "—";
  const title = `${label}: ${count === undefined ? t("chat.tokenCountNotReported") : formatted}`;
  const incomplete = partial && count !== undefined;
  const description = incomplete ? t("chat.foldPartialUsage") : estimated ? t("i18n.estimatedTokens") : undefined;
  return (
    <span className="token-flow-count" style={row ? { gridRow: row } : undefined} title={description ? `${title} · ${description}` : title}>
      <span className="sr-only">{label}: </span>
      <span className="token-flow-label" aria-hidden="true">{cache ? <><CacheGlyph size={11} />{cache}</> : shortLabel}</span>
      <b>{incomplete ? "≥" : estimated && "≈"}{formatted}</b>
    </span>
  );
}
