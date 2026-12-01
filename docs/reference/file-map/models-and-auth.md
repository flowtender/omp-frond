# Models, roles and credentials

Files that the reference doc [models-and-auth.md](../models-and-auth.md) names. Back to the [file map](../file-map.md).

```
components/ModelsConfig.tsx             Modal for providers/auth (opened from sidebar bottom).
components/ProviderLogin.tsx            Runs a provider's browser login over `/api/auth/login/[provider]` and renders the step it is waiting on.
lib/enabled-models-presentation.ts      Orders each provider's enabled-model switch rows like the omp model browser and tags recent models and role assignments.
lib/enabled-models-runtime.ts           Omp SDK adapter for it: per-pattern resolution, config.yml read/write.
lib/enabled-models.ts                   Editing of the `enabledModels` setting for the Models panel.
lib/model-context.ts                    Client/server helpers for the model directory's context-window overrides.
lib/model-discovery.ts                  Parses model-list responses from OpenAI-compatible, Anthropic, and Google gateways into deduplicated, sorted model records with capability metadata.
lib/model-roles.ts                      Omp's model roles, read/written for the browser; the role candidate pool.
lib/model-scope.ts                      EnabledModels resolution shared by UI and startup.
lib/omp-runtime.ts                      Shared Settings + AuthStorage + ModelRegistry.
lib/provider-listing-runtime.ts         Builds the provider listing inputs by merging model catalog, OAuth logins, and stored credentials into one flat list.
lib/provider-listing.ts                 Provider listing for the Models panel.
lib/provider-login-sessions.ts          Tracks in-flight provider logins so a disconnect can cancel them and run only after they settle.
lib/provider-usage.ts                   Reduces omp's cached usage reports to the 5h and 7d windows and saved resets for one provider, model and account.
lib/seen-models.ts                      Models already shown, for the "new" tags (omp-frond-seen-models.json).
lib/startup-preferences.ts              Persists browser-chosen model and thinking level as the saved startup defaults, shared with the terminal's `/model` setting.
worker/api/models-config/test/route.ts  POST Test a configured model/provider.
worker/models.ts                        Builds the model list, default selection, and thinking levels for a working directory, serving the browser's model picker.
```
