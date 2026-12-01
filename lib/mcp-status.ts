/** Reads a chat's MCP servers from the SDK manager for the chat's MCP panel, masking credentials that error texts quote. */

import { argSecretParts, commandSecretParts, isSecretName, looksLikeSecretValue, redactSecrets, urlSecretParts } from "./mcp-secrets";
import type { McpManagerLike, McpServerConfigLike, McpServerSummaryLike } from "./omp-types";

export type McpServerStatus = McpServerSummaryLike;

export interface McpStatus {
  /** False when the session does not own an MCP manager (MCP disabled or shared). */
  available: boolean;
  servers: McpServerStatus[];
  /** Configured servers a built-in transform left unconnected. */
  dropped: Array<{ name: string; reason: string }>;
}

function valueSecrets(values: Readonly<Record<string, string>> | undefined): string[] {
  return Object.entries(values ?? {})
    .filter(([name, value]) => isSecretName(name) || looksLikeSecretValue(value))
    .map(([, value]) => value);
}

/** The raw values of `config` that an error message could quote. */
function configSecrets(config: McpServerConfigLike | undefined): string[] {
  if (!config) return [];
  return [
    ...(config.url ? urlSecretParts(config.url) : []),
    ...(config.command ? commandSecretParts(config.command) : []),
    ...(config.args ? argSecretParts(config.args) : []),
    ...valueSecrets(config.env),
    ...valueSecrets(config.headers),
    ...(config.oauth?.clientSecret ? [config.oauth.clientSecret] : []),
  ];
}

function maskError(manager: McpManagerLike, name: string, message: string): string {
  return redactSecrets(message, configSecrets(manager.getServerConfig(name)));
}

function maskServer(manager: McpManagerLike, server: McpServerSummaryLike): McpServerStatus {
  const { error, ...rest } = server;
  return error === undefined ? rest : { ...rest, error: maskError(manager, server.name, error) };
}

export function readMcpStatus(manager: McpManagerLike | undefined): McpStatus {
  if (!manager) return { available: false, servers: [], dropped: [] };
  return {
    available: true,
    servers: manager.listServers().map((server) => maskServer(manager, server)),
    dropped: [...manager.getBuiltinDrops()].map(([name, { reason }]) => ({ name, reason })),
  };
}

/** Reconnects one server; a failure's message leaves masked. */
export async function restartMcpServer(manager: McpManagerLike | undefined, name: string): Promise<McpServerStatus> {
  if (!manager) throw new Error("This chat does not manage its own MCP servers.");
  try {
    return maskServer(manager, await manager.restartServer(name));
  } catch (error) {
    throw new Error(maskError(manager, name, error instanceof Error ? error.message : String(error)));
  }
}
