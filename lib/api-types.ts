/** Declares the TypeScript types shared between the omp-frond web UI and its API for MCP, skill, and project trust settings. */

export interface SkillSearchResult {
  package: string;
  installs: string;
  url: string;
}

export type SkillInstallScope = "global" | "project";

export interface SkillInstallInfo {
  package: string;
  scope: SkillInstallScope;
  source: string;
  sourceType?: string;
  skillsShUrl?: string;
  skillPath?: string;
  ref?: string;
  versionHash?: string;
  canCheckForUpdates: boolean;
}

export type SkillUpdateState =
  | "up-to-date"
  | "update-available"
  | "unsupported"
  | "error";

export interface SkillUpdateResult {
  package: string;
  scope: SkillInstallScope;
  state: SkillUpdateState;
  currentVersion?: string;
  latestVersion?: string;
  message?: string;
}

export interface SkillInfo {
  name: string;
  description: string;
  filePath: string;
  baseDir: string;
  disableModelInvocation: boolean;
  sourceInfo: {
    source?: string;
    scope?: string;
  };
  install?: SkillInstallInfo;
}

export interface SkillsResponse {
  skills: SkillInfo[];
  diagnostics: ResourceDiagnostic[];
  projectResourcesLoaded: boolean;
  /** Skills the effective `disabledExtensions` already hides from sessions; they are listed here all the same. */
  disabledSkills: string[];
}

export interface SkillContentResponse {
  content: string;
}

/** One file of a bulk `PATCH /api/skills`; `error` means it was left as it was. */
export interface SkillToggleResult {
  filePath: string;
  error?: string;
}

export interface ProjectTrustStatus {
  requiresTrust: boolean;
  trusted: boolean;
  /**
   * The permanent decision for the canonical project root, or null when
   * no one selected an always option.
   */
  decision: boolean | null;
  /** The canonical project root that owns the permanent decision. */
  decisionPath?: string;
  /** The decision is recorded for the root rather than this exact cwd. */
  inherited: boolean;
  /**
   * Set only for a folder that requires no trust when `trust.json` could not
   * be read; `decision` is then null although one may exist. A folder that
   * requires trust reports the failure as an error instead.
   */
  decisionError?: string;
}

export type ProjectTrustChoice = "trust-chat" | "distrust-chat" | "always-trust" | "always-distrust";

export interface ProjectExecutableResource {
  /**
   * `template`: `systemPromptTemplates` in a project settings file names a path outside the checkout and the agent folder.
   * `accountPolicies`: a project settings file sets `auth.accountPolicies` or `task.agentAccountPools`, which select the provider account a chat or subagent uses.
   */
  kind: "tool" | "extension" | "hook" | "mcp" | "template" | "accountPolicies";
  /** Path to the source relative to this checkout's root. */
  path: string;
}

/**
 * Why omp-frond does not trust a fresh folder by itself when a project server is
 * added to it (`trustFreshFolderAndWrite()` in `lib/project-trust.ts`): a
 * decision is inherited by every folder below it, so trusting this one would
 * trust `path` too.
 * - `home`: the folder is the home folder;
 * - `root`: it is a filesystem root;
 * - `contains-home`: it holds the home folder (`path`);
 * - `contains-agent-dir`: it is, or holds, Pi's agent folder (`path`);
 * - `contains-folder`: it holds another folder omp-frond knows (`path`): a
 *   session's folder, its project, or a folder chosen in omp-frond;
 * - `contains-project`: it holds a project whose resources need trust and
 *   which has no decision (`path`), such as a repository cloned into it;
 * - `too-many-folders`: it holds more folders than omp-frond reads to look for
 *   such a project (`path` is the folder itself).
 */
export interface FreshFolderTrustBreadth {
  kind: "home" | "root" | "contains-home" | "contains-agent-dir" | "contains-folder" | "contains-project" | "too-many-folders";
  path: string;
}

// ---------------------------------------------------------------------------
// Settings › MCP. Every refusal carries `{ error, reason }`: `error`
// is an English diagnostic, `reason` a code the panel translates.
// ---------------------------------------------------------------------------

export type McpScope = "global" | "project";
export type McpTransportKind = "stdio" | "http";
/** What a project entry may change of the global server of its name (the SDK's `OVERRIDE_KEYS`). */
export type McpOverrideKey = "enabled" | "exposure" | "toolExposure";

/** A value the SDK resolves before it connects: a stdio `env` value, an HTTP header, or `oauth.clientSecret`. */
export interface McpConfigFieldRef {
  kind: "env" | "header" | "oauth-client-secret";
  /** The variable or header name; absent for `oauth.clientSecret`. */
  name?: string;
}

/**
 * A value that reads environment variables of the process connecting the
 * server (`${NAME}` or `$NAME`), named without expanding anything: a stdio
 * server gets them in its environment, an HTTP server in a header or in the
 * OAuth client secret it is sent.
 */
export interface McpVariableReference extends McpConfigFieldRef {
  variables: string[];
}

export type McpConfigFileProblemReason =
  /** The file is not JSON. */
  | "unparsable"
  /** Not an object with an `mcpServers` object. */
  | "invalid-shape"
  /** `autoEnableCodemode` is set to something other than a boolean; the servers still load. */
  | "auto-enable-codemode-invalid"
  /** A project file that is a symbolic link to nothing. */
  | "link-dangling"
  /** A project file whose real path is outside the folders omp-frond may read. */
  | "link-outside"
  /** Not a regular file (a directory, a FIFO, a device). */
  | "not-a-file"
  /** A project file larger than 1 MiB. */
  | "too-large"
  /** A project file that declares more servers than omp-frond lists (`MCP_PROJECT_MAX_SERVERS`, 200). */
  | "too-many-servers"
  | "unsupported-preview"
  | "unreadable";

export interface McpConfigFileProblem {
  reason: McpConfigFileProblemReason;
  error: string;
}

export interface McpConfigFileInfo {
  scope: McpScope;
  /** `<agent-dir>/mcp.json` or `<cwd>/.pi/mcp.json`, as the SDK names it. */
  path: string;
  /** Where the path leads when it, or a folder above it, is a symbolic link. */
  realPath?: string;
  exists: boolean;
  /** A problem other than `auto-enable-codemode-invalid` means no server of the file is listed. */
  problems: McpConfigFileProblem[];
  autoEnableCodemode?: boolean;
}

/**
 * One `mcpServers` entry, described from the file without resolving anything:
 * no `${VAR}` is expanded and no `!command` runs. Literal env and header
 * values are never included, and URL and argument parts that look like
 * secrets are masked.
 */
export interface McpServerInfo {
  name: string;
  scope: McpScope;
  sourcePath: string;
  /**
   * Identifies the entry's content, to tell a changed entry from the one a
   * status was recorded for: an HMAC of its canonical JSON under a per-process
   * key (`mcpConfigKey()`), never the JSON, which holds literal values.
   */
  configKey: string;
  enabled: boolean;
  /** False when the SDK's validator was unavailable; nothing below was checked. */
  validated: boolean;
  /** The SDK's reason for refusing the entry; it never connects. */
  invalidError?: string;
  /**
   * The entry is not a JSON object (`"name": "text"`), so it has no `enabled`
   * to switch: `enabled` reads true, pi refuses it, and it can only be removed.
   */
  notAnObject?: true;
  /**
   * What a connection uses: HTTP whenever the entry has a `url` key, as the
   * SDK's transport decides, even where the validator took it for stdio
   * (`type: "stdio"` beside a `url`). An entry with `invalidError` never
   * connects and gets the validator's reading (none for legacy SSE).
   */
  transport?: McpTransportKind;
  /** The exposure knob as the MCP host stores it; the web UI never narrows it. */
  exposure?: string;
  /** How many tools `toolExposure` gives an exposure of their own, by exact name or pattern; absent when none. */
  toolExposureCount?: number;
  /** The entry's `description`, as written: what pi lists the server with in the system prompt. */
  description?: string;
  command?: string;
  args?: string[];
  /** The configured working directory, relative to the session's. */
  cwd?: string;
  envNames: string[];
  url?: string;
  headerNames: string[];
  /** An HTTP server without an `Authorization` header or `auth` signs in with OAuth when it answers 401. */
  usesOAuth: boolean;
  /** An HTTP server's `auth.provider`: it sends that pi provider's token (signed in under Settings › Models) instead of using OAuth. */
  authProvider?: string;
  /**
   * Whether `mcp-auth.json` holds an access token for the server (by its name
   * and URL, else the record older versions kept by URL alone, as the SDK
   * reads it); absent when unknown or not an OAuth server.
   */
  signedIn?: boolean;
  /**
   * Whether `mcp-auth.json` holds anything for the server: tokens, or what a
   * sign-in stores before any token (a dynamic client registration, the PKCE
   * verifier and state), which a cancelled or expired sign-in leaves behind.
   * Sign out removes all of it. Absent when unknown or not an OAuth server.
   */
  oauthStateStored?: boolean;
  /** Values that run a shell command on every connection. */
  commandFields: McpConfigFieldRef[];
  /** Values that read the host's environment variables on every connection; a `!command` is in `commandFields` instead. */
  variableReferences: McpVariableReference[];
  /** The field that references the frontend password variable. */
  webPasswordField?: McpConfigFieldRef;
  /** Some of `command`, `args` or `url` was masked. */
  masked: boolean;
  /** A global entry the project file defines too; the project's replaces it while the project is trusted. */
  shadowedByProject?: boolean;
  /** A project entry that may replace a same-named user entry after trust. */
  replacesGlobal?: boolean;
  /**
   * A project entry without `command`, `url` or `type`: it changes only
   * `enabled`, `exposure` and `toolExposure` of the global server of its name
   * (pi 1.0.1), and `keys` are the ones it sets. While pi loads it, the fields
   * above describe the global server with those changes, which is what
   * sessions in the project connect.
   */
  override?: { keys: McpOverrideKey[] };
  /** A global entry the project's override changes while the project is trusted; the counterpart of `override`. */
  overriddenByProject?: boolean;
}

/**
 * Why the MCP or project trust route refused a request. Codes describe their
 * conditions rather than the route that added them; the
 * status a route answers with is noted where routes differ.
 */
export type McpRefusalReason =
  /** `cwd` is empty or not an absolute path. */
  | "cwd-invalid"
  /** `cwd` is outside the folders omp-frond may read, has a `..` segment, or does not exist. */
  | "cwd-denied"
  /** `cwd` is not a directory (anymore). */
  | "cwd-not-directory"
  /** A mutating request that did not come from omp-frond's own page (origin or host check). */
  | "request-denied"
  /** A mutating request whose body is not sent as JSON. */
  | "content-type"
  /** `trust.json` cannot be read, or is locked by another process: 500 from `GET /api/project-trust`, 409 from writes, add, Test and sign-in. */
  | "trust-unreadable"
  /** The project has no resources that need trust (anymore), so there is nothing to trust (`/api/project-trust`). */
  | "trust-not-required"
  /** A session in the folder is running, and trusting would rebuild it mid-run (`/api/project-trust`). */
  | "session-busy"
  /** The body is not a request the route can act on. */
  | "invalid-request"
  /** A project entry, and no decision trusts the project, so its `.pi/mcp.json` is neither written nor connected. */
  | "project-untrusted"
  /** The file to write is not JSON; it was left as it is (`path`). */
  | "unparsable"
  /** The file to write is not an object with an `mcpServers` object; left as it is (`path`). */
  | "invalid-shape"
  /** The file does not define the server (anymore) (`path`, `name`). */
  | "server-missing"
  /** The entry is not a JSON object, so it cannot be switched on or off, only removed (`path`, `name`). */
  | "entry-not-object"
  /** The entry references a web password variable, so omp-frond refuses to enable, add, test or sign in to it (`name`). */
  | "web-password"
  /** The SDK's validator refuses the entry (`name`; `error` is the validator's message, which names fields, never values). */
  | "server-invalid"
  /** The file already defines a server of that name (`name`; `path` when the writer found it under the lock; `suggestedName` on add). */
  | "name-taken"
  /** A project file that is a symbolic link to nothing (`path`). */
  | "link-dangling"
  /** A project file whose real path is outside the folders omp-frond may read (`path`). */
  | "link-outside"
  /** The path is not a regular file (`path`). */
  | "not-a-file"
  /** A project file larger than 1 MiB (`path`). */
  | "too-large"
  /** A project file that declares more than 200 servers, which omp-frond neither lists nor acts on (`path`). */
  | "too-many-servers"
  /** Another process held the file's lock for longer than the writer waits (`path`). */
  | "locked"
  /** Sign-in or sign-out of a server that does not use OAuth: only an HTTP server without an `Authorization` header does (`name`). */
  | "sign-in-not-oauth"
  /** No sign-in has that id: it ended over a minute ago, or omp-frond restarted (`/api/mcp/sign-in/[flowId]`). */
  | "sign-in-unknown"
  /** The sign-in is not waiting for a redirected address: not yet, or not anymore. */
  | "sign-in-not-waiting"
  /** The pasted text is not a URL. The sign-in keeps waiting. */
  | "redirect-invalid"
  /** The pasted URL's `state` is not this sign-in's: it belongs to another one. The sign-in keeps waiting. */
  | "redirect-state-mismatch"
  /** The pasted URL carries no authorization `code`. The sign-in keeps waiting. */
  | "redirect-no-code"
  /** The pasted URL is the authorization server's refusal (`error`); `error` holds its description. The sign-in keeps waiting. */
  | "redirect-denied"
  /** `add`: nothing in the pasted text could be read as a server. */
  | "import-failed"
  /** `add`: a value the paste left to fill in is missing or invalid. */
  | "fields-incomplete"
  /** `add`: the name is not one pi accepts (letters, digits, `_` and `-`) (`name`). */
  | "name-invalid"
  /** `add`: the server holds a literal secret (`fields`), so it is saved only in the global `mcp.json`. */
  | "secret-global-only"
  /** `add`: the server sends variables of the omp-frond host to a remote party (`names`); the request must confirm them. */
  | "host-env-confirm"
  /** `add` with `trustFolder`: the folder is no longer fresh (a decision, or resources that need one), so it was not trusted (`trust`). */
  | "folder-not-fresh"
  /** `add` with `trustFolder`: trusting the folder would trust more than it (`breadth`), so omp-frond does not do it by itself. */
  | "trust-too-broad"
  /** Reading failed unexpectedly; `error` says how. */
  | "internal";

export interface McpErrorResponse {
  error: string;
  reason: McpRefusalReason;
  /** The configured path of the file a write refusal is about. */
  path?: string;
  /** The server a refusal is about. */
  name?: string;
  /** `name-taken` on add: a name the file does not define yet. */
  suggestedName?: string;
  /** `host-env-confirm`: the host variables the server would be sent. */
  names?: string[];
  /** `secret-global-only`: where the literal secrets are (`env.API_KEY`, `headers.Authorization`, `url`). */
  fields?: string[];
  /** `trust-too-broad`: what trusting the folder would trust too. */
  breadth?: FreshFolderTrustBreadth;
  /** `folder-not-fresh`, and a write that failed after trusting: the folder's trust now, when it could be read. */
  trust?: ProjectTrustStatus;
  /**
   * `add` with `trustFolder`: the write failed after the folder was trusted,
   * and taking the trust back failed too, so the folder stays trusted with
   * nothing added. `reason` is the write's.
   */
  trustKept?: true;
}

/** Inert previews of executable project MCP sources found before trust. */
export interface ProjectMcpListing {
  /** The primary project `.omp/mcp.json` preview. */
  mcpFile?: McpConfigFileInfo;
  /** All MCP sources considered for the preview, including unread or unsupported files. */
  mcpFiles?: McpConfigFileInfo[];
  /** Entries ordered by source file and by their order within the file. */
  mcpServers: McpServerInfo[];
  /** Listing failed unexpectedly. */
  mcpError?: string;
}

/**
 * GET /api/project-trust: the browser's trust status and file-only MCP
 * previews for the trust dialog. Nothing is resolved or run.
 */
export interface ProjectTrustResponse extends ProjectTrustStatus, ProjectMcpListing {
  projectRoot: string;
  resources: ProjectExecutableResource[];
}

/**
 * GET /api/project-trust when `trust.json` cannot be read (500): the listing
 * still comes along, since it does not depend on the trust store, so the
 * dialog can show it while saying why the status is unknown.
 */
export interface ProjectTrustUnreadableResponse extends ProjectMcpListing {
  error: string;
  reason: "trust-unreadable";
}

export interface AppUpdateResponse {
  currentVersion: string;
  latestVersion: string;
  updateAvailable: boolean;
  releaseUrl: string;
}

export interface PushConfigResponse {
  publicKey: string;
}

export type PluginScope = "global" | "project";
export type PluginResourceKind = "extension" | "skill" | "prompt" | "theme";

export interface PluginResourceInfo {
  kind: PluginResourceKind;
  name: string;
  path: string;
  relativePath: string;
}

/** One source file of a standalone extension; `relativePath` is within the extension's own folder. */
export interface PluginExtensionFile {
  path: string;
  relativePath: string;
}

/** What an extension's text registers, read statically (nothing is run). */
export interface PluginExtensionRegistrations {
  hooks: string[];
  commands: string[];
  tools: string[];
  shortcuts: string[];
  flags: string[];
}

export interface PluginStandaloneExtensionInfo extends PluginResourceInfo {
  kind: "extension";
  scope: PluginScope;
  enabled: boolean;
  /** Entry file first; one entry for a single-file extension. */
  files: PluginExtensionFile[];
  /** The comment the entry file opens with. */
  description?: string;
  registrations: PluginExtensionRegistrations;
}

export type PluginUpdateState =
  | "update-available"
  | "up-to-date"
  | "unsupported"
  | "error";

export interface PluginUpdateResult {
  source: string;
  scope: PluginScope;
  displayName: string;
  type: "npm" | "git";
  state: PluginUpdateState;
  message?: string;
}

/** Where omp's `disabledExtensions` is read and written for the project: the layer it comes from and that layer's config file. */
export interface PluginExtensionSettings {
  layer: "global" | "project";
  path: string;
}

/** The plugins list: the SDK inventory, the standalone extensions and the `disabledExtensions` list that switches them. */
export interface PluginsResponse extends InstalledPluginsResponse {
  standaloneExtensions: PluginStandaloneExtensionInfo[];
  projectResourcesLoaded: boolean;
  extensionSettings: PluginExtensionSettings;
}

/** The versions an upgrade of an npm or git plugin moved between; `from` is empty when omp recorded none. */
export interface PluginUpgradeResult {
  from: string;
  to: string;
  /** The version or the resolved revision differs; a git plugin on a moving ref can change with the version unchanged. */
  changed: boolean;
}

/** `POST /api/plugins` `upgrade`: the plugins list read after the upgrade, with its outcome. */
export interface PluginUpgradeResponse extends PluginsResponse {
  upgrade: PluginUpgradeResult;
}

/** An npm, git or linked plugin from omp's plugin manager; each layer of its enablement is a separate field. */
export interface InstalledNpmPluginInfo {
  kind: "npm";
  name: string;
  version: string;
  path: string;
  /** The runtime lock's (`omp-plugins.lock.json`) enable. */
  globalEnabled: boolean;
  /** The project lists the plugin in `.omp/plugin-overrides.json` `disabled`; always false for an untrusted project. */
  projectDisabled: boolean;
  /** The plugin is among those `getEnabledPlugins` returns for this project's sessions. */
  effective: boolean;
}

/** A marketplace plugin as one registry scope lists it. */
export interface InstalledMarketplacePluginInfo {
  kind: "marketplace";
  /** `name@marketplace`. */
  id: string;
  scope: "user" | "project";
  version?: string;
  installPath?: string;
  /** The registry entry's `enabled`, true when unset. */
  entryEnabled: boolean;
  /** Set on a user entry that an enabled project entry of the same id overrides. */
  shadowedBy?: "project";
  /** The entry is enabled and not shadowed. */
  effective: boolean;
}

export type InstalledPluginInfo = InstalledNpmPluginInfo | InstalledMarketplacePluginInfo;

export interface InstalledPluginsResponse {
  plugins: InstalledPluginInfo[];
}

/** A marketplace registered with omp, as the SDK's marketplace registry stores it. */
export interface MarketplaceInfo {
  name: string;
  sourceType: "github" | "git" | "url" | "local";
  sourceUri: string;
  catalogPath: string;
  addedAt: string;
  updatedAt: string;
}

export interface MarketplacesResponse {
  marketplaces: MarketplaceInfo[];
  /** The marketplace an `add` registered. */
  marketplace?: MarketplaceInfo;
}

/** Where a catalog entry's files come from: a path in the marketplace, or a remote source. */
export type MarketplacePluginSource =
  | string
  | { source: "github"; repo: string; ref?: string; sha?: string }
  | { source: "url"; url: string; ref?: string; sha?: string }
  | { source: "git-subdir"; url: string; path: string; ref?: string; sha?: string }
  | { source: "npm"; package: string; version?: string; registry?: string };

/** A plugin a marketplace catalog lists. */
export interface MarketplacePluginInfo {
  name: string;
  source: MarketplacePluginSource;
  description?: string;
  version?: string;
  author?: { name: string; email?: string };
  homepage?: string;
  repository?: string;
  license?: string;
  keywords?: string[];
  category?: string;
  tags?: string[];
}

/** An installed marketplace plugin's version beside the version its catalog publishes now. */
export interface MarketplacePluginVersionInfo {
  /** `name@marketplace`. */
  pluginId: string;
  scope: "user" | "project";
  from: string;
  /** Undefined for a remote source whose catalog entry declares no version. */
  to?: string;
  /** The catalog or the plugin's manifest declares a version; false when `to` is the "0.0.0" fallback. */
  declared: boolean;
}

/** A `MarketplacePluginVersionInfo` row whose catalog version is an upgrade. */
export interface MarketplacePluginUpdateInfo {
  pluginId: string;
  scope: "user" | "project";
  from: string;
  to: string;
}

export interface MarketplacePluginsResponse {
  plugins: MarketplacePluginInfo[];
  versions: MarketplacePluginVersionInfo[];
  updates: MarketplacePluginUpdateInfo[];
}

/** What an upgrade of one installed plugin would reinstall in one scope. */
export interface MarketplaceUpgradePreview {
  scope: "user" | "project";
  from?: string;
  to?: string;
  change?: "upgrade" | "reinstall" | "downgrade";
}

/** The answer to `preview-install`: the SDK found nothing that would refuse the install. */
export interface MarketplaceInstallPreviewResponse {
  valid: true;
}

export interface MarketplaceUpgradePreviewResponse {
  upgrades: MarketplaceUpgradePreview[];
}

// --- omp-frond fork additions (not part of pi upstream) -----------------------

/** A discovery complaint surfaced next to the resources it affected. */
export interface ResourceDiagnostic {
  type: "error" | "warning" | "info";
  message: string;
  path?: string;
}

/** How a model role's value is scoped when written back to config. */
export type ModelRoleScope = "global" | "project";

export interface ModelRoleModelRef {
  provider: string;
  modelId: string;
  name?: string;
  /** Thinking level pinned by a `:level` suffix on the role's selector. */
  thinkingLevel?: string;
}

/** The facts omp's Models hub shows beside the model a role runs. */
export interface ModelRoleModelFacts {
  /** Where auto-compaction triggers; `tokens` is absent when it is off or the window is unknown. */
  compaction: { tokens?: number; basis?: string; source: string };
  /** Measured speed from this machine's own usage. */
  perf?: { samples: number; tps: number; ttftMs: number | null };
}

/** What an unset role runs instead. */
export interface ModelRoleFallback {
  /** The role omp falls back to, named only when that role resolves to the same model. */
  role?: string;
  model?: ModelRoleModelRef;
  /** omp's built-in priority patterns for the role, tried when nothing is configured. */
  priorityChain: string[];
}

/**
 * One of omp's model roles as the browser sees it.
 *
 * omp assigns a model per scope of work — `default` for ordinary turns, `smol`
 * for cheap subagent work, `slow` for deep reasoning, `plan` for plan mode,
 * `commit` for changelogs, and so on — all stored in the `modelRoles` record in
 * `~/.omp/agent/config.yml`.
 */
export interface ModelRoleAssignment {
  /** Role id, e.g. `smol`. */
  role: string;
  /** Short uppercase chip omp renders next to the model name, e.g. `SMOL`. */
  tag?: string;
  /** Human label, e.g. `Fast`. */
  name: string;
  /** omp theme color name for the role chip. */
  color?: string;
  /** Built-in roles come from omp; anything else was added in config. */
  builtin: boolean;
  /** Functional but hidden from omp's own selector UI. */
  hidden: boolean;
  /** `kind` roles take non-chat models (image, search, speech, judge); omp lists them apart from the chat roles. */
  section: "chat" | "kind";
  /** Raw configured selector, e.g. `anthropic/claude-sonnet-4-6:high`. */
  selector?: string;
  /** The global and project layers' own selectors, when set. */
  layers?: { global?: string; project?: string };
  /** 1-based position in omp's Ctrl+P role cycle, absent when the role is not in it. */
  cycleIndex?: number;
  /** Models omp retries with, in order, when the role's model fails (`retry.fallbackChains`). */
  retryChain?: string[];
  /** Present while the role has no selector. */
  fallback?: ModelRoleFallback;
  /** Facts about the model the role runs, configured or fallen back to. */
  facts?: ModelRoleModelFacts;
  /** Which persisted layer supplies the effective value. */
  source: ModelRoleScope | "default";
  /** Full merge provenance, including runtime and config-overlay layers. */
  provenance: "env" | "runtime" | "overlay" | "project" | "global" | "default";
  /** The model the selector currently resolves to, when it resolves at all. */
  resolved?: ModelRoleModelRef;
  /** Resolver complaint, e.g. a selector that matches nothing available. */
  warning?: string;
}

export interface ModelRoleCandidate {
  selector: string;
  provider: string;
  name: string;
  thinkingLevels: string[];
}

export interface ModelRoleSettingsResponse {
  roles: ModelRoleAssignment[];
  candidates: Record<string, ModelRoleCandidate[]>;
}

/**
 * One `compaction.modelThresholds` entry: where omp compacts a model's context. `key` is an exact
 * `provider/model-id` or a `…*` prefix; `entry` is the stored value (a token count, `"f<tokens>"` or `"<n>%"`).
 */
export interface CompactionLimit {
  key: string;
  entry: number | string | null;
  /** `entry` as omp's model hub shows it (`90k`, `f400k`, `80%`); empty for a `null` entry. */
  text: string;
  /** The config layer holding the entry. */
  layer: ModelRoleScope;
}

/** The limits a scope shows: the global layer's, or for a project those two layers merged, the project's entry winning a shared key. */
export interface CompactionLimitsResponse {
  limits: CompactionLimit[];
}

/** Where omp found an agent definition. */
export type AgentSource = "bundled" | "user" | "project";

/**
 * The per-agent settings that hold text in the panel, each one entry of a record setting keyed by agent name:
 * `model` (`task.agentModelOverrides`), `prewalk` (`task.agentPrewalk`), `prewalkAuto` (`task.agentPrewalkAuto`),
 * `advisor` (`task.agentAdvisor`), `requestBudget` (`task.agentSoftRequestBudget`), `serviceTier`
 * (`task.agentServiceTierOverrides`) and `compactionLimit` (`task.agentCompactionThresholdOverrides`).
 */
export type AgentTextProperty = "model" | "prewalk" | "prewalkAuto" | "advisor" | "requestBudget" | "serviceTier" | "compactionLimit";

/** One per-agent value as omp's own notation shows it, and the config layer that holds it. */
export interface AgentSettingValue {
  text: string;
  layer: ModelRoleScope;
}

/** One agent omp discovers, with what `task.*` settings say about it in the scope shown. */
export interface AgentSettingsEntry {
  name: string;
  description: string;
  source: AgentSource;
  /** The agent's definition file; absent for a bundled agent. */
  filePath?: string;
  /** `task.disabledAgents` lists the agent. */
  disabled: boolean;
  /** The layer whose list decides `disabled`: a project's own list replaces the global one whole. */
  disabledLayer: ModelRoleScope;
  /** What the agent's own definition says, which an override replaces. */
  defaults: { model?: string; prewalk?: string; advisor?: string };
  values: Partial<Record<AgentTextProperty, AgentSettingValue>>;
  /** `task.agentAccountPools`: provider id → the identity keys of the OAuth accounts the agent may use. */
  accountPools: Record<string, { keys: string[]; layer: ModelRoleScope }>;
}

/** A model an agent setting can name, as the Model roles pickers list it. */
export interface AgentModelChoice {
  selector: string;
  provider: string;
  name: string;
}

/** A stored OAuth account an agent's account pool can name. */
export interface AgentAccount {
  provider: string;
  /** omp's identity key for the account, such as `email:you@example.com|org:<id>`. */
  identityKey: string;
  orgName?: string;
}

export interface AgentServiceTierChoice {
  value: string;
  label: string;
  description: string;
}

/** The agents a scope shows: the global layer's settings, or for a project those and the project's own merged entry by entry. */
export interface AgentsUpdateResponse {
  agents: AgentSettingsEntry[];
}

export interface AgentsResponse extends AgentsUpdateResponse {
  models: AgentModelChoice[];
  accounts: AgentAccount[];
  serviceTiers: AgentServiceTierChoice[];
  /** `task.softRequestBudget`, the budget an agent without its own entry runs under. */
  requestBudgetDefault: number;
}

/** The config layer that owns a model preset: omp reads the highest one whole, never merging same-name entries. */
export type ModelPresetSource = "global" | "project" | "overlay" | "runtime";

/**
 * One of omp's model presets (`modelPresets.<name>`): a named snapshot of the
 * role assignments and `defaultThinkingLevel`, saved and activated as a whole.
 */
export interface ModelPresetView {
  name: string;
  source: ModelPresetSource;
  /** The current role setup matches this preset (omp's `findActiveModelPreset`). */
  active: boolean;
  /** Role id → omp model-role selector. */
  modelRoles: Record<string, string>;
  /** Role id → `provider/modelId` its selector resolves to among the available models. */
  resolved: Record<string, string>;
  /** Absent in a preset that leaves the default thinking level alone. */
  defaultThinkingLevel?: string;
  /** Why omp cannot read the entry; `modelRoles` is empty then. */
  invalid?: string;
}

export interface ModelPresetsResponse {
  presets: ModelPresetView[];
}

type ModelPresetProvenance = ModelRoleAssignment["provenance"];

/** A role whose effective assignment differs from the preset after activating it: another layer decides it. */
export interface ModelPresetShadowedRole {
  role: string;
  /** The preset's selector; absent when the preset leaves the role unset. */
  expected?: string;
  /** The selector that won instead; absent when the role ended up unset. */
  actual?: string;
  source: ModelPresetProvenance;
}

export interface ModelPresetShadowedThinking {
  expected: string;
  actual?: string;
  source: ModelPresetProvenance;
}

export interface ModelPresetActivateResponse {
  roles: ModelRoleAssignment[];
  presets: ModelPresetView[];
  shadowed: ModelPresetShadowedRole[];
  shadowedThinking?: ModelPresetShadowedThinking;
  /** The open chat's new model, when one was open and switched. */
  live?: { provider: string; modelId: string };
  /** The roles were saved, but the open chat could not switch to the new default. */
  liveError?: string;
}

export interface OmpWebReleaseInfo {
  version: string;
  tagName: string;
  name: string;
  body: string;
  htmlUrl: string;
  publishedAt: string | null;
}

export interface OmpWebPackageInfo {
  version: string;
}

export type OmpWebInstallPlanReason =
  | "disabled"
  | "latest-package-unavailable"
  | "current-version-unknown";

export interface OmpWebInstallPlan {
  canInstall: boolean;
  manager: "bun" | "npm";
  command: string;
  alternateCommand: string;
  packageVersion?: string;
  reason?: OmpWebInstallPlanReason;
  restartRequired: boolean;
}

export type OmpWebUpdateAvailability =
  | "up-to-date"
  | "installable"
  | "manual";

export interface OmpWebUpdateResponse {
  currentAppVersion: string;
  latestRelease: OmpWebReleaseInfo;
  latestPackage: OmpWebPackageInfo | null;
  updateAvailable: boolean;
  availability: OmpWebUpdateAvailability;
  install: OmpWebInstallPlan;
  checkedAt: string;
}

/**
 * State of omp-frond's password lock, as served by `GET /api/web-access`.
 *
 * Re-exported from the credential store so the settings panel and the store
 * cannot drift; the import is type-only, so nothing from `bin/` reaches the
 * browser bundle.
 */
export type { WebAuthStatus as WebAccessStatus } from "@/bin/web-auth-store.js";

export type PromptBlockId = "base" | "append" | "title";

/**
 * `winner`: omp uses this file. `superseded`: another file overrides it, whether or not it exists.
 * `open`: nothing exists here that omp uses, and a file written here would override the current winner.
 */
export type PromptCandidateState = "winner" | "superseded" | "open";

export interface PromptCandidate {
  path: string;
  level: "project" | "user";
  /** `text` is a literal prompt; `template` is rendered with live context. Append and title files are `text`. */
  kind: "text" | "template";
  providerId: string;
  providerName: string;
  exists: boolean;
  /** The file exists but lies outside the allowed file roots (a project link pointing elsewhere), so its text is withheld and it cannot be saved. */
  restricted?: true;
  /** Empty when the file does not exist or is restricted. */
  content: string;
  /** sha256 of `content`; `null` when the file does not exist or is restricted. */
  hash: string | null;
  state: PromptCandidateState;
}

/** A config directory a new prompt file can be written to. */
export interface PromptScope {
  id: "cwd" | "nearest" | "repo" | "user";
  dir: string;
  level: "project" | "user";
}

export interface PromptBlockView {
  id: PromptBlockId;
  /** In omp's precedence order, highest first. */
  candidates: PromptCandidate[];
  winnerPath: string | null;
  scopes: PromptScope[];
}

/**
 * The base prompt a chat was built with. `file`: a `SYSTEM.md` or `SYSTEM_TEMPLATE.md`. `model-template`: the
 * `systemPromptTemplates` file for the chat's model. `bundled`: omp's own prompt, with the template omp tried and dropped, if any.
 */
export type PromptBaseSource =
  | { kind: "file"; path: string; template: boolean }
  | { kind: "model-template"; path: string; pattern: string }
  | { kind: "bundled"; fallback?: { path: string; reason: "missing" | "empty" | "invalid" } };

/** Where a chat's system prompt came from: the base prompt's source and the context files and skills built into it. */
export interface PromptProvenance {
  base: PromptBaseSource;
  sources: Array<{ kind: "instruction-files" | "skills"; label: string; path?: string }>;
}

/** One entry of the global `systemPromptTemplates` map and the template file it names. */
export interface PromptTemplateEntry {
  /** The model-name fragment omp matches case-insensitively against `provider/id`. */
  pattern: string;
  /** The path as config.yml stores it: absolute or starting with `~/`. */
  configuredPath: string;
  /** `configuredPath` with `~` expanded; the file the editor reads and writes. */
  path: string;
  /** The file lies directly in the templates directory, the only place the editor writes to. */
  editable: boolean;
  exists: boolean;
  /** Empty when the file does not exist. */
  content: string;
  /** sha256 of `content`; `null` when the file does not exist. */
  hash: string | null;
}

export interface PromptTemplatesView {
  /** `<agent dir>/prompts`, where new template files go. */
  dir: string;
  /** In config order. */
  entries: PromptTemplateEntry[];
}

/** The text of omp's own prompt for a block that a file replaces. A block with no bundled prompt, or a SDK without prompt files on disk, has no entry. */
export interface PromptBundledTexts {
  base?: string;
  title?: string;
}

export interface PromptBlocksResponse {
  blocks: PromptBlockView[];
  templates: PromptTemplatesView;
  bundled: PromptBundledTexts;
}

/** `POST /api/prompt-files/templates`: maps `pattern` to `<templates dir>/<fileName>`. */
export interface PromptTemplateAddRequest {
  pattern: string;
  fileName: string;
}

/** `DELETE /api/prompt-files/templates`: drops the entry and keeps its file. */
export interface PromptTemplateRemoveRequest {
  pattern: string;
}

/** `PUT /api/prompt-files`. `baseHash` is the hash the editor loaded (`null`: the file did not exist); `force` skips the comparison. */
export interface PromptFileSaveRequest {
  /** The session cwd the editor is open for; the scopes a file may be written to depend on it. */
  cwd: string;
  path: string;
  content: string;
  baseHash: string | null;
  force?: boolean;
}

export interface PromptFileSaveResponse {
  /** sha256 of the saved content, the `baseHash` of the next save. */
  hash: string;
}

/** The 409 body: the file's current state on disk, which no longer matches the request's `baseHash`. */
export interface PromptFileConflictResponse {
  error: string;
  /** `null` when the file does not exist. */
  content: string | null;
  hash: string | null;
}

/** What rendering a draft prompt file returns; `basis` says whether an open chat's tools and skills or the default tools were used. */
export type PromptPreviewResult =
  | { ok: true; basis: "chat" | "generic"; blocks: string[] }
  | { ok: false; error: string; line?: number; column?: number };
