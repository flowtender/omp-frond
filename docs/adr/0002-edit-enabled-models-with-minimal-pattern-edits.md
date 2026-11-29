# Edit enabledModels with minimal pattern edits

## Status

Accepted, 2026-11-28.

## Context

omp narrows the model selector with the `enabledModels` setting: a list of `--models` patterns (globs against `provider/modelId` or a bare model id, fuzzy matches, and an optional `:thinkingLevel` suffix). Settings › Models needs per-model switches over that list.

Rewriting the list from the models currently visible would be wrong in two ways. A provider the user is signed out of has no visible models, so its patterns would be deleted. And hand-written globs and `:level` pins cannot be expressed as a flat id list, so they would be flattened or lost.

A scope that resolves to no model is a further hazard. omp treats it as "no usable model": `resolveAllowedModels` and `filterAvailableModelsByEnabledPatterns` return an empty list and startup reports that no model matches `enabledModels`. omp-frond's selector (`resolveVisibleModels` in `lib/model-scope.ts`) deliberately diverges and shows every model, so a stale or mistyped setting cannot leave the browser with nothing to select. "Disable everything" would therefore enable everything.

## Decision

- Every switch is a minimal edit of the stored pattern list (`lib/enabled-models.ts`, with the SDK adapter in `lib/enabled-models-runtime.ts`). A pattern matching no available model is never touched. Switching a model off expands only the patterns that cover it, keeping their pinned `:level`; switching it on appends `provider/modelId`. Entry order is preserved because it is omp's model cycling order.
- Pattern meaning comes only from the SDK's `resolveModelScope()` (`lib/model-scope.ts`), the resolver behind startup and model cycling. omp's second resolver, `filterAvailableModelsByEnabledPatterns` (behind `/model`, RPC `get_available_models` and preset role candidates), shares its matching helpers but does not deduplicate and adds synthetic routed models; omp-frond does not call it. Role aliases in patterns (`@smol`, `pi/slow`) resolve through the current `modelRoles` because the adapter passes `Settings` to the resolver. The browser sends intents (`models`, `provider`, `clear`, `prune`, `resync`) to `/api/models/enabled` and receives the resolved view. It never composes patterns.
- The last enabled model cannot be switched off: the edit is refused with reason `last-model`.
- Writes go to the global `config.yml` through the shared `Settings`. A project value or a path-scoped global entry makes the switches read-only, because the editor cannot reproduce them.

## Consequences

- A signed-out provider, a renamed model or a hand-written glob keeps its entries until the user removes them with the explicit `prune` operation.
- Model renames and provider renames made in the panel go through `resync`, which rewrites the affected patterns.
- Patterns that matched nothing can accumulate until pruned.
- A pattern naming an available non-chat runner (judge, search, image) stays out of the chat scope, as in omp, and `prune` keeps it: the adapter resolves such a pattern against the non-chat runners and flags it `namesRunner`.
- An `:auto` suffix pins nothing in a scope; expanding its pattern drops it.
- A role alias covers whichever model its role holds when the pattern is resolved. `prune` removes an alias whose role is unset, and switching off its only model removes the alias entry.
