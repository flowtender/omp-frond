# Tools, project trust, plugins, skills and the ask form

How omp-frond exposes omp's tool settings and extension surfaces to the browser.

## Tool settings and tool pins
There are no tool presets. Settings › OMP settings › Tools edits omp's own
Tools tab. Like every omp settings page and Model roles, it carries its own
Global / This project toggle (`components/SettingsScopeToggle.tsx`) at the top of the page:
global writes `<agent dir>/config.yml`, project writes
`<cwd>/.omp/config.yml`, which wins in that project. Pages with a config of their own (UI, Models, Themes, MCP, Optimizations, Skills, Plugins, Access) have no toggle. Tool names can still be passed at session
creation (`POST /api/agent/new` → `toolNames[]`) or with `set_tools`; the
browser sends neither. When tools are fully disabled (`toolNames = []`),
`rpc-manager.ts` passes `toolNames: []` with `restrictToolNames: true` and runs
the session as Chat only (inherited from pi-web, with no browser control).

## Project trust is omp-frond's own
omp has no trust store — it runs a repository's extensions because you ran it
there. A browser tab is not that decision, so `lib/project-trust.ts` keeps a
store in `~/.omp/agent/omp-frond-trusted-projects.json` and, for an untrusted
project, filters project-local entries out of omp's discovered extension and
custom-tool paths and disables MCP. Skills and rules are data and always load.
See `docs/project-trust.md`.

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
