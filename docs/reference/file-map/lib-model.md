# lib: model-*

Files that no reference doc names, grouped by directory and filename prefix. Back to the [file map](../file-map.md).

```
lib/model-catalog.ts         Derives model metadata and price recommendations for catalog lookups by matching provider, base URL, and consensus across catalog entries.
lib/model-discovery-auth.ts  Resolves the API key, headers, base URL, and protocol needed to query a provider's model list, using omp's built-in catalog or a temporary models config.
lib/model-display-name.ts    The name omp's TUI status line shows for a model: the catalog name with a leading "Claude " dropped (pi-tui `modelDisplayName()` in `src/status-line/segments.ts`, not exported).
lib/model-family.ts          The vendor whose model this is, read off the model id, as the provider id whose icon stands for that vendor.
lib/model-presets.ts         Omp's model presets: list, create, edit, delete, activate into a scope.
lib/model-role-selection.ts  Defines the thinking-effort levels for model role selectors and provides helpers to filter, read, and rewrite the `:level` suffix on those selectors.
```
