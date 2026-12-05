"use client";

/** Edits a structured omp setting inside a settings row: key-value rows for a record, or JSON text for a list or nested record; the user saves explicitly. */

import { useEffect, useMemo, useState } from "react";
import { useI18n } from "@/hooks/useI18n";
import type { SettingsField, SettingsValue } from "@/lib/settings-api";
import styles from "./SettingsConfig.module.css";

interface Props {
  field: SettingsField;
  /** A save is in flight, or the field cannot be changed here. */
  busy: boolean;
  /** Resolves true once the value was saved, so a write-only editor can forget what it held. */
  onSave: (value: SettingsValue) => void | Promise<boolean>;
}

interface Entry {
  id: number;
  key: string;
  value: string;
}

let nextEntryId = 0;

/** Text for a value shown in a row: a choice as is, anything else as one line of JSON. */
function entryText(value: unknown, choices: boolean): string {
  return choices && typeof value === "string" ? value : JSON.stringify(value) ?? "";
}

function entriesOf(value: SettingsValue, choices: boolean): Entry[] {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return [];
  return Object.entries(value).map(([key, entry]) => ({ id: nextEntryId++, key, value: entryText(entry, choices) }));
}

/** One row per entry; a value is chosen from `field.options` when the field has them, otherwise typed as JSON. */
export function KeyValueSetting({ field, busy, onSave }: Props) {
  const { t } = useI18n();
  const choices = field.options !== undefined && field.options.length > 0;
  const serialized = JSON.stringify(field.value);
  const persisted = useMemo(() => entriesOf(JSON.parse(serialized) as SettingsValue, choices), [serialized, choices]);
  const [entries, setEntries] = useState(persisted);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => { setEntries(persisted); setError(null); }, [persisted]);
  const label = field.labelKey ? t(field.labelKey) : field.label;
  const signature = (list: Entry[]) => JSON.stringify(list.map(({ key, value }) => [key, value]));
  const dirty = signature(entries) !== signature(persisted);
  const change = (id: number, part: Partial<Entry>) => setEntries((current) => current.map((entry) => entry.id === id ? { ...entry, ...part } : entry));

  const save = () => {
    const record: Record<string, SettingsValue> = {};
    for (const { key, value } of entries) {
      // A new row of a choice list starts with a choice already picked, so only its key shows the user has filled it in.
      if (key.trim() === "" && (choices || value.trim() === "")) continue;
      if (key.trim() === "") return setError(t("settingsStructured.blankKey"));
      if (Object.hasOwn(record, key)) return setError(t("settingsStructured.duplicateKey", { key }));
      try {
        record[key] = choices ? value : JSON.parse(value) as SettingsValue;
      } catch {
        return setError(t("settingsStructured.invalidJsonAt", { key }));
      }
    }
    setError(null);
    onSave(record);
  };

  return (
    <div className={styles.structured}>
      {entries.length === 0 && <div className={styles.structuredEmpty}>{t("settingsStructured.noEntries")}</div>}
      {entries.map((entry) => (
        <div className={styles.structuredEntry} key={entry.id}>
          <input className={styles.textInput} value={entry.key} disabled={busy} spellCheck={false} aria-label={`${label}: ${t("settingsStructured.key")}`} placeholder={t("settingsStructured.key")} onChange={(event) => change(entry.id, { key: event.target.value })} />
          {choices
            ? (
              <select className={styles.select} value={entry.value} disabled={busy} aria-label={`${label}: ${t("settingsStructured.value")}`} onChange={(event) => change(entry.id, { value: event.target.value })}>
                {!field.options?.some((option) => option.value === entry.value) && <option value={entry.value}>{entry.value}</option>}
                {field.options?.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
              </select>
            )
            : <input className={styles.textInput} value={entry.value} disabled={busy} spellCheck={false} aria-label={`${label}: ${t("settingsStructured.jsonValue")}`} placeholder={t("settingsStructured.jsonValue")} onChange={(event) => change(entry.id, { value: event.target.value })} />}
          <button type="button" className={styles.removeEntry} disabled={busy} aria-label={t("settingsStructured.removeEntry")} title={t("settingsStructured.removeEntry")} onClick={() => setEntries((current) => current.filter(({ id }) => id !== entry.id))}>×</button>
        </div>
      ))}
      {error && <div className={styles.error} role="alert">{error}</div>}
      <div className={styles.structuredActions}>
        <button type="button" className={styles.secondaryButton} disabled={busy} onClick={() => setEntries((current) => [...current, { id: nextEntryId++, key: "", value: choices ? field.options![0].value : "" }])}>{t("settingsStructured.addEntry")}</button>
        <button type="button" className={styles.primaryButton} disabled={busy || !dirty} onClick={save}>{t("settingsStructured.save")}</button>
        <button type="button" className={styles.secondaryButton} disabled={busy || !dirty} onClick={() => { setEntries(persisted); setError(null); }}>{t("settingsStructured.revert")}</button>
      </div>
    </div>
  );
}

/** The value as JSON text. A write-only field starts empty and is never filled from the server. */
export function JsonSetting({ field, busy, onSave }: Props) {
  const { t } = useI18n();
  const writeOnly = field.writeOnly === true;
  const persisted = writeOnly || field.value === null ? "" : JSON.stringify(field.value, null, 2);
  const [text, setText] = useState(persisted);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => { setText(persisted); setError(null); }, [field.path, persisted]);
  const dirty = writeOnly ? text.trim() !== "" : text !== persisted;

  const save = async () => {
    let parsed: SettingsValue;
    try {
      parsed = JSON.parse(text) as SettingsValue;
    } catch (caught) {
      // The parser's message quotes the text it rejected, which for a write-only field is a secret.
      setError(writeOnly || !(caught instanceof Error) ? t("settingsStructured.invalidJson") : `${t("settingsStructured.invalidJson")} ${caught.message}`);
      return;
    }
    setError(null);
    // A saved secret leaves the editor: the server never returns it.
    if (await onSave(parsed) === true && writeOnly) setText("");
  };

  return (
    <div className={styles.structured}>
      <textarea
        className={styles.jsonEditor}
        style={{ minHeight: writeOnly ? 96 : 160 }}
        value={text}
        disabled={busy}
        spellCheck={false}
        aria-label={field.labelKey ? t(field.labelKey) : field.label}
        placeholder={writeOnly ? t(field.configured ? "settingsStructured.secretConfigured" : "settingsStructured.secretPlaceholder") : undefined}
        autoComplete="off"
        onChange={(event) => setText(event.target.value)}
      />
      {error && <div className={styles.error} role="alert">{error}</div>}
      <div className={styles.structuredActions}>
        <button type="button" className={styles.primaryButton} disabled={busy || !dirty} onClick={save}>{t("settingsStructured.save")}</button>
        <button type="button" className={styles.secondaryButton} disabled={busy || !dirty} onClick={() => { setText(persisted); setError(null); }}>{t("settingsStructured.revert")}</button>
      </div>
    </div>
  );
}
