/** Defines the TypeScript types for the settings and MCP server configuration API, shared by the web client and server. */

/** Which config a settings page edits: the global one, or the current project's own `.omp/config.yml`. */
export type SettingsScope = "global" | "project";

/** What a settings file can hold: the structured settings carry nested values. */
export type JsonValue = boolean | string | number | null | JsonValue[] | { [key: string]: JsonValue };

export type SettingsValue = JsonValue;

export interface SettingsOption {
  value: string;
  label: string;
  description?: string;
}

export type SettingsFieldType =
  | "boolean"
  | "select"
  | "text"
  | "secret"
  | "multiselect"
  | "list"
  | "number"
  | "providerLimits"
  | "keyvalue"
  | "json";

export interface SettingsField {
  path: string;
  tab: string;
  group?: string;
  label: string;
  description: string;
  type: SettingsFieldType;
  value: SettingsValue;
  defaultValue: SettingsValue;
  configured: boolean;
  /** Set in the requested project's own settings (`/api/settings?project=`), overriding the global value. */
  projectOverride?: boolean;
  options?: SettingsOption[];
  ordered?: boolean;
  condition?: string;
  /** i18n keys for a field frond describes itself (settings without SDK UI metadata); `label`, `description` and `group` carry the English text. */
  labelKey?: string;
  descriptionKey?: string;
  groupKey?: string;
  groupDescriptionKey?: string;
  /** Written at global scope only; `warningKey` is the one-line caution shown at the field. */
  globalOnly?: boolean;
  warningKey?: string;
  /** An environment variable supplies the effective value; `readOnly` when it outranks the config files. */
  envSource?: string;
  readOnly?: boolean;
  /** Protocol hosts (RPC, ACP) use the default until a config file sets the value. */
  hostDefault?: boolean;
  /** The global value can be removed so the default applies again. */
  clearable?: boolean;
  /** A structured field whose value GET never returns and PATCH never echoes: saving replaces it. */
  writeOnly?: boolean;
  /** Layers add up entry by entry: in a project the field shows only the project's own entries. */
  merges?: boolean;
  /** A project value counts as a resource that needs trust; an untrusted project's value is ignored. */
  requiresProjectTrust?: boolean;
}

export interface SettingsTab {
  id: string;
  label: string;
  groups: string[];
  /** i18n key for `label` on a page frond adds. */
  labelKey?: string;
}

export interface WebThemePalette {
  name: string;
  colorScheme: "dark" | "light";
  variables: Record<string, string>;
}

export interface WebThemeConfig {
  names: { dark: string; light: string };
  // omp builds a palette for its two themes; upstream's extra theme ids resolve
  // through CSS only, so indexing by any ResolvedTheme yields possibly-undefined.
  palettes: { dark: WebThemePalette; light: WebThemePalette } & Record<string, WebThemePalette | undefined>;
}

/** Render-affecting settings the transcript view reads from omp's config. */
export interface DisplaySettings {
  hideThinkingBlock: boolean;
  /** omp's `display.cacheMissMarker`: a line under each assistant turn that lost a warm prompt cache. */
  cacheMissMarker: boolean;
  /** omp's `tui.reactions`: the agent opens some replies with an emoji reacting to the prompt, which the transcript pins to the reply's border. */
  reactions: boolean;
}

export interface SettingsResponse {
  tabs: SettingsTab[];
  fields: SettingsField[];
  availableThemes: Array<{ name: string; colorScheme: "dark" | "light" }>;
  theme: WebThemeConfig;
}

/** What a dedicated editor needs of one setting: its value and state, without the text a settings page shows. */
export type SettingsEditorField = Pick<SettingsField, "path" | "type" | "value" | "defaultValue" | "configured" | "projectOverride" | "envSource" | "readOnly">;

/** Response of `GET /api/settings?editor=<id>`. */
export interface SettingsEditorResponse {
  fields: SettingsEditorField[];
}

export type McpTransport = "stdio" | "http" | "sse";

export interface McpServerConfig {
  enabled?: boolean;
  timeout?: number;
  type?: McpTransport;
  /** Encoding of outgoing JSON-RPC request ids; omp's default is "number". */
  requestIdFormat?: "string" | "number";
  /** Whether the server's own instructions go into the system prompt; omp's default is true. */
  instructions?: boolean;
  command?: string;
  args?: string[];
  env?: Record<string, string>;
  cwd?: string;
  url?: string;
  headers?: Record<string, string>;
  auth?: Record<string, unknown>;
  oauth?: Record<string, unknown>;
}

export interface McpServerEntry {
  name: string;
  config: McpServerConfig;
  enabled: boolean;
  editable?: boolean;
  /** Whether an OAuth credential is stored for the server; set for servers this panel can edit. */
  signedIn?: boolean;
  source?: {
    path: string;
    provider: string;
    level: "user" | "project" | "native";
  };
}

export interface McpScopeConfig {
  scope: "user" | "project";
  path: string;
  servers: McpServerEntry[];
  /** The project is not trusted, so its servers from other tools' files are inert previews until it is. */
  untrusted?: boolean;
  error?: string;
}

export interface McpConfigResponse {
  user: McpScopeConfig;
  project: McpScopeConfig | null;
}
