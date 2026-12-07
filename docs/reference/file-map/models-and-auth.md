# Models, roles and credentials

Files that the reference doc [models-and-auth.md](../models-and-auth.md) names. Back to the [file map](../file-map.md).

```
components/CompactionLimitsPane.tsx     Settings › Model roles › Compaction limits: edits omp's per-model compaction limits (compaction.modelThresholds), one entry at a time.
components/ModelsConfig.tsx             Modal for providers/auth (opened from sidebar bottom).
components/ProviderLogin.tsx            Runs a provider's browser login over `/api/auth/login/[provider]` and renders the step it is waiting on.
hooks/useNextChatRoles.ts               A shared store, kept in localStorage, for the roles and active role the next new chat starts with.
hooks/useUsageDisplay.ts                Per-browser settings for how subscription usage is drawn, where it and context usage appear, and which other providers stay shown.
lib/compaction-limits.ts                Lists and writes omp's per-model compaction limits (`compaction.modelThresholds`), one entry at a time, in the global or a project's config.
lib/cycle-order-settings.ts             Moves one role within omp's `cycleOrder`, writing the global config or a project's own `.omp/config.yml`.
lib/enabled-models-presentation.ts      Orders each provider's enabled-model switch rows like the omp model browser and tags recent models and role assignments.
lib/enabled-models-runtime.ts           Omp SDK adapter for it: per-pattern resolution, config.yml read/write.
lib/enabled-models.ts                   Editing of the `enabledModels` setting for the Models panel.
lib/model-catalog-thinking.ts           Resolves the thinking surface omp's catalog gives a model id on an API, for the model editor's read-only hint and the starting point of a custom block.
lib/model-context.ts                    Client/server helpers for the model directory's context-window overrides.
lib/model-discovery.ts                  Parses model-list responses from OpenAI-compatible, Anthropic, and Google gateways into deduplicated, sorted model records with capability metadata.
lib/model-role-edits.ts                 Pure logic of the composer's preset widget: the role table's cells, the pending edits over them, and the command that applies them.
lib/model-roles.ts                      Omp's model roles, read/written for the browser; the role candidate pool.
lib/model-scope.ts                      EnabledModels resolution shared by UI and startup.
lib/model-thinking-config.ts            Maps the `thinking` block of a models.yml model, as omp's schema names it, to the model editor's Thinking state and back.
lib/omp-runtime.ts                      Builds the process-wide Settings, AuthStorage and ModelRegistry, and opens per-chat auth storage for a project's own account policies. (also: settings-panels)
lib/omp-settings.ts                     omp 18.2 replaced the path-keyed `settings.get("a.b")` / `settings-schema` surface with a registry of typed `Setting` handles (`config/registry`). (also: settings-panels)
lib/omp-theme.ts                        Builds the web UI's theme palettes by mapping resolved terminal theme colors to CSS variables, with contrast-adjusted text and session accents. (also: sidebar)
lib/ordered-list.ts                     Orders items by a saved id list, moves one entry within it, and adds or removes a member: the pure part of the role and provider order editors.
lib/provider-listing-runtime.ts         Builds the provider listing inputs by merging model catalog, OAuth logins, and stored credentials into one flat list.
lib/provider-listing.ts                 Provider listing for the Models panel.
lib/provider-login-sessions.ts          Tracks in-flight provider logins so a disconnect can cancel them and run only after they settle.
lib/provider-preferences.ts             Reads and writes omp's `disabledProviders` and `modelProviderOrder` in the global config layer through the SDK's settings.
lib/provider-usage.ts                   Reduces omp's cached usage reports to the 5h and 7d windows and saved resets per provider, model and account.
lib/seen-models.ts                      Models already shown, for the "new" tags (omp-frond-seen-models.json).
lib/startup-preferences.ts              Persists browser-chosen model and thinking level as the saved startup defaults, shared with the terminal's `/model` setting.
worker/api/compaction-limits/route.ts   GET/PUT Per-model compaction limits: omp's compaction.modelThresholds, listed for a scope and written one entry at a time.
worker/api/models-config/test/route.ts  POST Test a configured model/provider.
worker/models.ts                        Builds the model list, default selection, and thinking levels for a working directory, serving the browser's model picker.
```

## Related by imports

No reference doc names these files, but most of the files they import or that import them are named above.

```
components/EnabledModelsSection.tsx          Per-model enabledModels switches + controller hook + new-model badge.
components/ModelContextWindow.tsx            A numeric text input for overriding a model's context window in the Models panel draft, showing the currently resolved window as its placeholder.
components/ModelRoleEditor.tsx               The preset widget's popup body: each role's current and pending model and reasoning level, the presets that fill them, and Reset and Apply.
components/MoveButtons.tsx                   Up and down buttons for one row of an ordered list, plus the Alt+Arrow shortcut and the focus that follows a moved row.
components/ProviderUsageStats.tsx            Renders provider usage windows and free-reset counts as compact text or stacked bars, pinned-provider readouts, tooltip lines, and popover rows.
components/ThinkingGlyph.tsx                 Draws a thinking level as a progressively filled circle in omp's colour for that level.
components/enabled-models-helpers.ts         Pure helper functions that filter enabled-model rows and derive bulk and per-provider toggle state for the models settings UI.
components/models-config-helpers.ts          Form-state helpers for the models config panel: model cost draft parsing, compat flag updates, header row serialization, and tracking of provider and model renames so enabled-model references can follow them on save.
hooks/useChatRoleViews.ts                    Loads the models a pinned role snapshot resolves to, so the composer shows the roles a chat runs on rather than the global ones.
lib/goal-mode.ts                             Manages the /goal command for omp-frond, restoring goal mode state and driving continuation turns through GoalRuntime.
lib/model-catalog.ts                         Derives model metadata and price recommendations for catalog lookups by matching provider, base URL, and consensus across catalog entries.
lib/models-cache.ts                          Caches per-working-directory model listings, including thinking levels and role assignments, with a 60-second expiry and in-flight load deduplication.
lib/open-external.ts                         In a Tauri desktop webview, window.open(url, "_blank") opens a new webview window instead of a system browser tab, which would silently break OAuth login.
lib/provider-usage-types.ts                  Client-safe shape of GET /api/provider-usage: the subscription quota of the account behind the current session's model, as omp's status line shows it, and of every other provider account that reports one.
worker/api/auth/all-providers/route.ts       GET API-key provider list.
worker/api/auth/api-key/[provider]/route.ts  GET/POST/DELETE Provider API key status/storage.
worker/api/auth/login/[provider]/route.ts    POST/GET OAuth/device-code SSE | POST manual code.
worker/api/auth/logout/[provider]/route.ts   POST OAuth logout.
worker/api/auth/providers/route.ts           GET OAuth + API-key provider lists for the Models panel.
worker/api/display-settings/route.ts         GET Serves the web client's display preferences, such as whether thinking blocks and cache-miss markers appear, after checking the request and working-directory path.
worker/api/model-providers/route.ts          GET/PUT Reads and writes which providers are switched off (`disabledProviders`) and the provider order (`modelProviderOrder`).
worker/api/model-roles/order/route.ts        PUT Moves a role one place in omp's cycle order (`cycleOrder`) and returns the re-ordered role table.
worker/api/model-roles/route.ts              GET/PUT Omp's modelRoles record (candidates follow enabledModels).
worker/api/models-config/discover/route.ts   POST Fetch a configured provider's upstream model list.
worker/api/models-config/route.ts            GET/PUT — read/write ~/.omp/agent/models.yml.
worker/api/models-config/thinking/route.ts   GET GET the thinking mode and levels omp's catalog resolves for a model id on an API.
worker/api/models/enabled/route.ts           GET/PUT EnabledModels switches (minimal pattern edits) + new-model tags.
worker/api/models/route.ts                   GET { models, modelList, defaultModel, roles }.
worker/api/provider-usage/route.ts           GET Serves subscription quota usage for every provider account a session would use, guarded by request security and never cached by clients.
worker/api/theme/route.ts                    GET Serves the web theme configuration as JSON for a requested working directory, after verifying the request and that the directory lies within allowed file roots.
```
