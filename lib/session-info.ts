/** Reads the parts of omp's `/session` panel the session stats lack: builds, modes, provider, append-only context and prompt cache. */

import type { Api, Model, ProviderSessionState } from "@oh-my-pi/pi-ai";
import { getEnvApiKey } from "@oh-my-pi/pi-ai/env-api-key";
import { getProviderDetails } from "@oh-my-pi/pi-ai/provider-details";
import { shouldEnableAppendOnlyContext } from "@oh-my-pi/pi-coding-agent/config/append-only-context-mode";
import { promptCacheDetails } from "@oh-my-pi/pi-coding-agent/modes/view-model/status-line/prompt-cache";
import { currentRuntimeIdentity, formatRuntimeIdentity, runtimeIdentityHistory, sameRuntimeIdentity } from "@oh-my-pi/pi-coding-agent/session/runtime-identity";
import { cfgProviderAppendOnlyContext } from "@oh-my-pi/pi-coding-agent/session/settings";
import { sessionModeRows } from "@oh-my-pi/pi-coding-agent/slash-commands/helpers/session-modes";
import type { AgentSessionLike, SessionInfoDetails, SessionInfoRow } from "./omp-types";

/** The members of omp's `AgentSession` the panel reads beyond `AgentSessionLike`. */
export type SessionInfoSource = AgentSessionLike & {
  readonly localRoot: string;
  readonly model: Model<Api> | undefined;
  readonly preferWebsockets: boolean | undefined;
  readonly providerSessionState: Map<string, ProviderSessionState>;
  readonly modelRegistry: {
    authStorage: {
      credentials: { has(provider: string): boolean; hasOAuth(provider: string): boolean };
      keys: { describe(provider: string, sessionId?: string): string | undefined; source(provider: string): unknown };
    };
  };
};

/** Rows omp's panel spends on the builds that wrote a session, the elision row included. */
const MAX_LISTED_BUILDS = 5;

/** How omp's `/session` names a provider's auth: the stored credential kind, then the environment, then anything else. */
function authModeOf(auth: SessionInfoSource["modelRegistry"]["authStorage"], provider: string): string {
  if (auth.credentials.hasOAuth(provider)) return "oauth";
  if (auth.credentials.has(provider)) return "api key";
  if (getEnvApiKey(provider)) return "env api key";
  return auth.keys.source(provider) !== undefined ? "runtime/fallback" : "unknown";
}

function providerRows(session: SessionInfoSource): SessionInfoRow[] {
  const { model } = session;
  if (!model) return [];
  const auth = session.modelRegistry.authStorage;
  const details = getProviderDetails({
    model,
    sessionId: session.sessionId,
    authMode: authModeOf(auth, model.provider),
    credentialSource: auth.keys.describe(model.provider, session.sessionId),
    preferWebsockets: session.preferWebsockets,
    providerSessionState: session.providerSessionState,
  });
  return [{ label: "Name", value: details.provider }, ...details.fields];
}

function buildsOf(session: SessionInfoSource): Pick<SessionInfoDetails, "builds" | "runningBuild"> {
  const history = runtimeIdentityHistory(session.sessionManager.getEntries() as Parameters<typeof runtimeIdentityHistory>[0]);
  const hidden = history.length > MAX_LISTED_BUILDS ? history.length - MAX_LISTED_BUILDS + 1 : 0;
  const builds = history.flatMap((build, index) => (
    hidden > 0 && index > 0 && index <= hidden ? [] : [{ n: index + 1, label: formatRuntimeIdentity(build) }]
  ));
  const running = currentRuntimeIdentity();
  return {
    builds,
    ...(sameRuntimeIdentity(history.at(-1), running) ? {} : { runningBuild: formatRuntimeIdentity(running) }),
  };
}

function modeRows(session: SessionInfoSource): SessionInfoRow[] {
  const setting = cfgProviderAppendOnlyContext.get(session.settings);
  const active = shouldEnableAppendOnlyContext(setting, session.model);
  return [
    ...sessionModeRows(session as never).map(([label, value]) => ({ label, value })),
    { label: "Append-Only", value: `${active ? "active" : "inactive"} (setting: ${setting === "auto" ? `${setting} (${session.model?.provider ?? "?"})` : setting})` },
  ];
}

/** What omp's `/session` shows for a live session besides its message, token and cost counts. */
export function readSessionInfoDetails(session: SessionInfoSource, nowMs = Date.now()): SessionInfoDetails {
  const cache = session.getPromptCacheStatus?.(nowMs);
  return {
    localRoot: session.localRoot,
    ...buildsOf(session),
    modes: modeRows(session),
    provider: providerRows(session),
    promptCache: cache ? promptCacheDetails(cache, nowMs) : [],
  };
}
