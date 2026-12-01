# Models, roles and credentials

How omp-frond shares omp's runtime, model roles, model filters and provider credentials.

## One runtime, many requests (`lib/omp-runtime.ts`)
omp's CLI builds `Settings` + `AuthStorage` + `ModelRegistry` once per process.
omp-frond does the same and caches them on `globalThis`; a second `AuthStorage`
would open a second SQLite handle on `~/.omp/agent/agent.db` and split
`credential_disabled` events. Per-project settings come from
`settings.cloneForCwd(cwd)`, never from a second `Settings.init()`.

Anything that mutates credentials or `models.yml` must call
`refreshOmpRuntime()` as well as `invalidateModelsCache()`: it reloads the shared
registry in place, which live sessions hold. `invalidateOmpRuntime()` replaces the
whole runtime and strands those sessions on the old registry, so reserve it for
changes the registry cannot reload (plugins).

## Model roles are the model selector
omp assigns a model per scope of work (`default`, `smol`, `slow`, `vision`,
`plan`, `commit`, `tiny`, `memory`, `task`, `advisor`, `widget`) and per
non-chat model kind (`image`, `web`, `speech`, `dictation`, `judge`), stored in the
`modelRoles` record in `config.yml`. `lib/model-roles.ts` reads and writes that
record; `GET /api/models` ships the resolved table so `ChatInput` can list roles
above the flat model list, and `set_role_model` switches the session **and
records the role** so the transcript matches what `/model` writes in the TUI.

An explicit model pick in the browser is persisted as `modelRoles.default`
(`lib/startup-preferences.ts`), which is the same slot the TUI writes.

Settings › Model roles edits both the live role setup and omp's model presets
(`modelPresets.<name>`).
Role candidates follow the Models tab's `enabledModels` filters for chat models;
non-chat runners stay listed (omp's `scopedRolePool`).
See [cache-loss confirmation for preset activation](prompt-cache.md#model-preset-activation)
for when Activate asks before switching the open chat.

## `enabledModels` scoping
The `enabledModels` setting uses omp's `--models` syntax: globs against
`provider/modelId` or a bare `modelId`, fuzzy matching for non-glob patterns, and
an optional `:thinkingLevel` suffix. Never compare those patterns as literal
strings — `lib/model-scope.ts` delegates to the SDK's `resolveModelScope()` so
omp-frond and the TUI agree on the visible model list, and falls back to all
available models when patterns resolve to nothing. Diagnostics are produced by
re-resolving each pattern alone, because omp's resolver drops unmatched patterns
silently.

Settings › Models edits it through `/api/models/enabled` only, as a minimal edit
of the stored patterns ([ADR 0002](../adr/0002-edit-enabled-models-with-minimal-pattern-edits.md)): writes go to the
global `config.yml` through the shared `Settings`, a project value or a
path-scoped global entry makes the switches read-only, and models first seen
since the last look are tagged "new" until switched or prompted with.

## Auth and model config
- Credentials live in omp's SQLite `agent.db` via `AuthStorage`, not in `auth.json`. Writes go through `authStorage.set()` / `remove()` / `logout()` so the CLI and omp-frond share one store and one lock.
- Provider listing is capability-driven: `lib/provider-listing-runtime.ts` folds the catalog (`@oh-my-pi/pi-catalog`), the login registry (`@oh-my-pi/pi-ai/oauth`) and stored credential types into the flat shape `lib/provider-listing.ts` expects, so a dual-auth provider appears exactly once. A login whose `storeCredentialsAs` differs from its id is keyed by the id the catalog uses. A login that stores a plain API key (`login "api-key"` or `result "api-key"` in the auth rules, read through `authPolicyFor`) is listed as an API-key provider with `supportsLogin`; only logins that store an OAuth credential appear under Subscriptions. `components/ProviderLogin.tsx` runs the login stream for both detail views.
- `GET /api/models/enabled` returns `providers` (chat models, with switches) and `runnerProviders` (the provider's non-chat models: judge, search, image…, read-only). omp keeps non-chat models out of `enabledModels` and always offers them to roles, so they have no switch; `EnabledModelsOtherKinds` lists them.
- OAuth flows are streamed by `GET /api/auth/login/[provider]` through `authStorage.login()`; `onAuth`/`onPrompt`/`onManualCodeInput` become browser input requests with short-lived tokens stored in `globalThis.__ompLoginCallbacks`.
- Disconnecting and signing in are mutually exclusive. `lib/provider-login-sessions.ts` registers every running login stream per provider (`beginProviderLogin`). `DELETE /api/auth/api-key/[provider]` and `POST /api/auth/logout/[provider]` remove credentials through `removeProviderCredentials`, which refuses new logins for that provider, aborts and revokes running ones, waits for them to settle (5 s at most), then deletes. Aborting the SDK flow does not undo a credential it is already storing, so a login revoked after that wait removes its own result and reports `cancelled`. In `components/ModelsConfig.tsx` Disconnect is disabled while a sign-in runs (Cancel comes first) and Sign in is disabled while a removal runs.
- API-key status endpoints must never return the raw key.
- `models.yml` is YAML: `/api/models-config` parses whichever of `models.yml` / `models.yaml` / `models.json` exists and always writes back `models.yml`.
- A header value in `models.yml` that names an environment variable is written as the **bare name** (`X-Token: MY_VAR`), not `$MY_VAR`.
