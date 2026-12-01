# Tools, project trust, plugins, skills and the ask form

Files that the reference doc [extensions-and-tools.md](../extensions-and-tools.md) names. Back to the [file map](../file-map.md).

```
components/AskAnswers.tsx            An ask call's questions over the answers the model received, in place of the form's HTML and the answers' JSON.
components/ExtensionStatusBar.tsx    React component and helpers that render extension status items as a shelf of text spans and clickable slash-command buttons, alongside any extension widgets.
components/ExtensionWidgets.tsx      A React client component that renders extension widget triggers and an expandable panel, flagging widgets whose lines recently changed.
components/FormDialog.tsx            The ask tool's HTML form, drawn natively (ui.formDialog) and docked in the composer's place so the conversation stays readable.
components/PluginsConfig.tsx         Modal for installed omp plugins.
components/SettingsConfig.tsx        A React settings panel component that lets users edit OMP configuration across UI, model, role, skill, plugin, MCP, and access sections, with a global or current-project scope for omp settings and model roles. (also: mcp)
components/ToolDefinitionsPanel.tsx  Renders a two-pane React panel that lists the active tools sent to the model and shows the selected tool's description, parameters, and guidelines.
components/ToolReportDialog.tsx      A modal dialog component that displays a markdown tools report with a localized title, close button, and Escape-key dismissal.
hooks/useAskAnswersView.ts           Gives a transcript card the questions and answers of a finished ask call, undefined until the server has read them or when it cannot.
lib/ask-answers.ts                   Builds an ask result's questions and answers from the SDK's parse of the form, with password and unidentified answers masked.
lib/ask-display.ts                   The shape of an ask result's questions and answers, and the client's cached request for it; the server builds it in `ask-answers.ts`.
lib/custom-view-stack.ts             Keeps open `ctx.ui.custom()` views as a stack: the newest takes the screen and input, and closing it returns to the one beneath.
lib/extension-disabled-settings.ts   Reads and edits omp's `disabledExtensions` through the SDK's config layers: global `config.yml`, or a project's own `.omp/config.yml`.
lib/extension-source.ts              Lists the source files of a standalone extension, reads their text, and scans them for registered hooks, commands, tools, shortcuts and flags.
lib/extension-ui-request.ts          Classifies which extension UI requests block the run until a person answers them.
lib/form-dialog-types.ts             Wire types of the browser form dialog (`ui.formDialog`).
lib/form-media.ts                    Pictures of an ask form, as bytes plus a MIME type for the browser to draw.
lib/plugin-updates.ts                Checks configured plugin packages for newer npm or git versions and reports each one's update state. (also: settings-panels)
lib/project-trust.ts                 Gates a project's executable resources.
lib/source-format.ts                 Lazily loads Prettier and per-language parser plugins to produce display-only formatted text for supported source file types.
worker/api/plugins/route.ts          GET/POST Omp plugin management.
```

## Related by imports

No reference doc names these files, but most of the files they import or that import them are named above.

```
components/AnsiText.tsx                      A React component that converts ANSI escape sequences into styled HTML via the ansi_up library for rendering terminal-style widget output in the browser.
components/ExtensionMoreHint.tsx             Shows "+N more" beside an extension dialog or custom view when N others are open behind it, and nothing when none are.
components/PlugGlyph.tsx                     Renders an SVG plug icon path for React components needing a power or connection glyph.
hooks/useDisplaySettings.ts                  A shared client-side store that fetches omp's render-affecting display settings and exposes them to React components.
hooks/useMcpOAuth.ts                         Runs an MCP server's OAuth sign-in and sign-out over `/api/mcp/oauth` and exposes the step the sign-in waits on.
hooks/useMobileCloseRequest.ts               React hook that wires the browser's CloseWatcher API so Android Back triggers an open surface's close handler without touching history.
hooks/useSessionReload.ts                    Settings panels' session reload, asking first while the chat's cache is warm.
lib/ansi.ts                                  Parses ANSI escape sequences into styled text segments and normalizes terminal-rendered panel lines for React display.
lib/form-dialog.ts                           Ask form: SDK parse -> browser shape, browser state -> form data, picture loading.
lib/node-cli.ts                              Locates the bundled npm and npx CLI scripts so they can run directly through Node.js without a shell.
lib/project-identity.ts                      Builds a normalized, comparison-only key for project paths, case-folded on Windows so equal projects group together.
worker/api/agent/new/route.ts                POST Starts a new agent session in a working directory and sends its first message.
worker/api/ask/answers/route.ts              POST Reads an ask call's form and result details into the questions and answers the transcript card shows.
worker/api/plugins/source/route.ts           GET Serves read-only source text for one file of a standalone plugin extension, restricted to that extension's listed files.
worker/api/sessions/[id]/auto-name/route.ts  POST Handles the POST request that auto-generates and saves a title for a session by starting its RPC runtime, holding a project policy lease while the title is written.
```
