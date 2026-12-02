"use client";

/** Offers to apply a saved prompt-file or MCP edit to the chat that was open when it was saved, asking first while its prompt cache is warm. */

import { useState } from "react";
import { useI18n } from "@/hooks/useI18n";
import type { ApplyTarget } from "@/hooks/useApplyOffer";
import { useSessionReload, type SessionApplyCommand } from "@/hooks/useSessionReload";
import type { RuntimeSessionBinding } from "@/lib/agent-client";

interface Props {
  /** The chat the edit was saved for; the offer shows until the edit is applied or dismissed. */
  target: ApplyTarget | null;
  onDone: () => void;
  command: Exclude<SessionApplyCommand, "reload">;
  onRuntimeIdentity?: RuntimeSessionBinding["onIdentity"];
}

const OFFER_TEXT_KEYS = {
  refresh_system_prompt: "applyOffer.prompt",
  reload_mcp: "applyOffer.mcp",
} as const;

export function ApplyToChatOffer({ target, onDone, command, onRuntimeIdentity }: Props) {
  const { t } = useI18n();
  const { reload, dialog } = useSessionReload({
    sessionId: target?.sessionId,
    runtimeId: target?.runtimeId,
    openingId: target?.openingId,
    onRuntimeIdentity,
    command,
  });
  const [applying, setApplying] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!target) return null;

  const apply = async () => {
    setApplying(true);
    setError(null);
    try {
      // Declining the cache warning keeps the offer up: the edit still waits for the chat.
      if (await reload()) onDone();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    } finally {
      setApplying(false);
    }
  };

  return (
    <div className="apply-offer" role="status">
      {dialog}
      <span>{t(OFFER_TEXT_KEYS[command], { chat: target.chatName || t("applyOffer.thisChat") })}{error && <> {error}</>}</span>
      <div className="apply-offer-actions">
        <button type="button" className="apply-offer-dismiss" onClick={onDone} disabled={applying}>{t("applyOffer.dismiss")}</button>
        <button type="button" onClick={() => void apply()} disabled={applying}>{applying ? t("applyOffer.applying") : t("applyOffer.apply")}</button>
      </div>
    </div>
  );
}
