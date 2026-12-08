/** A React component that renders a token-usage flow diagram, showing input, output, and cache token counts around a model icon, with optional live animation and collapsible fold support. */

import { useContext, useLayoutEffect, useState, useSyncExternalStore, type ReactNode, type Ref } from "react";
import { ChatAnimationsContext } from "@/hooks/useChatAnimations";
import { useFlowWidth } from "@/hooks/useFlowWidth";
import { useI18n } from "@/hooks/useI18n";
import { useCombineTokenInput } from "@/hooks/useTokenDisplay";
import { foldWires, handoffWire, modelWire, processWire, RAIL_SHARE, TOOLS_BAND, USER_BAND, type Rail } from "@/lib/flow-wires";
import type { AgentUsage } from "@/lib/types";
import { isRequestDrawing, markRequestDrawing, subscribeRequestDrawing } from "@/lib/live-request-wires";
import { createPlayedKeys } from "@/lib/played-keys";
import { promptPrefillAverage, type PromptPrefill } from "@/lib/prompt-prefill";
import { ProviderIcon, modelIconProviders } from "./ProviderIcon";
import { CacheGlyph } from "./CacheGlyph";
import { SparkOutline } from "./SparkOutline";
import { WireDraw } from "./WireDraw";
import { WireSpark } from "./WireSpark";

/** A wire's SVG: its paths are drawn at the transcript's width and the row's designed height, which the row stretches to fill. */
function WireSvg({ width, height, className = "token-flow-wire", children }: { width: number; height: number; className?: string; children: ReactNode }) {
  return (
    <svg className={className} aria-hidden="true" width="100%" height="100%" viewBox={width > 0 ? `0 0 ${width} ${height}` : undefined} preserveAspectRatio="none">
      {children}
    </svg>
  );
}

type TokenTotals = Pick<AgentUsage, "input" | "output" | "cacheRead" | "cacheWrite" | "reasoningTokens">;

export function TokenFlow({ usage, provider, model, modelName, estimatedOutput, tokensPerSecond, rateHidden, prefill, time, live, arrow = false, request }: {
  usage?: AgentUsage;
  provider: string;
  model: string;
  modelName: string;
  estimatedOutput?: number;
  tokensPerSecond?: number | null;
  /** The reply's reasoning is summarized or redacted, so a rate would mislead. */
  rateHidden?: boolean;
  prefill?: PromptPrefill;
  time?: string | null;
  live?: "waiting" | "output";
  /** The wire ends in an arrow into the card that follows. */
  arrow?: boolean;
  /** Identifies the request while it draws, so the tool handoff after it can wait for its wires. */
  request?: number;
}) {
  const { t, locale } = useI18n();
  const motion = useContext(ChatAnimationsContext) > 0;
  const [wasLive, setWasLive] = useState(Boolean(motion && live));
  if (motion ? live && !wasLive : wasLive) setWasLive(motion);
  const [inputDrawn, setInputDrawn] = useState(false);
  const [outputDrawn, setOutputDrawn] = useState(false);
  const width = useFlowWidth();
  const wire = modelWire(width, arrow);
  const drawn = width > 0;
  // Committing the reply must not cut off a draw that the following handoff is waiting for.
  const phase = motion ? live ?? (wasLive && !outputDrawn ? "output" : undefined) : undefined;
  const drawingWires = Boolean(phase) && !outputDrawn;
  useLayoutEffect(() => (request !== undefined && drawingWires ? markRequestDrawing(request) : undefined), [request, drawingWires]);
  return (
    <div className="token-flow" data-token-flow="" data-flow-live={phase}
      data-flow-input-drawn={phase && inputDrawn ? "" : undefined} data-flow-output-drawn={phase === "output" && outputDrawn ? "" : undefined}
      role="group" aria-label={`${t("settings.tokenDisplay")}: ${modelName}`}>
      <WireSvg width={width} height={wire.height}>
        <path d={drawn ? wire.input : undefined} data-flow-rail="input" pathLength="100" />
        <path d={drawn ? wire.output : undefined} data-flow-rail="output" pathLength="100" />
        <path d={drawn ? wire.arrow : undefined} data-flow-arrow="" />
      </WireSvg>
      {drawn && phase && !inputDrawn && <WireDraw rail="input" onDrawn={() => setInputDrawn(true)} />}
      {drawn && phase === "output" && inputDrawn && !outputDrawn && <WireDraw rail="output" onDrawn={() => setOutputDrawn(true)} />}
      {live === "waiting" && inputDrawn && <WireSpark rail="input" />}
      {live === "output" && inputDrawn && <WireSpark rail="output" delay={1} />}
      {prefill ? <PrefillCounts prefill={prefill} live={live === "waiting"} /> : <InputCounts usage={usage} />}
      <ModelMark icon={modelIconProviders(provider, model).at(-1)} title={modelName} active={Boolean(live)} />
      <OutputCounts usage={usage} estimatedOutput={estimatedOutput} />
      {rateHidden ? <span className="token-flow-rate" title={t("chat.rateHidden")}>? t/s</span>
        : tokensPerSecond != null && <span className="token-flow-rate">{tokensPerSecond.toLocaleString(locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 })} t/s</span>}
      <FlowTime time={time} />
    </div>
  );
}

function PrefillCounts({ prefill, live }: { prefill: PromptPrefill; live: boolean }) {
  const { t, locale } = useI18n();
  const { total, cached, processed, elapsedMs, recentTps } = prefill;
  const fresh = total - cached;
  const read = processed - cached;
  const remaining = total - processed;
  const percent = fresh > 0 ? (read / fresh).toLocaleString(locale, { style: "percent", maximumFractionDigits: 1 }) : undefined;
  const average = promptPrefillAverage(prefill);
  const rate = live && recentTps !== undefined ? recentTps : average;
  const eta = live && recentTps && remaining > 0 ? remaining / recentTps : undefined;
  const tokens = (count: number) => count.toLocaleString(locale);
  const perSecond = (value: number) => `${value.toLocaleString(locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 })} t/s`;
  const seconds = (value: number) => t("chat.prefillSeconds", { value: value.toLocaleString(locale, { maximumFractionDigits: 3 }) });
  return <>
    <div className="token-flow-counts token-flow-prefill-counts">
      <b>{live ? `${tokens(read)}/${tokens(fresh)}` : tokens(fresh)}</b>
      {live && fresh > 0
        ? <span className="token-flow-prefill-progress">
          <progress aria-label={t("models.promptProgress")} value={read} max={fresh} />
          {percent}
        </span>
        : <span>{t("chat.tokenFlowIn")}</span>}
    </div>
    <details className="token-flow-prefill-details">
      <summary className="token-flow-rate token-flow-rate-input" aria-label={t("chat.prefillDetails", { rate: rate === undefined ? "" : perSecond(rate) })}>
        {rate === undefined ? t("chat.tokenFlowIn") : perSecond(rate)}
      </summary>
      <dl>
        <dt>{t("chat.prefillTotal")}</dt><dd>{tokens(total)}</dd>
        <dt>{t("chat.prefillRead")}</dt><dd>{tokens(read)}</dd>
        <dt>{t("session.cacheRead")}</dt><dd>{tokens(cached)}</dd>
        {live && <><dt>{t("chat.prefillRemaining")}</dt><dd>{tokens(remaining)}</dd></>}
        {elapsedMs !== undefined && <><dt>{t("chat.prefillElapsed")}</dt><dd>{seconds(elapsedMs / 1000)}</dd></>}
        {live && recentTps !== undefined && <><dt>{t("chat.prefillRecentRate")}</dt><dd>{perSecond(recentTps)}</dd></>}
        {average !== undefined && <><dt>{t("chat.prefillAverageRate")}</dt><dd>{perSecond(average)}</dd></>}
        {eta !== undefined && <><dt>{t("chat.prefillEta")}</dt><dd>{seconds(eta)}</dd></>}
      </dl>
    </details>
  </>;
}

/**
 * A collapsed run of requests: the wire drops into a bracket pair around the AI icon.
 * Input and cache writes sit above the icon, output below it, and cache reads to its right.
 * The toggle (children) sits on the wire entering the bracket.
 */
export function TokenFlowFold({ usage, missing, models, hasRequests, outputRows, inputRows, children, bottomToggle, measure, bodyRef, rails }: {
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
  /** The rail the wire arrives on, the rail it leaves on, and whether it ends in an arrow. */
  rails: { from: Rail; to: Rail; arrow: boolean };
}) {
  const { t, locale } = useI18n();
  const width = useFlowWidth();
  const wire = foldWires(width, rails.from, rails.to, rails.arrow);
  // A fold spanning several models has no single icon to show.
  const icons = new Set(models.map(({ provider, model }) => modelIconProviders(provider, model).at(-1)));
  const statRows = (rows: ReactNode[]) => rows.map((row, index) => <span key={index} className="token-flow-fold-stat">{row}</span>);
  return (
    <div className="token-flow token-flow-fold" role="group" aria-label={t("chat.processDetails")}>
      {!measure && <WireSvg width={width} height={wire.height} className="token-flow-wire token-flow-wire-top"><path d={width > 0 ? wire.top : undefined} /></WireSvg>}
      {!measure && <WireSvg width={width} height={wire.height} className="token-flow-wire token-flow-wire-bottom"><path d={width > 0 ? wire.bottom : undefined} /></WireSvg>}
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

/** Remembers a handoff as soon as its wire starts, even if the row unmounts before it ends. */
const startedHandoffs = createPlayedKeys(512);
const subscribeNoop = () => () => {};

/** `drawIn` keys a handoff that arrived live: its wire draws in once the wires of the request it follows (`afterRequest`) are drawn. */
export function TokenFlowHandoff({ kind, label, time, drawIn, afterRequest, arrow = true, rails, children }: {
  kind: "tools" | "user" | "compaction" | "process" | "process-end";
  label: string;
  time: string | null;
  drawIn?: string;
  afterRequest?: number;
  /** The wire ends in an arrow into the card that follows. */
  arrow?: boolean;
  /** The open-fold rows take their rails from the elements around them: the rail the wire arrives on and the one it leaves on. */
  rails?: { from: Rail; to: Rail };
  children?: ReactNode;
}) {
  const motion = useContext(ChatAnimationsContext) > 0;
  // A mounted live row can become committed before its turn to draw. Keep its original
  // eligibility; a row mounted from history never receives a key in the first place.
  const [arrivalKey, setArrivalKey] = useState(motion ? drawIn : undefined);
  if (motion && drawIn !== undefined && drawIn !== arrivalKey) setArrivalKey(drawIn);
  const [status, setStatus] = useState<"pending" | "drawing" | "done">("pending");
  const width = useFlowWidth();
  if ((!motion && arrivalKey !== undefined && status !== "done") || (width <= 0 && status === "drawing")) setStatus("done");
  const pending = motion && status === "pending" && arrivalKey !== undefined && !startedHandoffs.has(arrivalKey);
  const waiting = useSyncExternalStore(
    pending && afterRequest !== undefined ? subscribeRequestDrawing : subscribeNoop,
    () => pending && isRequestDrawing(afterRequest),
    () => false,
  );
  const drawing = motion && (status === "drawing" || (pending && !waiting));
  const startDrawing = () => {
    // A predecessor can register in the same commit that mounts this overlay.
    if (isRequestDrawing(afterRequest)) return false;
    if (arrivalKey === undefined || startedHandoffs.has(arrivalKey)) {
      setStatus("done");
      return false;
    }
    startedHandoffs.add(arrivalKey);
    setStatus("drawing");
    return true;
  };
  const wire = rails
    ? processWire(width, rails.from, rails.to, arrow)
    : handoffWire(width, kind === "tools" ? TOOLS_BAND : USER_BAND, arrow);
  // The open-fold toggle sits on the wire where it arrives, whichever rail that is.
  const toggleX = rails ? { "--token-flow-process-x": `${RAIL_SHARE[rails.from] * 100}%` } as React.CSSProperties : undefined;
  return (
    <div className="token-flow token-flow-handoff" data-token-handoff={kind} style={toggleX}
      data-flow-draw={waiting ? "waiting" : drawing ? "" : undefined} role="group" aria-label={label}>
      <WireSvg width={width} height={wire.height}><path d={width > 0 ? wire.path : undefined} data-flow-rail="handoff" /></WireSvg>
      {width > 0 && drawing && <WireDraw rail="handoff" onStart={startDrawing} onDrawn={() => setStatus("done")} />}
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

/** The user handoff's wire carried on through the spacer at the end of the transcript, down to the composer; it fills the spacer whatever its height. */
export function ComposerWire() {
  return (
    <svg className="token-flow-wire" aria-hidden="true" width="100%" height="100%">
      <line x1="75%" y1="0" x2="75%" y2="100%" />
      <svg x="75%" y="100%" overflow="visible"><path d="M-3.5 -4 L0 0 l3.5 -4" /></svg>
    </svg>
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
      <FlowCount row={1} label={t("chat.reasoningTokens")} shortLabel={t("chat.tokenFlowReasoning")} count={usage?.reasoningTokens || undefined} locale={locale} partial={partial} hide />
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

function FlowCount({ row, label, shortLabel, cache, count, estimated, locale, partial, hide }: {
  /** Grid row above (1) or below (2) the wire; a hidden neighbour must not move this count. */
  row?: 1 | 2;
  label: string;
  shortLabel?: string;
  cache?: "R" | "W";
  count?: number;
  estimated?: boolean;
  locale: string;
  partial?: boolean;
  /** Draws nothing while there is no count, instead of a dash. */
  hide?: boolean;
}) {
  const { t } = useI18n();
  if ((cache || hide) && !count) return null;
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
