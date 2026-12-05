# Tools, project trust, plugins, skills and the ask form

Files that the reference doc [extensions-and-tools.md](../extensions-and-tools.md) names. Back to the [file map](../file-map.md).

```
components/AskAnswers.tsx                         An ask call's questions over the answers the model received, in place of the form's HTML and the answers' JSON.
components/BooldeckCards.tsx                      The ask form's `<booldeck>`: yes/no cards shown one at a time, swiped (touch), clicked or answered with arrow keys.
components/ExtensionStatusBar.tsx                 React component and helpers that render extension status items as a shelf of text spans and clickable slash-command buttons, alongside any extension widgets.
components/ExtensionWidgets.tsx                   A React client component that renders extension widget triggers and an expandable panel, flagging widgets whose lines recently changed.
components/FormDialog.tsx                         The ask tool's HTML form, drawn natively (ui.formDialog) and docked in the composer's place so the conversation stays readable.
components/NewChatSkills.tsx                      Lists the skills a new conversation would load in a folder as a collapsible checklist grouped by scope, and stores the ones switched off for it. (also: settings-panels)
components/PluginsConfig.tsx                      Lists the installed omp plugins and standalone extensions, installs npm plugins, and opens the marketplaces pane. (also: settings-panels)
components/SkillsConfig.tsx                       Modal for loaded/search/installable skills, and the skill sources that decide which skills load. (also: settings-panels)
components/ToolBlockIcon.tsx                      Picks a tool's icon kind and color from its name, or its custom icon from the chat's index, and renders the glyph as a themed mask.
components/ToolDefinitionsPanel.tsx               Renders a two-pane React panel that lists the active tools sent to the model and shows the selected tool's description, parameters, and guidelines.
components/ToolIconProvider.tsx                   Supplies the chat's custom tool-icon index to every tool icon beneath it.
components/ToolReportDialog.tsx                   A modal dialog component that displays a markdown tools report with a localized title, close button, and Escape-key dismissal.
hooks/useAskAnswersView.ts                        Gives a transcript card the questions and answers of a finished ask call, undefined until the server has read them or when it cannot.
hooks/useNextChatSkills.ts                        A shared store, kept in localStorage, for the names of the skills the next new chat starts without.
hooks/useToolIconIndex.ts                         A React hook that loads the custom tool-icon index for a chat's folder and session, and reloads it when either changes.
lib/api-types.ts                                  Declares the TypeScript types shared between the omp-frond web UI and its API for MCP, skill, and project trust settings.
lib/ask-answers.ts                                Builds an ask result's questions and answers from the SDK's parse of the form, with password and unidentified answers masked.
lib/ask-display.ts                                The shape of an ask result's questions and answers, and the client's cached request for it; the server builds it in `ask-answers.ts`.
lib/custom-view-stack.ts                          Keeps open `ctx.ui.custom()` views as a stack: the newest takes the screen and input, and closing it returns to the one beneath.
lib/extension-disabled-settings.ts                Reads and edits omp's `disabledExtensions` through the SDK's config layers: global `config.yml`, or a project's own `.omp/config.yml`.
lib/extension-source.ts                           Lists the source files of a standalone extension, reads their text, and scans them for registered hooks, commands, tools, shortcuts and flags.
lib/extension-ui-request.ts                       Classifies which extension UI requests block the run until a person answers them.
lib/file-access.ts                                Allowed file roots for /api/files and worktrees. (also: server)
lib/form-dialog-types.ts                          Wire types of the browser form dialog (`ui.formDialog`).
lib/form-media.ts                                 Pictures of an ask form, as bytes plus a MIME type for the browser to draw.
lib/omp-plugins.ts                                Reads installed omp plugins with their effective state and switches them on or off through the SDK's plugin managers. (also: models-and-auth)
lib/project-plugin-trust.ts                       Lists a project's config folders and decides whether its plugin registry and overrides may be read and changed.
lib/project-trust.ts                              Gates a project's executable resources.
lib/source-format.ts                              Lazily loads Prettier and per-language parser plugins to produce display-only formatted text for supported source file types.
lib/tool-icon-index.ts                            Types and lookup for the tool-icon index the server builds, shared by the service that fills it and the browser that reads it.
lib/tool-icons-service.ts                         Builds the tool-icon index for a chat's folder and stores the SVGs it names under content-hash URLs.
lib/tools-service.ts                              Lists the builtin and user-level custom tools omp offers before any session exists, for the Settings tool list.
worker/api/plugins/marketplaces/plugins/route.ts  GET/POST Browses marketplace catalogs and previews, installs, upgrades and removes marketplace plugins through the SDK's `MarketplaceManager`.
worker/api/plugins/marketplaces/route.ts          GET/POST Lists, adds, removes and refreshes omp plugin marketplaces through the SDK's `MarketplaceManager`; local sources must lie in the allowed file roots.
worker/api/plugins/route.ts                       GET/POST Serves the omp plugin inventory and standalone extensions, and switches, installs, uninstalls and upgrades plugins.
worker/api/tool-icons/[file]/route.ts             GET Serves one stored tool icon by the SHA-256 of its bytes, so the browser can keep it indefinitely.
```

## Related by imports

No reference doc names these files, but most of the files they import or that import them are named above.

```
components/AnsiText.tsx             A React component that converts ANSI escape sequences into styled HTML via the ansi_up library for rendering terminal-style widget output in the browser.
components/ExtensionMoreHint.tsx    Shows "+N more" beside an extension dialog or custom view when N others are open behind it, and nothing when none are.
lib/ansi.ts                         Parses ANSI escape sequences into styled text segments and normalizes terminal-rendered panel lines for React display.
lib/form-dialog.ts                  Ask form: SDK parse -> browser shape, browser state -> form data, picture loading.
lib/frontmatter.ts                  Parses YAML frontmatter from Markdown documents and formats its values and titles for display.
lib/project-identity.ts             Builds a normalized, comparison-only key for project paths, case-folded on Windows so equal projects group together.
lib/settings-navigation.ts          Persists each settings section's last-chosen item in browser storage, keyed per project, so the settings page reopens where the user left off.
worker/api/ask/answers/route.ts     POST Reads an ask call's form and result details into the questions and answers the transcript card shows.
worker/api/plugins/source/route.ts  GET Serves read-only source text for one file of a standalone plugin extension, restricted to that extension's listed files.
worker/api/tool-icons/route.ts      GET Lists the custom tool icons that apply to a chat's folder and live session, as URLs the browser can cache.
worker/api/tools/route.ts           GET Builtin and user-level custom tools, listed without a session.
```
