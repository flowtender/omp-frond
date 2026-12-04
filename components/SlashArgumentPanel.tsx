"use client";

/** Popup above the composer that shows the arguments of the slash command being typed: its hint, whether it takes any, and subcommands to pick. */

import { useEffect, useRef } from "react";
import { useI18n } from "@/hooks/useI18n";
import { type PopupSide, popupOffset } from "@/lib/popup-placement";
import type { SlashArgumentHelp, SlashSubcommand } from "@/lib/slash-arguments";
import { slashRefusalHintMessage, unsupportedSlashHint } from "@/lib/slash-dispositions";

interface SlashArgumentPanelProps {
  help: SlashArgumentHelp;
  activeIndex: number;
  side: PopupSide;
  maxHeight: number;
  onPick: (subcommand: SlashSubcommand) => void;
  onHover: (index: number) => void;
}

export function SlashArgumentPanel({ help, activeIndex, side, maxHeight, onPick, onHover }: SlashArgumentPanelProps) {
  const { t } = useI18n();
  const rowRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const { command, subcommand, candidates } = help;
  const hint = subcommand ? subcommand.usage : command.input?.hint;
  const description = subcommand?.description ?? command.description;
  const takesNoArguments = command.allowArgs === false;
  const refusalHint = command.notImplemented
    ? slashRefusalHintMessage(unsupportedSlashHint(command.name), t)
    : null;

  useEffect(() => {
    rowRefs.current[activeIndex]?.scrollIntoView({ block: "nearest" });
  }, [activeIndex]);

  return (
    <div
      role="listbox"
      aria-label={`/${command.name}`}
      style={{
        position: "absolute",
        left: 0,
        right: 0,
        ...popupOffset(side),
        zIndex: 120,
        background: "var(--bg)",
        border: "1px solid var(--border)",
        borderRadius: 8,
        boxShadow: "0 -6px 20px rgba(0,0,0,0.12)",
        overflow: "hidden",
        boxSizing: "border-box",
        display: "flex",
        flexDirection: "column",
        maxHeight,
      }}
    >
      <div style={{ padding: "8px 10px", display: "flex", flexDirection: "column", gap: 3, flexShrink: 0 }}>
        <span style={{ fontSize: 13, fontFamily: "var(--font-mono)", overflowWrap: "anywhere" }}>
          /{command.name}
          {subcommand && ` ${subcommand.name}`}
          {hint && <span style={{ color: "var(--text-dim)" }}>{` ${hint}`}</span>}
        </span>
        {description && (
          <span style={{ fontSize: 11, lineHeight: 1.35, color: "var(--text-dim)" }}>{description}</span>
        )}
        {takesNoArguments && !subcommand && (
          <span style={{ fontSize: 11, color: "var(--text-dim)", fontStyle: "italic" }}>
            {t("chat.commandNoArguments")}
          </span>
        )}
        {command.notImplemented && (
          <span style={{ fontSize: 11, color: "var(--text-dim)", fontStyle: "italic" }}>
            {t("chat.commandNotImplemented")}
          </span>
        )}
        {refusalHint && (
          <span style={{ fontSize: 11, color: "var(--text-dim)" }}>{refusalHint}</span>
        )}
      </div>
      {candidates.length > 0 && (
        <>
          <div
            style={{
              padding: "4px 10px",
              borderTop: "1px solid var(--border)",
              display: "flex",
              justifyContent: "flex-end",
              fontSize: 11,
              color: "var(--text-dim)",
              flexShrink: 0,
            }}
          >
            <span style={{ fontFamily: "var(--font-mono)" }}>{t("chat.commandTabToComplete")}</span>
          </div>
          <div style={{ flex: "1 1 auto", minHeight: 0, overflowY: "auto", padding: "0 6px 6px" }}>
            {candidates.map((candidate, index) => {
              const active = index === activeIndex;
              return (
                <button
                  key={candidate.name}
                  ref={(node) => {
                    rowRefs.current[index] = node;
                  }}
                  type="button"
                  role="option"
                  aria-selected={active}
                  onMouseDown={(event) => {
                    event.preventDefault();
                    onPick(candidate);
                  }}
                  onMouseEnter={() => onHover(index)}
                  style={{
                    width: "100%",
                    display: "flex",
                    flexDirection: "column",
                    gap: 2,
                    padding: "6px 8px",
                    border: `1px solid ${active ? "var(--accent)" : "transparent"}`,
                    borderRadius: 6,
                    background: active ? "var(--bg-selected)" : "transparent",
                    color: "var(--text)",
                    cursor: "pointer",
                    textAlign: "left",
                  }}
                >
                  <span style={{ fontSize: 12, fontFamily: "var(--font-mono)", overflowWrap: "anywhere" }}>
                    {candidate.name}
                    {candidate.usage && <span style={{ color: "var(--text-dim)" }}>{` ${candidate.usage}`}</span>}
                  </span>
                  {candidate.description && (
                    <span style={{ fontSize: 11, lineHeight: 1.35, color: "var(--text-dim)" }}>
                      {candidate.description}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
}
