/** Derives the stable per-process HMAC key that identifies an `mcp.json` entry's content, used by the project MCP listing. */

import { createHmac, randomBytes } from "node:crypto";

// How an `mcp.json` entry is identified across the modules that compare
// entries: the project MCP listing (`lib/project-mcp-listing.ts`) tags each
// entry with its key so a changed entry is told from an unchanged one.

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * How deep `canonicalJson()` follows arrays and objects. Real entries are a
 * few levels deep; the entries hashed include an untrusted repository's
 * `.pi/mcp.json`, which `JSON.parse` accepts hundreds of thousands of levels
 * deep, and one recursion per level would overflow the stack at a few
 * thousand.
 */
export const MCP_CONFIG_KEY_MAX_DEPTH = 64;

/** What stands for an array or object below the depth limit: not JSON, so no value prints as it. */
const TOO_DEEP = "<too deep>";

/**
 * JSON with sorted keys, so an entry compares equal however its file orders it.
 * Total: past `MCP_CONFIG_KEY_MAX_DEPTH` levels an array or object prints as a
 * fixed marker instead of being followed. The result only has to be the same
 * for the same value, so two entries that differ only that deep compare equal.
 */
export function canonicalJson(value: unknown, depth = 0): string {
  if (Array.isArray(value) || isRecord(value)) {
    if (depth >= MCP_CONFIG_KEY_MAX_DEPTH) return TOO_DEEP;
    if (Array.isArray(value)) return `[${value.map((item) => canonicalJson(item, depth + 1)).join(",")}]`;
    return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${canonicalJson(value[key], depth + 1)}`).join(",")}}`;
  }
  return JSON.stringify(value) ?? "null";
}

// One key per server process: hot reload re-evaluates this module, globalThis keeps it.
const CONFIG_KEY_SECRET: symbol = Symbol.for("pi-web:mcp-config-key-secret");

/**
 * What identifies an entry's content, so a status recorded for it can be
 * dropped once the entry changes: an HMAC of its canonical JSON (sorted keys)
 * under a key this process picked at random. Never the JSON itself, which
 * would carry every literal env and header value to the browser, and not a
 * plain hash either, which a weak password in an otherwise visible entry
 * would not survive. Stable for the life of the process, like the statuses
 * it is compared with.
 */
export function mcpConfigKey(value: unknown): string {
  const store = globalThis as Record<symbol, Buffer | undefined>;
  const secret = (store[CONFIG_KEY_SECRET] ??= randomBytes(32));
  return createHmac("sha256", secret).update(canonicalJson(value)).digest("base64url");
}

/**
 * The key of an `mcp.json` entry as pi loads it: the validator's copy when it
 * accepts the entry (`validated`, the return of `validateMcpServerConfig()`),
 * else the entry as written. The copy has the exposure aliases resolved
 * (`codemode-deferred` reads `codemode`), and it is what `loadMcpConfig()`
 * hands the MCP host, so the host and Settings key an entry alike.
 */
export function mcpEntryConfigKey(value: unknown, validated: unknown): string {
  return mcpConfigKey(isRecord(validated) ? validated : value);
}
