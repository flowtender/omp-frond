# Edit enabledModels with minimal pattern edits

## Status

Proposed, 2026-11-28.

## Context

omp narrows the model selector with the `enabledModels` setting: a list of `--models` patterns (globs against `provider/modelId` or a bare model id, fuzzy matches, and an optional `:thinkingLevel` suffix). Settings › Models needs per-model switches over that list.

Rewriting the list from the models currently visible would be wrong in two ways. A provider the user is signed out of has no visible models, so its patterns would be deleted. And hand-written globs and `:level` pins cannot be expressed as a flat id list, so they would be flattened or lost. A scope that resolves to no model also falls back to all models, so "disable everything" would enable everything.

## Decision

- Every switch is a minimal edit of the stored pattern list (`lib/enabled-models.ts`, with the SDK adapter in `lib/enabled-models-runtime.ts`). A pattern matching no available model is never touched. Switching a model off expands only the patterns that cover it, keeping their `:level` suffix; switching it on appends `provider/modelId`. Entry order is preserved because it is omp's model cycling order.
- Pattern meaning comes only from the SDK's `resolveModelScope()` (`lib/model-scope.ts`). The browser sends intents (`models`, `provider`, `clear`, `prune`, `resync`) to `/api/models/enabled` and receives the resolved view. It never composes patterns.
- The last enabled model cannot be switched off: the edit is refused with reason `last-model`.
- Writes go to the global `config.yml` through the shared `Settings`. A project value or a path-scoped global entry makes the switches read-only, because the editor cannot reproduce them.

## Consequences

- A signed-out provider, a renamed model or a hand-written glob keeps its entries until the user removes them with the explicit `prune` operation.
- Model renames and provider renames made in the panel go through `resync`, which rewrites the affected patterns.
- Patterns that matched nothing can accumulate until pruned.
