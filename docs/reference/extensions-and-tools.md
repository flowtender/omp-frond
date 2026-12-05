# Tools, project trust, plugins, skills and the ask form

How omp-frond exposes omp's tool settings and extension surfaces to the browser.

## Tool settings
**Settings › OMP settings › Tools** edits omp's own Tools page, not a session's
tool list. The **Global / This project** toggle in
[`SettingsConfig`](../../components/SettingsConfig.tsx) selects `<agent dir>/config.yml`
or `<cwd>/.omp/config.yml`. [`GET /api/settings?project=…`](../../worker/api/settings/route.ts)
returns effective values and flags project overrides. **use global** removes one
override; **Reset page to global** removes the overrides on the current page.
Both use `DELETE /api/settings?project=…&path=…` with one or more `path` parameters.
See [Settings panels](settings-panels.md#navigation-and-scope) for scope and
reload behavior, and for selecting PowerShell through omp's `shellPath`. Frond
has no separate PowerShell switch and does not edit a `defaultTools` list.

omp selects tools from its own settings and available resources. Frond does
not pin a separate tool list to a chat; any older pins in saved transcripts
are ignored.

`get_state` waits for extension binding and joins the agent's prompt blocks
with newlines for the System panel. If the joined string is empty, the handler
falls back to the session getter.

## Inspecting a chat's tools

- Bare `/tools` in the composer sends `execute_slash_command`, not a model
  prompt. The worker's `buildToolsMarkdown` report lists current declarations
  followed by tools mounted as commands, and
  [`ToolReportDialog`](../../components/ToolReportDialog.tsx) displays it. It works
  in a saved chat after a worker restart: the command opens the saved session
  if needed and generates a fresh report. Neither the command nor the report
  becomes a transcript entry or an item in the composer's input history.
- `get_tools` returns `name`, `description`, and `active` for each registered
  tool. `active` means **enabled**, not necessarily declared to the model:
  `declarationHidden: true` marks an enabled tool missing from the top-level
  declarations. The top-bar
  [Tools panel](../../components/ToolDefinitionsPanel.tsx) lists only
  `active && !declarationHidden`. The RPC does not supply parameter schemas or
  prompt guidelines. See [MCP](mcp.md) for MCP naming and presentation.
- `GET /api/tools` (`lib/tools-service.ts`) lists tools with no session, for the
  "All tool calls" row in Settings when `get_tools` has not loaded. It returns the
  builtins from the SDK's `BUILTIN_TOOL_NAMES` (`active` when the default state is
  `on`) plus custom tools loaded from user-level paths only, the set an untrusted
  project's session loads. Loading runs those tools' factories. Extension and MCP
  tools appear only in a session's `get_tools`.
- Live tool timers use the worker's start timestamp. See
  [Tool events and cards](transcript.md#tool-events-and-cards) for active-tool
  snapshots, reconnect behavior, and why nested calls are excluded.

## Custom tool icons

[`ToolBlockIcon`](../../components/ToolBlockIcon.tsx) draws a tool's icon as a theme-coloured alpha mask. It asks the chat's icon index first and falls back to the built-in kind it picks from the tool name (`/tool-icons/<kind>.svg` in `public/`).

- [`ToolIconProvider`](../../components/ToolIconProvider.tsx) wraps `ChatWindow` and Settings › UI. It loads `GET /api/tool-icons?cwd=&sessionId=&openingId=` through [`useToolIconIndex`](../../hooks/useToolIconIndex.ts) and reloads when the folder, session or opening changes. Outside a provider the index is empty.
- [`lib/tool-icons-service.ts`](../../lib/tool-icons-service.ts) builds the index: `exact` (tool name), `mcpServers` (server name from a result's label) and `globs` (name patterns). [`lookupToolIcon`](../../lib/tool-icon-index.ts) asks in that order.
- A tool in the session takes the first of: its own `icon` (an SVG string, an SVG path relative to the tool's file, `{ icon, color }`, or a function returning one of these, waited for 2 s); the `.svg` named like the tool's file beside it; then the project's `.omp/tool-icons/` and the user's `<agent dir>/tool-icons/`. A folder's `tool-icons.json` entries (`{ "icons": [{ "tool" | "mcp" | "source": …, "icon": "file.svg", "color": "success" }] }`, exactly one condition each) come before its `<tool name>.svg` files. `tool` and `source` are patterns where `*` matches any run; `source` matches the tool's absolute source path.
- `color` is one of `TOOL_ICON_COLORS` (`lib/tool-icon-index.ts`); another value is dropped. A failing `tool-icons.json` or entry is logged with `console.warn` and skipped.
- Every icon is an SVG of at most 64 KiB containing `<svg`. A map entry's file has to stay inside its folder after links resolve (`isExistingPathWithinRoots`). An untrusted project's folder is not read (`getChatProjectPolicy`). The tool's own `icon` runs in the tool's code, which is already loaded, so it is not contained.
- The worker stores each icon in `globalThis.__ompToolIcons` under the SHA-256 of its bytes (newest 512 kept) and serves it at `GET /api/tool-icons/<hash>.svg` ([`worker/api/tool-icons/[file]/route.ts`](../../worker/api/tool-icons/[file]/route.ts)) with `Cache-Control: immutable`, `nosniff` and a CSP that blocks all loading. A hash the store lacks answers 404 uncached, as after a worker restart.
- The session's tools come from `getAllToolInfos()` (file path from `sourceInfo.path` when absolute, `mcpServerName`) and `getToolByName()`; omp's tool wrappers forward a custom tool's own members, so `icon` survives wrapping. Without a session the index holds name files and `tool` and `mcp` entries only. See [ADR 0009](../adr/0009-serve-custom-tool-icons-by-content-hash.md).

## Extension status and widgets

- [`ExtensionStatusBar`](../../components/ExtensionStatusBar.tsx) renders
  `ctx.ui.setStatus(key, text)` as cells below the composer, sorted by key.
  Empty visible text is omitted for plain cells, which retain ANSI styling.
  A key with the `command:` prefix becomes a button only when the trimmed
  suffix starts with `/` and has more than one character. The button uses the
  ANSI-stripped, whitespace-collapsed label or falls back to the command.
  Thus `setStatus("command:/mode toggle", "Build")` sends `/mode toggle` through
  the chat's send handler. Command cells are disabled while the chat is busy.
- The entire command cell is the hit target. With a coarse pointer,
  [`app/globals.css`](../../app/globals.css) makes the status line at least
  44 CSS pixels tall when there is a command cell and gives widget triggers
  the same height. Without a command cell the widget triggers stay 35 pixels tall.
- `ctx.ui.setWidget` accepts lines or a factory that the worker renders to
  lines. The worker retains status and widget snapshots in `get_state`.
  [`ExtensionWidgets`](../../components/ExtensionWidgets.tsx) puts widget
  triggers and status cells in one horizontally scrolling row. A trigger
  with content opens a single panel above the row; the first widget with two
  or three lines starts expanded if present at mount. Placement shows as an
  arrow, not a different panel location. A change to an existing widget's lines
  highlights its trigger until updates have been idle for 1.1 seconds.
  Passing `undefined` removes a status or widget by key.

## Project trust is omp-frond's own
We handle trust differently from omp. omp has no trust store — it runs a
repository's extensions because you ran it there. A browser tab is not that 
decision, so
[`lib/project-trust.ts`](../../lib/project-trust.ts) keeps its own decisions.
An untrusted opening skips project-local executable resources and project MCP
configuration, not user MCP servers. Skills and rules are data and still load.
See [Project trust](../project-trust.md) and [MCP](mcp.md).

## Plugins and skills
- `GET /api/plugins` returns `PluginsResponse`: the SDK inventory (`plugins`) beside `standaloneExtensions`, `projectResourcesLoaded` and `extensionSettings`. The inventory counts the project as trusted only when `projectPluginsTrusted` in `lib/project-plugin-trust.ts` allows it: the folder's trust decision is positive and, when the folder ships a `settings.json`, explicit. `projectConfigDirs` in the same file lists the project folders (`.omp`, then the legacy `.pi`) whose `extensions/` directories the route scans. The route reads and writes no `settings.json`, and omp-frond reads and writes no `packages` list: an existing `packages` key in a user's `settings.json` stays on disk, unused.
- `POST /api/plugins { action: "enable"|"disable", source, scope }` switches the plugin `source` through the SDK's `setInstalledPluginEnabled` (`setPluginEnabled` in `lib/omp-plugins.ts`), as `omp plugin enable|disable` does. A marketplace id changes the registry entry in `scope` (`global` is the user registry, `project` the project registry); an npm plugin changes the user runtime lock, and `scope` does not apply. A name or id the inventory does not list answers 404, as does a marketplace id not installed in the requested scope. `scope: "project"` answers 403 for a project that `projectPluginsTrusted` refuses. `scope: "project"` for an npm plugin answers 409: the project's `.omp/plugin-overrides.json` `disabled` list is shown (`projectDisabled`), but the SDK has no writer for it. The package panel's group switch sends one such request per plugin.
- `POST /api/plugins { action: "install"|"uninstall"|"upgrade", source }` drives omp's `PluginManager` for npm and git plugins in the user plugins root (`~/.omp/plugins`), as `omp plugin install|uninstall|upgrade` do. `source` is the install spec (`name`, `name[feature]`, a git URL) for `install` and the plugin name for the other two. `upgrade` calls `validateUpgrade` then `upgrade`, which keeps the plugin's enabled state and features, and answers the `PluginsResponse` plus `upgrade: PluginUpgradeResult` (`from`, `to`, `changed`); `validateUpgrade` refusing (not installed, linked or installed from a local path) answers 400 with the SDK's message. omp installs npm and git plugins for the user only, so `scope: "project"` on any of the three answers 400, before the project trust check. The npm plugin rows carry no update-available state. The route ends `enable`, `disable`, `install`, `uninstall` and `upgrade` with `clearPluginCaches(cwd)`, so the answer already shows the change.
- `/api/plugins/marketplaces` (`worker/api/plugins/marketplaces/route.ts`) lists marketplaces and adds, removes and refreshes them through the SDK's `MarketplaceManager` (`createMarketplaceManager` in `lib/omp-plugins.ts`). `POST { action: "add", source }`, `{ action: "remove", name }` and `{ action: "update", name? }` (no `name` refreshes all) return the marketplace list; `add` also returns the new `marketplace`. Marketplace registries are user-level, so the route takes no `cwd` and checks no project trust. A source the SDK's `classifySource` calls `local` must exist inside the allowed file roots, symlinks resolved (`isExistingFilePathAllowed` in `lib/file-access.ts`), else the route answers 403. SDK failures (duplicate, unknown name, catalog renamed upstream, invalid catalog) answer 400 with the SDK's message. Each mutation clears the SDK's plugin caches.
- `/api/plugins/marketplaces/plugins` (`worker/api/plugins/marketplaces/plugins/route.ts`) browses and installs marketplace plugins through the same `MarketplaceManager`. Every request carries a `cwd` inside the allowed file roots (else 403). `GET ?cwd&marketplace?` returns `MarketplacePluginsResponse`: the catalog's plugins (`listAvailablePlugins`; every marketplace's when `marketplace` is omitted, though an entry does not name its marketplace), each installed plugin's version beside the catalog's (`versions`, from `listCatalogVersions`) and the rows that are upgrades (`updates`, from `checkForUpdates`). `POST { cwd, action, scope? }` takes `preview-install` (`validateInstallPlugin`) and `install` (`installPlugin`) with `{ name, marketplace, force? }`, `preview-upgrade` (`previewUpgradePlugin`, answers `upgrades`) and `upgrade` (`upgradePlugin`) with `{ id }`, and `uninstall` (`uninstallPlugin`) with `{ id }`; `install`, `upgrade` and `uninstall` answer `readInstalledPlugins`' inventory. `scope` is the SDK's registry scope, `user` or `project`; the SDK's own rules apply when it is omitted (an install defaults to `user`, an upgrade or uninstall of a plugin installed in both scopes is refused). The route opens the project registry only when `projectPluginsTrusted` (`lib/project-plugin-trust.ts`) allows the project: `scope: "project"` for any other project answers 403 before the SDK runs, and without `scope` the manager sees the user registry alone. The manager clears the SDK's plugin caches itself after `installPlugin`, `uninstallPlugin` and `setPluginEnabled`, so the route does not. A reinstall keeps a disabled plugin disabled (`installPlugin` carries `enabled: false` over). SDK failures answer 400 with the SDK's message.
- `lib/omp-plugins.ts` `readInstalledPlugins(cwd, { projectTrusted })` is the SDK-backed plugin inventory (`InstalledPluginsResponse` in `lib/api-types.ts`) that `GET /api/plugins` serves as `plugins`. npm, git and linked plugins come from `PluginManager.list()`, marketplace plugins from `MarketplaceManager.listInstalledPlugins()` (scope, `shadowedBy`), and the effective state of npm plugins from `getEnabledPlugins`. Each npm row keeps `globalEnabled` (the runtime lock), `projectDisabled` (`.omp/plugin-overrides.json` `disabled`) and `effective` apart; each marketplace row keeps `scope`, `entryEnabled`, `shadowedBy` and `effective` (entry enabled and not shadowed). It reads no `settings.json`. For an untrusted project the SDK is called with the agent directory as cwd, because `getEnabledPlugins` always reads `<cwd>/.omp/plugin-overrides.json` and walks up from cwd for a project root, and the marketplace manager gets no project registry path. `clearPluginCaches(cwd)` drops the SDK's plugin caches (`clearPluginRootsAndCaches`); `PluginManager` writes do not.
- Top-level modules under `~/.omp/agent/extensions` (and a trusted project's `.omp/extensions`) are reported as `standaloneExtensions`. `enabled` follows omp's effective `disabledExtensions` ids (`extension-module:<name>`), read through the SDK's settings for the project (`lib/extension-disabled-settings.ts`). `PluginsResponse.extensionSettings` names the layer that list comes from and its config file. The panel lists the modules under their scope and toggles one through `POST /api/plugins { action: "enable"|"disable", extension, scope }`, where `scope` is the folder the module sits in. The toggle edits the layer that is in effect: without a project list, the global one (the SDK's global setter and `flush()` on `<agent dir>/config.yml`); with one, the project's `.omp/config.yml`. omp replaces the global list with a project's list rather than merging them, so a project gets its own list only through `POST /api/plugins { action: "override-extensions" }`, which copies the inherited ids, and returns to the global list through `{ action: "use-global-extensions" }`, which removes the key. An empty project list is an override, not inheritance. Writing the project layer needs an explicit trust decision even when the folder only ships a `settings.json`, which omp-frond's session gate alone would wave through. Extension switches do not touch the plugin caches.
- `worker/api/plugins/route.ts` discovers standalone extensions inside the canonical agent-home or trusted project extension directories. `lib/extension-source.ts` lists the entry file first and skips symlinks and `node_modules`; it checks canonical containment before reading source for either the inventory's `description` and `registrations` or `GET /api/plugins/source?cwd&scope&path&file`. The panel selects an extension by scope and `path` (`extensionKey` in `components/PluginsConfig.tsx`), because two modules in one scope can share a name; the source route matches `path` against the discovered extensions, never opening it directly, and selects a listed file by name. It serves the file read-only without adding the extensions directory to `/api/files`. The panel formats the displayed text with Prettier in `lib/source-format.ts`.
- **What an open chat picks up after a plugin change.** `refreshPluginResources` in `lib/rpc-manager.ts` does what omp's `/reload-plugins` does (`reloadTuiPluginState` in the SDK's `slash-commands/builtin-marketplace.ts`): it drops the plugin-root caches (`clearPluginCaches`), rescans task agents (`refreshAgentDiscovery`, which also republishes them to the open chat's `task` tool) and rediscovers skills and file slash commands (`AgentSession.refreshSkillsAndCommands()`, which rebuilds the system prompt), then the session reconnects its MCP servers (`reconnectMcpServers`, the path `reload_mcp` uses). The typed `/reload-plugins` (`execute_slash_command`) runs exactly that and reads no session file, as in omp; during a response it skips the MCP reconnect and says so. The `reload` command (the `/reload` entry, and Settings' and Plugins' "reload session" buttons) first runs `AgentSession.reload()`, which is `switchSession` on the same session file: it re-reads the transcript and emits `session_switch` to the extensions already bound. It then runs `refreshPluginResources` and the MCP reconnect, because its callers exist to apply configuration and plugin changes; omp has no `/reload` builtin, and its extension `ctx.reload()` is `session.reload()` alone. A plugin's extension modules, hooks and tools are bound once in `createAgentSession` and need a new chat, as the SDK's own `/reload-plugins` text says ("restart omp to apply their changes"). `lib/plugin-reload-scope.test.mjs` pins what a reload rediscovers (skill, file slash command, task agent) against what it does not (extension tools).
- `/api/skills` uses omp's own `loadSkills()`, so `.omp/skills`, `~/.omp/agent/skills`, `.claude/skills`, plugin skills and `.agents/skills` are listed exactly as a session sees them.
- Skill toggling edits only the `disable-model-invocation` frontmatter key. See [Settings panels](settings-panels.md#skills-and-plugins) for the file checks and the instructions viewer.
- **New-chat skill checklist.** `components/NewChatSkills.tsx` appears under the composer's extension status bar only on the new-conversation screen (`ChatWindow` `isEmptyNew`), collapsed, with a per-scope summary such as "5/7 global, 2/2 project". Expanded, it shows one list per scope; `sourceLabel` in `components/SkillsConfig.tsx` tags project skills, and skills from configured paths and plugins count as global. It lists the skills `GET /api/skills?cwd` returns (plugin-provided ones included, one row per skill, no rows for plugins or standalone extensions) except those the effective `disabledExtensions` already hides (`SkillsResponse.disabledSkills`; an untrusted project's own layer does not count, as in its sessions). `hooks/useNextChatSkills.ts` keeps the names switched **off** in localStorage, so a newly installed skill starts on. `useAgentSession.ensureNewSession` sends them as `disabledSkills`; a toggle after the empty runtime exists goes through the `set_chat_disabled_skills` command, which the server refuses once the chat has a message. [Sessions](sessions.md) describes how the chat applies and keeps the selection.
- `/api/skills/install` shells through `npx skills add ... --agent claude-code`. The `skills` CLI has no `omp` agent, and its `pi` agent writes `~/.pi/agent/skills`, which omp does **not** read; the Claude layout is discovered by default.

## The `ask` tool is a form, drawn by `ui.formDialog` (SDK >= 18.18.3)
`ask` takes one HTML `<form>` (`{ html }`). A host without `ui.formDialog` gets the
SDK's field-by-field fallback through `select`/`input`/`editor`, which loses the
model's preselections and checkbox state in the browser, so `rpc-manager.ts`
implements `formDialog` and `components/FormDialog.tsx` draws the form.

- The server parses the HTML with the SDK's own `parseHtmlForm` and ships a reduced
  shape (`lib/form-dialog-types.ts`): no raw HTML reaches the browser, so nothing the
  model writes can run there. `<svg>` and `<img>` become numbered `media` blocks.
- Pictures come from `GET /api/agent/[id]/form-media/[token]/[index]`: the server loads
  them with `lib/form-media.ts` (URL, data URI, or a path resolved from the session cwd
  by the SDK's `resolveReadPath`; 10 MB cap, 10 s fetch timeout) and serves bytes with a
  sandboxing CSP. SDK 19.2 has no exported loader: its form's own (`ui/forms/html-form/media.ts`)
  registers pi-tui blobs and rasterizes SVG for the terminal, while the browser draws SVG
  itself. The browser never contacts a host the model chose. The token exists only while
  the dialog is open.
- The browser answers with its raw control state (`FormDialogState`); the server turns
  it into form data with the SDK's `choiceValue`/`textValue`, so the TUI and the
  browser agree on what a form submits. As in the TUI (SDK >= 19.2), rules never block
  Submit: the form is `noValidate`, and once the user leaves a field its broken answer
  is flagged (the browser's constraint message for text, a required check for choice
  groups) but still sent.
- A `<booldeck>` ships as `FormDialogForm.cards` (name, question, `title` index, blocks, and the
  `yes`/`no` labels the SDK resolved; pictures become `media` blocks like the form's own).
  `components/BooldeckCards.tsx` shows the cards one at a time under the form's other text, with
  progress ("3 of 8"), Back, and no/"Skip (no answer)"/yes as buttons, arrow keys (← no, → yes,
  ↑ skip, ↓ back) or a swipe (right yes, left no, up skip; the card moves by
  `transform`/`opacity` only). The answer buttons share one neutral look (`.booldeck-answer`);
  the accent marks only hover, keyboard focus and the side a revisited card was answered with.
  The answer rides `FormDialogState.cards` (verdict by card name, skipped cards absent), and
  `formDataFromState` submits `true`/`false` per named card. Going back keeps the earlier answer
  until the card is answered or skipped again. `FormDialog` holds the deck's position and
  disables Submit (and Ctrl/⌘+Enter) until the last card has been answered or skipped; the
  `ask.timeout` deadline still submits a partial deck. The ask tool itself rejects decks mixed
  with other controls, unnamed cards and duplicate names before the form opens.
- `ask.timeout` is the user's setting; unset, the form is not timed. When set, the
  browser submits its live values at the deadline (`timedOut`); the server's timer
  runs `FORM_TIMEOUT_GRACE_MS` later and submits the form's defaults if no browser
  answered.
- `ChatWindow` mounts `FormDialog` in the composer's place instead of as a modal overlay and
  hides `ChatInput` (kept mounted, so its draft survives) while a `form` request is open. The
  transcript above stays scrollable.
- In a radio or checkbox group's "Other" row, the radio or checkbox has to be selected for the
  text to count. The box is disabled while it is not, text typed earlier is kept, and a red
  notice says the text will not be sent. A radio answer deselects Other without clearing its text.
- The ask tool's transcript frame titles the call with its first question (and the question
  count) and, expanded, shows the form's own text (headings, paragraphs, lists) above each
  question, its fieldset legend when it has one, and the answer the model received. The
  browser posts `{ details, html }` to `POST /api/ask/answers`; `lib/ask-answers.ts` builds the
  view from the SDK's `parseHtmlForm` (`details.answers`, `details.notes`, `details.timedOut`)
  and `hooks/useAskAnswersView.ts` caches it per tool call in `lib/ask-display.ts` for the page's
  lifetime. `components/AskAnswers.tsx` draws it. Password answers, and answers whose name no
  form field carries, are masked. Images the result carries show under the frame. A result
  without answers (cancelled, error) keeps the generic input and result text, which also
  shows until the view has loaded.
- `form` is a blocking request (`lib/extension-ui-request.ts`), like `select` and
  `input`, so a parked form raises the attention notification.
- The older `askDialog` / `method: "ask"` path stays for extensions that call
  `ui.askDialog`; the `ask` tool no longer uses it.

## Blocking dialogs show one at a time
`AgentSessionWrapper.requestExtensionUi` (`lib/rpc-manager.ts`) serializes the blocking dialog
methods (`select`, `confirm`, `input`, `editor`, `ask`, `form`, `plan_review`) per session, as
omp's TUI does. The browser holds one dialog (`extensionDialog` in `hooks/useAgentSession.ts`),
so a second request would otherwise replace the first and never be answered.

- A request that arrives while another dialog is on screen waits in `uiDialogQueue`. It is not in
  `pendingUiRequests` or `pendingUiResponses`, has not been emitted, and its `timeout` has not started.
- The next request is presented, and its timer started, when the one on screen settles: the user
  answers, the timeout (plus the form's grace) fires, its `signal` aborts, Stop aborts
  `extensionUiAbortController`, or the session is destroyed.
- A waiting request settles without being shown when its own `signal` aborts (default value), when
  Stop aborts (rejection, as for a shown one) or when the session is destroyed (default value).
  No `extension_ui_closed` follows, because no request was emitted.
- A client that connects meanwhile replays only the dialog on screen (`pendingExtensionUiIds`,
  `pendingUiRequests`).
- Non-blocking methods (`notify`, `setStatus`, `setWidget`, `ui.custom` views) skip the queue.

### The "+N more" hint
The browser cannot see the dialogs that wait, so the server reports how many there are.

- `AgentSessionWrapper.announceQueuedUiDialogs` emits `extension_ui_queue` with `queued` (the
  length of `uiDialogQueue`) whenever that length changes: a request starts waiting, the next one is
  handed the slot, or a waiting one is aborted. Stop and dispose empty the queue and announce `0`.
- `queuedExtensionUiCount()` gives the same number to the events route, which sends it as
  `queuedExtensionUiCount` in the `connected` frame beside `pendingExtensionUiIds`. A reconnecting
  client starts from that count and does not depend on events it missed. `session_changed` does
  not carry it, and the hook leaves the count as it is.
- `useAgentSession` keeps the count as `queuedExtensionDialogs`. `ChatWindow` passes it to
  `ExtensionDialog` and `FormDialog`, whose footers show `+N more` through `ExtensionMoreHint`
  when it is above zero.
- `ctx.ui.custom()` views are not queued: each one is open, and the newest is the only one drawn
  (`lib/custom-view-stack.ts`). `hiddenCustomViewCount` (the stack length minus one) feeds the same
  hint in the custom view panel's header, and in its collapsed bar.
- Each hint counts what is hidden behind its own surface: queued dialogs on the dialog, views
  under the top one on the panel. The two are never added together.
