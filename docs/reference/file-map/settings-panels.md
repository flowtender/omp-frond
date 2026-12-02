# Settings panels

Files that the reference doc [settings-panels.md](../settings-panels.md) names. Back to the [file map](../file-map.md).

```
components/SettingsUi.tsx          A set of React components that build the shell, sidebar, detail pane, and scope controls for a settings dialog or embedded configuration panel.
components/settings-ui-helpers.ts  Filters the rows a group switch would change and builds the reload key for project trust state.
lib/display-path.ts                Display-only path shortening for the settings panels.
lib/expansion-preference.ts        Persists per-kind expansion modes for thinking, tool, process, and compaction panels, plus per-tool overrides of the tool mode (including icon-only), in browser storage and exposes them to React components.
lib/font-preferences.ts            Stores and sanitizes UI and monospace font family and weight preferences, converting them into safe CSS font-family values for the app's styles.
lib/plugin-package-settings.ts     Reads and normalizes the configured plugin package list from user and project settings files, supporting omp-frond's pi-compatible storage.
lib/prompt-provenance.ts           Names the file that supplies a chat's base prompt and the context files and skills omp built into it.
lib/python-formatter.ts            Formats Python source by piping it through an installed ruff or black formatter, caching which formatters are available.
lib/skills-service.ts              Loads the skills an omp session sees for a working directory, with install info, warnings, and per-skill model-invocation flags for the skills panel.
worker/api/format/python/route.ts  GET/POST Serves the Python formatter API, reporting installed ruff and black versions and formatting posted eval-cell source for display.
worker/api/settings/route.ts       GET/PATCH/DELETE Omp settings (?project=) | DELETE a project's own values. (also: extensions-and-tools)
```

## Related by imports

No reference doc names these files, but most of the files they import or that import them are named above.

```
components/FontSettings.tsx         React component rendering the UI and mono font family name fields, each with a weight slider and reset button, for the Fonts & layout settings section.
components/SettingsScopeToggle.tsx  Switches a settings page between the global config and the current project's own, and names the directory each one writes to.
components/SkillsConfig.tsx         Modal for loaded/search/installable skills.
hooks/useFontPreferences.ts         React hook and store that persist UI and mono font family and weight choices to localStorage and sync them to CSS variables.
lib/global-settings-file.ts         Updates legacy plugin settings in JSON files under a lock.
lib/python-format-shared.ts         Client-safe rules of the Python eval formatter: which formatters exist and how the per-browser setting is stored.
lib/skill-lock.ts                   Annotates discovered agent skills with install provenance by reading global and project skill lock files and matching each skill's install root.
worker/api/skills/route.ts          GET/PATCH Loaded skills and disable-model-invocation.
```
