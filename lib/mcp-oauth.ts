/** Finds an MCP server as omp does, runs its OAuth sign-in with pasted redirect input, and removes its stored sign-in. */

import type { AuthStorage } from "@oh-my-pi/pi-coding-agent";
import { expandEnvVarsDeep } from "@oh-my-pi/pi-coding-agent/discovery/helpers";
import { updateMCPServer } from "@oh-my-pi/pi-coding-agent/mcp/config-writer";
import { lookupMcpOAuthCredential, mcpOAuthCredentialIdsForServerUrl, removeManagedMcpOAuthCredential, removeManagedMcpOAuthCredentials } from "@oh-my-pi/pi-coding-agent/mcp/oauth-credentials";
import {
  findMcpServerForAuth,
  MCPOAuthCancelledError,
  McpReauthRefusalError,
  reauthorizeMcpServer,
  stripMcpOAuthAuth,
  type FoundMcpServer,
} from "@oh-my-pi/pi-coding-agent/mcp/oauth-reauth";
import { getProjectDir } from "@oh-my-pi/pi-utils";
import { redactSecrets, urlSecretParts } from "./mcp-secrets";

export interface McpServerSelector {
  name: string;
  /** The Settings tab the server was picked in; a server defined in both scopes resolves to the project one. */
  scope: "user" | "project";
  cwd?: string;
  /** False for an untrusted project or `mcp.enableProjectConfig: false`, so its servers neither resolve nor connect. */
  enableProjectConfig: boolean;
}

export type McpSignInOutcome =
  | { status: "success" }
  | { status: "cancelled" }
  | { status: "error"; message: string };

async function findServer(selector: McpServerSelector): Promise<FoundMcpServer> {
  const { name, scope, cwd, enableProjectConfig } = selector;
  if (scope === "project" && !enableProjectConfig) {
    throw new McpReauthRefusalError("Project MCP servers need a trusted project with project MCP configuration enabled.");
  }
  const found = await findMcpServerForAuth(name, cwd ?? getProjectDir(), undefined, { enableProjectConfig });
  if (!found) throw new McpReauthRefusalError(`Server "${name}" is not in the user or project MCP configuration.`);
  if (found.scope !== scope) {
    throw new McpReauthRefusalError(`"${name}" is defined in both scopes and the ${found.scope} one takes precedence; use the ${found.scope === "project" ? "Project" : "User"} tab.`);
  }
  return found;
}

/**
 * Runs omp's OAuth sign-in for one server. `onAuth` receives the authorization address to open in the user's browser;
 * `nextPastedInput` supplies the address the browser was then redirected to. Messages leave redacted of the server
 * URL's credentials and of anything the user pasted. Never throws: failures come back as an outcome.
 */
export async function signInMcpServer(options: McpServerSelector & {
  authStorage: AuthStorage;
  signal: AbortSignal;
  onAuth: (info: { url: string; instructions?: string }) => void;
  onProgress: (message: string) => void;
  nextPastedInput: (signal?: AbortSignal) => Promise<string>;
}): Promise<McpSignInOutcome> {
  const secrets: string[] = [];
  try {
    const found = await findServer(options);
    if ("url" in found.config && typeof found.config.url === "string") secrets.push(...urlSecretParts(found.config.url));
    await reauthorizeMcpServer(options.name, found, {
      authStorage: options.authStorage,
      signal: options.signal,
      cwd: options.cwd,
      onAuth: (info) => options.onAuth({ url: info.url, instructions: info.instructions }),
      onProgress: (message) => options.onProgress(redactSecrets(message, secrets)),
      onManualCodeInput: async (signal) => {
        const pasted = await options.nextPastedInput(signal);
        const trimmed = pasted.trim();
        secrets.push(trimmed);
        if (URL.canParse(trimmed)) secrets.push(new URL(trimmed).searchParams.get("code") ?? "");
        return pasted;
      },
    });
    return { status: "success" };
  } catch (error) {
    if (error instanceof MCPOAuthCancelledError) return { status: "cancelled" };
    const message = error instanceof Error ? error.message : String(error);
    return { status: "error", message: redactSecrets(message, secrets) };
  }
}

/**
 * Removes the server's stored OAuth credential and the `auth` block pointing at it.
 * Resolves whether anything was stored; throws {@link McpReauthRefusalError} when the server cannot be found.
 */
export async function signOutMcpServer(options: McpServerSelector & { authStorage: AuthStorage }): Promise<{ cleared: boolean }> {
  const found = await findServer(options);
  const { authStorage } = options;
  const auth = found.config.auth;
  const removedLinked = auth?.type === "oauth" && await removeManagedMcpOAuthCredential(authStorage, auth.credentialId);
  // The URL-keyed binding signs the server in without an auth block, and discovery expands `${VAR}` before looking it up.
  const expanded = expandEnvVarsDeep(found.config);
  const removedByUrl = "url" in expanded && typeof expanded.url === "string"
    && await removeManagedMcpOAuthCredentials(authStorage, mcpOAuthCredentialIdsForServerUrl(expanded.url));
  if (auth) await updateMCPServer(found.filePath, options.name, stripMcpOAuthAuth(found.config));
  return { cleared: Boolean(removedLinked || removedByUrl || auth) };
}

/** Whether a sign-in is stored for the server, bound by its `auth` block or by its URL. */
export function isMcpServerSignedIn(authStorage: AuthStorage, config: FoundMcpServer["config"]): boolean {
  return lookupMcpOAuthCredential(authStorage, config) !== undefined;
}
