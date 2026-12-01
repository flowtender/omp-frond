# worker/api/skills

Files that no reference doc names, grouped by directory and filename prefix. Back to the [file map](../file-map.md).

```
worker/api/skills/content/route.ts  GET Serves Markdown contents of loaded skills, and their linked documents, to the Skills panel after access and path checks.
worker/api/skills/install/route.ts  POST Install skills through npx skills add.
worker/api/skills/search/route.ts   POST POST endpoint that searches skills through the skills.sh API, falling back to the npx CLI, returning ranked results to the web client.
worker/api/skills/update/route.ts   POST POST endpoint that updates an installed skill package via npx, after checking request trust, path access, and project trust.
```
