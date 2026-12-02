# Prompt files

Files that the reference doc [prompt-files.md](../prompt-files.md) names. Back to the [file map](../file-map.md).

```
components/PromptsSettings.tsx              Settings › Prompts: edits the files omp reads its system prompt from and the user-level model templates, one tab per file, with a rendered preview of the base prompt and of templates.
components/prompt-editor-helpers.ts         Decides the Prompts editor's tab order, tab states, new-tab candidates and save confirmations from the block lists the server returns.
lib/atomic-file.ts                          Writes files atomically via a temp file and rename, with an option to force owner-only permissions for credentials. (also: sessions)
lib/prompt-file-write.ts                    Saves one prompt file after checking its directory is one omp reads for that block or the model-template directory, it stays inside the allowed roots, and nobody changed it since the editor loaded it.
lib/prompt-preview.ts                       Renders a draft system prompt through omp's own prompt builder, with an open chat's tools and skills or with default tools.
lib/prompt-sources.ts                       Lists each prompt block's candidate files with content hashes and whether omp uses, overrides or would be overridden by each.
lib/prompt-templates.ts                     Reads and edits the global `systemPromptTemplates` map in config.yml and reads the template file each entry names.
lib/session-system-prompt.ts                APPEND_SYSTEM.md / TITLE_SYSTEM.md resolution per session cwd. (also: sessions)
worker/api/prompt-files/preview/route.ts    POST Renders a draft prompt file with default tools, for the Prompts settings panel when no chat is open.
worker/api/prompt-files/route.ts            GET/PUT Serves each prompt block's candidate files and the model-template entries with their content hashes, and saves edits to a prompt file, for the Prompts settings panel.
worker/api/prompt-files/templates/route.ts  POST/DELETE Adds and removes entries of the global `systemPromptTemplates` map for the model-template tabs of the Prompts settings panel.
```

## Related by imports

No reference doc names these files, but most of the files they import or that import them are named above.

```
lib/models-config-store.ts  Reads, normalizes, and atomically writes the models.json provider configuration, refusing to overwrite unreadable files.
lib/web-push.ts             VAPID keys + web-push notification sending.
```
