/** Reads and writes the user and project MCP server config files and lists the servers other files and plugins supply, redacting secrets and validating edits before saving. */

import { existsSync, mkdirSync, realpathSync } from "fs";
import { dirname, join } from "path";
import { getAgentDir } from "@oh-my-pi/pi-utils";
import type { AuthStorage } from "@oh-my-pi/pi-coding-agent";
import { clearCache as clearDiscoveryCache, invalidate as invalidateFsCache } from "@oh-my-pi/pi-coding-agent/capability/fs";
import { validateServerConfig } from "@oh-my-pi/pi-coding-agent/mcp/config";
import { setMcpServerEnabled, validateServerName } from "@oh-my-pi/pi-coding-agent/mcp/config-writer";
import { loadCapability } from "@oh-my-pi/pi-coding-agent/discovery";
import { mcpCapability, type MCPServer } from "@oh-my-pi/pi-coding-agent/capability/mcp";
import { withFileLock } from "@oh-my-pi/pi-utils/file-lock";
import { resolveAgentDir } from "@/bin/web-auth-store";
import { getAllowedFileRoots, isExistingFilePathAllowed } from "@/lib/file-access";
import { isPathWithinRoots, resolveRealRoots } from "@/lib/path-security";
import { readRegularFileText } from "@/lib/regular-file";
import { maskArgs, maskCommand, maskUrl, SECRET_MASK } from "@/lib/mcp-secrets";
import { readProjectMcpListing } from "@/lib/project-mcp-listing";
import { listProjectExecutableResources } from "@/lib/project-resource-inventory";
import { resolveProjectTrustRoot } from "@/lib/worktree";
import { writePrivateFileAtomicSync } from "@/lib/atomic-file";
import { isMcpServerSignedIn } from "@/lib/mcp-oauth";
import { getOmpRuntime, getSettingsForCwd } from "@/lib/omp-runtime";
import { getSetting } from "@/lib/omp-settings";
import { getChatProjectPolicy } from "@/lib/project-trust";
import type { McpConfigResponse, McpScopeConfig, McpServerConfig, McpServerEntry } from "@/lib/settings-api";

const REDACTED_VALUE = "••••••••";
const MAX_BYTES = 1024 * 1024;
const MAX_SERVERS = 200;
const SERVER_KEYS: Record<string, true> = {
  enabled: true,
  timeout: true,
  type: true,
  command: true,
  args: true,
  env: true,
  cwd: true,
  url: true,
  headers: true,
  auth: true,
  oauth: true,
  requestIdFormat: true,
  instructions: true,
};

type McpDocument = {
  $schema?: string;
  mcpServers?: Record<string, McpServerConfig>;
  disabledServers?: string[];
  enabledServers?: string[];
};

function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function redactNested(value: unknown): unknown {
  if (typeof value === "string" || typeof value === "number") return REDACTED_VALUE;
  if (Array.isArray(value)) return value.map(redactNested);
  if (record(value)) return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, redactNested(item)]));
  return value;
}

function redactConfig(config: McpServerConfig): McpServerConfig {
  const result: McpServerConfig = {};
  if (typeof config.enabled === "boolean") result.enabled = config.enabled;
  if (typeof config.timeout === "number") result.timeout = config.timeout;
  if (config.type === "stdio" || config.type === "http" || config.type === "sse") result.type = config.type;
  if (typeof config.command === "string") result.command = maskCommand(config.command).value;
  if (Array.isArray(config.args) && config.args.every((arg) => typeof arg === "string")) result.args = maskArgs(config.args).args;
  if (typeof config.url === "string") result.url = maskUrl(config.url).value;
  if (typeof config.cwd === "string") result.cwd = maskCommand(config.cwd).value;
  if (record(config.env)) result.env = Object.fromEntries(Object.keys(config.env).map((key) => [key, REDACTED_VALUE]));
  if (record(config.headers)) result.headers = Object.fromEntries(Object.keys(config.headers).map((key) => [key, REDACTED_VALUE]));
  if (record(config.auth)) result.auth = redactNested(config.auth) as Record<string, unknown>;
  if (record(config.oauth)) result.oauth = redactNested(config.oauth) as Record<string, unknown>;
  if (config.requestIdFormat === "string" || config.requestIdFormat === "number") result.requestIdFormat = config.requestIdFormat;
  if (typeof config.instructions === "boolean") result.instructions = config.instructions;
  return result;
}

function restoreRedactedValues(submitted: unknown, existing: unknown, path: string, projected: unknown): unknown {
  if (typeof submitted === "string" && (submitted.includes(REDACTED_VALUE) || submitted.includes(SECRET_MASK))) {
    if (existing === undefined || submitted !== projected) throw new Error(`${path}: re-enter the stored value instead of editing a redaction`);
    return existing;
  }
  if (Array.isArray(submitted)) {
    const previous = Array.isArray(existing) ? existing : [];
    const shown = Array.isArray(projected) ? projected : [];
    return submitted.map((item, index) => restoreRedactedValues(item, previous[index], `${path}[${index}]`, shown[index]));
  }
  if (submitted && typeof submitted === "object") {
    const previous = existing && typeof existing === "object" && !Array.isArray(existing)
      ? existing as Record<string, unknown>
      : {};
    const shown = record(projected) ? projected : {};
    return Object.fromEntries(Object.entries(submitted).map(([key, value]) => [
      key,
      restoreRedactedValues(value, previous[key], `${path}.${key}`, shown[key]),
    ]));
  }
  return submitted;
}

function configPath(scope: "user" | "project", cwd?: string): string {
  return scope === "user" ? join(getAgentDir(), "mcp.json") : join(cwd!, ".omp", "mcp.json");
}

function readDocument(scope: "user" | "project", cwd: string | undefined, roots: Set<string>): McpDocument {
  const path = configPath(scope, cwd);
  let target = path;
  if (scope === "project") {
    try {
      target = realpathSync(path);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw new Error("Could not read the MCP config.");
      // A missing file is safe only if its existing parent is inside the allowed roots.
      const parent = existsSync(dirname(path)) ? dirname(path) : cwd!;
      if (!isExistingFilePathAllowed(parent, roots)) throw new Error("MCP config target is outside the allowed folders.");
      return {};
    }
    if (!isPathWithinRoots(target, resolveRealRoots(roots))) throw new Error("MCP config target is outside the allowed folders.");
  }
  let text: string | undefined;
  try {
    text = readRegularFileText(target, MAX_BYTES, { noFollow: scope === "project" });
  } catch {
    throw new Error("Could not read the MCP config as a bounded regular file.");
  }
  if (text === undefined) return {};
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error("The MCP config is not valid JSON.");
  }
  if (!record(parsed) || (parsed.mcpServers !== undefined && !record(parsed.mcpServers)) ||
      (parsed.disabledServers !== undefined && (!Array.isArray(parsed.disabledServers) || parsed.disabledServers.some((v) => typeof v !== "string"))) ||
      (parsed.enabledServers !== undefined && (!Array.isArray(parsed.enabledServers) || parsed.enabledServers.some((v) => typeof v !== "string")))) {
    throw new Error("Invalid MCP config shape.");
  }
  const servers = parsed.mcpServers as Record<string, unknown> | undefined;
  if (servers && (Object.keys(servers).length > MAX_SERVERS || Object.values(servers).some((value) => !record(value)))) {
    throw new Error("Invalid or excessive MCP server entries.");
  }
  return parsed as McpDocument;
}

function readScope(scope: "user" | "project", cwd: string | undefined, roots: Set<string>): { scope: McpScopeConfig; document: McpDocument } {
  const path = configPath(scope, cwd);
  try {
    const document = readDocument(scope, cwd, roots);
    const servers = Object.entries(document.mcpServers ?? {}).map(([name, config]) => ({
      name, config: redactConfig(config), enabled: config.enabled !== false, editable: true,
      source: { path, provider: "OMP", level: scope },
    }));
    return { scope: { scope, path, servers }, document };
  } catch (error) {
    return { scope: { scope, path, servers: [], error: error instanceof Error ? error.message : "Could not read the MCP config." }, document: {} };
  }
}

function applyEffectiveEnabledState(response: McpConfigResponse, document: McpDocument): void {
  const disabled = new Set(document.disabledServers ?? []);
  const forced = new Set(document.enabledServers ?? []);
  for (const scope of [response.user, response.project]) {
    for (const server of scope?.servers ?? []) {
      server.enabled = !disabled.has(server.name) && (server.config.enabled !== false || forced.has(server.name));
    }
  }
}

/** Marks the editable servers that have a stored OAuth sign-in; reads the credentials, never returns them. */
function applySignedInState(scope: McpScopeConfig, document: McpDocument, authStorage: AuthStorage): void {
  for (const server of scope.servers) {
    const config = server.editable === false ? undefined : ownServer(document, server.name);
    if (config && typeof config.url === "string") server.signedIn = isMcpServerSignedIn(authStorage, config as Parameters<typeof isMcpServerSignedIn>[1]);
  }
}

/** A manifest entry, never a property inherited from `Object.prototype` such as `toString`. */
function ownServer(document: McpDocument, name: string): McpServerConfig | undefined {
  return document.mcpServers && Object.hasOwn(document.mcpServers, name) ? document.mcpServers[name] : undefined;
}

function validateStringRecord(value: unknown, label: string): void {
  if (value === undefined) return;
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error(`${label} must be an object`);
  if (Object.values(value).some((item) => typeof item !== "string")) throw new Error(`${label} values must be strings`);
}

function validateServer(entry: McpServerEntry): McpServerEntry {
  const name = entry.name.trim();
  const nameError = validateServerName(name);
  if (nameError) throw new Error(`Invalid MCP server name: ${nameError}`);
  const config = entry.config;
  if (!config || typeof config !== "object" || Array.isArray(config)) throw new Error(`${name}: config must be an object`);
  if (Object.hasOwn(config, "mcpServers")) {
    throw new Error(`${name}: paste only this server's configuration object, not the full mcp.json document. Remove the mcpServers wrapper and server-name key; enter the server name in the name field.`);
  }
  const unknown = Object.keys(config).find((key) => !Object.hasOwn(SERVER_KEYS, key));
  if (unknown) throw new Error(`${name}: unknown property ${unknown}`);
  if (config.enabled !== undefined && typeof config.enabled !== "boolean") throw new Error(`${name}: enabled must be boolean`);
  if (config.timeout !== undefined && (typeof config.timeout !== "number" || !Number.isFinite(config.timeout) || config.timeout < 0)) {
    throw new Error(`${name}: timeout must be a non-negative number`);
  }
  if (config.requestIdFormat !== undefined && config.requestIdFormat !== "string" && config.requestIdFormat !== "number") {
    throw new Error(`${name}: requestIdFormat must be "string" or "number"`);
  }
  if (config.instructions !== undefined && typeof config.instructions !== "boolean") throw new Error(`${name}: instructions must be boolean`);
  if (config.command && config.url) throw new Error(`${name}: choose command or URL, not both`);
  if (!config.command && !config.url) throw new Error(`${name}: command or URL is required`);
  if (config.command) {
    if (typeof config.command !== "string" || !config.command.trim()) throw new Error(`${name}: command is required`);
    if (config.type !== undefined && config.type !== "stdio") throw new Error(`${name}: command transport must be stdio`);
    if (config.args !== undefined && (!Array.isArray(config.args) || config.args.some((arg) => typeof arg !== "string"))) {
      throw new Error(`${name}: args must be a string array`);
    }
    if (config.cwd !== undefined && typeof config.cwd !== "string") throw new Error(`${name}: cwd must be text`);
    validateStringRecord(config.env, `${name}: env`);
  } else {
    if (typeof config.url !== "string" || !config.url.trim()) throw new Error(`${name}: URL is required`);
    if (config.type !== "http" && config.type !== "sse") throw new Error(`${name}: URL transport must be http or sse`);
    validateStringRecord(config.headers, `${name}: headers`);
  }
  if (config.auth !== undefined && (!config.auth || typeof config.auth !== "object" || Array.isArray(config.auth))) {
    throw new Error(`${name}: auth must be an object`);
  }
  if (config.oauth !== undefined && (!config.oauth || typeof config.oauth !== "object" || Array.isArray(config.oauth))) {
    throw new Error(`${name}: oauth must be an object`);
  }
  const sdkErrors = validateServerConfig(name, config as never);
  if (sdkErrors.length > 0) throw new Error(sdkErrors.join("; "));
  return { name, config, enabled: config.enabled !== false };
}

async function validatedCwd(req: Request): Promise<{ cwd: string | undefined; roots: Set<string> }> {
  const cwd = new URL(req.url).searchParams.get("cwd") ?? undefined;
  const roots = await getAllowedFileRoots();
  if (cwd && !isExistingFilePathAllowed(cwd, roots)) throw new Error("Access denied");
  return { cwd, roots };
}

async function addProjectPreviews(project: McpScopeConfig, cwd: string, roots: Set<string>): Promise<void> {
  const folder = realpathSync(cwd);
  const { checkoutRoot } = await resolveProjectTrustRoot(folder);
  const resources = listProjectExecutableResources(folder, checkoutRoot, getAgentDir());
  const preview = readProjectMcpListing(folder, checkoutRoot, resources, roots, getAgentDir());
  const names = new Set(project.servers.map(({ name }) => name));
  for (const server of preview.mcpServers) {
    if (server.sourcePath === preview.mcpFile?.path || names.has(server.name)) continue;
    names.add(server.name);
    project.servers.push({
      name: server.name,
      enabled: server.enabled,
      editable: false,
      source: { path: server.sourcePath, provider: "MCP Config", level: "project" },
      config: {
        enabled: server.enabled,
        type: server.transport,
        command: server.command,
        args: server.args,
        cwd: server.cwd,
        url: server.url,
        ...(server.envNames.length > 0 && { env: Object.fromEntries(server.envNames.map((name) => [name, REDACTED_VALUE])) }),
        ...(server.headerNames.length > 0 && { headers: Object.fromEntries(server.headerNames.map((name) => [name, REDACTED_VALUE])) }),
      },
    });
  }
}

function sameFile(a: string, b: string): boolean {
  try {
    return realpathSync(a) === realpathSync(b);
  } catch {
    return a === b;
  }
}

/** A server another source supplies, shown read-only. SDK discovery already expanded `${VAR}`, so the config goes through the same redaction as every row. */
function externalEntry(server: MCPServer): McpServerEntry {
  const config = redactConfig({
    enabled: server.enabled,
    timeout: server.timeout,
    type: server.transport ?? (server.command ? "stdio" : server.url ? "http" : "stdio"),
    command: server.command,
    args: server.args,
    env: server.env,
    cwd: server.cwd,
    url: server.url,
    headers: server.headers,
    auth: server.auth,
    oauth: server.oauth,
    requestIdFormat: server.requestIdFormat,
    instructions: server.instructions,
  } as McpServerConfig);
  return {
    name: server.name,
    config,
    enabled: server.enabled !== false,
    editable: false,
    source: { path: server._source.path, provider: server._source.providerName, level: server._source.level },
  };
}

/** Whether this chat's project contributes servers the way a chat does: trusted, and not switched off by `mcp.enableProjectConfig`. */
async function projectAccess(cwd: string, params: URLSearchParams): Promise<{ enabled: boolean; untrusted: boolean }> {
  const policy = await getChatProjectPolicy(cwd, resolveAgentDir(), params.get("openingId") ?? undefined, params.get("sessionId") ?? undefined);
  const enabled = policy.trusted && getSetting<boolean>(await getSettingsForCwd(cwd), "mcp.enableProjectConfig") !== false;
  return { enabled, untrusted: policy.requiresTrust && !policy.trusted };
}

/**
 * Adds the servers SDK discovery finds in files and plugins this panel does not edit.
 * A server whose name the scope already lists stays as that editable entry.
 */
async function addExternalServers(response: McpConfigResponse, cwd: string | undefined, includeProject: boolean): Promise<void> {
  clearDiscoveryCache(); // discovery keeps file contents for the process; the listing must show the files as they are now
  const { items } = await loadCapability<MCPServer>(mcpCapability.id, {
    cwd,
    filter: (server) => includeProject || server._source.level !== "project",
  });
  const editable = [configPath("user"), ...(cwd ? [configPath("project", cwd)] : [])];
  for (const server of items) {
    if (editable.some((path) => sameFile(path, server._source.path))) continue;
    const scope = server._source.level === "project" ? response.project : response.user;
    if (!scope || scope.servers.some((entry) => entry.name === server.name)) continue;
    scope.servers.push(externalEntry(server));
  }
}

export async function GET(req: Request) {
  try {
    const { cwd, roots } = await validatedCwd(req);
    const user = readScope("user", undefined, roots);
    const project = cwd ? readScope("project", cwd, roots) : null;
    const response: McpConfigResponse = { user: user.scope, project: project?.scope ?? null };
    const access = cwd ? await projectAccess(cwd, new URL(req.url).searchParams) : { enabled: false, untrusted: false };
    if (cwd && response.project && !access.enabled) {
      await addProjectPreviews(response.project, cwd, roots);
      if (access.untrusted) response.project.untrusted = true;
    }
    await addExternalServers(response, cwd, access.enabled);
    applyEffectiveEnabledState(response, user.document);
    const { authStorage } = await getOmpRuntime();
    applySignedInState(user.scope, user.document, authStorage);
    if (project) applySignedInState(project.scope, project.document, authStorage);
    return Response.json(response);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return Response.json({ error: message }, { status: message === "Access denied" ? 403 : 500 });
  }
}

export async function PATCH(req: Request) {
  try {
    const { cwd, roots } = await validatedCwd(req);
    const body = await req.json() as {
      scope?: "user" | "project";
      name?: string;
      enabled?: boolean;
    };
    if (body.scope !== "user" && body.scope !== "project") throw new Error("Invalid MCP scope");
    if (body.scope === "project" && !cwd) throw new Error("cwd required for project MCP settings");
    if (typeof body.name !== "string" || validateServerName(body.name)) throw new Error("Invalid MCP server name");
    if (typeof body.enabled !== "boolean") throw new Error("enabled must be a boolean");

    const userPath = configPath("user");
    const projectPath = cwd ? configPath("project", cwd) : userPath;
    const scopedPath = body.scope === "user" ? userPath : projectPath;
    const scopedDocument = readDocument(body.scope, cwd, roots);
    const sourcePath = ownServer(scopedDocument, body.name) ? scopedPath : undefined;
    // The writer may inspect both files even when the entry belongs to one.
    readDocument("user", undefined, roots);
    if (cwd) readDocument("project", cwd, roots);

    await setMcpServerEnabled({
      userPath,
      projectPath,
      sourcePath,
      name: body.name,
      enabled: body.enabled,
    });
    return Response.json({ success: true });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return Response.json({ error: message }, { status: message === "Access denied" ? 403 : 400 });
  }
}

export async function PUT(req: Request) {
  try {
    const { cwd, roots } = await validatedCwd(req);
    const body = await req.json() as { scope?: "user" | "project"; servers?: McpServerEntry[] };
    if (body.scope !== "user" && body.scope !== "project") throw new Error("Invalid MCP scope");
    const scope = body.scope;
    if (scope === "project" && !cwd) throw new Error("cwd required for project MCP settings");
    if (!Array.isArray(body.servers)) throw new Error("servers must be an array");
    const servers = body.servers.map(validateServer);
    if (new Set(servers.map(({ name }) => name)).size !== servers.length) throw new Error("MCP server names must be unique");
    // The next read of this file refuses more than these limits, so a save beyond them would leave the scope unreadable.
    if (servers.length > MAX_SERVERS) throw new Error(`An MCP config holds at most ${MAX_SERVERS} servers.`);

    const path = configPath(scope, cwd);
    // Refuses a target outside the allowed folders before the lock file is created beside it.
    readDocument(scope, cwd, roots);
    mkdirSync(dirname(path), { recursive: true });
    // The SDK's writer takes this lock too, so a concurrent `/mcp add` or toggle cannot be overwritten by this read-modify-write.
    await withFileLock(path, async () => {
      const existing = readDocument(scope, cwd, roots);
      const restoredServers = servers.map(({ name, config }) => {
        const previous = ownServer(existing, name);
        const unknown = previous ? Object.fromEntries(Object.entries(previous).filter(([key]) => !Object.hasOwn(SERVER_KEYS, key))) : {};
        return {
          name,
          config: { ...unknown, ...restoreRedactedValues(config, previous, name, previous ? redactConfig(previous) : undefined) as McpServerConfig },
        };
      });
      const document: McpDocument = {
        ...existing,
        $schema: existing.$schema ?? "https://raw.githubusercontent.com/can1357/oh-my-pi/main/packages/coding-agent/src/config/mcp-schema.json",
        mcpServers: Object.fromEntries(restoredServers.map(({ name, config }) => [name, config])),
      };
      const text = `${JSON.stringify(document, null, 2)}\n`;
      if (Buffer.byteLength(text) > MAX_BYTES) throw new Error(`The MCP config would exceed ${MAX_BYTES} bytes.`);
      writePrivateFileAtomicSync(path, text);
      // The SDK caches config file text for the life of the process; sessions started or reconnected later must read this write.
      invalidateFsCache(path);
    });
    const updated = readScope(scope, cwd, roots);
    const user = scope === "user" ? updated : readScope("user", undefined, roots);
    applyEffectiveEnabledState({ user: user.scope, project: scope === "project" ? updated.scope : null }, user.document);
    return Response.json({ success: true, scope: updated.scope });
  } catch (error) {
    return Response.json({ error: error instanceof Error ? error.message : String(error) }, { status: 400 });
  }
}
