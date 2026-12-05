"use client";

/** Settings › Agents: lists the agents omp discovers and edits each one's task.* settings, one entry at a time, globally or in the project's config. */

import { useCallback, useEffect, useRef, useState } from "react";
import { useI18n } from "@/hooks/useI18n";
import type { AgentSettingsEntry, AgentSource, AgentsResponse, AgentsUpdateResponse, ProjectTrustStatus, ModelRoleScope } from "@/lib/api-types";
import { shortenPath } from "@/lib/display-path";
import { AgentDetail, type AgentWriter } from "./AgentDetail";
import {
  ConfigDetail,
  ConfigDetailStack,
  ConfigPanelShell,
  ConfigSaveTarget,
  ConfigSidebar,
  ConfigSidebarGroupLabel,
  ConfigSidebarItem,
  ConfigSidebarList,
  ConfigSidebarText,
  ConfigSplitView,
  ConfigStatusDot,
} from "./SettingsUi";

const SOURCES: readonly AgentSource[] = ["project", "user", "bundled"];

async function agentsRequest<T>(init?: RequestInit, query?: URLSearchParams): Promise<T> {
  const response = await fetch(`/api/agents${query ? `?${query}` : ""}`, { cache: "no-store", ...init });
  const body = await response.json() as T & { error?: string };
  if (!response.ok || body.error) throw new Error(body.error ?? `HTTP ${response.status}`);
  return body;
}

export function AgentsConfig({ cwd, trust, onClose }: {
  cwd: string;
  /** The project's trust status: project settings are written once the project is trusted. */
  trust?: ProjectTrustStatus | null;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const [scope, setScope] = useState<ModelRoleScope>("global");
  const [data, setData] = useState<AgentsResponse | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const scopeRef = useRef(scope);
  scopeRef.current = scope;
  const projectAllowed = trust?.trusted !== false;
  const effectiveScope: ModelRoleScope = scope === "project" && projectAllowed ? "project" : "global";

  useEffect(() => {
    let current = true;
    setData(null);
    setLoadError(null);
    const query = new URLSearchParams({ cwd, scope: effectiveScope });
    agentsRequest<AgentsResponse>(undefined, query)
      .then((loaded) => { if (current) setData(loaded); })
      .catch((caught: unknown) => { if (current) setLoadError(caught instanceof Error ? caught.message : String(caught)); });
    return () => { current = false; };
  }, [cwd, effectiveScope]);

  const write = useCallback(async (agent: string, property: string, value: unknown) => {
    const failed = `${agent}\n${property}`;
    setBusy(failed);
    setErrors((previous) => { const next = { ...previous }; delete next[failed]; return next; });
    const written = scopeRef.current;
    try {
      const updated = await agentsRequest<AgentsUpdateResponse>({
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ cwd, scope: written, agent, property, value }),
      });
      if (scopeRef.current === written) setData((previous) => previous && { ...previous, agents: updated.agents });
    } catch (caught) {
      setErrors((previous) => ({ ...previous, [failed]: caught instanceof Error ? caught.message : String(caught) }));
    } finally {
      setBusy(null);
    }
  }, [cwd]);

  const agents = data?.agents ?? [];
  const agent: AgentSettingsEntry | undefined = agents.find((entry) => entry.name === selected) ?? agents[0];
  const agentErrors = Object.fromEntries(Object.entries(errors).flatMap(([key, message]) => {
    const [name, property] = key.split("\n");
    return name === agent?.name ? [[property, message]] : [];
  }));
  const writeAgent: AgentWriter = (property, value) => { if (agent) void write(agent.name, property, value); };

  return (
    <ConfigPanelShell embedded title={t("agents.title")} closeLabel={t("i18n.close")} onClose={onClose}>
      <ConfigSplitView>
        <ConfigSidebar>
          <ConfigSidebarList>
            {!data && !loadError && <div className="config-sidebar-message">{t("i18n.loading")}</div>}
            {loadError && <div className="config-sidebar-message is-error">{loadError}</div>}
            {SOURCES.map((source) => {
              const group = agents.filter((entry) => entry.source === source);
              if (group.length === 0) return null;
              return (
                <div className="config-sidebar-group" key={source}>
                  <ConfigSidebarGroupLabel>{t(`agents.group.${source}`)}</ConfigSidebarGroupLabel>
                  {group.map((entry) => (
                    <ConfigSidebarItem key={entry.name} active={entry.name === agent?.name} title={entry.description || entry.name} onClick={() => setSelected(entry.name)}>
                      <ConfigStatusDot active={!entry.disabled} />
                      <ConfigSidebarText className="is-grow">{entry.name}</ConfigSidebarText>
                      {entry.disabled && <ConfigSidebarText>{t("agents.off")}</ConfigSidebarText>}
                    </ConfigSidebarItem>
                  ))}
                </div>
              );
            })}
          </ConfigSidebarList>
        </ConfigSidebar>
        <ConfigDetail>
          <ConfigDetailStack>
            <p className="config-setting-hint">{t("agents.description")}</p>
            <ConfigSaveTarget
              value={effectiveScope}
              label={t("config.saveTo")}
              options={[
                { value: "global", label: t("roles.scopeGlobal") },
                { value: "project", label: t("roles.scopeProject"), disabled: !projectAllowed },
              ]}
              path={effectiveScope === "project" ? `${shortenPath(cwd)}/.omp/config.yml` : "~/.omp/agent/config.yml"}
              disabledReason={t("agents.projectUnavailable")}
              onChange={setScope}
            />
            {data && agent && (
              <AgentDetail
                key={`${agent.name}\n${effectiveScope}`}
                agent={agent}
                scope={effectiveScope}
                choices={data}
                busy={busy !== null}
                errors={agentErrors}
                onWrite={writeAgent}
              />
            )}
          </ConfigDetailStack>
        </ConfigDetail>
      </ConfigSplitView>
    </ConfigPanelShell>
  );
}
