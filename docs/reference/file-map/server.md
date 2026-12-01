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
worker/api/file-index/route.ts       GET Serves a cached, allow-listed listing of a directory's files for the @ file-picker, fuzzy-matching queries against the full set.
worker/main.ts                       Starts a token-authenticated Bun HTTP server for the frond SDK worker, guarding its agent home with a lockfile.
```
