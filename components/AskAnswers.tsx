"use client";

/** An ask call's questions over the answers the model received, in place of the form's HTML and the answers' JSON. */

import { useI18n } from "@/hooks/useI18n";
import type { AskAnswersView } from "@/lib/ask-display";

export function AskAnswers({ view }: { view: AskAnswersView }) {
  const { t } = useI18n();
  return (
    <div
      style={{
        display: "grid",
        gap: 10,
        padding: "8px 10px",
        background: "var(--bg-subtle)",
        borderTop: "1px solid color-mix(in oklch, var(--tool-ink) 20%, transparent)",
        fontSize: "calc(12px + var(--chat-font-size-offset, 0px))",
      }}
    >
      {view.preface && <div style={{ color: "var(--text)", whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{view.preface}</div>}
      {view.rows.map((row, index) => (
        <div key={index} style={{ display: "grid", gap: 2, minWidth: 0, overflowWrap: "anywhere" }}>
          {row.section && <div style={{ color: "var(--text-dim)", fontSize: 11 }}>{row.section}</div>}
          <div style={{ color: "var(--text-muted)" }}>{row.question}</div>
          {row.shown
            ? <div style={{ color: "var(--text)", whiteSpace: "pre-wrap" }}>{row.shown}</div>
            : <div style={{ color: "var(--text-dim)", fontStyle: "italic" }}>{t("chat.askNoAnswer")}</div>}
          {row.notes.map((note, noteIndex) => (
            <div key={noteIndex} style={{ color: "var(--text-muted)", whiteSpace: "pre-wrap" }}>✎ {note}</div>
          ))}
        </div>
      ))}
      {view.timedOut && <div style={{ color: "var(--warning)", fontSize: 11 }}>{t("chat.askTimedOut")}</div>}
    </div>
  );
}
