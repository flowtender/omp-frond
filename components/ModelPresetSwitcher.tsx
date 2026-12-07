"use client";

/** Composer widget that names the model, role and reasoning level a chat runs on, and edits the chat's model roles, active role and reasoning together from one popup. */

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { ModelPresetView, ModelRoleAssignment } from "@/lib/api-types";
import type { ProviderUsageOverview } from "@/lib/provider-usage-types";
import { useI18n } from "@/hooks/useI18n";
import { useIsMobile } from "@/hooks/useIsMobile";
import { usePopupPlacement } from "@/hooks/usePopupPlacement";
import {
  asThinkingChoice,
  buildApplication,
  buildRoleRows,
  NO_PENDING,
  type ChatRolesSnapshot,
  type PendingRoles,
  type RoleApplication,
  type RoleEditContext,
} from "@/lib/model-role-edits";
import { popupOffset } from "@/lib/popup-placement";
import { ModelIcons, ModelRoleEditor, modelDisplayName, THINKING_LEVEL_DESC_KEYS } from "./ModelRoleEditor";
import type { ModelOption } from "./ModelOptionList";
import { RoleTag } from "./RoleTag";
import { ThinkingGlyph } from "./ThinkingGlyph";

/** Distance kept between a phone popup and the screen's edge. */
const PHONE_EDGE_PX = 8;

/**
 * The composer's one control for model, role and reasoning. Closed it shows the
 * model of the chat's active role, the role's tag and its reasoning glyph; open
 * it lists every role's current and pending model and level beside the model
 * presets, and applies the pending changes together.
 */
export function ModelPresetSwitcher({
  presets, views, snapshot, activeRole, model, thinkingLevel, effectiveThinkingLevel, modelOptions, modelThinkingLevels,
  defaultModel, onSetDefaultModel, disabled, busy, onApply, openRequest, providerUsage,
}: {
  presets: ModelPresetView[];
  /** The roles the chat runs on, resolved. */
  views: ModelRoleAssignment[];
  /** The roles pinned to the chat, or null while it follows the global roles. */
  snapshot: ChatRolesSnapshot | null;
  activeRole: string;
  /** What the active role runs now. */
  model: { provider: string; modelId: string } | null;
  thinkingLevel?: string;
  /** The effort `auto` resolved to, when the level is `auto`. */
  effectiveThinkingLevel?: string;
  modelOptions: ModelOption[];
  modelThinkingLevels: Record<string, string[]>;
  defaultModel?: { provider: string; modelId: string } | null;
  onSetDefaultModel?: (provider: string, modelId: string) => void;
  disabled: boolean;
  /** A switch is in flight. */
  busy: boolean;
  /** Applies the pending changes; false when nothing was applied and they should stay. */
  onApply: (application: RoleApplication) => Promise<boolean>;
  /** Opens the popup each time it grows, as the `/model` command asks. */
  openRequest: number;
  /** Subscription usage the model list shows beside each provider. */
  providerUsage?: ProviderUsageOverview;
}) {
  const { t } = useI18n();
  const isMobile = useIsMobile();
  const [open, setOpen] = useState(false);
  const [applying, setApplying] = useState(false);
  const [shift, setShift] = useState(0);
  const ref = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const seenOpenRequest = useRef(openRequest);
  const placement = usePopupPlacement(ref, open, { viewportFraction: 0.7, cap: 520 });
  const inactive = disabled || busy;

  const level = asThinkingChoice(thinkingLevel) ?? "auto";
  const rows = buildRoleRows(views, { role: activeRole, cell: model ? { ...model, level } : null });
  const ctx: RoleEditContext = { views, rows, snapshot, presets, activeRole };

  // Pending changes belong to the chat state they were made against.
  const baseKey = JSON.stringify([snapshot, activeRole, model, level]);
  const [pendingState, setPendingState] = useState<{ key: string; value: PendingRoles }>({ key: baseKey, value: NO_PENDING });
  const pending = pendingState.key === baseKey ? pendingState.value : NO_PENDING;
  const setPending = (value: PendingRoles) => setPendingState({ key: baseKey, value });

  useEffect(() => {
    if (!open) return;
    const closeOnOutsideMouseDown = (event: MouseEvent) => {
      if (ref.current && !ref.current.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", closeOnOutsideMouseDown);
    return () => document.removeEventListener("mousedown", closeOnOutsideMouseDown);
  }, [open]);

  useEffect(() => {
    if (inactive) setOpen(false);
  }, [inactive]);

  useEffect(() => {
    if (openRequest === seenOpenRequest.current) return;
    seenOpenRequest.current = openRequest;
    setOpen(true);
    buttonRef.current?.focus();
  }, [openRequest]);

  // A phone's popup spans the screen, whichever way the button sits in the row.
  useLayoutEffect(() => {
    setShift(open && isMobile && ref.current ? PHONE_EDGE_PX - ref.current.getBoundingClientRect().left : 0);
  }, [open, isMobile]);

  const activeView = views.find((view) => view.role === activeRole);
  const tag = activeView?.tag ?? activeRole.toUpperCase();
  const modelName = model ? modelDisplayName(modelOptions, model) : modelOptions.length > 0 ? t("modelWidget.selectModel") : t("modelWidget.noModels");
  const levelLabel = level === "auto" && effectiveThinkingLevel ? `${t(THINKING_LEVEL_DESC_KEYS.auto)} (${effectiveThinkingLevel})` : t(THINKING_LEVEL_DESC_KEYS[level]);
  const title = `${activeView?.name ?? activeRole} · ${modelName} · ${levelLabel}`;

  const apply = async () => {
    const application = buildApplication(ctx, pending);
    if (!application?.activeCell) return;
    setApplying(true);
    try {
      if (await onApply(application)) {
        setPendingState({ key: baseKey, value: NO_PENDING });
        setOpen(false);
      }
    } finally {
      setApplying(false);
    }
  };

  return (
    <div
      ref={ref}
      style={{ position: "relative", minWidth: 0, flexShrink: 1, maxWidth: isMobile ? undefined : 340 }}
      onKeyDown={(event) => {
        if (event.key !== "Escape" || !open) return;
        event.preventDefault();
        event.stopPropagation();
        setOpen(false);
      }}
    >
      <button
        ref={buttonRef}
        type="button"
        className="chat-model-trigger"
        onClick={() => setOpen((value) => !value)}
        disabled={inactive}
        title={title}
        aria-label={`${t("modelWidget.title")}: ${title}`}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-busy={busy || undefined}
        style={{
          display: "flex", alignItems: "center", gap: 6,
          justifyContent: isMobile ? "flex-start" : undefined,
          padding: isMobile ? "8px 10px" : "8px 12px",
          height: 32,
          maxWidth: "100%",
          overflow: "hidden",
          background: open ? "var(--bg-hover)" : "none",
          border: "none",
          borderRadius: 9,
          color: "var(--text-muted)",
          cursor: inactive ? "not-allowed" : "pointer",
          fontSize: 12,
          opacity: inactive ? "var(--model-widget-locked-opacity, 0.5)" : 1,
          transition: "background 0.12s, color 0.12s",
        }}
        onMouseEnter={(event) => {
          if (inactive) return;
          event.currentTarget.style.background = "var(--bg-hover)";
          event.currentTarget.style.color = "var(--text)";
        }}
        onMouseLeave={(event) => {
          event.currentTarget.style.background = open ? "var(--bg-hover)" : "none";
          event.currentTarget.style.color = "var(--text-muted)";
        }}
      >
        {busy ? (
          <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" style={{ animation: "spin 0.8s linear infinite", flexShrink: 0 }} aria-hidden="true">
            <path d="M21 12a9 9 0 1 1-2.64-6.36" />
          </svg>
        ) : model ? (
          <ModelIcons provider={model.provider} modelId={model.modelId} size={13} />
        ) : null}
        <span className="chat-composer-value" style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
          {modelName}
        </span>
        <RoleTag tag={tag} color={activeView?.color} title={activeView?.name ?? activeRole} shortenable />
        <ThinkingGlyph level={level} size={13} />
      </button>
      {open && (
        <div
          role="dialog"
          aria-label={t("modelWidget.title")}
          className="role-widget"
          style={{
            position: "absolute",
            ...popupOffset(placement.side),
            left: shift,
            zIndex: 100,
            display: "flex",
            flexDirection: "column",
            background: "var(--bg)",
            border: "1px solid var(--border)",
            borderRadius: 8,
            boxShadow: "0 -4px 16px rgba(0,0,0,0.10)",
            overflow: "hidden",
            maxHeight: placement.maxHeight,
            width: `min(440px, calc(100vw - ${PHONE_EDGE_PX * 2}px))`,
          }}
        >
          <ModelRoleEditor
            ctx={ctx}
            pending={pending}
            onPending={setPending}
            modelOptions={modelOptions}
            modelThinkingLevels={modelThinkingLevels}
            defaultModel={defaultModel}
            onSetDefaultModel={onSetDefaultModel}
            providerUsage={providerUsage}
            applying={applying}
            onApply={() => { void apply(); }}
            onReset={() => setPending(NO_PENDING)}
          />
        </div>
      )}
    </div>
  );
}
