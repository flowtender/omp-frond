"use client";

/** Settings › Agents detail: one agent's enabled switch, model, prewalk, advisor, request budget, service tier, compaction limit and account pool. */

import { useEffect, useState, type ReactNode } from "react";
import { useI18n } from "@/hooks/useI18n";
import type { AgentAccount, AgentModelChoice, AgentServiceTierChoice, AgentSettingsEntry, AgentTextProperty, ModelRoleScope } from "@/lib/api-types";
import { shortenPath } from "@/lib/display-path";
import { SearchableSelect, type SearchableSelectOption } from "./SearchableSelect";
import { ConfigButton, ConfigScopeTag, ConfigSectionTitle, ConfigSwitch } from "./SettingsUi";

/** What the agent panel offers its pickers, as `GET /api/agents` returns it. */
export interface AgentChoices {
  models: AgentModelChoice[];
  accounts: AgentAccount[];
  serviceTiers: AgentServiceTierChoice[];
  requestBudgetDefault: number;
}

/** Saves one property of the agent; the panel owns the request, so every row shares one busy state and error list. */
export type AgentWriter = (property: AgentTextProperty | "enabled" | "accountPool", value: unknown) => void;

function Row({ label, hint, scope, layer, busy, error, onClear, wide, children }: {
  label: string;
  hint: string;
  scope: ModelRoleScope;
  /** The layer that holds the value shown, when the agent has one. */
  layer?: ModelRoleScope;
  busy: boolean;
  error?: string;
  onClear?: () => void;
  /** The control takes a full line under the text. */
  wide?: boolean;
  children: ReactNode;
}) {
  const { t } = useI18n();
  // Only the layer being edited can be removed: in a project that is its own entry, so the global one applies; globally it resets to the agent's own definition.
  const clearable = onClear && layer === scope;
  const actions = (
    <>
      {scope === "project" && layer && <ConfigScopeTag scope={layer}>{t(layer === "project" ? "skills.scope.project" : "skills.scope.global")}</ConfigScopeTag>}
      {clearable && <ConfigButton size="small" variant="ghost" disabled={busy} onClick={onClear}>{scope === "project" ? t("skills.sources.useGlobal") : t("settingsHidden.reset")}</ConfigButton>}
    </>
  );
  return (
    <div className="config-setting-row">
      <div className="config-setting-text">
        <div className="agent-row-label">
          <div className="config-setting-label">{label}</div>
          {wide && <div className="agent-row-actions">{actions}</div>}
        </div>
        <div className="config-setting-hint">{hint}</div>
        {error && <div className="config-setting-error" role="alert">{error}</div>}
      </div>
      <div className={`config-setting-control${wide ? " is-wide" : ""}`}>
        {!wide && actions}
        {children}
      </div>
    </div>
  );
}

/** A text field saved when it loses focus or takes Enter, and put back to the saved text when nothing changed. */
function CommitInput({ value, label, placeholder, disabled, onCommit }: {
  value: string;
  label: string;
  placeholder?: string;
  disabled: boolean;
  onCommit: (text: string) => void;
}) {
  const [text, setText] = useState(value);
  useEffect(() => { setText(value); }, [value]);
  return (
    <input
      className="config-setting-input"
      aria-label={label}
      placeholder={placeholder}
      spellCheck={false}
      value={text}
      disabled={disabled}
      onChange={(event) => setText(event.target.value)}
      onBlur={() => { if (text.trim() === value) setText(value); else onCommit(text); }}
      onKeyDown={(event) => { if (event.key === "Enter") event.currentTarget.blur(); }}
    />
  );
}

/** A model picker beside a field for a pattern list, the two ways omp's `/agents` hub sets a model; `specials` add on and off for prewalk and advisor. */
function ModelPatternControl({ label, value, unsetLabel, specials = [], models, disabled, onSave }: {
  label: string;
  value: string;
  unsetLabel: string;
  specials?: readonly SearchableSelectOption[];
  models: readonly AgentModelChoice[];
  disabled: boolean;
  onSave: (text: string) => void;
}) {
  const { t } = useI18n();
  const known = value === "" || specials.some((special) => special.value === value) || models.some((model) => model.selector === value);
  const options: SearchableSelectOption[] = [
    { value: "", label: unsetLabel },
    ...specials,
    ...models.map((model) => ({ value: model.selector, label: `${model.name} — ${model.provider}`, searchText: model.selector })),
    ...known ? [] : [{ value, label: value }],
  ];
  return (
    <div className="agent-pattern-control">
      <SearchableSelect value={value} options={options} disabled={disabled} ariaLabel={label} onChange={onSave} />
      <CommitInput value={value} label={`${label} — ${t("agents.pattern")}`} placeholder={t("agents.patternPlaceholder")} disabled={disabled} onCommit={onSave} />
    </div>
  );
}

function AccountPool({ agent, accounts, scope, busy, onChange }: {
  agent: AgentSettingsEntry;
  accounts: readonly AgentAccount[];
  scope: ModelRoleScope;
  busy: boolean;
  onChange: (provider: string, keys: string[]) => void;
}) {
  const { t } = useI18n();
  const providers = [...new Set([...accounts.map((account) => account.provider), ...Object.keys(agent.accountPools)])].sort();
  if (providers.length === 0) return <div className="config-setting-hint">{t("agents.noAccounts")}</div>;
  return (
    <div className="agent-account-pool">
      {providers.map((provider) => {
        const pool = agent.accountPools[provider];
        const keys = pool?.keys ?? [];
        const stored = accounts.filter((account) => account.provider === provider);
        const listed = new Set(stored.map((account) => account.identityKey));
        const choices = [
          ...stored.map((account) => ({ key: account.identityKey, orgName: account.orgName, stored: true })),
          ...keys.filter((key) => !listed.has(key)).map((key) => ({ key, orgName: undefined, stored: false })),
        ];
        return (
          <fieldset key={provider} className="agent-account-provider" disabled={busy}>
            <legend>
              <span>{provider}</span>
              {scope === "project" && pool && <ConfigScopeTag scope={pool.layer}>{t(pool.layer === "project" ? "skills.scope.project" : "skills.scope.global")}</ConfigScopeTag>}
              {pool && pool.layer === scope && <ConfigButton size="small" variant="ghost" disabled={busy} onClick={() => onChange(provider, [])}>{scope === "project" ? t("skills.sources.useGlobal") : t("agents.anyAccount")}</ConfigButton>}
            </legend>
            {choices.map(({ key, orgName, stored: isStored }) => (
              <label key={key} className="agent-account-option">
                <input
                  type="checkbox"
                  checked={keys.includes(key)}
                  onChange={(event) => onChange(provider, event.target.checked ? [...keys, key] : keys.filter((existing) => existing !== key))}
                />
                <code>{key}</code>
                {orgName && <span className="agent-account-note">{orgName}</span>}
                {!isStored && <span className="agent-account-note is-warning">{t("agents.accountNotStored")}</span>}
              </label>
            ))}
          </fieldset>
        );
      })}
    </div>
  );
}

export function AgentDetail({ agent, scope, choices, busy, errors, onWrite }: {
  agent: AgentSettingsEntry;
  scope: ModelRoleScope;
  choices: AgentChoices;
  busy: boolean;
  /** Messages by property: the SDK's own text for a value it rejected. */
  errors: Partial<Record<string, string>>;
  onWrite: AgentWriter;
}) {
  const { t } = useI18n();
  const text = (property: AgentTextProperty) => agent.values[property]?.text ?? "";
  const modes: SearchableSelectOption[] = [
    { value: "on", label: t("agents.modeOn") },
    { value: "off", label: t("agents.modeOff") },
  ];
  const definition = (value: string | undefined) => (value ? <div className="config-setting-hint">{t("agents.definition", { value })}</div> : null);
  const projectEnabled = scope === "project";

  const textRow = (property: AgentTextProperty, label: string, hint: string, control: ReactNode, extra?: ReactNode, wide = true) => (
    <Row key={property} label={label} hint={hint} scope={scope} layer={agent.values[property]?.layer} busy={busy} error={errors[property]} onClear={() => onWrite(property, "")} wide={wide}>
      {control}
      {extra}
    </Row>
  );

  return (
    <>
      <div className="agent-head">
        <div className="agent-title">
          <span className="config-detail-title">{agent.name}</span>
          <ConfigScopeTag scope={agent.source}>{t(`agents.source.${agent.source}`)}</ConfigScopeTag>
        </div>
        {agent.description && <p className="config-setting-hint">{agent.description}</p>}
        {agent.filePath && <code className="agent-file">{shortenPath(agent.filePath)}</code>}
      </div>

      <Row
        label={t("agents.enabled")}
        hint={projectEnabled ? t(agent.disabledLayer === "project" ? "agents.enabledProjectList" : "agents.enabledGlobalOnly") : t("agents.enabledHint")}
        scope={scope}
        busy={busy}
        error={errors.enabled}
      >
        <ConfigSwitch checked={!agent.disabled} label={t("agents.enabled")} disabled={busy || projectEnabled} onChange={(checked) => onWrite("enabled", checked)} />
      </Row>

      <ConfigSectionTitle>{t("agents.models")}</ConfigSectionTitle>
      {textRow(
        "model",
        t("agents.model"),
        t("agents.modelHint"),
        <ModelPatternControl label={t("agents.model")} value={text("model")} unsetLabel={t("agents.modelAuto")} models={choices.models} disabled={busy} onSave={(value) => onWrite("model", value)} />,
        definition(agent.defaults.model),
      )}
      {textRow(
        "prewalk",
        t("agents.prewalk"),
        t("agents.prewalkHint"),
        <ModelPatternControl label={t("agents.prewalk")} value={text("prewalk")} unsetLabel={t("agents.modeDefault")} specials={modes} models={choices.models} disabled={busy} onSave={(value) => onWrite("prewalk", value)} />,
        definition(agent.defaults.prewalk),
      )}
      {textRow(
        "prewalkAuto",
        t("agents.prewalkAuto"),
        t("agents.prewalkAutoHint"),
        <ModelPatternControl label={t("agents.prewalkAuto")} value={text("prewalkAuto")} unsetLabel={t("agents.modeDefault")} specials={modes} models={choices.models} disabled={busy} onSave={(value) => onWrite("prewalkAuto", value)} />,
      )}
      {textRow(
        "advisor",
        t("agents.advisor"),
        t("agents.advisorHint"),
        <ModelPatternControl label={t("agents.advisor")} value={text("advisor")} unsetLabel={t("agents.modeDefault")} specials={modes} models={choices.models} disabled={busy} onSave={(value) => onWrite("advisor", value)} />,
        definition(agent.defaults.advisor),
      )}

      <ConfigSectionTitle>{t("agents.limits")}</ConfigSectionTitle>
      {textRow(
        "requestBudget",
        t("agents.requestBudget"),
        t("agents.requestBudgetHint"),
        <CommitInput value={text("requestBudget")} label={t("agents.requestBudget")} placeholder={t("agents.requestBudgetPlaceholder", { count: String(choices.requestBudgetDefault) })} disabled={busy} onCommit={(value) => onWrite("requestBudget", value)} />,
        undefined,
        false,
      )}
      {textRow(
        "serviceTier",
        t("agents.serviceTier"),
        t("agents.serviceTierHint"),
        <SearchableSelect
          value={text("serviceTier")}
          disabled={busy}
          ariaLabel={t("agents.serviceTier")}
          style={{ flex: "1 1 160px", minWidth: 140 }}
          options={[
            { value: "", label: t("agents.serviceTierUnset") },
            ...choices.serviceTiers.map((tier) => ({ value: tier.value, label: tier.label, description: tier.description })),
            ...text("serviceTier") && !choices.serviceTiers.some((tier) => tier.value === text("serviceTier")) ? [{ value: text("serviceTier"), label: text("serviceTier") }] : [],
          ]}
          onChange={(value) => onWrite("serviceTier", value)}
        />,
        undefined,
        false,
      )}
      {textRow(
        "compactionLimit",
        t("agents.compactionLimit"),
        t("agents.compactionLimitHint"),
        <CommitInput value={text("compactionLimit")} label={t("agents.compactionLimit")} placeholder={t("agents.compactionLimitPlaceholder")} disabled={busy} onCommit={(value) => onWrite("compactionLimit", value)} />,
        undefined,
        false,
      )}

      <ConfigSectionTitle>{t("agents.accounts")}</ConfigSectionTitle>
      <div className="config-setting-hint">{t("agents.accountPoolHint")}</div>
      {errors.accountPool && <div className="config-setting-error" role="alert">{errors.accountPool}</div>}
      <AccountPool agent={agent} accounts={choices.accounts} scope={scope} busy={busy} onChange={(provider, keys) => onWrite("accountPool", { provider, keys })} />
    </>
  );
}
