# Settings panels

Files that the reference doc [settings-panels.md](../settings-panels.md) names. Back to the [file map](../file-map.md).

```
components/AgentDetail.tsx         Settings › Agents detail: one agent's enabled switch, model, prewalk, advisor, request budget, service tier, compaction limit and account pool.
components/AgentsConfig.tsx        Settings › Agents: lists the agents omp discovers and edits each one's task.* settings, one entry at a time, globally or in the project's config.
components/MarketplacesPanel.tsx   Lists, adds, refreshes and removes omp marketplaces, and browses one marketplace's catalog to install, upgrade and uninstall its plugins.
components/SettingsUi.tsx          A set of React components that build the shell, sidebar, detail pane, and scope controls for a settings dialog or embedded configuration panel.
components/SkillSourcesPanel.tsx   Edits omp's skills.* discovery settings (master switch, source folders, ignore, allow and load-on-demand lists) globally or per project.
components/SkillsConfig.tsx        Modal for loaded/search/installable skills, and the skill sources that decide which skills load.
components/StructuredSettings.tsx  Edits a structured omp setting inside a settings row: key-value rows for a record, or JSON text for a list or nested record; the user saves explicitly.
components/marketplace-helpers.ts  Searches a marketplace catalog and matches its plugins with the installed marketplace plugins and the available updates.
components/settings-ui-helpers.ts  Filters the rows a group switch would change and builds the reload key for project trust state.
lib/agent-settings.ts              Lists the agents omp discovers with their per-agent task.* settings, and writes one agent's entry at a time in the global or a project's config.
lib/display-path.ts                Display-only path shortening for the settings panels.
lib/flow-rails.ts                  Derives the rail each token-flow wire row leaves and arrives on from the order of the transcript's rows. (also: transcript)
lib/font-candidates.ts             Lists the font families the picker offers for the interface and for code: bundled, system and generic.
lib/font-preferences.ts            Sanitizes UI and monospace font family and weight preferences, parsing a family list into entries and into safe CSS font-family values.
lib/font-probe.ts                  Detects which candidate fonts a browser has by comparing text widths on a canvas, and lists the picker's options from that.
lib/python-formatter.ts            Formats Python source by piping it through an installed ruff or black formatter, caching which formatters are available.
lib/settings-catalogue.ts          Places omp settings that carry no SDK UI metadata on frond's settings pages, and lists the ones it leaves out and why.
lib/settings-editor-client.ts      Reads, saves and clears the settings a dedicated editor owns through the settings route, globally or in a project's config.
lib/skills-changed.ts              Tells mounted skill lists in this browser tab that the skill discovery settings changed, so they load the list again.
lib/skills-service.ts              Loads the skills an omp session sees for a working directory, with install info, warnings, and per-skill model-invocation flags for the skills panel.
lib/structured-settings.ts         Checks the structured settings the page edits as key-value rows or JSON, with omp's own validation where it has one and otherwise the shape omp's readers accept.
worker/api/format/python/route.ts  GET/POST Serves the Python formatter API, reporting installed ruff and black versions and formatting posted eval-cell source for display.
worker/api/settings/route.ts       GET/PATCH/DELETE Omp settings (?project=, ?editor=), including frond-placed ones | DELETE a project's own values, or clear global ones. (also: extensions-and-tools)
```

## Related by imports

No reference doc names these files, but most of the files they import or that import them are named above.

```
components/FontListEditor.tsx       Edits one font priority list: chips that reorder and remove, and a combobox that adds a bundled, probed or typed family.
components/FontSettings.tsx         Renders the interface and monospace font priority lists, each with a weight slider and reset button, for the Fonts & layout settings section.
components/SearchableSelect.tsx     React dropdown component that filters a list of options by search text, supports keyboard navigation, and places its popup above or below the trigger.
components/SettingsScopeToggle.tsx  Switches a settings page between the global config and the current project's own, and names the directory each one writes to.
hooks/useFontPreferences.ts         React hook and store that persist UI and mono font family and weight choices to localStorage and sync them to CSS variables.
lib/frontmatter.ts                  Parses YAML frontmatter from Markdown documents and formats its values and titles for display.
lib/i18n/messages/en.ts             Defines the English locale package for omp-frond, supplying UI message strings keyed by identifier for the interface's translation lookup.
lib/python-format-shared.ts         Client-safe rules of the Python eval formatter: which formatters exist and how the per-browser setting is stored.
lib/settings-api.ts                 Defines the TypeScript types for the settings and MCP server configuration API, shared by the web client and server.
lib/skill-lock.ts                   Annotates discovered agent skills with install provenance by reading global and project skill lock files and matching each skill's install root.
worker/api/skills/route.ts          GET/PATCH Loaded skills and disable-model-invocation.
```
