# worker/api: other

Files that no reference doc names, grouped by directory and filename prefix. Back to the [file map](../file-map.md).

```
worker/api/ask/answers/route.ts             POST Reads an ask call's form and result details into the questions and answers the transcript card shows.
worker/api/cwd/browse/route.ts              GET/POST Serves the directory-browsing API that lists readable subfolders within the worker workspace and creates new child folders on request.
worker/api/cwd/validate/route.ts            POST Validate/select a cwd.
worker/api/default-cwd/route.ts             POST Create ~/omp-cwd-YYYYMMDD.
worker/api/display-settings/route.ts        GET Serves the web client's display preferences, such as whether thinking blocks and cache-miss markers appear, after checking the request and working-directory path.
worker/api/files/[...path]/route.ts         POST/GET File contents for viewer | POST uploads.
worker/api/git/diff/route.ts                GET Serves git diffs for a single file to the client, after checking that both the repository directory and the file path fall within allowed roots.
worker/api/git/status/route.ts              GET Serves git status for a validated absolute directory path, returning 403 for disallowed paths and 404 for missing directories.
worker/api/home/route.ts                    GET User home directory.
worker/api/model-presets/activate/route.ts  POST Write a preset into the role setup + switch the open chat.
worker/api/model-presets/route.ts           GET/POST/PUT/DELETE Omp's modelPresets (saved in the global config).
worker/api/model-roles/route.ts             GET/PUT Omp's modelRoles record (candidates follow enabledModels).
worker/api/models/enabled/route.ts          GET/PUT EnabledModels switches (minimal pattern edits) + new-model tags.
worker/api/models/route.ts                  GET { models, modelList, defaultModel, roles }.
worker/api/open-in-explorer/route.ts        GET/POST Serves the API endpoints that report whether and open a session workspace directory in the local OS file manager.
worker/api/plugins/source/route.ts          GET Serves read-only source text for one file of a standalone plugin extension, restricted to that extension's listed files.
worker/api/project-trust/route.ts           GET/POST Serves GET and POST endpoints that read and record project trust decisions and their MCP listings for a validated working directory.
worker/api/provider-usage/route.ts          GET Serves subscription quota usage for a provider's account, guarded by request security and never cached by clients.
worker/api/push/config/route.ts             GET VAPID public key.
worker/api/push/subscribe/route.ts          POST Register a web-push subscription.
worker/api/theme/route.ts                   GET Serves the web theme configuration as JSON for a requested working directory, after verifying the request and that the directory lies within allowed file roots.
worker/api/worktrees/route.ts               GET/POST/DELETE Git worktrees.
```
