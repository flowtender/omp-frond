"use client";

/** The ask form's `<booldeck>`: yes/no cards shown one at a time, swiped (touch), clicked or answered with arrow keys. */

import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";
import { useI18n } from "@/hooks/useI18n";
import type { FormBlock, FormCard } from "@/lib/form-dialog-types";

type Verdict = boolean | undefined;

/** Distance in px a drag must pass to count as a swipe. */
const SWIPE_DISTANCE = 80;
const LEAVE_MS = 180;

const buttonStyle: CSSProperties = {
  flex: 1,
  minWidth: 0,
  padding: "9px 12px",
  border: "1px solid var(--border)",
  borderRadius: 6,
  background: "var(--bg)",
  color: "var(--text-muted)",
  cursor: "pointer",
  fontWeight: 600,
};

/** What a drag or a button press decides: the verdict, with `undefined` for skip. */
function verdictOfDrag(dx: number, dy: number): { verdict: Verdict } | null {
  if (Math.abs(dy) > Math.abs(dx)) return dy < -SWIPE_DISTANCE ? { verdict: undefined } : null;
  if (dx > SWIPE_DISTANCE) return { verdict: true };
  if (dx < -SWIPE_DISTANCE) return { verdict: false };
  return null;
}

export function BooldeckCards({
  cards,
  answers,
  onAnswer,
  renderBlock,
}: {
  cards: FormCard[];
  answers: Readonly<Record<string, boolean>>;
  /** `undefined` clears the card's answer (skip). */
  onAnswer: (name: string, verdict: Verdict) => void;
  renderBlock: (block: FormBlock, large: boolean) => ReactNode;
}) {
  const { t } = useI18n();
  const [index, setIndex] = useState(0);
  const [drag, setDrag] = useState<{ x: number; y: number } | null>(null);
  const [leaving, setLeaving] = useState<{ x: number; y: number } | null>(null);
  const start = useRef<{ x: number; y: number } | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const timer = useRef<number | undefined>(undefined);
  const card = cards[index] as FormCard | undefined;

  useEffect(() => {
    root.current?.focus({ preventScroll: true });
    return () => window.clearTimeout(timer.current);
  }, []);

  const answer = (verdict: Verdict) => {
    if (!card || leaving) return;
    setDrag(null);
    setLeaving({ x: verdict === undefined ? 0 : verdict ? 1 : -1, y: verdict === undefined ? -1 : 0 });
    timer.current = window.setTimeout(() => {
      onAnswer(card.name, verdict);
      setIndex((current) => current + 1);
      setLeaving(null);
    }, LEAVE_MS);
  };

  const back = () => {
    if (index > 0 && !leaving) setIndex(index - 1);
  };

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    const handlers: Record<string, () => void> = {
      ArrowRight: () => answer(true),
      ArrowLeft: () => answer(false),
      ArrowUp: () => answer(undefined),
      ArrowDown: back,
    };
    const handler = handlers[event.key];
    if (!handler) return;
    event.preventDefault();
    handler();
  };

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (leaving) return;
    start.current = { x: event.clientX, y: event.clientY };
    event.currentTarget.setPointerCapture(event.pointerId);
  };
  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    if (start.current) setDrag({ x: event.clientX - start.current.x, y: event.clientY - start.current.y });
  };
  const onPointerEnd = (event: PointerEvent<HTMLDivElement>) => {
    if (!start.current) return;
    const decided = verdictOfDrag(event.clientX - start.current.x, event.clientY - start.current.y);
    start.current = null;
    if (decided) answer(decided.verdict);
    else setDrag(null);
  };

  const progress = (
    <div style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 11, color: "var(--text-dim)" }}>
      <button type="button" onClick={back} disabled={index === 0 || leaving !== null} style={{ ...buttonStyle, flex: "none", padding: "3px 8px", fontSize: 11, opacity: index === 0 ? 0.4 : 1 }}>
        {t("chat.formCardBack")}
      </button>
      <span aria-live="polite">{t("chat.formCardProgress", { current: Math.min(index + 1, cards.length), total: cards.length })}</span>
    </div>
  );

  if (!card) {
    return (
      <div ref={root} tabIndex={0} onKeyDown={onKeyDown} style={{ display: "grid", gap: 10, outline: "none" }}>
        {progress}
        <div role="status" style={{ fontSize: 12.5, color: "var(--text)" }}>{t("chat.formCardsDone")}</div>
      </div>
    );
  }

  const current = answers[card.name];
  const dx = leaving ? leaving.x * 140 : drag?.x ?? 0;
  const dy = leaving ? leaving.y * 140 : drag?.y ?? 0;
  const lean = verdictOfDrag(dx * 2, dy * 2);
  const cue = lean === null ? null : lean.verdict === undefined ? t("chat.formCardSkip") : lean.verdict ? card.yes : card.no;
  const moving = drag !== null || leaving !== null;
  const showQuestion = card.title < 0;

  return (
    <div ref={root} tabIndex={0} onKeyDown={onKeyDown} style={{ display: "grid", gap: 10, outline: "none" }}>
      {progress}
      <div style={{ overflow: "hidden", borderRadius: 10 }}>
        <div
          key={index}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerEnd}
          onPointerCancel={onPointerEnd}
          style={{
            position: "relative",
            display: "grid",
            gap: 10,
            padding: 14,
            border: "1px solid var(--border)",
            borderRadius: 10,
            background: "var(--bg-panel)",
            touchAction: "none",
            userSelect: "none",
            WebkitUserSelect: "none",
            willChange: "transform, opacity",
            transform: moving ? `translate(${dx}${leaving ? "%" : "px"}, ${dy}${leaving ? "%" : "px"}) rotate(${leaving ? 0 : dx / 20}deg)` : "none",
            opacity: leaving ? 0 : 1,
            transition: drag ? "none" : `transform ${LEAVE_MS}ms ease, opacity ${LEAVE_MS}ms ease`,
          }}
        >
          {showQuestion && <div style={{ fontSize: 15, fontWeight: 650, color: "var(--text)" }}>{card.question}</div>}
          {card.blocks.map((block, blockIndex) => (
            <div key={blockIndex} style={blockIndex === card.title ? { fontSize: 15, fontWeight: 650 } : undefined}>
              {renderBlock(block, blockIndex === card.title)}
            </div>
          ))}
          {current !== undefined && (
            <div style={{ fontSize: 11, color: "var(--text-dim)" }}>{current ? card.yes : card.no}</div>
          )}
          <div
            aria-hidden="true"
            style={{ position: "absolute", top: 8, right: 10, padding: "2px 8px", borderRadius: 6, background: "var(--accent)", color: "#fff", fontSize: 12, fontWeight: 700, opacity: cue === null ? 0 : 1, pointerEvents: "none" }}
          >
            {cue}
          </div>
        </div>
      </div>
      <div style={{ display: "flex", gap: 8 }}>
        <button type="button" onClick={() => answer(false)} style={buttonStyle}>{card.no}</button>
        <button type="button" onClick={() => answer(undefined)} style={buttonStyle}>{t("chat.formCardSkip")}</button>
        <button type="button" onClick={() => answer(true)} style={{ ...buttonStyle, border: "1px solid var(--accent)", color: "var(--accent)" }}>{card.yes}</button>
      </div>
      <div style={{ fontSize: 11, color: "var(--text-dim)" }}>{t("chat.formCardsHint")}</div>
    </div>
  );
}
