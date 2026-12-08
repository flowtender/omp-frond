"use client";

/** Edits one font priority list: chips that reorder and remove, and a combobox that adds a bundled, probed or typed family. */

import { useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { useI18n } from "@/hooks/useI18n";
import {
  FONT_FAMILY_MAX_LENGTH,
  fitsFontFamilyLimit,
  fontChipFromText,
  moveFontChip,
  parseFontList,
  serializeFontList,
  type FontChip,
  type FontKind,
} from "@/lib/font-preferences";
import { listFontOptions, probeSystemFonts, type FontOptionGroup } from "@/lib/font-probe";

const GROUP_LABEL_KEYS: Record<FontOptionGroup, string> = {
  bundled: "settings.fontGroupBundled",
  installed: "settings.fontGroupInstalled",
  keywords: "settings.fontGroupKeywords",
  other: "settings.fontGroupOther",
};

const NOTE_KEYS = { substituted: "settings.fontNoteSubstituted", missing: "settings.fontNoteMissing" } as const;

type ChipAction = "left" | "right" | "remove";

function chipFamilyCss(kind: FontKind, chip: FontChip): string {
  return `${chip.generic ? chip.name : JSON.stringify(chip.name)}, var(--font-${kind}-default)`;
}

function ChevronIcon({ direction }: { direction: "left" | "right" }) {
  return (
    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={direction === "left" ? "m15 18-6-6 6-6" : "m9 18 6-6-6-6"} />
    </svg>
  );
}

/**
 * The ordered list behind one `--font-*` preference. It reads and writes the stored comma-separated string, so
 * storage and CSS stay as they were. Probing for installed fonts runs when the options first open, not per render.
 */
export function FontListEditor({ kind, value, inputId, emptyText, onChange }: {
  kind: FontKind;
  /** The stored family list. */
  value: string;
  inputId: string;
  /** Shown while the list is empty and the default stack applies. */
  emptyText: string;
  onChange: (value: string) => void;
}) {
  const { t } = useI18n();
  const listId = useId();
  const chips = useMemo(() => parseFontList(value), [value]);
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [full, setFull] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const chipsRef = useRef<HTMLUListElement>(null);
  const refocusRef = useRef<{ index: number; action: ChipAction } | null>(null);

  const options = useMemo(() => (open ? listFontOptions(kind, chips, probeSystemFonts(), query) : []), [open, kind, chips, query]);
  const typed = fontChipFromText(query);
  const typedIsNew = typed !== null && !chips.some((chip) => chip.name.toLowerCase() === typed.name.toLowerCase());
  // The custom row ends the options: it adds whatever the field holds.
  const rowCount = options.length + 1;
  const activeRow = Math.min(active, rowCount - 1);

  // A move or removal re-creates the chip's buttons; keyboard focus follows the chip it was on.
  useLayoutEffect(() => {
    const target = refocusRef.current;
    if (!target) return;
    refocusRef.current = null;
    const row = chipsRef.current?.querySelector(`[data-chip-index="${target.index}"]`);
    const button = row?.querySelector<HTMLButtonElement>(`[data-action="${target.action}"]:not(:disabled)`)
      ?? row?.querySelector<HTMLButtonElement>("button:not(:disabled)");
    (button ?? inputRef.current)?.focus();
  }, [chips]);

  const commit = (next: FontChip[]) => onChange(serializeFontList(next));

  const addChip = (chip: FontChip) => {
    setQuery("");
    setActive(0);
    const next = [...chips, chip];
    const fits = fitsFontFamilyLimit(next);
    setFull(!fits);
    if (fits) commit(next);
  };

  const chooseRow = (row: number) => {
    if (row < options.length) addChip(options[row].chip);
    else if (typed && typedIsNew) addChip(typed);
  };

  const move = (index: number, delta: number, action: ChipAction) => {
    refocusRef.current = { index: index + delta, action };
    commit(moveFontChip(chips, index, delta));
  };

  const remove = (index: number) => {
    setFull(false);
    refocusRef.current = { index: Math.min(index, chips.length - 2), action: "remove" };
    commit(chips.filter((_, position) => position !== index));
  };

  const onInputKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.nativeEvent.isComposing) return;
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      if (!open) setOpen(true);
      else setActive((activeRow + (event.key === "ArrowDown" ? 1 : -1) + rowCount) % rowCount);
    } else if (event.key === "Enter" && open) {
      event.preventDefault();
      chooseRow(activeRow);
    } else if (event.key === "Escape" && open) {
      // The dialog around the settings closes on an Escape nobody handled.
      event.preventDefault();
      event.stopPropagation();
      setOpen(false);
    }
  };

  const onChipKeyDown = (event: KeyboardEvent<HTMLLIElement>, index: number) => {
    if (event.altKey && (event.key === "ArrowLeft" || event.key === "ArrowRight")) {
      event.preventDefault();
      const left = event.key === "ArrowLeft";
      move(index, left ? -1 : 1, left ? "left" : "right");
    } else if (event.key === "Delete" || event.key === "Backspace") {
      event.preventDefault();
      remove(index);
    }
  };

  const customAddable = typed !== null && typedIsNew;
  const activeOptionId = activeRow < options.length ? `${listId}-${activeRow}` : `${listId}-custom`;

  return (
    <div className="settings-font-editor">
      {chips.length === 0 ? (
        <p className="settings-font-empty">{emptyText}</p>
      ) : (
        <ul ref={chipsRef} className="settings-font-chips">
          {chips.map((chip, index) => (
            <li key={`${index}:${chip.name}`} className="settings-font-chip" data-chip-index={index} onKeyDown={(event) => onChipKeyDown(event, index)}>
              <span className="settings-font-chip-name" style={{ fontFamily: chipFamilyCss(kind, chip) }}>{chip.name}</span>
              <button
                type="button"
                className="settings-font-chip-button"
                data-action="left"
                title={t("settings.fontMoveLeft", { name: chip.name })}
                aria-label={t("settings.fontMoveLeft", { name: chip.name })}
                disabled={index === 0}
                onClick={() => move(index, -1, "left")}
              >
                <ChevronIcon direction="left" />
              </button>
              <button
                type="button"
                className="settings-font-chip-button"
                data-action="right"
                title={t("settings.fontMoveRight", { name: chip.name })}
                aria-label={t("settings.fontMoveRight", { name: chip.name })}
                disabled={index === chips.length - 1}
                onClick={() => move(index, 1, "right")}
              >
                <ChevronIcon direction="right" />
              </button>
              <button
                type="button"
                className="settings-font-chip-button"
                data-action="remove"
                title={t("settings.fontRemove", { name: chip.name })}
                aria-label={t("settings.fontRemove", { name: chip.name })}
                onClick={() => remove(index)}
              >
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true">
                  <path d="M6 6l12 12M18 6 6 18" />
                </svg>
              </button>
            </li>
          ))}
        </ul>
      )}
      <div
        className="settings-font-add"
        onBlur={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
        }}
      >
        <input
          ref={inputRef}
          id={inputId}
          className={`settings-font-input${kind === "mono" ? " is-mono" : ""}`}
          type="text"
          role="combobox"
          aria-expanded={open}
          aria-controls={open ? listId : undefined}
          aria-activedescendant={open ? activeOptionId : undefined}
          aria-autocomplete="list"
          aria-describedby="settings-typography-description"
          value={query}
          placeholder={t("settings.fontAddPlaceholder")}
          maxLength={FONT_FAMILY_MAX_LENGTH}
          autoComplete="off"
          autoCapitalize="off"
          autoCorrect="off"
          spellCheck={false}
          onFocus={() => setOpen(true)}
          onClick={() => setOpen(true)}
          onChange={(event) => {
            setQuery(event.target.value);
            setActive(0);
            setOpen(true);
          }}
          onKeyDown={onInputKeyDown}
        />
        {open && (
          <ul id={listId} className="settings-font-options" role="listbox">
            {options.map((option, row) => (
              <li key={option.chip.name} role="presentation">
                {(row === 0 || options[row - 1].group !== option.group) && (
                  <div className="settings-font-group">{t(GROUP_LABEL_KEYS[option.group])}</div>
                )}
                <div
                  id={`${listId}-${row}`}
                  className="settings-font-option"
                  role="option"
                  aria-selected={row === activeRow}
                  onMouseDown={(event) => event.preventDefault()}
                  onMouseMove={() => setActive(row)}
                  onClick={() => chooseRow(row)}
                >
                  <span>{option.chip.name}</span>
                  {option.note && <span className="settings-font-option-note">{t(NOTE_KEYS[option.note])}</span>}
                </div>
              </li>
            ))}
            {options.length === 0 && <li role="presentation" className="settings-font-group">{t("settings.fontNoMatches")}</li>}
            <li role="presentation">
              <div
                id={`${listId}-custom`}
                className="settings-font-option"
                role="option"
                aria-selected={activeRow === options.length}
                aria-disabled={!customAddable}
                onMouseDown={(event) => event.preventDefault()}
                onMouseMove={() => setActive(options.length)}
                onClick={() => chooseRow(options.length)}
              >
                <span>{customAddable ? t("settings.fontCustomAdd", { name: typed.name }) : t("settings.fontCustom")}</span>
                {!customAddable && <span className="settings-font-option-note">{t("settings.fontCustomHint")}</span>}
              </div>
            </li>
          </ul>
        )}
      </div>
      {full && <p className="settings-font-empty" role="status">{t("settings.fontListFull")}</p>}
    </div>
  );
}
