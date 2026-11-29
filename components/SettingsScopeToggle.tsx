"use client";

/** Switches a settings page between the global config and the current project's own, and names the directory each one writes to. */

import { useI18n } from "@/hooks/useI18n";
import { shortenPath } from "@/lib/display-path";
import type { SettingsScope } from "@/lib/settings-api";
import styles from "./SettingsConfig.module.css";

const GLOBAL_SETTINGS_DIRECTORY = "~/.omp/agent";

interface Props {
  scope: SettingsScope;
  /** The current project; without one only the global settings can be edited. */
  cwd: string | null;
  onChange: (scope: SettingsScope) => void;
  /** The page has one config of its own: the buttons are greyed out and the path line names the current project. */
  disabled?: boolean;
}

export function SettingsScopeToggle({ scope, cwd, onChange, disabled = false }: Props) {
  const { t } = useI18n();
  const editing = scope === "project" && cwd ? "project" : "global";
  const directory = disabled
    ? cwd ? shortenPath(cwd) : GLOBAL_SETTINGS_DIRECTORY
    : editing === "project" && cwd ? `${shortenPath(cwd)}/.omp` : GLOBAL_SETTINGS_DIRECTORY;
  return (
    <div className={styles.scopeToggle}>
      <div className={styles.scopeSwitch} role="group" aria-label={t("roles.scope")} aria-disabled={disabled}>
        <button type="button" className={styles.scopeSwitchButton} data-active={editing === "global"} aria-pressed={editing === "global"} disabled={disabled} onClick={() => onChange("global")}>
          {t("roles.scopeGlobal")}
        </button>
        <button
          type="button"
          className={styles.scopeSwitchButton}
          data-active={editing === "project"}
          aria-pressed={editing === "project"}
          disabled={disabled || !cwd}
          title={cwd ? shortenPath(cwd) : t("roles.projectNeedsCwd")}
          onClick={() => onChange("project")}
        >
          {t("roles.scopeProject")}
        </button>
      </div>
      <code className={styles.scopePath} title={directory}>{directory}</code>
    </div>
  );
}
