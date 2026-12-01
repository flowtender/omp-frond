# lib: omp-*

Files that no reference doc names, grouped by directory and filename prefix. Back to the [file map](../file-map.md).

```
lib/omp-settings.ts  omp 18.2 replaced the path-keyed `settings.get("a.b")` / `settings-schema` surface with a registry of typed `Setting` handles (`config/registry`).
lib/omp-types.ts     Structural view of omp's AgentSession.
lib/omp-updates.ts   Fetches the latest omp-frond version from npm and GitHub, compares it with the running app, and builds update install plans.
```
