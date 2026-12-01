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
