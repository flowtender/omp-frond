/** Builds the process-wide Settings, AuthStorage and ModelRegistry, and opens per-chat auth storage for a project's own account policies. */

import path from "node:path";
import { getAgentDir } from "@oh-my-pi/pi-utils";
import { getModelDbPath } from "@oh-my-pi/pi-utils/dirs";
import { ModelRegistry } from "@oh-my-pi/pi-coding-agent/config/model-registry";
import { loadAuthAccountPolicyConfig } from "@oh-my-pi/pi-ai/auth-broker/discover";
import { getDefault, getLayerValue, isSetInProjectLayer } from "./omp-settings";
import { Settings } from "@oh-my-pi/pi-coding-agent/config/settings";
import {
  type AuthStorageSettingsSync,
  createAuthStorageSettingsSync,
  discoverAuthStorage,
  discoverSessionAuthStorage,
} from "@oh-my-pi/pi-coding-agent/session/auth-broker-config";
import type { AgentSession, AuthStorage } from "@oh-my-pi/pi-coding-agent";

/**
 * Process-wide omp services.
 *
 * The `omp` CLI builds `Settings` + `AuthStorage` + `ModelRegistry` once per
 * process and hands them to every session. omp-frond serves many requests from
 * one process, so it builds them once too and re-scopes `Settings` per project
 * instead of re-opening SQLite for every route.
 *
 * Stored on `globalThis` so Next.js hot-reload does not leak a second SQLite
 * handle onto `~/.omp/agent/agent.db`.
 */

declare global {
  var __ompRuntimePromise: Promise<OmpRuntime> | undefined;
}

export interface OmpRuntime {
  agentDir: string;
  settings: Settings;
  authStorage: AuthStorage;
  modelRegistry: ModelRegistry;
}

async function createRuntime(): Promise<OmpRuntime> {
  const agentDir = getAgentDir();
  const settings = await Settings.init({ agentDir });
  const authStorage = await discoverAuthStorage(agentDir);
  // Pinning the registry to this exact AuthStorage keeps credential_disabled
  // events flowing to the same instance the routes read from.
  const modelRegistry = new ModelRegistry(authStorage);
  await refreshAtStartup(modelRegistry);
  return { agentDir, settings, authStorage, modelRegistry };
}

export function getOmpRuntime(): Promise<OmpRuntime> {
  globalThis.__ompRuntimePromise ??= createRuntime().catch((error) => {
    globalThis.__ompRuntimePromise = undefined;
    throw error;
  });
  return globalThis.__ompRuntimePromise;
}

/**
 * Settings scoped to `cwd`, so project-level `.omp/config.yml` overrides apply.
 *
 * Returns the shared instance when `cwd` is already the active scope; omp's
 * `cloneForCwd` reloads only the project layer, leaving global settings and
 * runtime overrides intact.
 */
export async function getSettingsForCwd(cwd: string | undefined): Promise<Settings> {
  const { settings } = await getOmpRuntime();
  if (!cwd || settings.getCwd() === cwd) return settings;
  return settings.cloneForCwd(cwd);
}

/** After a write to `<cwd>/.omp/config.yml`: the shared instance re-reads it when it is scoped there. */
export async function reloadProjectSettings(cwd: string): Promise<void> {
  const { settings } = await getOmpRuntime();
  if (settings.getCwd() === cwd) await settings.reloadForCwd(cwd);
}

/** Drop the cached runtime so the next request rebuilds it (config/auth edits). */
export function invalidateOmpRuntime(): void {
  globalThis.__ompRuntimePromise = undefined;
}

/**
 * After `models.yml` or credentials changed: reload the shared registry in place, then every per-session one.
 *
 * Live sessions hold the shared registry, so replacing the runtime (as
 * `invalidateOmpRuntime` does) would leave them resolving keys from the old
 * config until they close. The shared `AuthStorage` updates in place on writes;
 * a per-session storage has its own connection to the credential store, so it
 * re-reads the stored credentials here.
 */
export async function refreshOmpRuntime(): Promise<void> {
  const { modelRegistry } = await getOmpRuntime();
  await modelRegistry.refresh("offline");
  await forEachSessionAuth(async (auth) => {
    await auth.authStorage.credentials.revalidate();
    await auth.modelRegistry.refresh("offline");
  });
}

/**
 * After a global write or clear of `auth.accountPolicies` or `retry.usageReservePct`: re-applies the policy the
 * shared `AuthStorage` follows, from the persisted global layer only. omp reads both once at startup, so this
 * is how open shared chats pick the change up; a policy omp rejects is thrown, leaving the previous one active.
 * A per-session storage follows its own settings: their layers are re-read from disk and omp's
 * `createAuthStorageSettingsSync` applies whatever changed in effect.
 */
export async function applyGlobalAccountPolicies(): Promise<void> {
  const { settings, authStorage } = await getOmpRuntime();
  const global = settings.getGlobalSettings() as Record<string, unknown>;
  authStorage.setAccountPolicies(await loadAuthAccountPolicyConfig({
    accountPolicies: getLayerValue(global, "auth.accountPolicies") ?? getDefault("auth.accountPolicies"),
    usageReservePct: getLayerValue(global, "retry.usageReservePct") ?? getDefault("retry.usageReservePct"),
  }));
  await forEachSessionAuth(async (auth) => {
    await auth.settings.reloadFromDisk({ includeParents: true });
    await auth.sync?.settled();
  });
}

declare global {
  var __ompSessionAuths: Set<SessionAuth> | undefined;
}

/**
 * The auth storage and model registry of one chat whose project sets its own `auth.accountPolicies`.
 * Every other chat shares `OmpRuntime.authStorage`, which follows the global policy only.
 */
export interface SessionAuth {
  readonly authStorage: AuthStorage;
  readonly modelRegistry: ModelRegistry;
  /** The chat's settings: the layers `authStorage` takes its account policy from. */
  readonly settings: Settings;
  /** Set by `followSessionSettings`. */
  sync?: AuthStorageSettingsSync;
}

/** Open per-session auths. On `globalThis` for the same reason as the runtime: hot reload must not orphan them. */
function openSessionAuths(): Set<SessionAuth> {
  return globalThis.__ompSessionAuths ??= new Set();
}

/** Applies `apply` to every open per-session auth; one that fails is logged and never stops the others or the caller. */
async function forEachSessionAuth(apply: (auth: SessionAuth) => Promise<void>): Promise<void> {
  const results = await Promise.allSettled(Array.from(openSessionAuths(), apply));
  for (const result of results) {
    if (result.status === "rejected") console.warn("[omp-frond] a chat's own auth storage was not updated:", result.reason);
  }
}

/** Whether the project layer of `settings` sets its own `auth.accountPolicies`, which then applies to a trusted project's chats only. */
export function projectSetsAccountPolicies(settings: Settings): boolean {
  return isSetInProjectLayer(settings.getProjectSettings(), "auth.accountPolicies");
}

/**
 * Builds the storage and registry `createAgentSession` builds for a session that is handed neither: a storage
 * from `discoverSessionAuthStorage` with the session's `settings`, and a registry over it. frond needs the
 * registry before the session exists (model scope), so it builds both and also binds the sync and the close
 * that `createAgentSession` does only for the pair it builds itself (`ownsAuthStorage`).
 * Throws what omp throws for a policy it rejects.
 */
export async function openSessionAuth(agentDir: string, settings: Settings): Promise<SessionAuth> {
  const authStorage = await discoverSessionAuthStorage(agentDir, { settings });
  try {
    const modelRegistry = new ModelRegistry(authStorage, path.join(agentDir, "models.yml"), {
      settings,
      cacheDbPath: getModelDbPath(agentDir),
    });
    await refreshAtStartup(modelRegistry);
    const auth: SessionAuth = { authStorage, modelRegistry, settings };
    openSessionAuths().add(auth);
    return auth;
  } catch (error) {
    authStorage.close();
    throw error;
  }
}

/** Keeps `auth.authStorage` in step with the auth settings of `session` until it is disposed. */
export function followSessionSettings(auth: SessionAuth, session: AgentSession): void {
  auth.sync = createAuthStorageSettingsSync(session, auth.authStorage, auth.modelRegistry);
}

/** After the session is disposed, or never started: stops tracking `auth` and closes its storage. */
export function closeSessionAuth(auth: SessionAuth): void {
  openSessionAuths().delete(auth);
  auth.authStorage.close();
}

async function refreshAtStartup(modelRegistry: ModelRegistry): Promise<void> {
  // PI_OFFLINE is the fork's test/airgap switch (plugin-updates and the export
  // route already honor it): never reach a discovery endpoint under it.
  await modelRegistry.refresh(process.env.PI_OFFLINE ? "offline" : "online-if-uncached");
}
