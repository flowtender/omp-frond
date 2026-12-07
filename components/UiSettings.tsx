"use client";

/** Renders browser settings for appearance, animations, input, tool display, notifications, and language. */

import { useEffect, useMemo, useState, type ReactNode } from "react";
import { useI18n } from "@/hooks/useI18n";
import {
  CHAT_CONTENT_WIDTH_DEFAULT,
  CHAT_CONTENT_WIDTH_MAX,
  CHAT_CONTENT_WIDTH_MIN,
  CHAT_CONTENT_FONT_SIZE_DEFAULT,
  CHAT_CONTENT_FONT_SIZE_MAX,
  CHAT_CONTENT_FONT_SIZE_MIN,
  useChatAppearance,
} from "@/hooks/useChatAppearance";
import {
  CARD_GLOW_STYLES, CHAT_ANIMATION_DURATION_MAX_MS, CHAT_ANIMATION_DURATION_MIN_MS,
  setCardGlowStyle, setChatAnimationDuration, setChatAnimations, useCardGlowStyle, useChatAnimationDuration, useChatAnimationsPreference,
} from "@/hooks/useChatAnimations";
import { DOCK_PLACEMENTS, setDockPlacement, useDockPlacement } from "@/hooks/useDockPlacement";
import { useEnterSendMode, setEnterSendMode } from "@/hooks/useEnterSendMode";
import { useChatScrollMode, setChatScrollMode } from "@/hooks/useChatScrollMode";
import { useStickyPrompt, setStickyPrompt } from "@/hooks/useStickyPrompt";
import { useShowCostWithUsage, setShowCostWithUsage } from "@/hooks/useShowCostWithUsage";
import { setUsageDisplaySettings, USAGE_PLACEMENTS, USAGE_STYLES, useUsageDisplaySettings, type UsageDisplaySettings } from "@/hooks/useUsageDisplay";
import { useProviderUsage } from "@/hooks/useProviderUsage";
import { setCombineTokenInput, setTokenDisplay, TOKEN_DISPLAY_MODES, useCombineTokenInput, useTokenDisplay } from "@/hooks/useTokenDisplay";
import { useFilesPlacement, setFilesPlacement } from "@/hooks/useFilesPlacement";
import { headerLanguageSwitch, headerThemeSwitch } from "@/hooks/useHeaderControls";
import { setPromptCacheIndicatorSettings, usePromptCacheIndicatorSettings } from "@/hooks/usePromptCacheIndicator";
import { setSessionEventNoticeSettings, useSessionEventNoticeSettings } from "@/hooks/useSessionEventNotices";
import { SESSION_EVENT_NOTICE_KINDS } from "@/lib/session-event-notice-settings";
import { MAX_INFERRED_CACHE_TIMEOUT_MINUTES, type PromptCacheIndicatorSource, type PromptCacheIndicatorStyle } from "@/lib/prompt-cache-shared";
import { setAllToolExpansionPreferences, setExpansionPreference, setToolExpansionPreference, useExpansionPreference, useToolExpansionPreference, useToolExpansionPreferences, type ExpansionKind, type ExpansionMode } from "@/lib/expansion-preference";
import type { ToolEntry } from "@/lib/omp-types";
import { ThinkingIcon } from "./ThinkingIcon";
import { ToolBlockIcon } from "./ToolBlockIcon";
import { CollapseBracesIcon, RecycleIcon } from "./SettingsIcons";
import { setToolDisplayPreference, useToolDisplayPreference, type ToolDisplayPreference } from "@/hooks/useToolDisplayPreference";
import { setPythonFormatSettings, useInstalledPythonFormatters, usePythonFormatSettings } from "@/hooks/usePythonFormat";
import { PYTHON_FORMATTERS, type InstalledPythonFormatters, type PythonFormatterChoice } from "@/lib/python-format-shared";
import { setupPushSubscription } from "@/lib/push-client";
import { ConfigSlider } from "./ConfigSlider";
import { ConfigButton, ConfigSwitch } from "./SettingsUi";
import { FontSettings } from "./FontSettings";

const PROMPT_CACHE_SOURCES: { value: PromptCacheIndicatorSource; label: string }[] = [
  { value: "off", label: "settings.promptCacheSourceOff" },
  { value: "live", label: "settings.promptCacheSourceLive" },
  { value: "inferred", label: "settings.promptCacheSourceInferred" },
];

const PROMPT_CACHE_STYLES: { value: PromptCacheIndicatorStyle; label: string }[] = [
  { value: "terminal", label: "settings.promptCacheStyleTerminal" },
  { value: "gradient", label: "settings.promptCacheStyleGradient" },
];

const TOOL_EXPANSION_MODES: ExpansionMode[] = ["failed", "expanded", "collapsed", "icon"];

function ExpansionRow({ name, icon, label, modes, value, onSelect, leading }: {
  name: string;
  icon: ReactNode;
  label: string;
  modes: ExpansionMode[];
  /** Null leaves every mode unselected. */
  value: ExpansionMode | null;
  onSelect: (mode: ExpansionMode) => void;
  leading?: ReactNode;
}) {
  const { t } = useI18n();
  return (
    <div className="settings-chat-option settings-chat-switch-option settings-expansion-option" role="radiogroup" aria-label={label}>
      <span className="settings-expansion-label">
        {leading}
        {icon}
        <span>{label}</span>
      </span>
      <div className="settings-send-mode-options">
        {modes.map((mode) => (
          <label key={mode} className="settings-send-mode-option">
            <input type="radio" name={`expansion-${name}`} value={mode} checked={value === mode} onChange={() => onSelect(mode)} className="sr-only" />
            <span className="settings-send-mode-label">{t(`settings.expansionMode.${mode}`)}</span>
          </label>
        ))}
      </div>
    </div>
  );
}

function ExpansionSetting({ kind, label, modes, icon }: { kind: ExpansionKind; label: string; modes: ExpansionMode[]; icon: ReactNode }) {
  const { t } = useI18n();
  const value = useExpansionPreference(kind);
  return <ExpansionRow name={kind} icon={icon} label={t(label)} modes={modes} value={value} onSelect={(mode) => setExpansionPreference(kind, mode)} />;
}

function UsageDisplaySetting<K extends Exclude<keyof UsageDisplaySettings, "pinnedProviders">>({ field, options }: { field: K; options: readonly UsageDisplaySettings[K][] }) {
  const { t } = useI18n();
  const value = useUsageDisplaySettings()[field];
  return (
    <div className="settings-chat-option settings-chat-switch-option" role="radiogroup" aria-label={t(`settings.usageDisplay.${field}`)}>
      <span>{t(`settings.usageDisplay.${field}`)}</span>
      <div className="settings-send-mode-options">
        {options.map((option) => (
          <label key={option} className="settings-send-mode-option">
            <input type="radio" name={`usage-display-${field}`} value={option} checked={value === option}
              onChange={() => setUsageDisplaySettings({ [field]: option } as Partial<UsageDisplaySettings>)} className="sr-only" />
            <span className="settings-send-mode-label">{t(`settings.usageDisplay.option.${option}`)}</span>
          </label>
        ))}
      </div>
    </div>
  );
}

/** Toggles for every provider that reports a quota, and any already pinned, whose usage stays shown beside the active model's. */
function PinnedProvidersSetting() {
  const { t } = useI18n();
  const { pinnedProviders } = useUsageDisplaySettings();
  const { others } = useProviderUsage(null, undefined);
  const providers = [...new Set([...others.map((usage) => usage.provider), ...pinnedProviders])].sort();
  if (providers.length === 0) return null;
  return (
    <div className="settings-chat-option settings-chat-switch-option" role="group" aria-label={t("settings.usageDisplay.pinnedProviders")}>
      <span>{t("settings.usageDisplay.pinnedProviders")}</span>
      <div className="settings-send-mode-options">
        {providers.map((provider) => (
          <label key={provider} className="settings-send-mode-option">
            <input type="checkbox" checked={pinnedProviders.includes(provider)} className="sr-only"
              onChange={(event) => setUsageDisplaySettings({
                pinnedProviders: event.target.checked ? [...pinnedProviders, provider] : pinnedProviders.filter((pinned) => pinned !== provider),
              })} />
            <span className="settings-send-mode-label">{provider}</span>
          </label>
        ))}
      </div>
    </div>
  );
}

function ToolExpansionRow({ toolName }: { toolName: string }) {
  const value = useToolExpansionPreference(toolName);
  return <ExpansionRow name={`tool-${toolName}`} icon={<ToolBlockIcon toolName={toolName} isError={false} />} label={toolName} modes={TOOL_EXPANSION_MODES} value={value} onSelect={(mode) => setToolExpansionPreference(toolName, mode)} />;
}

/** The "all tools" row stays visible; its caret shows a row per loaded tool. */
function ToolExpansionSettings({ tools: sessionTools }: { tools: ToolEntry[] | null | undefined }) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const [sessionlessTools, setSessionlessTools] = useState<ToolEntry[] | null>(null);
  // Without a session's tool list, show what omp offers before one exists.
  useEffect(() => {
    if (sessionTools) return;
    const controller = new AbortController();
    fetch("/api/tools", { signal: controller.signal })
      .then((response) => (response.ok ? response.json() : null))
      .then((data: { tools?: ToolEntry[] } | null) => setSessionlessTools(data?.tools ?? null))
      .catch(() => {});
    return () => controller.abort();
  }, [sessionTools]);
  const tools = sessionTools ?? sessionlessTools;
  const names = useMemo(() => (tools ?? []).filter((tool) => tool.active).map((tool) => tool.name).sort(), [tools]);
  const modes = useToolExpansionPreferences(names);
  const fallback = useExpansionPreference("tools");
  const shared = modes.length === 0 ? fallback : modes.every((mode) => mode === modes[0]) ? modes[0] : null;
  const label = t("settings.expansionToolsAll");
  return (
    <>
      <ExpansionRow
        name="tools-all"
        icon={<ToolBlockIcon toolName="" isError={false} />}
        label={label}
        modes={TOOL_EXPANSION_MODES}
        value={shared}
        onSelect={setAllToolExpansionPreferences}
        leading={
          <button type="button" className="settings-expansion-toggle" aria-expanded={open} aria-label={t("settings.expansionToolsList")} onClick={() => setOpen(!open)}>
            <svg width="10" height="10" viewBox="0 0 10 10" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ transform: open ? "rotate(90deg)" : "none", transition: "transform 0.15s" }}>
              <polyline points="3.5 2 6.5 5 3.5 8" />
            </svg>
          </button>
        }
      />
      {open && (names.length === 0
        ? <p className="settings-general-description">{t("settings.expansionToolsNone")}</p>
        : <div className="settings-expansion-tools">{names.map((name) => <ToolExpansionRow key={name} toolName={name} />)}</div>)}
    </>
  );
}

function ToolDisplaySetting({ kind }: { kind: ToolDisplayPreference }) {
  const { t } = useI18n();
  const enabled = useToolDisplayPreference(kind);
  const label = t(`settings.toolDisplay.${kind}`);
  return <div className="settings-chat-option settings-chat-switch-option">
    <span>{label}</span>
    <ConfigSwitch checked={enabled} label={label} onChange={(next) => setToolDisplayPreference(kind, next)} />
  </div>;
}

function PythonFormatSetting({ installed }: { installed: InstalledPythonFormatters | null }) {
  const { t } = useI18n();
  const { enabled, formatter } = usePythonFormatSettings();
  const noneInstalled = installed !== null && !PYTHON_FORMATTERS.some((name) => installed[name]);
  const label = t("settings.pythonFormat");
  return <>
    <div className="settings-chat-option settings-chat-switch-option">
      <span>{label}</span>
      <ConfigSwitch
        checked={enabled}
        label={label}
        disabled={noneInstalled && !enabled}
        describedBy="settings-python-format-description"
        onChange={(next) => setPythonFormatSettings({ enabled: next })}
      />
    </div>
    <label className="settings-chat-option settings-chat-switch-option">
      <span>{t("settings.pythonFormatter")}</span>
      <select
        value={formatter}
        onChange={(event) => setPythonFormatSettings({ formatter: event.target.value as PythonFormatterChoice })}
        style={{ color: "var(--text)", background: "var(--bg)", border: "1px solid var(--border)", borderRadius: 6, padding: "4px 8px" }}
      >
        <option value="auto">{t("settings.pythonFormatterAuto")}</option>
        {PYTHON_FORMATTERS.map((name) => (
          <option key={name} value={name} disabled={installed !== null && !installed[name]}>{name}</option>
        ))}
      </select>
    </label>
  </>;
}

interface UiSettingsProps {
  quoteSelectionEnabled: boolean;
  onQuoteSelectionChange: (enabled: boolean) => void;
  /** The active session's tools, listed for per-tool expansion; null when no session is open. */
  tools: ToolEntry[] | null;
}

export function UiSettings({ quoteSelectionEnabled, onQuoteSelectionChange, tools }: UiSettingsProps) {
  const { locale, setLocale, supportedLocales, t } = useI18n();
  const { width: chatContentWidth, setWidth: setChatContentWidth, fontSize, setFontSize } = useChatAppearance();
  const chatAnimations = useChatAnimationsPreference();
  const animationDuration = useChatAnimationDuration();
  const cardGlow = useCardGlowStyle();
  const dockPlacement = useDockPlacement();
  const animationDurationLabel = new Intl.NumberFormat(locale, { style: "unit", unit: "second" }).format(animationDuration / 1000);
  const enterSendMode = useEnterSendMode();
  const chatScrollMode = useChatScrollMode();
  const stickyPrompt = useStickyPrompt();
  const showCostWithUsage = useShowCostWithUsage();
  const tokenDisplay = useTokenDisplay();
  const combineTokenInput = useCombineTokenInput();
  const filesPlacement = useFilesPlacement();
  const showThemeSwitch = headerThemeSwitch.useVisible();
  const showLanguageSwitch = headerLanguageSwitch.useVisible();
  const promptCacheIndicator = usePromptCacheIndicatorSettings();
  const sessionEventNotices = useSessionEventNoticeSettings();
  const installedPythonFormatters = useInstalledPythonFormatters();
  const [pushRegistering, setPushRegistering] = useState(false);
  const [pushStatus, setPushStatus] = useState<{ kind: "ok" | "error"; message: string } | null>(null);

  const registerPush = async () => {
    if (pushRegistering) return;
    setPushRegistering(true);
    setPushStatus(null);
    try {
      if (typeof window === "undefined" || !("Notification" in window)) {
        throw new Error("unsupported or not permitted");
      }
      const permission = Notification.permission === "default"
        ? await Notification.requestPermission()
        : Notification.permission;
      if (permission !== "granted") throw new Error("unsupported or not permitted");
      const ok = await setupPushSubscription(locale);
      if (!ok) throw new Error("unsupported or not permitted");
      setPushStatus({ kind: "ok", message: t("settings.pushRegistered") });
    } catch (cause) {
      setPushStatus({ kind: "error", message: `${t("settings.pushRegisterFailed")} ${cause instanceof Error ? cause.message : String(cause)}` });
    } finally {
      setPushRegistering(false);
    }
  };

  return (
    <div className="settings-general">
      <section className="settings-general-section">
        <h3 className="settings-general-heading">{t("settings.appearance")}</h3>
        <div className="settings-chat-options">
          <div className="settings-chat-option settings-chat-switch-option">
            <span>{t("settings.showHeaderThemeSwitch")}</span>
            <ConfigSwitch checked={showThemeSwitch} label={t("settings.showHeaderThemeSwitch")} onChange={headerThemeSwitch.setVisible} />
          </div>
          <div className="settings-chat-option settings-chat-switch-option">
            <span>{t("settings.showHeaderLanguageSwitch")}</span>
            <ConfigSwitch checked={showLanguageSwitch} label={t("settings.showHeaderLanguageSwitch")} onChange={headerLanguageSwitch.setVisible} />
          </div>
          <div className="settings-chat-option settings-chat-switch-option" role="radiogroup" aria-label={t("settings.tokenDisplay")}>
            <span>{t("settings.tokenDisplay")}</span>
            <div className="settings-send-mode-options">
              {TOKEN_DISPLAY_MODES.map((mode) => (
                <label key={mode} className="settings-send-mode-option">
                  <input type="radio" name="token-display" value={mode} checked={tokenDisplay === mode} onChange={() => setTokenDisplay(mode)} className="sr-only" />
                  <span className="settings-send-mode-label">{t(`settings.tokenDisplay.${mode}`)}</span>
                </label>
              ))}
            </div>
          </div>
          <div className="settings-chat-option settings-chat-switch-option">
            <span>{t("settings.combineTokenInput")}</span>
            <ConfigSwitch checked={combineTokenInput} label={t("settings.combineTokenInput")} onChange={setCombineTokenInput} />
          </div>
          <div className="settings-chat-option settings-chat-switch-option" role="radiogroup" aria-label={t("settings.promptCacheSource")}>
            <span>{t("settings.promptCacheSource")}</span>
            <div className="settings-send-mode-options">
              {PROMPT_CACHE_SOURCES.map((option) => (
                <label key={option.value} className="settings-send-mode-option">
                  <input
                    type="radio"
                    name="prompt-cache-source"
                    value={option.value}
                    checked={promptCacheIndicator.source === option.value}
                    onChange={() => setPromptCacheIndicatorSettings({ source: option.value })}
                    className="sr-only"
                  />
                  <span className="settings-send-mode-label">{t(option.label)}</span>
                </label>
              ))}
            </div>
          </div>
          <div className="settings-chat-option settings-chat-switch-option" role="radiogroup" aria-label={t("settings.promptCacheStyle")}>
            <span>{t("settings.promptCacheStyle")}</span>
            <div className="settings-send-mode-options">
              {PROMPT_CACHE_STYLES.map((option) => (
                <label key={option.value} className="settings-send-mode-option">
                  <input
                    type="radio"
                    name="prompt-cache-style"
                    value={option.value}
                    checked={promptCacheIndicator.style === option.value}
                    onChange={() => setPromptCacheIndicatorSettings({ style: option.value })}
                    className="sr-only"
                  />
                  <span className="settings-send-mode-label">{t(option.label)}</span>
                </label>
              ))}
            </div>
          </div>
          <div className="settings-chat-option settings-chat-switch-option">
            <span>{t("settings.promptCacheDistinguishInferred")}</span>
            <ConfigSwitch
              checked={promptCacheIndicator.distinguishInferred}
              label={t("settings.promptCacheDistinguishInferred")}
              describedBy="settings-prompt-cache-description"
              onChange={(distinguishInferred) => setPromptCacheIndicatorSettings({ distinguishInferred })}
            />
          </div>
          <label className="settings-chat-option settings-chat-switch-option">
            <span>{t("settings.promptCacheInferredTimeout")}</span>
            <input
              type="number"
              min={0}
              max={MAX_INFERRED_CACHE_TIMEOUT_MINUTES}
              value={promptCacheIndicator.inferredTimeoutMinutes || ""}
              placeholder={t("settings.promptCacheInferredTimeoutAuto")}
              aria-describedby="settings-prompt-cache-timeout-description"
              disabled={promptCacheIndicator.source === "off"}
              onChange={(event) => {
                const input = event.currentTarget;
                if (input.validity.valid) {
                  setPromptCacheIndicatorSettings({ inferredTimeoutMinutes: input.value === "" ? 0 : input.valueAsNumber });
                }
              }}
              style={{ color: "var(--text)", background: "var(--bg)", border: "1px solid var(--border)", borderRadius: 6, padding: "4px 8px", width: "7rem" }}
            />
          </label>
          <p id="settings-prompt-cache-timeout-description" className="settings-general-description">{t("settings.promptCacheInferredTimeoutDescription")}</p>
        </div>
        <p id="settings-prompt-cache-description" className="settings-general-description">{t("settings.promptCacheDescription")}</p>
        <div className="settings-chat-options">
          <div className="settings-chat-option settings-chat-switch-option">
            <span>{t("settings.sessionEventNotices")}</span>
          </div>
          {SESSION_EVENT_NOTICE_KINDS.map((kind) => (
            <div key={kind} className="settings-chat-option settings-chat-switch-option">
              <span>{t(`settings.sessionEventNotice.${kind}`)}</span>
              <ConfigSwitch
                checked={sessionEventNotices[kind]}
                label={t(`settings.sessionEventNotice.${kind}`)}
                describedBy="settings-session-event-notices-description"
                onChange={(shown) => setSessionEventNoticeSettings({ [kind]: shown })}
              />
            </div>
          ))}
        </div>
        <p id="settings-session-event-notices-description" className="settings-general-description">{t("settings.sessionEventNoticesDescription")}</p>
      </section>

      <section className="settings-general-section">
        <h3 className="settings-general-heading">{t("settings.animations")}</h3>
        <div className="settings-chat-options">
          <div className="settings-chat-option settings-chat-switch-option">
            <span>{t("settings.chatAnimations")}</span>
            <ConfigSwitch
              checked={chatAnimations}
              label={t("settings.chatAnimations")}
              describedBy="settings-chat-animations-description"
              onChange={setChatAnimations}
            />
          </div>
          <p id="settings-chat-animations-description" className="settings-general-description">{t("settings.chatAnimationsDescription")}</p>
          <div className="settings-chat-option settings-chat-range-option">
            <div className="settings-chat-range-header">
              <span>{t("settings.chatAnimationDuration")}</span>
              <output>{animationDurationLabel}</output>
            </div>
            <ConfigSlider
              label={t("settings.chatAnimationDuration")}
              min={CHAT_ANIMATION_DURATION_MIN_MS}
              max={CHAT_ANIMATION_DURATION_MAX_MS}
              step={100}
              value={animationDuration}
              valueText={animationDurationLabel}
              disabled={!chatAnimations}
              onChange={setChatAnimationDuration}
            />
          </div>
          <div className="settings-chat-option settings-chat-switch-option" role="radiogroup" aria-label={t("settings.cardGlow")}>
            <span>{t("settings.cardGlow")}</span>
            <div className="settings-send-mode-options">
              {CARD_GLOW_STYLES.map((style) => (
                <label key={style} className="settings-send-mode-option">
                  <input type="radio" name="card-glow" value={style} checked={cardGlow === style} disabled={!chatAnimations}
                    aria-describedby="settings-card-glow-description" onChange={() => setCardGlowStyle(style)} className="sr-only" />
                  <span className="settings-send-mode-label">{t(`settings.cardGlow.${style}`)}</span>
                </label>
              ))}
            </div>
          </div>
          <p id="settings-card-glow-description" className="settings-general-description">{t("settings.cardGlowDescription")}</p>
        </div>
      </section>

      <section className="settings-general-section">
        <h3 className="settings-general-heading">{t("settings.typography")}</h3>
        <p id="settings-typography-description" className="settings-general-description">{t("settings.fontDescription")}</p>
        <div className="settings-chat-options">
          <FontSettings />
          <div className="settings-chat-option settings-chat-range-option">
            <div className="settings-chat-range-header">
              <span>{t("settings.chatContentFontSize")}</span>
              <output>{fontSize}px</output>
              <ConfigButton
                variant="ghost"
                size="small"
                className="settings-chat-reset"
                title={t("settings.resetChatContentFontSize")}
                aria-label={t("settings.resetChatContentFontSize")}
                disabled={fontSize === CHAT_CONTENT_FONT_SIZE_DEFAULT}
                onClick={() => setFontSize(CHAT_CONTENT_FONT_SIZE_DEFAULT)}
              >
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8M3 3v5h5" />
                </svg>
              </ConfigButton>
            </div>
            <ConfigSlider
              label={t("settings.chatContentFontSize")}
              min={CHAT_CONTENT_FONT_SIZE_MIN}
              max={CHAT_CONTENT_FONT_SIZE_MAX}
              step={1}
              value={fontSize}
              valueText={`${fontSize}px`}
              onChange={setFontSize}
            />
          </div>
          <div className="settings-chat-option settings-chat-range-option">
            <div className="settings-chat-range-header">
              <span>{t("settings.chatContentWidth")}</span>
              <output>{chatContentWidth}px</output>
              <ConfigButton
                variant="ghost"
                size="small"
                className="settings-chat-reset"
                title={t("settings.resetChatContentWidth")}
                aria-label={t("settings.resetChatContentWidth")}
                disabled={chatContentWidth === CHAT_CONTENT_WIDTH_DEFAULT}
                onClick={() => setChatContentWidth(CHAT_CONTENT_WIDTH_DEFAULT)}
              >
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8M3 3v5h5" />
                </svg>
              </ConfigButton>
            </div>
            <ConfigSlider
              label={t("settings.chatContentWidth")}
              min={CHAT_CONTENT_WIDTH_MIN}
              max={CHAT_CONTENT_WIDTH_MAX}
              step={10}
              value={chatContentWidth}
              valueText={`${chatContentWidth}px`}
              onChange={setChatContentWidth}
            />
          </div>
          <div className="settings-chat-option settings-chat-switch-option" role="radiogroup" aria-label={t("settings.dockPlacement")}>
            <span>{t("settings.dockPlacement")}</span>
            <div className="settings-send-mode-options">
              {DOCK_PLACEMENTS.map((placement) => (
                <label key={placement} className="settings-send-mode-option">
                  <input type="radio" name="dock-placement" value={placement} checked={dockPlacement === placement}
                    aria-describedby="settings-dock-placement-description" onChange={() => setDockPlacement(placement)} className="sr-only" />
                  <span className="settings-send-mode-label">{t(`settings.dockPlacement.${placement}`)}</span>
                </label>
              ))}
            </div>
          </div>
          <p id="settings-dock-placement-description" className="settings-general-description">{t("settings.dockPlacementDescription")}</p>
        </div>
      </section>

      <section className="settings-general-section">
        <h3 className="settings-general-heading">{t("settings.chat")}</h3>
        <div className="settings-chat-options">
          <ExpansionSetting icon={<ThinkingIcon active={false} />} label="settings.expansionThinking" kind="thinking" modes={["collapsed", "expanded"]} />
          <ToolExpansionSettings tools={tools} />
          <ExpansionSetting icon={<CollapseBracesIcon />} label="settings.expansionProcess" kind="process" modes={["automatic", "collapsed", "expanded"]} />
          <ExpansionSetting icon={<RecycleIcon />} label="settings.expansionCompaction" kind="compaction" modes={["collapsed", "expanded"]} />
          <div className="settings-chat-option settings-chat-switch-option">
            <span>{t("settings.quoteSelection")}</span>
            <ConfigSwitch
              checked={quoteSelectionEnabled}
              label={t("settings.quoteSelection")}
              onChange={onQuoteSelectionChange}
            />
          </div>
          <div className="settings-chat-option settings-chat-switch-option" role="radiogroup" aria-label={t("settings.enterSendMode")}>
            <span>{t("settings.enterSendMode")}</span>
            <div className="settings-send-mode-options">
              <label className="settings-send-mode-option">
                <input
                  type="radio"
                  name="enter-send-mode"
                  value="enter"
                  checked={enterSendMode === "enter"}
                  onChange={() => setEnterSendMode("enter")}
                  className="sr-only"
                />
                <span className="settings-send-mode-label">{t("settings.enterSendModeEnter")}</span>
              </label>
              <label className="settings-send-mode-option">
                <input
                  type="radio"
                  name="enter-send-mode"
                  value="ctrlEnter"
                  checked={enterSendMode === "ctrlEnter"}
                  onChange={() => setEnterSendMode("ctrlEnter")}
                  className="sr-only"
                />
                <span className="settings-send-mode-label">{t("settings.enterSendModeCtrlEnter")}</span>
              </label>
            </div>
          </div>
          <div className="settings-chat-option settings-chat-switch-option">
            <span>{t("settings.chatScrollAnchor")}</span>
            <ConfigSwitch
              checked={chatScrollMode === "anchor"}
              label={t("settings.chatScrollAnchor")}
              describedBy="settings-chat-scroll-anchor-description"
              onChange={(enabled) => setChatScrollMode(enabled ? "anchor" : "follow")}
            />
          </div>
          <div className="settings-chat-option settings-chat-switch-option">
            <span>{t("settings.stickyPrompt")}</span>
            <ConfigSwitch
              checked={stickyPrompt}
              label={t("settings.stickyPrompt")}
              describedBy="settings-sticky-prompt-description"
              onChange={setStickyPrompt}
            />
          </div>
          <div className="settings-chat-option settings-chat-switch-option">
            <span>{t("settings.showCostWithUsage")}</span>
            <ConfigSwitch
              checked={showCostWithUsage}
              label={t("settings.showCostWithUsage")}
              describedBy="settings-show-cost-with-usage-description"
              onChange={setShowCostWithUsage}
            />
          </div>
          <UsageDisplaySetting field="usageStyle" options={USAGE_STYLES} />
          <UsageDisplaySetting field="usagePlacement" options={USAGE_PLACEMENTS} />
          <UsageDisplaySetting field="contextPlacement" options={USAGE_PLACEMENTS} />
          <PinnedProvidersSetting />
        </div>
        <p id="settings-chat-scroll-anchor-description" className="settings-general-description">{t("settings.chatScrollAnchorDescription")}</p>
        <p id="settings-sticky-prompt-description" className="settings-general-description">{t("settings.stickyPromptDescription")}</p>
        <p id="settings-show-cost-with-usage-description" className="settings-general-description">{t("settings.showCostWithUsageDescription")}</p>
        <p className="settings-general-description">{t("settings.usageDisplayDescription")}</p>
      </section>

      <section className="settings-general-section">
        <h3 className="settings-general-heading">{t("settings.toolDisplay")}</h3>
        <div className="settings-chat-options">
          <ToolDisplaySetting kind="compactJson" />
          <ToolDisplaySetting kind="readPreviews" />
          <ToolDisplaySetting kind="wideDiff" />
          <ToolDisplaySetting kind="unlimitedHeight" />
          <PythonFormatSetting installed={installedPythonFormatters} />
        </div>
        <p className="settings-general-description">{t("settings.toolDisplayDescription")}</p>
        <p id="settings-python-format-description" className="settings-general-description">
          {installedPythonFormatters !== null && !PYTHON_FORMATTERS.some((name) => installedPythonFormatters[name])
            ? t("settings.pythonFormatNoneInstalled")
            : t("settings.pythonFormatDescription")}
        </p>
      </section>

      <section className="settings-general-section">
        <h3 className="settings-general-heading">{t("settings.sidebar")}</h3>
        <div className="settings-chat-options">
          <div
            className="settings-chat-option settings-chat-switch-option"
            role="radiogroup"
            aria-label={t("settings.filesPlacement")}
            aria-describedby="settings-files-placement-description"
          >
            <span>{t("settings.filesPlacement")}</span>
            <div className="settings-send-mode-options">
              <label className="settings-send-mode-option">
                <input
                  type="radio"
                  name="files-placement"
                  value="below"
                  checked={filesPlacement === "below"}
                  onChange={() => setFilesPlacement("below")}
                  className="sr-only"
                />
                <span className="settings-send-mode-label">{t("settings.filesPlacementBelow")}</span>
              </label>
              <label className="settings-send-mode-option">
                <input
                  type="radio"
                  name="files-placement"
                  value="tab"
                  checked={filesPlacement === "tab"}
                  onChange={() => setFilesPlacement("tab")}
                  className="sr-only"
                />
                <span className="settings-send-mode-label">{t("settings.filesPlacementTab")}</span>
              </label>
            </div>
          </div>
        </div>
        <p id="settings-files-placement-description" className="settings-general-description">{t("settings.filesPlacementDescription")}</p>
      </section>

      <section className="settings-general-section">
        <h3 className="settings-general-heading">{t("settings.pushPermission")}</h3>
        <p className="settings-general-description">{t("settings.pushPermissionDescription")}</p>
        <div className="settings-shell-option">
          <span>{t("settings.pushPermission")}</span>
          <button
            type="button"
            className="config-button config-button-small config-button-secondary"
            disabled={pushRegistering}
            onClick={() => void registerPush()}
          >
            {pushRegistering ? t("settings.pushRegisterLoading") : t("settings.pushRegister")}
          </button>
        </div>
        {pushStatus && (
          <p
            role="status"
            className="settings-general-error"
            style={pushStatus.kind === "ok" ? { color: "var(--accent)" } : undefined}
          >
            {pushStatus.message}
          </p>
        )}
      </section>

      <section className="settings-general-section">
        <h3 className="settings-general-heading">{t("common.language")}</h3>
        <div role="radiogroup" aria-label={t("common.language")} className="settings-language-options">
          {supportedLocales.map((plugin) => {
            const selected = locale === plugin.id;
            return (
              <button
                key={plugin.id}
                type="button"
                role="radio"
                aria-checked={selected}
                onClick={() => setLocale(plugin.id as typeof locale)}
                className="settings-language-option"
              >
                <span className="settings-language-radio">
                  {selected && <span className="settings-language-radio-dot" />}
                </span>
                <span className="settings-language-label">{plugin.label}</span>
                <span className="settings-language-code">{plugin.id}</span>
              </button>
            );
          })}
        </div>
      </section>
    </div>
  );
}
