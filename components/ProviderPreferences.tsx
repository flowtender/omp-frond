"use client";

/** Settings › Models: reads and writes the provider off switch and order, and draws the switch bar above a provider's detail. */

import { useCallback, useEffect, useState } from "react";
import { useI18n } from "@/hooks/useI18n";
import { ConfigSwitch } from "./SettingsUi";

interface ProviderPreferencesState {
  disabled: string[];
  order: string[];
  disabledLocked: boolean;
}

export interface ProviderPreferencesController extends ProviderPreferencesState {
  /** The last failed read or write, until the next one succeeds. */
  error: string | null;
  /** A write is in flight. */
  busy: boolean;
  setDisabled: (provider: string, disabled: boolean) => Promise<void>;
  setOrder: (order: string[]) => Promise<void>;
}

const EMPTY: ProviderPreferencesState = { disabled: [], order: [], disabledLocked: false };

async function request(init?: RequestInit): Promise<ProviderPreferencesState> {
  const response = await fetch("/api/model-providers", init);
  const body = await response.json() as ProviderPreferencesState & { error?: string };
  if (!response.ok) throw new Error(body.error ?? `HTTP ${response.status}`);
  return body;
}

/**
 * `onDisabledChanged` runs after a switch is saved: omp's registry now lists other
 * models, so whatever shows model lists re-reads them.
 */
export function useProviderPreferences(onDisabledChanged: () => void): ProviderPreferencesController {
  const [state, setState] = useState(EMPTY);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    request().then(setState).catch((caught: unknown) => setError(caught instanceof Error ? caught.message : String(caught)));
  }, []);

  const write = useCallback(async (body: unknown) => {
    setBusy(true);
    try {
      setState(await request({ method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }));
      setError(null);
      return true;
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
      return false;
    } finally {
      setBusy(false);
    }
  }, []);

  const setDisabled = useCallback(async (provider: string, disabled: boolean) => {
    if (await write({ provider, disabled })) onDisabledChanged();
  }, [onDisabledChanged, write]);
  const setOrder = useCallback(async (order: string[]) => { await write({ order }); }, [write]);

  return { ...state, error, busy, setDisabled, setOrder };
}

/** The switch that turns one provider's models off everywhere, with what it does. */
export function ProviderSwitchBar({ id, name, preferences }: { id: string; name: string; preferences: ProviderPreferencesController }) {
  const { t } = useI18n();
  const enabled = !preferences.disabled.includes(id);
  return (
    <div className="models-provider-switch">
      <ConfigSwitch
        checked={enabled}
        disabled={preferences.busy || preferences.disabledLocked}
        label={t("models.providerEnabled", { name })}
        onChange={(next) => void preferences.setDisabled(id, !next)}
      />
      <span className="models-provider-switch-text">
        {enabled ? t("models.providerEnabled", { name }) : `${name} · ${t("models.providerOff")}`}
        <span className="models-provider-switch-help">{t(preferences.disabledLocked ? "models.providerLocked" : "models.providerSwitchHelp")}</span>
      </span>
    </div>
  );
}
