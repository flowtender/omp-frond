"use client";

/** Renders the optimizations settings panel: the switch for saving measured transcript row heights in this browser, with the space they use and a button to clear them. */

import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { useI18n } from "@/hooks/useI18n";
import { readPersistRowHeights, setPersistRowHeights, subscribeOptimizations } from "@/lib/optimization-preferences";
import { clearStoredRowHeights, getStoredRowHeightUsage } from "@/lib/row-height-cache";
import type { RowHeightStoreUsage } from "@/lib/row-height-store";
import { ConfigButton, ConfigSwitch } from "./SettingsUi";

function formatSize(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function OptimizationsSettings() {
  const { t } = useI18n();
  const persist = useSyncExternalStore(subscribeOptimizations, readPersistRowHeights, () => true);
  const [usage, setUsage] = useState<RowHeightStoreUsage | null>(null);
  const [clearing, setClearing] = useState(false);

  const refreshUsage = useCallback(() => getStoredRowHeightUsage().then(setUsage), []);
  useEffect(() => { void refreshUsage(); }, [refreshUsage]);

  const clear = async () => {
    setClearing(true);
    await clearStoredRowHeights();
    await refreshUsage();
    setClearing(false);
  };

  return (
    <div className="settings-general">
      <section className="settings-general-section">
        <h3 className="settings-general-heading">{t("settings.optimizations")}</h3>
        <div className="settings-chat-options">
          <div className="settings-chat-option settings-chat-switch-option">
            <span>{t("settings.persistRowHeights")}</span>
            <ConfigSwitch
              checked={persist}
              label={t("settings.persistRowHeights")}
              describedBy="settings-persist-row-heights-description"
              onChange={setPersistRowHeights}
            />
          </div>
          <p id="settings-persist-row-heights-description" className="settings-general-description">{t("settings.persistRowHeightsDescription")}</p>
          <div className="settings-chat-option settings-chat-switch-option">
            <span>{usage && usage.sessions > 0
              ? t("settings.storedRowHeights", { count: usage.sessions, size: formatSize(usage.bytes) })
              : t("settings.storedRowHeightsNone")}</span>
            <ConfigButton size="small" disabled={clearing || !usage || usage.sessions === 0} onClick={() => void clear()}>
              {t("settings.clearStoredRowHeights")}
            </ConfigButton>
          </div>
        </div>
      </section>
    </div>
  );
}
