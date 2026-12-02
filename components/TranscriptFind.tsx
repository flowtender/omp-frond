"use client";

/** Renders the conversation find bar above the composer: query field, hit count, previous and next, a thinking-and-tools toggle, and a magnifier that opens it on phones. */

import type { KeyboardEvent, Ref } from "react";
import { useI18n } from "@/hooks/useI18n";
import type { TranscriptFindState } from "@/hooks/useTranscriptFind";

const ICON = { width: 14, height: 14, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 2, strokeLinecap: "round", strokeLinejoin: "round", "aria-hidden": true } as const;

export function TranscriptFind({ find, isMobile, inputRef, onClose }: {
  find: TranscriptFindState;
  isMobile: boolean;
  inputRef: Ref<HTMLInputElement>;
  /** Runs after the bar closes, to hand the keyboard back to the composer. */
  onClose: () => void;
}) {
  const { t } = useI18n();
  const { open, query, deep, total, position, searchingFarther, failed } = find;

  if (!open) {
    // Without a keyboard there is no Ctrl+F: the magnifier stands in for it.
    return isMobile ? (
      <button type="button" className="chat-find-open" title={t("chat.findOpen")} aria-label={t("chat.findOpen")} onClick={() => find.setOpen(true)}>
        <svg {...ICON} width={16} height={16}><circle cx="11" cy="11" r="7" /><path d="m21 21-4.3-4.3" /></svg>
      </button>
    ) : null;
  }

  const close = () => {
    find.setOpen(false);
    onClose();
  };
  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.nativeEvent.isComposing) return;
    if (event.key === "Enter") {
      event.preventDefault();
      if (event.shiftKey) find.previous();
      else find.next();
    } else if (event.key === "Escape") {
      event.preventDefault();
      close();
    }
  };
  const count = query.trim() === "" ? "" : total === 0 ? (searchingFarther ? "" : t("chat.findNone")) : t("chat.findCount", { current: position, total });

  return (
    <div className="chat-find" role="search" style={{ width: isMobile ? "calc(100vw - 32px)" : 380, maxWidth: "calc(100vw - 32px)" }}>
      <div className="chat-find-row">
        <input
          ref={inputRef}
          type="text"
          value={query}
          onChange={(event) => find.setQuery(event.target.value)}
          onKeyDown={onKeyDown}
          placeholder={t("chat.findPlaceholder")}
          aria-label={t("chat.findPlaceholder")}
          autoComplete="off"
          spellCheck={false}
          className="chat-find-input"
        />
        <span className="chat-find-count" role="status" aria-live="polite">{count}</span>
        <button type="button" className="chat-find-button" title={t("chat.findPrevious")} aria-label={t("chat.findPrevious")} disabled={total === 0} onClick={find.previous}>
          <svg {...ICON}><path d="m18 15-6-6-6 6" /></svg>
        </button>
        <button type="button" className="chat-find-button" title={t("chat.findNext")} aria-label={t("chat.findNext")} disabled={total === 0} onClick={find.next}>
          <svg {...ICON}><path d="m6 9 6 6 6-6" /></svg>
        </button>
        <button
          type="button"
          className={`chat-find-button${deep ? " is-on" : ""}`}
          title={t("chat.findDeep")}
          aria-label={t("chat.findDeep")}
          aria-pressed={deep}
          onClick={() => find.setDeep(!deep)}
        >
          <svg {...ICON}><path d="m12 2 10 5-10 5L2 7z" /><path d="m2 12 10 5 10-5" /><path d="m2 17 10 5 10-5" /></svg>
        </button>
        <button type="button" className="chat-find-button" title={t("chat.findClose")} aria-label={t("chat.findClose")} onClick={close}>
          <svg {...ICON}><path d="M18 6 6 18M6 6l12 12" /></svg>
        </button>
      </div>
      {(searchingFarther || failed) && (
        <div className="chat-find-status" role="status">
          {searchingFarther && (
            <svg {...ICON} width={12} height={12} style={{ animation: "spin 0.8s linear infinite" }}><path d="M21 12a9 9 0 1 1-6.2-8.55" /></svg>
          )}
          <span>{failed ? t("chat.findFailed") : t("chat.findSearchingFarther")}</span>
        </div>
      )}
    </div>
  );
}
