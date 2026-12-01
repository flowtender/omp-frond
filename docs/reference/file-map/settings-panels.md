# Settings panels

Files that the reference doc [settings-panels.md](../settings-panels.md) names. Back to the [file map](../file-map.md).

```
components/SettingsUi.tsx          A set of React components that build the shell, sidebar, detail pane, and scope controls for a settings dialog or embedded configuration panel.
components/settings-ui-helpers.ts  Filters the rows a group switch would change and builds the reload key for project trust state.
lib/display-path.ts                Display-only path shortening for the settings panels.
lib/expansion-preference.ts        Persists per-kind expansion modes for thinking, tool, process, and compaction panels in browser storage and exposes them to React components.
lib/font-preferences.ts            Stores and sanitizes UI and monospace font family and weight preferences, converting them into safe CSS font-family values for the app's styles.
lib/plugin-package-settings.ts     Reads and normalizes the configured plugin package list from user and project settings files, supporting omp-frond's pi-compatible storage.
lib/python-formatter.ts            Formats Python source by piping it through an installed ruff or black formatter, caching which formatters are available.
lib/skills-service.ts              Loads the skills an omp session sees for a working directory, with install info, warnings, and per-skill model-invocation flags for the skills panel.
worker/api/format/python/route.ts  GET/POST Serves the Python formatter API, reporting installed ruff and black versions and formatting posted eval-cell source for display.
worker/api/settings/route.ts       GET/PATCH/DELETE Omp settings (?project=) | DELETE a project's own values. (also: extensions-and-tools)
```
