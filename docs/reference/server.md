# Server-side access and process behavior

Password access, file access, git child processes, worktrees and HTTP proxying.

## Password access is verified in the proxy, stored hashed, and shared with `bin/`
`bin/web-auth-store.js` is the single source of truth for the password lock, and
it is CommonJS in `bin/` on purpose: the launcher needs it before Bun is even
resolved, and `bin/` is the only directory (besides `.next`) in the published
npm `files` list, so `lib/` cannot hold it. `bin/web-auth-store.d.ts` is what the
TypeScript half type-checks against — keep the two in sync.

- The password is stored **only** as a scrypt digest in
  `<agentDir>/omp-frond-auth.json` (`0600`, atomic replace). Nothing can read it
  back, which is why `/recover` and `--reset-password` exist.
- `proxy.ts` runs on Next.js 16's Node.js runtime (proxy always does), so
  `node:fs` and `node:crypto` are available there. Do **not** import the omp SDK
  into it — `next.config.ts` only externalizes `@oh-my-pi/*` for the server
  build, and the SDK cannot be bundled. That is why the store re-derives the
  agent directory instead of calling `getAgentDir()`.
- `resolveWebAuthPolicy()` distinguishes a missing credential file (unlocked)
  from an unreadable one (`unavailable` -> 503). Never collapse those: the
  second one failing open would silently unlock the server.
- Successful verifications are cached for five minutes keyed by the digest that
  accepted them, because scrypt runs on every request otherwise. The key
  includes the digest, so a password change invalidates the cache across
  bundles.
- `/recover` and `POST /api/web-access/recovery` are the only unauthenticated
  paths. They still go through the host allow-list and cross-site checks, and
  the recovery code is printed on the server's stdout, never returned in the
  response.

## File access allow-list
- `/api/files` is not a general filesystem browser. `getAllowedFileRoots()` (`lib/file-access.ts`) returns the cwd and project root of every saved session, every `~/omp-cwd-YYYYMMDD` folder, and the roots added with `allowFileRoot()` (`lib/allowed-roots.ts`). Added roots live in `globalThis.__ompAdditionalAllowedRoots` until the worker restarts. The result is cached for 5 s in `globalThis.__ompAllowedRootsCache`; `allowFileRoot()` also adds the root to that cached set, so it applies at once.
- These calls add a root: `POST /api/cwd/validate` for any existing directory it resolves, `GET /api/worktrees` for each worktree git lists, `addWorktree()` for a new worktree, and `POST /api/files/<link>?type=allow-link` for a linked directory's target. `POST /api/default-cwd` only creates `~/omp-cwd-YYYYMMDD`; the sidebar then selects it through `/api/cwd/validate`. The allow-list bounds what a request can reach before someone selects a location; selecting one through `/api/cwd/validate` grants it.
- `OMP_FROND_WORKER_WORKSPACE` (an absolute directory; the Docker image sets `/workspace`) scopes a worker to that directory (`lib/worker-workspace.ts`). `getAllowedFileRoots()` then returns only its canonical path. `/api/cwd/validate` and `/api/worktrees` answer 403 for locations outside it, `addWorktree()` and `removeWorktree()` throw, `allow-link` answers 403 unless the target is already inside, and `?sessionId=` reads are off. `/api/default-cwd` creates the daily folder inside the workspace, `/api/home` and the folder picker start there, and open-in-explorer reports `remote`. `worker/main.ts` binds a non-loopback address only when this variable is set. See [Docker](../docker.md#restricted-worker).

## Path checks
- `isPathWithinRoots()` (`lib/path-security.ts`) is the only containment check; `isFilePathAllowed()` calls it. It re-resolves target and root with `path.win32` or `path.posix` and lowercases both on Windows, so separator style and drive-letter case never decide the answer. Roots are stored slash-normalized (`normalizeSlashes()`) only so set keys agree. Add no second implementation.
- `isExistingPathWithinRoots()` (behind `isExistingFilePathAllowed()`) resolves the target and every root through `realpathSync` and refuses a missing path. It also refuses any path with a `..` segment (`hasParentDirectorySegment()`): `realpathSync` collapses `..` before it follows links and the filesystem applies it after, so `root/link/..` would authorize as `root` and open the parent of the link's target. A backslash separates segments only in Windows paths. `lib/file-access.test.mjs` covers `C:\a\..\c`.
- Query-string and body paths such as `cwd=` reach that check unchanged. In `/api/files/[...path]` URL parsing drops literal `..` segments, and the route returns 403 for any path that still has one, which an encoded slash inside a segment (`link%2F..%2Fx`) can carry. A file named by the session skips the existing-path check, so that refusal is its only guard (`linked-directory-route.test.mjs`, "a `..` carried inside an encoded segment").
- A UNC cwd (`\\host\share\dir`) must survive the `/api/files/[...path]` round trip. `encodeFilePathForApi()` (`lib/file-paths.ts`) folds the leading `//host` into the first segment (`%2F%2Fhost`), because URL routing collapses a literal `//` prefix, and `filePathFromApiSegments()` (`lib/paths.ts`) decodes it back. Build and decode UNC paths with these two functions: splitting `\\host\share` into segments and rejoining them yields the relative-looking `host/share`, which every allow check refuses with 403.

## `/api/files` requests
- `GET` takes `type` `list` (the default), `read`, `download`, `meta`, `preview` or `watch`. `POST` takes `upload` (the default), `upload-check` or `allow-link`. `watch` opens an event stream (`connected`, then `change`) from `fs.watch` on the file's directory.
- `GET` refuses a `..` segment, then accepts a path inside the roots (`isFilePathAllowed()`) or, for every type but `list`, a path the session references. It then stats the file (404; a `watch` of a missing file continues) and applies the existing-path check to the file, or to its directory when the file is missing, unless the session reference authorized the path.
- Full and byte-range responses (`createFileBodyStream()`) pause the disk stream when the response queue is full, resume it when the client reads, and close the file when the client cancels (`stream-route.test.mjs`). A malformed or unsatisfiable `Range` answers 416.

## Files named in a session (`?sessionId=`)
- `GET /api/files/<path>?sessionId=<uuid>` serves `read`, `download`, `meta`, `preview` and `watch`, never `list`, for a file outside the roots when `lib/session-file-references-core.ts` finds that exact path in the session's entries, so a path in a chat opens. `isFilePathReferencedBySession()` answers false for an id that is not a UUID, an unknown session and any read error.
- A string references a path when the path occurs in it with no path character before it and none after it, except `:` followed by a digit (a line number). Backslashes compare as `/`, each string is also compared percent-decoded, and an absolute POSIX path also matches as `file://<path>`. A sibling that shares only a prefix does not match (`session-file-references.test.mjs`).
- Entries that never count: `context_edit` entries (omp-frond does not render them), `custom` entries of type `codemode-store`, and messages with role `system`.
- A tool result counts in full only when its tool is in `CODING_TOOL_NAMES` (`read`, `bash`, `edit`, `write`, `grep`, `find`, `glob`, `ast_grep`, `ast_edit`, `lsp`), matched by exact name. The result of any other tool, such as MCP, `task`, `web_search`, `github` or an extension, contributes only `details.fullOutputPath` and the arguments of the calls in its `nestedCalls.calls` whose name is in that set. Arguments of other nested calls are left out: script code passes one MCP result straight into the next MCP call without the model reading it. The pinned omp SDK writes neither `nestedCalls` nor `codemode-store` entries; the rules apply to saved transcripts that carry them.
- Everything else counts: user and assistant messages, the model's own tool-call arguments (MCP calls included) and the remaining entry types.
- `GET /api/agent/[id]/bash-output?path=` serves a file only when its path equals the `fullOutputPath` of a `bashExecution` message in that session (`isBashOutputPathReferencedByEntries()`) and `resolveBashOutputPath()` accepts it: a file named `pi-bash-<id>.log` directly in the temp directory. The pinned SDK's `BashExecutionMessage` has no `fullOutputPath` field, so a transcript can satisfy this only if another writer set it.

## Cross-site requests
- `proxy.ts` calls `isApiRequestAllowed()` (`lib/request-security.ts`) for every `/api/*` request, the relay `app/api/[...workerPath]/route.ts` calls it again, and several worker routes, such as the files `POST` and `/api/worktrees`, check once more. It refuses a Host outside the allow-list, a request marked `Sec-Fetch-Site: cross-site`, and an `Origin` that differs from the request's. A request that carries neither `Origin` nor `Sec-Fetch-Site` skips the origin check; the Host check still applies.
- Two user-activated top-level `GET` navigations (`Sec-Fetch-Mode: navigate`, `Sec-Fetch-Dest: document`, `Sec-Fetch-User: ?1`) may arrive cross-site with no `Origin`, because the page that holds the link has an opaque origin. They are `/api/sessions/<id>/export`, which the route serves with `frame-ancestors 'none'` and `X-Frame-Options: DENY`, and `type=read` of a path under `/api/files/` that ends in `.pdf` (a PWA's own window, and Android Chrome's `data:` placeholder for a PDF its viewer iframe does not render). The files route serves a `.pdf` only as `application/pdf` with `nosniff` (`file-types.test.mjs` pins it), so the tab runs no script in the omp-frond origin and the opening page cannot read it. Keep both exceptions this narrow: another `type`, another extension (HTML, SVG) or an iframe or embed destination stays refused (`request-security.test.mjs`).

## Listing visibility
- `type=list` hides entries; it never denies access. A hidden entry stays readable by its path.
- Inside a Git work tree, git decides (`lib/file-tree-visibility.ts`). `getFileTreeHiddenReasons()` runs one `git check-ignore --no-index -z --stdin` for the listing's names, then `git ls-files --cached` under `--literal-pathspecs` for the names it matched, in batches of at most 16,000 characters. A matched name stays listed when it holds a tracked path, so a tracked `build/` stays browsable. `--no-index` keeps check-ignore from scanning the whole index once per name. Names reach check-ignore as `./name`, so one such as `:(glob)x` is not read as pathspec magic; the entry `.` asks whether the directory itself is ignored.
- Where git has no view of the directory, the name list `HIDDEN_NAMES` (`node_modules`, `dist`, `build`, `target`, `vendor` and others) and the suffix `.pyc` decide. That covers a directory outside a work tree, git missing, failing or exceeding `GIT_TIMEOUT_MS` (5 s), and a directory that is itself ignored with nothing tracked below it.
- `.git` and `.DS_Store` are always hidden. Every git call passes `-c core.fsmonitor=false`, so listing a folder, a nested checkout for instance, never runs a repository's fsmonitor hook.
- `hidden=1` lists what the rules above hide, except `.git` and `.DS_Store`, with `hidden: "ignored"` (git) or `"excluded"` (name list) (`list-route.test.mjs`).

## Linked directories
- A directory link (a symlink, or a junction on Windows) is authorized by where it resolves, never by its lexical path: a link committed to a cloned repository would otherwise expose `~/.ssh` or `/`. A link inside a root that leads outside every root is listed but refused beneath it.
- `withOutsideLinkTargets()` (`lib/linked-directory.ts`) adds `outsideLinkTarget`, the resolved target, to such an entry, and `outsideLinkEncloses: true` when the target contains a root or the home folder. The explorer asks for confirmation before it allows an enclosing target.
- The explorer's "Allow browsing" posts `{ target }` as JSON to `?type=allow-link`. `checkLinkedDirectoryApproval()` answers 403 unless the link's own directory resolves inside the roots, 404 for a missing path, 400 for anything but a link to a directory, and 409 when the link no longer resolves to the `target` the listing showed. On success the route calls `allowFileRoot()` on the target until the worker restarts; this is the grant `/api/cwd/validate` gives any directory. A worker with a workspace refuses a target outside it.

## Uploads (`POST /api/files/<directory>`)
- `type=upload-check` takes JSON `{ fileNames }` and answers `{ conflicts, nonReplaceable }`. `type=upload` takes multipart `files` and `conflict=error|overwrite|skip` (default `error`) and writes each file under its own name. It answers `{ uploaded, skipped, errors }` with 200, or 207 when an entry failed. With `error`, existing names answer 409 before anything is written. `skip` leaves an existing file and lists its name in `skipped`. The browser side is in [Uploads](client.md#uploads).
- `getUploadDirectory()` authorizes the directory lexically and again after resolving it and the roots, so a link inside a root cannot redirect writes outside it.
- `validateUploadFileNames()` accepts flat names only: it refuses an empty name, `.`, `..`, a name with NUL, `/` or `\`, and a duplicate within one request. Each file may be 25 MiB, one request 100 MiB, and `parseFormDataWithinLimit()` caps the request body at 100 MiB plus 1 MiB for multipart framing; larger uploads answer 413.
- `overwrite` replaces only a regular file: `replaceUploadFile()` writes a staging file in a private `.frond-upload-*` directory beside the destination and renames it over the original, and removes the directory afterwards. A directory or symlink at the destination is listed in `nonReplaceable` and answers an error entry. A new file is created with flag `wx`.

## Git child processes
- Every git child of the worker takes its environment from `projectGitEnvironment()` (`bin/child-environment.js`, [ADR 0001](../adr/0001-isolate-project-command-environments.md)): the host's own variables (`PORT`, `NODE_ENV`, `OMP_FROND_PASSWORD`, `NEXT_*`) are removed and `LC_ALL=C` is pinned. Callers are `lib/worktree.ts`, `lib/file-tree-visibility.ts`, `lib/git-changes.ts`, `lib/skill-updates.ts` and `worker/api/file-index/route.ts`. The pin matters because `DELETE /api/worktrees` matches git's English error text to detect a dirty worktree.
- Git prints POSIX-style absolute paths on Windows. Paths read from git go through `toNativePath()` (`lib/paths.ts`) before they are compared or returned, and are compared with `samePath()`, never `===`. Branch names are not paths and keep their slashes. `resolveProject()` returns `currentWorktreePath`, the top level of the checkout holding the cwd, because browser code cannot apply Windows path rules; the sidebar uses it for highlighting and for the removal fallback.

## Worktrees and project grouping
- `resolveProject()` (`lib/worktree.ts`) asks git for the common dir, git dir, top level and branch of a cwd and returns `{ projectRoot, branch, isWorktree, isTopLevel, currentWorktreePath }`. It is cached for 60 s in `globalThis.__ompProjectCache`; `addWorktree()` and `removeWorktree()` clear the cache. A linked worktree's top level resolves to the main repository root; a subdirectory of a checkout keeps its own path as `projectRoot`. `listAllSessions()` attaches `projectRoot` to each `SessionInfo`, so all worktrees of one repository group together in the sidebar.
- `repoRootFromCommonDir()` picks the root: the folder that holds the common git dir when that dir is named `.git`, or when it is a bare repository that a `.git` file in that folder points at (`project/.bare`). Any other bare clone (`parent/repo.git`) is its own root, because its parent may hold other repositories whose worktrees would all fall into one project, and that parent would become an allowed file root. `addWorktree()` uses the same root, so a bare clone's new worktrees go to `repo.git-worktrees/`.
- `/api/worktrees` (`GET` list, `POST` create, `DELETE` remove) gates `cwd` like `/api/files`: `checkCwdAllowed()` requires it inside the roots both lexically and after resolving links.
- `POST /api/open-in-explorer` takes `{ path }`, checks it with `isExistingFilePathAllowed()` (403 `access-denied` outside the roots, before the path is looked at), then spawns the file manager detached on the directory, or on a file's containing directory. It answers 403 `remote` unless the browser-host header is loopback (`isLoopbackHost()`), and `GET` reports availability. `route.test.mjs` covers both refusals and the file case.
- New worktrees go to `<repoRoot>-worktrees/<sanitized-branch>` (`sanitizeBranchForDir()`). An existing local branch is reused. Otherwise `git worktree add -b` creates the branch from `refs/remotes/origin/<branch>` when that ref exists and from `HEAD` when it does not. Nothing is fetched, and creation times out after 5 minutes.
- `DELETE` answers `409 { dirty: true }` when `worktreeRemovalRequiresForce()` matches git's message (`contains modified or untracked files`, `is dirty` or `containing submodules`), so the UI can ask before retrying with `force`. Any other git failure answers 400 with `dirty: false`.
- A cwd whose directory is gone, such as a finished subagent's worktree, is inferred back to its repository by name: `inferRemovedWorktree()` takes a parent folder named `<repo>-worktrees` and answers `<repo>` when that is a checkout or a bare repository. The session groups under that repository instead of a phantom project row. `/api/models` and `GET /api/worktrees` call `cwdOrInferredRepo()` to swap a missing cwd for that repository before checking it against the allowed roots like any cwd, so the fallback answers only for a project that was already allowed. `POST` and `DELETE /api/worktrees` do not infer: they act on the path they were given.
- `listWorktrees()` omits worktrees git marks `prunable` and paths that no longer exist.

## Agent settings (`/api/agents`)
- `worker/api/agents/route.ts` is a worker route like `/api/compaction-limits`: the relay `app/api/[...workerPath]/route.ts` forwards it, and `worker/api.ts` maps the path to the handler. `GET ?cwd=&scope=global|project` answers 400 without `cwd`, and 403 for a `cwd` that `requireAllowedCwd()` refuses (the cwd must exist inside the allowed roots). It lists the agents `discoverAgents()` finds for that project with their per-agent `task.*` settings; see [Settings panels](settings-panels.md#editor-settings) for what the panel shows.
- `PUT` needs `isApiRequestAllowed()` and a JSON `Content-Type` (415 otherwise), applies the same `cwd` check, and answers 400 for an agent that discovery does not return, an unknown `property`, a value of the wrong type, `enabled` in project scope, or a value the SDK rejects (its message in `error`). A project write goes to `<cwd>/.omp/config.yml` of the checked `cwd` and to no other path.

## HTTP proxying
Bun's `fetch` reads `HTTP_PROXY` / `HTTPS_PROXY` **once at process start** and
never proxies loopback — which is what local providers need. It ignores
`NO_PROXY`. `lib/http-dispatcher.ts` is therefore a no-op under Bun; its undici
`EnvHttpProxyAgent` path only exists for a dev server run on Node, because Bun
resolves `undici` to its own shim where `setGlobalDispatcher` does not affect
`fetch` and `install` does not exist.
