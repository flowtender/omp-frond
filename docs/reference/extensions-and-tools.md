# Tools, project trust, plugins, skills and the ask form

How omp-frond exposes omp's tool settings and extension surfaces to the browser.

## Tool settings and tool pins
There are no tool presets. Settings › OMP settings › Tools edits omp's own
Tools tab. Like every omp settings page and Model roles, it follows the
Global / This project toggle in the settings sidebar (at the top of the page on
narrow screens): global writes `<agent dir>/config.yml`, project writes
`<cwd>/.omp/config.yml`, which wins in that project. Tool names can still be passed at session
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
- `/api/plugins` lists and toggles pi's package list: the `packages` key of `~/.omp/agent/settings.json` (global scope) and of the project's own `settings.json` (`.omp/`, falling back to a legacy `.pi/`). A package is disabled by emptying its four resource lists, and enabling restores the entry minus those lists, so `autoload` and hand-written filters survive a toggle (`lib/plugin-package-settings.ts` owns that storage; omp's own `Settings` has no package list).
- `/api/plugins` install/remove/update still drive omp's `PluginManager` (`~/.omp/plugins`), which has no in-place update, so "update" reinstalls the spec with `force`. `canCheckForUpdates` comes from `lib/plugin-updates.ts`, and `npm:` sources resolve their install under `~/.omp/plugins/node_modules`.
- Top-level modules under `~/.omp/agent/extensions` (and a trusted project's `.omp/extensions`) are reported as `standaloneExtensions`, `enabled` following omp's own `disabledExtensions` ids (`extension-module:<name>`) from `settings.json`/`config.yml`. The panel lists them under their scope and toggles one through `POST /api/plugins { action: "enable"|"disable", extension, scope }`, which adds or removes that id in the scope's `settings.json` (an id also listed in `config.yml` keeps the extension disabled, and the route answers 409). Project-scope writes need an explicit trust decision even when the folder only ships a `settings.json`, which omp-frond's session gate alone would wave through.
- Each standalone extension also carries its `files` (the module, or its own subfolder's `.ts/.js/.json/.md`, entry first, no symlinks or `node_modules`), the comment its entry file opens with (`description`), and the names it registers (`registrations`), all read from text by `lib/extension-source.ts` without running anything. `GET /api/plugins/source?cwd&scope&extension&file` returns one of those files read-only, naming it by its list entry rather than a path; it is deliberately not `/api/files`, whose upload endpoint would make the extensions folder a write target. The panel formats with Prettier in the browser (`lib/source-format.ts`), display only.
- `/api/skills` uses omp's own `loadSkills()`, so `.omp/skills`, `~/.omp/agent/skills`, `.claude/skills`, plugin skills and `.agents/skills` are listed exactly as a session sees them.
- Skill toggling edits only the `disable-model-invocation` frontmatter key on the target `SKILL.md`; keep that surgical so user formatting survives.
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
  question and the answer the model received (`lib/ask-display.ts` reads `details.answers`,
  `details.notes` and `details.timedOut`; `components/AskAnswers.tsx` draws them). Password
  answers are masked. A result without answers (cancelled, error) keeps the generic input and
  result text.
- `form` is a blocking request (`lib/extension-ui-queue.ts`), like `select` and
  `input`, so a parked form raises the attention notification.
- The older `askDialog` / `method: "ask"` path stays for extensions that call
  `ui.askDialog`; the `ask` tool no longer uses it.
