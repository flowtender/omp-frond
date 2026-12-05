/** Checks the structured settings the page edits as key-value rows or JSON, with omp's own validation where it has one and otherwise the shape omp's readers accept. */

import { loadAuthAccountPolicyConfig } from "@oh-my-pi/pi-ai/auth-broker/discover";
import { AccountPolicies } from "@oh-my-pi/pi-ai/auth/policy";
import type { AuthCredential } from "@oh-my-pi/pi-ai/auth/types";
import { BUILTIN_BLOB_DESTINATIONS } from "@oh-my-pi/pi-coding-agent/blob-broker/destinations";
import { EDIT_MODES, normalizeEditMode } from "@oh-my-pi/pi-coding-agent/edit/settings";
import { isForegroundKey } from "@oh-my-pi/pi-tui/theme/schema";

type Plain = Record<string, unknown>;

/** What a check needs to know about where the value will be saved. */
export interface StructuredContext {
  /** `retry.usageReservePct` in effect there: omp checks a policy's `reclaimAbovePct` against it. */
  usageReservePct: unknown;
  /** OAuth logins stored for `provider`, so omp can refuse a selector that names several accounts. */
  storedCredentials: (provider: string) => readonly AuthCredential[];
}

export interface StructuredSetting {
  /** `keyvalue`: one row per entry; `json`: the value as JSON text. */
  type: "keyvalue" | "json";
  /** Layers combine entry by entry, so a project editor starts from the project's own entries, not the merged ones. */
  merges?: true;
  /** Key-value rows pick their value from these. */
  choices?: readonly string[];
  /** Returns the value to save; throws a message that says why omp would reject or ignore it. Never echoes a secret. */
  validate: (value: unknown, context: StructuredContext) => unknown | Promise<unknown>;
}

function isPlain(value: unknown): value is Plain {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function entriesOf(path: string, value: unknown): Plain {
  if (!isPlain(value)) throw new Error(`${path} must be an object of entries`);
  return value;
}

function checkModelVariants(value: unknown): unknown {
  const entries = entriesOf("edit.modelVariants", value);
  for (const [selector, mode] of Object.entries(entries)) {
    if (selector.trim() === "") throw new Error("edit.modelVariants: a blank model selector would match every model");
    if (typeof mode !== "string" || normalizeEditMode(mode) === undefined) {
      throw new Error(`edit.modelVariants["${selector}"]: omp skips this entry because ${JSON.stringify(mode)} is not an edit mode (${EDIT_MODES.join(", ")})`);
    }
  }
  return entries;
}

const DESTINATIONS = Object.keys(BUILTIN_BLOB_DESTINATIONS);

/** Entries keyed by an image destination, each an object whose fields `checkField` accepts. */
function checkDestinations(path: string, value: unknown, checkField: (where: string, field: unknown) => void): unknown {
  const entries = entriesOf(path, value);
  for (const [destination, fields] of Object.entries(entries)) {
    const where = `${path}["${destination}"]`;
    if (!DESTINATIONS.includes(destination)) throw new Error(`${where}: omp has no image destination with this name and ignores it (${DESTINATIONS.join(", ")})`);
    if (!isPlain(fields)) throw new Error(`${where} must be an object of fields`);
    for (const [name, field] of Object.entries(fields)) checkField(`${where}.${name}`, field);
  }
  return entries;
}

function checkImageOptions(value: unknown): unknown {
  return checkDestinations("images.urls.options", value, (where, field) => {
    if (typeof field !== "string" && typeof field !== "number" && typeof field !== "boolean") {
      throw new Error(`${where}: omp ignores an option that is not text, a number or true/false`);
    }
  });
}

function checkImageCredentials(value: unknown): unknown {
  return checkDestinations("images.urls.credentials", value, (where, field) => {
    if (typeof field !== "string") throw new Error(`${where} must be text`);
  });
}

const SCOPE_KEYS = ["path", "paths", "pathPrefix", "pathPrefixes"];
const NESTED_KEYS = ["values", "items", "patterns"];

function checkRule(path: string, rule: Plain): void {
  if (typeof rule.pattern !== "string" || rule.pattern === "") throw new Error(`${path}.pattern must be a regular expression as text; without one the rule matches every command`);
  if (rule.flags !== undefined && typeof rule.flags !== "string") throw new Error(`${path}.flags must be text such as "i"`);
  try {
    new RegExp(rule.pattern, rule.flags ?? "");
  } catch (error) {
    throw new Error(`${path}: omp skips this rule because ${error instanceof Error ? error.message : String(error)}`);
  }
  if (typeof rule.tool !== "string" || rule.tool === "") throw new Error(`${path}.tool must name the tool the command is redirected to`);
  if (typeof rule.message !== "string" || rule.message === "") throw new Error(`${path}.message must say why the command is blocked`);
  if (rule.allowSubcommands !== undefined && (!Array.isArray(rule.allowSubcommands) || rule.allowSubcommands.some((item) => typeof item !== "string"))) {
    throw new Error(`${path}.allowSubcommands must be a list of text`);
  }
}

/** One entry of the list: a rule, or a folder-scoped entry that holds a rule, nested entries, or both, as omp resolves it. */
function checkRuleEntry(path: string, entry: unknown): void {
  if (!isPlain(entry)) throw new Error(`${path} must be an object; omp skips anything else`);
  let prefixes = 0;
  for (const key of SCOPE_KEYS) {
    const prefix = entry[key];
    if (prefix === undefined) continue;
    if (typeof prefix !== "string" && !(Array.isArray(prefix) && prefix.every((item) => typeof item === "string"))) {
      throw new Error(`${path}.${key} must be a folder path or a list of them`);
    }
    prefixes += typeof prefix === "string" ? 1 : prefix.length;
  }
  if (prefixes === 0) {
    checkRule(path, entry);
    return;
  }
  const inline = Object.fromEntries(Object.entries(entry).filter(([key]) => !SCOPE_KEYS.includes(key) && !NESTED_KEYS.includes(key)));
  if (Object.keys(inline).length > 0) checkRule(path, inline);
  for (const key of NESTED_KEYS) if (entry[key] !== undefined) checkRuleList(`${path}.${key}`, entry[key]);
}

function checkRuleList(path: string, list: unknown): void {
  if (!Array.isArray(list)) throw new Error(`${path} must be a list`);
  list.forEach((entry, index) => checkRuleEntry(`${path}[${index}]`, entry));
}

function checkInterceptorRules(value: unknown): unknown {
  checkRuleList("bashInterceptor.patterns", value);
  return value;
}

function checkModelTags(value: unknown): unknown {
  const tags = entriesOf("modelTags", value);
  for (const [id, tag] of Object.entries(tags)) {
    const where = `modelTags["${id}"]`;
    if (id.trim() === "") throw new Error("modelTags: a tag needs an id");
    if (!isPlain(tag)) throw new Error(`${where} must be an object with name, color and hidden`);
    if (tag.name !== undefined && typeof tag.name !== "string") throw new Error(`${where}.name must be text`);
    if (tag.color !== undefined && (typeof tag.color !== "string" || !isForegroundKey(tag.color))) {
      throw new Error(`${where}.color: omp ignores a color that is not one of its theme's foreground colors`);
    }
    if (tag.hidden !== undefined && typeof tag.hidden !== "boolean") throw new Error(`${where}.hidden must be true or false`);
  }
  return tags;
}

/** omp's loader (shape) and policy set (field ranges, reclaim above the reserve); throws omp's message when it rejects them. */
export async function loadAccountPolicies(accountPolicies: unknown, usageReservePct: unknown) {
  const config = await loadAuthAccountPolicyConfig({ accountPolicies, usageReservePct });
  return { config, policies: new AccountPolicies(config.accountPolicies, config.defaultReservePct) };
}

/** `loadAccountPolicies`, then omp's per-provider check against stored logins (one account per selector). */
async function checkAccountPolicies(value: unknown, context: StructuredContext): Promise<unknown> {
  const { config, policies } = await loadAccountPolicies(value, context.usageReservePct);
  for (const provider of new Set(config.accountPolicies.map((policy) => policy.provider))) policies.validateFor(provider, context.storedCredentials(provider));
  return config.accountPolicies;
}

/** The settings edited as key-value rows or JSON, keyed by setting path. */
export const STRUCTURED_SETTINGS: Record<string, StructuredSetting> = {
  "edit.modelVariants": { type: "keyvalue", merges: true, choices: EDIT_MODES, validate: checkModelVariants },
  "images.urls.options": { type: "keyvalue", merges: true, validate: checkImageOptions },
  "images.urls.credentials": { type: "json", validate: checkImageCredentials },
  "bashInterceptor.patterns": { type: "json", merges: true, validate: checkInterceptorRules },
  modelTags: { type: "json", merges: true, validate: checkModelTags },
  "auth.accountPolicies": { type: "json", validate: checkAccountPolicies },
};

/** How `path` is edited, or `undefined` when it is not one of the structured settings. */
export function structuredSetting(path: string): StructuredSetting | undefined {
  return Object.hasOwn(STRUCTURED_SETTINGS, path) ? STRUCTURED_SETTINGS[path] : undefined;
}
