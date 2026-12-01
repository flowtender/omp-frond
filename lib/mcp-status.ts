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

const HTTP_FAILURE = /^HTTP (\d{3})(?: [^:]*)?:\s*([\s\S]*?)\s*(?:\[WWW-Authenticate: ([\s\S]*?)(?:; Mcp-Auth-Server: [^\]]*)?\])?$/;
const MAX_BODY_CHARS = 200;

function challengeParam(challenge: string, name: string): string | undefined {
  const match = challenge.match(new RegExp(`(?:^|[\\s,])${name}=(?:"([^"]*)"|([^\\s,]+))`));
  return match?.[1] ?? match?.[2];
}

/**
 * Shortens an upstream HTTP failure to its status, a reason and what to do.
 * The challenge's realm, `resource_metadata` address and scope list say nothing about why the request failed, so they are dropped.
 */
export function summarizeMcpError(message: string): string {
  const match = message.match(HTTP_FAILURE);
  if (!match) return message;
  const [, status, rawBody, challenge] = match;
  const body = rawBody.replace(/\s+/g, " ");
  const shownBody = body.length > MAX_BODY_CHARS ? `${body.slice(0, MAX_BODY_CHARS)}…` : body;
  const reasons = [challengeParam(challenge ?? "", "error"), challengeParam(challenge ?? "", "error_description"), shownBody].filter(Boolean);
  const detail = reasons.length ? ` (${reasons.join("; ")})` : "";
  if (status === "401") return `HTTP 401: the server asked for a sign-in${detail}. Sign in under Settings › MCP, then reconnect.`;
  if (status === "403") return `HTTP 403: the server refused this account's access${detail}.`;
  return `HTTP ${status}${shownBody ? `: ${shownBody}` : ""}`;
}

function maskError(manager: McpManagerLike, name: string, message: string): string {
  return summarizeMcpError(redactSecrets(message, configSecrets(manager.getServerConfig(name))));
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
