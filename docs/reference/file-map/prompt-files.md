# Prompt files

Files that the reference doc [prompt-files.md](../prompt-files.md) names. Back to the [file map](../file-map.md).

```
components/PromptBlocksEditor.tsx           Outlines a prompt template as blocks the user can open, turn off, reorder and link to settings.
components/PromptsSettings.tsx              Settings › Prompts: edits the files omp reads its system prompt from and the user-level model templates, one tab per file, with a rendered preview of the base prompt and of templates.
components/SettingsConfig.tsx               A React settings panel component that lets users edit OMP configuration across UI, model, role, skill, plugin, MCP, and access sections, with a global or current-project scope for omp settings and model roles. (also: extensions-and-tools, mcp)
components/prompt-editor-helpers.ts         Decides the Prompts editor's tab order, tab states, new-tab candidates and save confirmations from the block lists the server returns.
lib/atomic-file.ts                          Writes files atomically via a temp file and rename, with an option to force owner-only permissions for credentials. (also: sessions)
lib/bundled-prompts.ts                      Reads omp's bundled base and title prompts from the SDK package: the texts a SYSTEM_TEMPLATE.md, a model template and a TITLE_SYSTEM.md replace.
lib/exclusive.ts                            Runs async tasks that share a key one after another, so a read-compare-write on one file never overlaps itself.
lib/prompt-blocks.ts                        Splits a Jinja prompt template into heading blocks and moves, turns off and describes them without altering untouched text.
lib/prompt-file-write.ts                    Saves one prompt file after checking its directory is one omp reads for that block or the model-template directory, it stays inside the allowed roots, and nobody changed it since the editor loaded it.
lib/prompt-preview.ts                       Renders a draft system prompt through omp's own prompt builder, with an open chat's tools and skills or with default tools.
lib/prompt-provenance.ts                    Records which base prompt source a chat's system prompt was built from, and lists the context files and skills omp built into it. (also: settings-panels)
lib/prompt-sources.ts                       Lists each prompt block's candidate files with content hashes and whether omp uses, overrides or would be overridden by each.
lib/prompt-templates.ts                     Reads and edits the global `systemPromptTemplates` map in config.yml and reads the template file each entry names.
lib/prompt-variables.ts                     Maps template variables of omp's system prompt to the settings that supply them.
lib/session-system-prompt.ts                APPEND_SYSTEM.md / TITLE_SYSTEM.md resolution per session cwd. (also: sessions)
worker/api/agent/[id]/route.ts              POST/GET State | POST any command. (also: prompt-cache)
worker/api/prompt-files/preview/route.ts    POST Renders a draft prompt file with default tools, for the Prompts settings panel when no chat is open.
worker/api/prompt-files/route.ts            GET/PUT Serves each prompt block's candidate files, the model-template entries with their content hashes and omp's bundled prompts, and saves edits to a prompt file, for the Prompts settings panel.
worker/api/prompt-files/templates/route.ts  POST/DELETE Adds and removes entries of the global `systemPromptTemplates` map for the model-template tabs of the Prompts settings panel.
```

## Related by imports

No reference doc names these files, but most of the files they import or that import them are named above.

```
components/SystemPromptPanel.tsx  Renders a scrollable panel that displays a system prompt with the files and skills it came from, or a loading, empty, or prompt-to-load placeholder message.
lib/models-config-store.ts        Reads, normalizes, and atomically writes the models.json provider configuration, refusing to overwrite unreadable files.
lib/web-push.ts                   VAPID keys + web-push notification sending.
```
