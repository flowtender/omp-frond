"use client";

/** Renders the interface and monospace font priority lists, each with a weight slider and reset button, for the Fonts & layout settings section. */

import { useI18n } from "@/hooks/useI18n";
import { useFontPreferences } from "@/hooks/useFontPreferences";
import { FONT_WEIGHT_DEFAULT, FONT_WEIGHT_OPTIONS } from "@/lib/font-preferences";
import { ConfigSlider } from "./ConfigSlider";
import { ConfigButton } from "./SettingsUi";
import { FontListEditor } from "./FontListEditor";

const FONT_FIELDS = [
  { kind: "ui", label: "settings.uiFontFamily", placeholder: "settings.uiFontPlaceholder", reset: "settings.resetUiFont", weightLabel: "settings.uiFontWeight" },
  { kind: "mono", label: "settings.monoFontFamily", placeholder: "settings.monoFontPlaceholder", reset: "settings.resetMonoFont", weightLabel: "settings.monoFontWeight" },
] as const;

/**
 * Rows for the Fonts & layout section, shaped like the size and width rows below:
 * label, weight name (Light, Regular, …) and reset in the header line, the font list under it, then the weight slider.
 * Each chip is drawn in the font it names, so the list doubles as the preview.
 */
export function FontSettings() {
  const { t } = useI18n();
  const fonts = useFontPreferences();

  // One grid for both rows, so the weight names and reset buttons line up whatever the labels' widths.
  return <div className="settings-font-rows">{FONT_FIELDS.map(({ kind, label, placeholder, reset, weightLabel }) => {
    const weight = fonts[`${kind}Weight`];
    const weightIndex = FONT_WEIGHT_OPTIONS.findIndex((option) => option.value === weight);
    return (
      <div key={kind} className="settings-chat-option settings-chat-range-option settings-font-row">
        <div className="settings-chat-range-header settings-font-header">
          <label htmlFor={`settings-font-${kind}`}>{t(label)}</label>
          <output title={`${t(weightLabel)}: ${weight}`}>{t(FONT_WEIGHT_OPTIONS[weightIndex].label)}</output>
          <ConfigButton
            variant="ghost"
            size="small"
            className="settings-chat-reset"
            title={t(reset)}
            aria-label={t(reset)}
            disabled={!fonts[kind] && weight === FONT_WEIGHT_DEFAULT}
            onClick={() => fonts.resetFontPreference(kind)}
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8M3 3v5h5" />
            </svg>
          </ConfigButton>
        </div>
        <FontListEditor
          kind={kind}
          value={fonts[kind]}
          inputId={`settings-font-${kind}`}
          emptyText={t(placeholder)}
          onChange={(value) => fonts.setFontPreference(kind, value)}
        />
        <ConfigSlider
          label={t(weightLabel)}
          min={FONT_WEIGHT_OPTIONS[0].value}
          max={FONT_WEIGHT_OPTIONS[FONT_WEIGHT_OPTIONS.length - 1].value}
          step={100}
          value={weight}
          valueText={`${weight} ${t(FONT_WEIGHT_OPTIONS[weightIndex].label)}`}
          onChange={(value) => fonts.setFontWeight(kind, value)}
        />
      </div>
    );
  })}</div>;
}
