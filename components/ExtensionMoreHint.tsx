"use client";

/** Shows "+N more" beside an extension dialog or custom view when N others are open behind it, and nothing when none are. */

import type { CSSProperties } from "react";
import { useI18n } from "@/hooks/useI18n";

export function ExtensionMoreHint({ count, style }: { count: number; style?: CSSProperties }) {
  const { t } = useI18n();
  if (!(count > 0)) return null;
  return (
    <span
      role="status"
      data-extension-more=""
      style={{ fontSize: 11, color: "var(--text-dim)", whiteSpace: "nowrap", flexShrink: 0, ...style }}
    >
      {t("chat.extensionMoreWaiting", { count })}
    </span>
  );
}
