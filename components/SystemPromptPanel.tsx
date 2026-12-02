"use client";

/** Renders a scrollable panel that displays a system prompt with the files and skills it came from, or a loading, empty, or prompt-to-load placeholder message. */

import { useEffect, useRef, useState } from "react";
import { sendAgentCommand, type RuntimeSessionBinding } from "@/lib/agent-client";
import type { PromptProvenance } from "@/lib/api-types";

type Translate = (key: string, params?: Record<string, string | number>) => string;

interface Props {
  loading: boolean;
  prompt: string | null;
  translate: Translate;
  sessionId?: string | null;
  runtimeId?: string;
  openingId?: string;
  onRuntimeIdentity?: RuntimeSessionBinding["onIdentity"];
  onEditPrompts?: () => void;
}

export function SystemPromptPanel({ loading, prompt, translate, sessionId, runtimeId, openingId, onRuntimeIdentity, onEditPrompts }: Props) {
  const [provenance, setProvenance] = useState<PromptProvenance | null>(null);
  const binding = useRef<RuntimeSessionBinding>({ current: null });
  binding.current.current = runtimeId ?? binding.current.current;
  binding.current.openingId = openingId;
  binding.current.onIdentity = onRuntimeIdentity;

  // The prompt text changes whenever omp rebuilds it, so the sources are read again then.
  useEffect(() => {
    if (!sessionId) return;
    let current = true;
    sendAgentCommand<PromptProvenance>(sessionId, { type: "get_prompt_provenance" }, binding.current)
      .then((result) => { if (current) setProvenance(result); })
      .catch(() => { if (current) setProvenance(null); });
    return () => { current = false; };
  }, [sessionId, prompt]);

  const contextFiles = provenance?.sources.filter((source) => source.kind === "instruction-files") ?? [];
  const skills = provenance?.sources.filter((source) => source.kind === "skills") ?? [];

  return (
    <section className="system-prompt-panel" aria-label={translate("system.prompt")}>
      {provenance && (
        <div className="system-prompt-sources">
          <div>
            {provenance.baseFile
              ? translate("system.baseFile", { file: provenance.baseFile })
              : translate("system.baseBundled")}
          </div>
          {contextFiles.length > 0 && (
            <div>{translate("system.contextFiles")}: {contextFiles.map((source) => source.path ?? source.label).join(", ")}</div>
          )}
          {skills.length > 0 && (
            <div>{translate("system.skills")}: {skills.map((source) => source.label).join(", ")}</div>
          )}
          {onEditPrompts && (
            <button type="button" className="system-prompt-edit" onClick={onEditPrompts}>{translate("system.editPrompts")}</button>
          )}
        </div>
      )}
      <div className="system-prompt-scroll">
        {prompt ? (
          <div className="system-prompt-text">{prompt}</div>
        ) : (
          <div className="system-prompt-empty">
            {prompt === ""
              ? translate("system.empty")
              : loading
                ? translate("system.loading")
                : translate("system.load")}
          </div>
        )}
      </div>

      <style>{`
        .system-prompt-sources {
          display: flex;
          flex-direction: column;
          align-items: flex-start;
          gap: 4px;
          padding: 10px 16px;
          border-bottom: 1px solid var(--border);
          color: var(--text-muted);
          font-size: 12px;
          overflow-wrap: anywhere;
        }
        .system-prompt-edit {
          margin-top: 4px;
          padding: 3px 8px;
          border: 1px solid var(--border);
          border-radius: 6px;
          background: transparent;
          color: var(--accent);
          cursor: pointer;
          font-size: 12px;
        }
        .system-prompt-panel {
          display: flex;
          height: min(600px, 75dvh);
          min-height: 220px;
          flex-direction: column;
          background: var(--bg-panel);
          border-bottom: 1px solid var(--border);
        }
        .system-prompt-scroll {
          min-height: 0;
          flex: 1;
          overflow: auto;
          padding: 12px 16px;
        }
        .system-prompt-text {
          color: var(--text-muted);
          font-family: var(--font-mono);
          font-size: 12px;
          line-height: 1.6;
          overflow-wrap: anywhere;
          white-space: pre-wrap;
        }
        .system-prompt-empty {
          padding: 10px 0;
          color: var(--text-muted);
          font-size: 12px;
          font-style: italic;
        }
      `}</style>
    </section>
  );
}
