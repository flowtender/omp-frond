# Tools, project trust, plugins, skills and the ask form

How omp-frond exposes omp's tool settings and extension surfaces to the browser.

## Tool settings and tool pins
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

### Session API

- `POST /api/agent/new` accepts `toolNames`; `POST /api/agent/[id]` accepts
  `{ "type": "set_tools", "toolNames": [...] }`. A pin accepts only `read`, `bash`,
  `edit`, `write`, `grep` and `glob` (`PRESET_FULL`), removing duplicates. `[]`
  is a pin for **Chat only**, not a missing value. Omitting `toolNames` on
  `set_tools` clears the pin and returns to omp's configured selection.
- [`session-tool-selection.ts`](../../lib/session-tool-selection.ts) stores pins
  as append-only `custom` entries of type `pi-web:tool-selection`. The latest
  valid version-1 entry wins; `{ "version": 1, "cleared": true }` retracts earlier
  pins. `startRpcSession` saves a startup request only if there is no effective
  pin, so opening a saved chat cannot overwrite its existing selection.
- [`setRpcSessionTools`](../../lib/rpc-manager.ts) refuses changes while the
  session is running. Clearing the pin or crossing the Chat-only boundary
  rebuilds the wrapper; otherwise `setActiveToolSelection` updates it in place.
  For an offline saved chat the worker records the change before starting it.
  On startup and live changes, `withExtensionTools` adds registered tools
  outside `PRESET_FULL` to explicit nonempty lists. Only an empty pin passes
  `toolNames: []` with `restrictToolNames: true` to the SDK at startup; restricting
  nonempty lists at registration time would filter out extension tools.
- The browser has no session preset picker and sends neither `toolNames` on
  startup nor `set_tools`. [`session-composer.ts`](../../lib/session-composer.ts)
  still returns snapshot labels from [`tool-presets.ts`](../../lib/tool-presets.ts):
  `configured` for an unpinned restored chat, `none` for an empty list,
  `read-only` for `read`/`grep`/`glob`, `full` for the full list, and `default`
  for `read`/`bash`/`edit`/`write` or an unmatched nonempty list. Live snapshots
  classify the SDK's active declarations; `toolNames` separately reports the
  saved pin or `null`.

### Chat only and the system prompt

[`rpc-manager.ts`](../../lib/rpc-manager.ts) sets `agent.state.systemPrompt = []`
when starting Chat only. `beginExtensionBinding` reapplies the clear after binding;
the RPC `reload` and built-in plugin reload paths also reapply it. This clears
the current state, not omp's base prompt: the SDK can put its generated prompt
back when preparing a model turn. The extension command-context reload does
not reapply the clear.

`get_state` waits for extension binding and joins the agent's prompt blocks
with newlines for the System panel. If the joined string is empty, the handler
falls back to the session getter. In the current SDK that getter returns the
same block array, so Chat only can return `[]` rather than `""`.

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
- Live tool timers use the worker's start timestamp. See
  [Tool events and cards](transcript.md#tool-events-and-cards) for active-tool
  snapshots, reconnect behavior, and why nested calls are excluded.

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
- `/api/plugins` lists and toggles the legacy `packages` key in the agent directory's `settings.json` and the project's `settings.json` (`.omp/`, falling back to `.pi/`). Disabling a package replaces its four resource lists with empty arrays. Enabling removes those empty arrays and keeps other keys such as `autoload`; it cannot restore overwritten filters. The [Settings panels reference](settings-panels.md#shared-controls) describes how the group switch avoids overwriting them.
- Those package switches change Frond's list, not omp's installed-plugin enable state. The SDK's plugin loader reads its own installed-plugin registry and enable state, not the legacy resource filters or `autoload` field. The standalone extension switches below write settings that omp uses at runtime.
- `/api/plugins` install/remove/update still drive omp's `PluginManager` (`~/.omp/plugins`), which has no in-place update, so "update" reinstalls the spec with `force`. `canCheckForUpdates` comes from `lib/plugin-updates.ts`, and `npm:` sources resolve their install under `~/.omp/plugins/node_modules`.
- Top-level modules under `~/.omp/agent/extensions` (and a trusted project's `.omp/extensions`) are reported as `standaloneExtensions`. `enabled` follows omp's effective `disabledExtensions` ids (`extension-module:<name>`), read through the SDK's settings for the project (`lib/extension-disabled-settings.ts`). `PluginsResponse.extensionSettings` names the layer that list comes from and its config file. The panel lists the modules under their scope and toggles one through `POST /api/plugins { action: "enable"|"disable", extension, scope }`, where `scope` is the folder the module sits in. The toggle edits the layer that is in effect: without a project list, the global one (the SDK's global setter and `flush()` on `<agent dir>/config.yml`); with one, the project's `.omp/config.yml`. omp replaces the global list with a project's list rather than merging them, so a project gets its own list only through `POST /api/plugins { action: "override-extensions" }`, which copies the inherited ids, and returns to the global list through `{ action: "use-global-extensions" }`, which removes the key. An empty project list is an override, not inheritance. Writing the project layer needs an explicit trust decision even when the folder only ships a `settings.json`, which omp-frond's session gate alone would wave through. The `packages` bookkeeping stays in `settings.json` and is unrelated.
- `worker/api/plugins/route.ts` discovers standalone extensions inside the canonical agent-home or trusted project extension directories. `lib/extension-source.ts` lists the entry file first and skips symlinks and `node_modules`; it checks canonical containment before reading source for either the inventory's `description` and `registrations` or `GET /api/plugins/source?cwd&scope&path&file`. The panel selects an extension by scope and `path` (`extensionKey` in `components/PluginsConfig.tsx`), because two modules in one scope can share a name; the source route matches `path` against the discovered extensions, never opening it directly, and selects a listed file by name. It serves the file read-only without adding the extensions directory to `/api/files`. The panel formats the displayed text with Prettier in `lib/source-format.ts`.
- `/api/skills` uses omp's own `loadSkills()`, so `.omp/skills`, `~/.omp/agent/skills`, `.claude/skills`, plugin skills and `.agents/skills` are listed exactly as a session sees them.
- Skill toggling edits only the `disable-model-invocation` frontmatter key. See [Settings panels](settings-panels.md#skills-and-plugins) for the file checks and the instructions viewer.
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
