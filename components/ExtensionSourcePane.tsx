"use client";

/** Read-only source viewer for a standalone extension's files, with a file picker, syntax-highlight and Prettier formatting toggles. */

import { useEffect, useState } from "react";
import type { PluginStandaloneExtensionInfo } from "@/lib/api-types";
import { useI18n } from "@/hooks/useI18n";
import { fileLanguage } from "@/lib/file-language";
import { canFormatSource, formatSourceText } from "@/lib/source-format";
import { CodeBlock } from "./MermaidBlock";
import { ConfigSectionTitle } from "./SettingsUi";

type LoadedSource = { fileKey: string; text: string } | { fileKey: string; error: string };

/**
 * The text of a standalone extension's files, read-only: a file list (when the
 * extension has several), a syntax-highlight switch and a Prettier view of the
 * text. Formatting is display only; nothing is written back.
 */
export function ExtensionSourcePane({ cwd, extension }: { cwd: string; extension: PluginStandaloneExtensionInfo }) {
  const { t } = useI18n();
  const [fileKey, setFileKey] = useState(extension.files[0]?.relativePath ?? "");
  const [loaded, setLoaded] = useState<LoadedSource | null>(null);
  const [highlight, setHighlight] = useState(true);
  const [formatOn, setFormatOn] = useState(false);
  const [formatted, setFormatted] = useState<{ text: string; result: string | null } | null>(null);

  const file = extension.files.find((item) => item.relativePath === fileKey);
  const current = loaded?.fileKey === fileKey ? loaded : null;
  const text = current && "text" in current ? current.text : null;

  useEffect(() => {
    if (!fileKey) return;
    let active = true;
    const query = new URLSearchParams({ cwd, scope: extension.scope, extension: extension.name, file: fileKey });
    fetch(`/api/plugins/source?${query}`)
      .then(async (res) => {
        const body = await res.json() as { text?: string; error?: string };
        if (!res.ok || typeof body.text !== "string") throw new Error(body.error ?? `HTTP ${res.status}`);
        if (active) setLoaded({ fileKey, text: body.text });
      })
      .catch((error: unknown) => {
        if (active) setLoaded({ fileKey, error: error instanceof Error ? error.message : String(error) });
      });
    return () => { active = false; };
  }, [cwd, extension.scope, extension.name, fileKey]);

  useEffect(() => {
    if (!formatOn || text === null || !file) return;
    let active = true;
    formatSourceText(text, file.relativePath).then((result) => {
      if (active) setFormatted({ text, result });
    });
    return () => { active = false; };
  }, [formatOn, text, file]);

  const formattedText = formatOn && formatted?.text === text ? formatted.result : null;
  const formatPending = formatOn && text !== null && formatted?.text !== text && file !== undefined && canFormatSource(file.relativePath);
  const formatUnavailable = formatOn && text !== null && file !== undefined && !formatPending && formattedText === null;

  const toggle = (label: string, on: boolean, onClick: () => void) => (
    <button
      type="button"
      className="markdown-code-action"
      aria-pressed={on}
      onClick={onClick}
      style={on ? { color: "var(--accent)" } : undefined}
    >
      {label}
    </button>
  );

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
      <ConfigSectionTitle>{t("plugins.source")}</ConfigSectionTitle>
      {extension.files.length > 1 && (
        <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }} role="group" aria-label={t("plugins.files")}>
          {extension.files.map((item) => (
            <button
              key={item.relativePath}
              type="button"
              className="markdown-code-action"
              aria-pressed={item.relativePath === fileKey}
              onClick={() => setFileKey(item.relativePath)}
              style={{
                fontFamily: "var(--font-mono)",
                color: item.relativePath === fileKey ? "var(--accent)" : undefined,
              }}
            >
              {item.relativePath}
            </button>
          ))}
        </div>
      )}
      {current && "error" in current ? (
        <div style={{ fontSize: 12, color: "#ef4444", whiteSpace: "pre-wrap" }}>{current.error}</div>
      ) : text === null ? (
        <div style={{ fontSize: 12, color: "var(--text-dim)" }}>{t("i18n.loading")}</div>
      ) : (
        <CodeBlock
          code={formattedText ?? text}
          lang={fileLanguage(fileKey)}
          highlight={highlight}
          headerAction={
            <>
              {toggle(t("plugins.highlight"), highlight, () => setHighlight((on) => !on))}
              {toggle(t("plugins.format"), formatOn, () => setFormatOn((on) => !on))}
            </>
          }
        />
      )}
      {formatUnavailable && (
        <div style={{ fontSize: 11, color: "var(--text-dim)" }}>{t("plugins.formatUnavailable")}</div>
      )}
    </div>
  );
}
