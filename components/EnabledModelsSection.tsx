"use client";

/** Per-model enabledModels switches + controller hook + new-model badge. */

import { Fragment, useCallback, useEffect, useId, useRef, useState } from "react";
import { useI18n } from "@/hooks/useI18n";
import type { EnabledModelsView } from "@/lib/enabled-models";
import {
  enabledModelsBulkActions,
  enabledModelsProviderToggle,
  filterEnabledModels,
  findProviderView,
  isLastEnabledModel,
} from "./enabled-models-helpers";
import { ConfigButton, ConfigSwitch } from "./SettingsUi";
import { ModelContextWindow, type ModelContextSettings } from "./ModelContextWindow";

/**
 * Model switches backed by omp's `enabledModels` setting.
 *
 * Every switch writes through `/api/models/enabled` right away, like the login
 * controls in the same panel and unlike the models.yml editor around them,
 * which buffers until Save. Requests are serialized: each one is a
 * read-modify-write of one settings key, so overlapping edits from the same
 * panel could otherwise lose one of them.
 */

interface Failure {
  /** Translation key for a known refusal. */
  messageKey?: string;
  /** Raw server text for everything else. */
  message?: string;
}

export interface EnabledModelsController {
  view: EnabledModelsView | null;
  loading: boolean;
  /** Queued and in-flight model switches, keyed by model ref. */
  pendingRows: ReadonlySet<string>;
  /** A queued or in-flight mutation that can affect multiple rows. */
  pendingScope: string | null;
  failure: Failure | null;
  setModel: (ref: string, enabled: boolean) => void;
  setModels: (key: string, refs: string[], enabled: boolean) => void;
  setProvider: (providerId: string, enabled: boolean) => void;
  clearScope: () => void;
  pruneStale: () => void;
  /** Re-read after models.yml or a provider's sign-in changed under the panel. */
  refresh: () => void;
  /** Re-verify the stored patterns after models.yml was saved. */
  resync: (
    renames: { from: string; to: string }[],
    modelRenames: { from: string; to: string }[],
  ) => void;
}

type MutationBody =
  | { op: "models"; refs: string[]; enabled: boolean }
  | { op: "provider"; provider: string; enabled: boolean }
  | { op: "clear" }
  | { op: "prune" }
  | {
      op: "resync";
      renames: { from: string; to: string }[];
      modelRenames: { from: string; to: string }[];
      fullyEnabled: string[];
    };

const FAILURE_KEYS: Record<string, string> = {
  "last-model": "models.enabledLastModel",
  "project-scope": "models.enabledProjectScope",
  "path-scoped": "models.enabledPathScoped",
};

interface PendingMutation {
  key: string;
  body: MutationBody;
  row: boolean;
  cwd?: string | null;
}

/** Body of a failed `/api/models/enabled` call, or the view of a successful one. */
async function readEnabledModelsResponse(res: Response): Promise<EnabledModelsView> {
  const data = await res.json() as EnabledModelsView & { error?: string; reason?: string };
  if (!res.ok || data.error) {
    const messageKey = data.reason ? FAILURE_KEYS[data.reason] : undefined;
    throw new EnabledModelsFailure(messageKey ? { messageKey } : { message: data.error ?? `HTTP ${res.status}` });
  }
  return data;
}

class EnabledModelsFailure extends Error {
  constructor(readonly failure: Failure) {
    super(failure.message ?? failure.messageKey);
  }
}

function toFailure(error: unknown): Failure {
  if (error instanceof EnabledModelsFailure) return error.failure;
  return { message: error instanceof Error ? error.message : String(error) };
}

/**
 * `onChanged` runs after every write, so the chat's model selector can re-read
 * the scope without waiting for Settings to close.
 */
export function useEnabledModels(cwd?: string | null, onChanged?: () => void): EnabledModelsController {
  const [view, setView] = useState<EnabledModelsView | null>(null);
  const [loading, setLoading] = useState(true);
  const [pending, setPending] = useState<readonly PendingMutation[]>([]);
  const [failure, setFailure] = useState<Failure | null>(null);
  const queueRef = useRef<PendingMutation[]>([]);
  const onChangedRef = useRef(onChanged);
  onChangedRef.current = onChanged;

  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    const query = cwd ? `?cwd=${encodeURIComponent(cwd)}` : "";
    fetch(`/api/models/enabled${query}`, { signal: controller.signal })
      .then(async (res) => {
        const data = await readEnabledModelsResponse(res);
        setView(data);
        setFailure(null);
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        setFailure(toFailure(error));
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [cwd, reloadKey]);

  const mutate = useCallback((key: string, body: MutationBody, row = false) => {
    const queue = queueRef.current;
    if (row && queue.some((edit) => !edit.row || edit.key === key)) return;

    queue.push({ key, body, row, cwd });
    setPending([...queue]);
    if (queue.length > 1) return;

    setFailure(null);
    void (async () => {
      for (let edit = queue[0]; edit; edit = queue[0]) {
        try {
          const res = await fetch("/api/models/enabled", {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ ...edit.body, ...(edit.cwd ? { cwd: edit.cwd } : {}) }),
          });
          setView(await readEnabledModelsResponse(res));
          onChangedRef.current?.();
        } catch (error) {
          setFailure(toFailure(error));
        } finally {
          queue.shift();
          setPending([...queue]);
        }
      }
    })();
  }, [cwd]);

  const setModel = useCallback((ref: string, enabled: boolean) => {
    mutate(ref, { op: "models", refs: [ref], enabled }, true);
  }, [mutate]);

  const setModels = useCallback((key: string, refs: string[], enabled: boolean) => {
    mutate(key, { op: "models", refs, enabled });
  }, [mutate]);

  const setProvider = useCallback((providerId: string, enabled: boolean) => {
    mutate(`provider:${providerId}`, { op: "provider", provider: providerId, enabled });
  }, [mutate]);

  const clearScope = useCallback(() => mutate("clear", { op: "clear" }), [mutate]);
  const pruneStale = useCallback(() => mutate("prune", { op: "prune" }), [mutate]);
  const refresh = useCallback(() => setReloadKey((key) => key + 1), []);
  // Resync writes and returns the fresh view, so it doubles as the reload
  // models.yml needs after a save. The providers that are fully enabled right
  // now are the intent to preserve across whatever the save changed.
  const resync = useCallback((
    renames: { from: string; to: string }[],
    modelRenames: { from: string; to: string }[],
  ) => {
    const fullyEnabled = (view?.providers ?? [])
      .filter((provider) => provider.models.length > 0 && provider.enabledCount === provider.models.length)
      .map((provider) => provider.id);
    mutate("resync", { op: "resync", renames, modelRenames, fullyEnabled });
  }, [mutate, view]);

  return {
    view,
    loading,
    pendingRows: new Set(pending.filter((edit) => edit.row).map((edit) => edit.key)),
    pendingScope: pending.find((edit) => !edit.row)?.key ?? null,
    failure,
    setModel,
    setModels,
    setProvider,
    clearScope,
    pruneStale,
    refresh,
    resync,
  };
}

/** Count of models tagged new, for the Models entry of a settings navigation. */
export function NewModelsBadge({ controller }: { controller: EnabledModelsController }) {
  const { t } = useI18n();
  const count = controller.view?.newTotal ?? 0;
  if (count === 0) return null;
  const label = t("models.enabledNewCount", { count });
  return <span className="settings-section-badge" title={label} aria-label={label}>{count}</span>;
}

/** Panel-wide note shown while `enabledModels` narrows the selector. */
export function EnabledModelsBanner({ controller }: { controller: EnabledModelsController }) {
  const { t } = useI18n();
  const { view, pendingRows, pendingScope } = controller;
  if (!view) return null;
  const scoped = !view.allEnabled;
  const stale = view.stalePatterns.length;
  if (!scoped && stale === 0) return null;

  return (
    <div className="enabled-models-banner">
      <span
        className="enabled-models-banner-text"
        {...(stale > 0 ? { title: t("models.enabledStaleHint") } : {})}
      >
        {/* Name the setting and the file that holds it: the count alone left
            the user guessing where the panel wrote, and both read the same in
            every language. A long path is what gets cut, never the numbers. */}
        <code className="enabled-models-banner-key" title={view.settingsPath}>
          {view.settingsPath}
        </code>
        <code className="enabled-models-banner-facts">
          {`· enabledModels ${view.enabledTotal}/${view.availableTotal}`}
          {stale > 0 && ` · ${t("models.enabledStale", { count: stale })}`}
        </code>
      </span>
      {view.editable && stale > 0 && (
        <ConfigButton
          size="small"
          onClick={controller.pruneStale}
          disabled={pendingScope !== null || pendingRows.size > 0}
          title={t("models.enabledPruneHint")}
        >
          {t("models.enabledPrune")}
        </ConfigButton>
      )}
      {view.editable && scoped && (
        <ConfigButton
          size="small"
          onClick={controller.clearScope}
          disabled={pendingScope !== null || pendingRows.size > 0}
          title={t("models.enabledClearHint")}
        >
          {t("models.enabledClear")}
        </ConfigButton>
      )}
    </div>
  );
}

/**
 * The single switch a models.yml provider gets, for its detail header next to
 * the provider's own buttons.
 *
 * Such a provider has no rows of its own — the panel edits its models directly
 * — so this switch is the whole control, and it is checked only while every one
 * of those models is enabled. Why it cannot move is the note under the detail
 * header (`EnabledModelsProviderSwitchNote`), which the switch points at: a
 * tooltip alone never shows on a touch screen.
 */
export function EnabledModelsProviderSwitch({
  providerId,
  controller,
  noteId,
}: {
  providerId: string;
  controller: EnabledModelsController;
  /** The id `EnabledModelsProviderSwitchNote` renders under the header. */
  noteId: string;
}) {
  const { t } = useI18n();
  const { view, loading, pendingRows, pendingScope, failure } = controller;
  const provider = findProviderView(view, providerId);
  const message = failure ? (failure.messageKey ? t(failure.messageKey) : failure.message) : null;
  const describedBy = providerSwitchBlockKey(controller, providerId) ? noteId : undefined;

  if (loading && !view) return null;
  if (!provider) {
    return (
      <ConfigSwitch
        checked={false}
        disabled
        label={t("models.enabledProviderToggle", { provider: providerId })}
        describedBy={describedBy}
        onChange={() => {}}
      />
    );
  }

  const toggle = enabledModelsProviderToggle(view, provider);
  return (
    <>
      {message && <span className="enabled-models-switch-error">{message}</span>}
      <ConfigSwitch
        checked={toggle.checked}
        loading={pendingScope === `provider:${provider.id}`}
        disabled={pendingScope !== null || pendingRows.size > 0 || toggle.blocked}
        label={t("models.enabledProviderToggle", { provider: provider.name })}
        describedBy={describedBy}
        onChange={(checked) => controller.setProvider(provider.id, checked)}
      />
    </>
  );
}

/** Why a models.yml provider's switch cannot move, as a message key, or null while it can or is not shown. */
function providerSwitchBlockKey(controller: EnabledModelsController, providerId: string): string | null {
  const { view, loading } = controller;
  if (loading && !view) return null;
  const provider = findProviderView(view, providerId);
  // Missing from the runtime: edits not saved yet, no models, or a key that
  // does not work — never a sign-in, so do not send the user looking for one.
  if (!provider) return "models.enabledCustomEmpty";
  const { reason } = enabledModelsProviderToggle(view, provider);
  return reason ? FAILURE_KEYS[reason] : null;
}

/** The note under a models.yml provider's detail header saying why its switch cannot move. */
export function EnabledModelsProviderSwitchNote({
  providerId,
  controller,
  id,
}: {
  providerId: string;
  controller: EnabledModelsController;
  id: string;
}) {
  const { t } = useI18n();
  const key = providerSwitchBlockKey(controller, providerId);
  return key ? <div id={id} className="config-detail-heading-note">{t(key)}</div> : null;
}

/** Per-model switches for a provider that owns its own model list. */
export function EnabledModelsSection({
  providerId,
  controller,
  contextSettings,
}: {
  providerId: string;
  controller: EnabledModelsController;
  contextSettings?: ModelContextSettings;
}) {
  const { t } = useI18n();
  const [query, setQuery] = useState("");
  const { view, loading, pendingRows, pendingScope, failure } = controller;
  const provider = findProviderView(view, providerId);
  const noteId = useId();

  useEffect(() => setQuery(""), [providerId]);

  if (loading && !view) {
    return <div className="enabled-models-empty">{t("agents.modelsLoading")}</div>;
  }
  if (!provider) {
    // A provider with only non-chat models has no switches; EnabledModelsOtherKinds lists them.
    if (view?.runnerProviders.some((entry) => entry.id === providerId)) return null;
    return failure?.message
      ? <div className="enabled-models-error">{failure.message}</div>
      : <div className="enabled-models-empty">{t("models.enabledUnavailable")}</div>;
  }

  const shown = filterEnabledModels(provider.models, query);
  const divider = shown[0]?.recent ? shown.findIndex((model) => !model.recent) : -1;
  const bulk = enabledModelsBulkActions(view, shown);
  const filtered = shown.length !== provider.models.length;
  const busy = pendingScope !== null || pendingRows.size > 0;
  const bulkKey = `provider:${provider.id}`;
  // Why switches cannot move is visible text they point at: a tooltip never shows on a touch screen.
  const editable = view?.editable === true;
  const scopeNoteId = `${noteId}-scope`;
  const lastModelNoteId = `${noteId}-last`;
  const contextNoteId = `${noteId}-context`;
  const disableBlockedByLastModel = editable && !bulk.canDisable && bulk.disableRefs.length > 0;
  const showLastModelNote = disableBlockedByLastModel || (editable && shown.some((model) => isLastEnabledModel(view, model)));
  // A provider-wide action is resolved server-side so models the browser has
  // not seen yet follow it too; a filtered action names its rows explicitly.
  const runBulk = (enabled: boolean, refs: string[]) => {
    if (filtered) controller.setModels(bulkKey, refs, enabled);
    else controller.setProvider(provider.id, enabled);
  };

  return (
    <div className="enabled-models-section">
      <div className="enabled-models-header">
        <span className="enabled-models-title">{t("models.enabledSection")}</span>
        <span className="enabled-models-count">
          {t("models.enabledCount", { enabled: provider.enabledCount, total: provider.models.length })}
        </span>
        <ConfigButton
          size="small"
          disabled={busy || !bulk.canEnable}
          aria-describedby={editable ? undefined : scopeNoteId}
          onClick={() => runBulk(true, bulk.enableRefs)}
        >
          {filtered ? t("models.enableShown") : t("models.enableAll")}
        </ConfigButton>
        <ConfigButton
          size="small"
          disabled={busy || !bulk.canDisable}
          aria-describedby={!editable ? scopeNoteId : disableBlockedByLastModel ? lastModelNoteId : undefined}
          onClick={() => runBulk(false, bulk.disableRefs)}
        >
          {filtered ? t("models.disableShown") : t("models.disableAll")}
        </ConfigButton>
      </div>

      {!editable && view?.readOnlyReason && (
        <div id={scopeNoteId} className="enabled-models-note">{t(FAILURE_KEYS[view.readOnlyReason])}</div>
      )}
      {showLastModelNote && <div id={lastModelNoteId} className="enabled-models-note">{t("models.enabledLastModel")}</div>}
      {failure && (
        <div className="enabled-models-error">
          {failure.messageKey ? t(failure.messageKey) : failure.message}
        </div>
      )}

      {provider.models.length > 8 && (
        <input
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder={t("models.enabledFilterPlaceholder", { count: provider.models.length })}
          aria-label={t("models.enabledFilter")}
          className="enabled-models-filter"
        />
      )}
      {contextSettings && provider.models.length > 0 && <div id={contextNoteId} className="enabled-models-note">{t("models.contextOverrideHelp")}</div>}
      <div className="enabled-models-list">
        {shown.length === 0 ? (
          <div className="enabled-models-empty">{t("models.enabledNoMatches")}</div>
        ) : shown.map((model, index) => {
          const lastOne = isLastEnabledModel(view, model);
          const override = contextSettings?.overrides?.[model.id];
          const contextValue = override && typeof override === "object" && !Array.isArray(override)
            ? (override as Record<string, unknown>).contextWindow : undefined;
          const row = (
            <div className="enabled-models-row">
              <span className="enabled-models-row-text">
                <span className="enabled-models-row-name">
                  {model.name}
                  {model.isNew && <span className="enabled-models-new">{t("models.enabledNew")}</span>}
                  {model.roles?.map((role) => (
                    <span key={role.role} className="enabled-models-pin">
                      {role.auto ? t("models.autoRole", { role: role.label }) : role.label}
                    </span>
                  ))}
                </span>
                <code className="enabled-models-row-id">{model.id}</code>
              </span>
              {model.thinkingPin && (
                <span className="enabled-models-pin" title={t("models.enabledPinHint")}>
                  {model.thinkingPin}
                </span>
              )}
              {contextSettings && (
                <ModelContextWindow
                  modelName={model.name}
                  effective={model.contextWindow}
                  value={contextValue}
                  disabled={contextSettings.disabled}
                  describedBy={contextNoteId}
                  onChange={(value) => contextSettings.onChange(model.id, value)}
                />
              )}
              <ConfigSwitch
                checked={model.enabled}
                loading={pendingRows.has(model.ref)}
                disabled={pendingScope !== null || !view?.editable || lastOne}
                label={t("models.enabledToggle", { model: model.name })}
                describedBy={!editable ? scopeNoteId : lastOne ? lastModelNoteId : undefined}
                onChange={(checked) => controller.setModel(model.ref, checked)}
              />
            </div>
          );
          return (
            <Fragment key={model.ref}>
              {divider > 0 && (index === 0 || index === divider) && (
                <div className="enabled-models-group">
                  {t(index === 0 ? "models.rolesAndRecent" : "models.otherModels")}
                </div>
              )}
              {row}
            </Fragment>
          );
        })}
      </div>
    </div>
  );
}

/** Read-only list of a provider's non-chat models; omp keeps them out of the `enabledModels` scope. */
export function EnabledModelsOtherKinds({
  providerId,
  controller,
}: {
  providerId: string;
  controller: EnabledModelsController;
}) {
  const { t } = useI18n();
  const provider = controller.view?.runnerProviders.find((entry) => entry.id === providerId);
  if (!provider) return null;
  return (
    <div className="enabled-models-section is-other-kinds">
      <div className="enabled-models-header">
        <span className="enabled-models-title">{t("models.otherKindsSection")}</span>
        <span className="enabled-models-count">{provider.models.length}</span>
      </div>
      <div className="enabled-models-note">{t("models.otherKindsNote")}</div>
      <div className="enabled-models-list">
        {provider.models.map((model) => (
          <div key={model.ref} className="enabled-models-row">
            <span className="enabled-models-row-text">
              <span className="enabled-models-row-name">{model.name}</span>
              <code className="enabled-models-row-id">{model.id}</code>
            </span>
            <span className="enabled-models-pin">{model.kind}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
