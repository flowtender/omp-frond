# lib: project-*

Files that no reference doc names, grouped by directory and filename prefix. Back to the [file map](../file-map.md).

```
lib/project-groups.ts              Groups session metadata by workspace key to derive recent project lists and per-project running and unread counts for the sidebar.
lib/project-identity.ts            Builds a normalized, comparison-only key for project paths, case-folded on Windows so equal projects group together.
lib/project-resource-inventory.ts  Lists project tools, extensions, hooks, MCP configs and prompt-template paths outside the checkout and agent folder that need a trust decision, without reading links that point outside the checkout.
lib/project-settings-file.ts       Writes a project's .omp/config.yml (omp writes only model roles there).
```
