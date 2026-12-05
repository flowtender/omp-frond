# Server-side access and process behavior

Files that the reference doc [server.md](../server.md) names. Back to the [file map](../file-map.md).

```
app/api/[...workerPath]/route.ts     Relays every other /api request to the worker.
bin/child-environment.js             Removes the host's own configuration variables from environments that processes started for a project inherit.
bin/web-auth-store.js                Stores and verifies omp-frond's password lock credential as a `scrypt` digest.
lib/allowed-roots.ts                 Stores directory roots in global memory so the file browser can access them alongside session-derived roots across hot reloads.
lib/file-access.ts                   Allowed file roots for /api/files and worktrees.
lib/file-paths.ts                    Client/server path encoding helpers.
lib/file-tree-visibility.ts          Decides which directory entries the file tree lists, using Git ignore rules or a fixed name list outside Git.
lib/git-changes.ts                   Builds git status summaries and per-file unified diffs for the code view, resolving each file's own repository.
lib/http-dispatcher.ts               Configures the global undici HTTP dispatcher and idle timeouts for the Web UI's outbound fetch calls, reading the user's configured timeout from global settings.
lib/linked-directory.ts              Resolves directory links that point outside the allowed roots and validates operator requests to browse their targets.
lib/path-security.ts                 Provides path containment checks that verify whether a target lies inside allowed root directories, resolving symlinks and rejecting parent-directory escapes.
lib/paths.ts                         Converts and compares filesystem paths across Windows and POSIX separator styles and casing, for code that touches fs APIs, cwds, or user-facing output.
lib/request-security.ts              Validates incoming API requests by checking Host headers, Origin and Fetch Metadata to block cross-site and DNS-rebinding attacks.
lib/session-file-references-core.ts  Decides whether a session's entries authorize access to a file path by checking exact references in trusted content, excluding system prompts, codemode stores, and untrusted tool output.
lib/skill-updates.ts                 Checks installed skills against GitHub and skills.sh for newer versions, and builds the CLI arguments that install them.
lib/worker-workspace.ts              Resolves and validates the OMP_FROND_WORKER_WORKSPACE environment variable into a canonical directory and checks whether paths fall inside it.
lib/worktree.ts                      Project/worktree resolution and git worktree operations.
worker/api.ts                        Maps every /api route path to its handler module and dispatches incoming HTTP requests by method and dynamic segments.
worker/api/agents/route.ts           GET/PUT Per-agent settings: the agents omp discovers with their task.* settings, listed for a scope and written one agent's entry at a time. (also: settings-panels)
worker/api/file-index/route.ts       GET Serves a cached, allow-listed listing of a directory's files for the @ file-picker, fuzzy-matching queries against the full set.
worker/main.ts                       Starts a token-authenticated Bun HTTP server for the frond SDK worker, guarding its agent home with a lockfile.
```

## Related by imports

No reference doc names these files, but most of the files they import or that import them are named above.

```
app/api/web-access/login/route.ts         POST Browser login.
app/api/web-access/recovery/route.ts      POST Recovery code request/redeem (unauthenticated).
app/api/web-access/route.ts               GET/PUT The password lock (settings -> Access).
bin/next-with-worker.js                   Runs `next` under the worker supervisor; `next dev` first waits for the previous SDK worker to release its agent-home lock.
bin/omp-frond.js                          Launches omp-frond: checks the runtime versions, handles the web password, then supervises the SDK worker and `next start`.
bin/password-prompt.js                    Terminal password entry for `omp-frond --authenticated` and `--reset-password`.
bin/worker-supervisor.js                  Starts, restarts and stops the local SDK worker and the web server, and serves the loopback control API the web server uses.
lib/directory-browser.ts                  Server-side helpers that let the web UI browse, normalize, resolve, and create directories on the worker's filesystem.
lib/git-status.ts                         Parses git porcelain v1 status output into entries and classifies each file as untracked, conflicted, deleted, renamed, added, or modified.
lib/git-types.ts                          Defines TypeScript types for git file status, repository status responses, and per-file diff results used by the code map.
lib/npx.ts                                Npx runner used by skill install.
lib/open-in-file-manager.ts               Spawns the platform's file manager command to open a directory, with a loopback Host-header check guarding who can trigger it.
lib/session-file-references.ts            Checks whether a file path or bash output path is referenced in a session's stored entries, returning false on any error or invalid session.
lib/terminal-manager.ts                   Server-side PTY sessions with connection leases.
lib/web-auth.ts                           Issues sessions for password-protected web requests, storing hashed token files that expire and revoke with credential changes.
lib/worker-client.ts                      Proxies HTTP requests from the web app to a configured worker process, authenticating with its token and streaming back the response.
worker/api/cwd/browse/route.ts            GET/POST Serves the directory-browsing API that lists readable subfolders within the worker workspace and creates new child folders on request.
worker/api/cwd/validate/route.ts          POST Validate/select a cwd.
worker/api/default-cwd/route.ts           POST Create ~/omp-cwd-YYYYMMDD.
worker/api/files/[...path]/route.ts       POST/GET File contents for viewer | POST uploads.
worker/api/git/diff/route.ts              GET Serves git diffs for a single file to the client, after checking that both the repository directory and the file path fall within allowed roots.
worker/api/git/status/route.ts            GET Serves git status for a validated absolute directory path, returning 403 for disallowed paths and 404 for missing directories.
worker/api/home/route.ts                  GET User home directory.
worker/api/open-in-explorer/route.ts      GET/POST Serves the API endpoints that report whether and open a file or directory of a session workspace in the local OS file manager.
worker/api/sessions/[id]/export/route.ts  GET Exported HTML for a session.
worker/api/skills/check/route.ts          POST POST endpoint that checks installed skills in a working directory for available updates, with request validation and path access control.
worker/api/worktrees/route.ts             GET/POST/DELETE Git worktrees.
worker/protocol.ts                        Defines the shared constants and models-result type that the SDK worker and its clients use to exchange control messages.
```
