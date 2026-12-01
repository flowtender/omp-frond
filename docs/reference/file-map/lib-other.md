# lib: other

Files that no reference doc names, grouped by directory and filename prefix. Back to the [file map](../file-map.md).

```
lib/agent-event-connection.ts      Manages a single EventSource to an agent session, including the readiness handshake, timeouts, and passive reconnect scheduling for the client.
lib/animation-queue.ts             Serializes animation steps so each starts only after the previous one settles or is cancelled, for UI callers.
lib/ansi.ts                        Parses ANSI escape sequences into styled text segments and normalizes terminal-rendered panel lines for React display.
lib/api-types.ts                   Declares the TypeScript types shared between the omp-frond web UI and its API for MCP, skill, and project trust settings.
lib/app-update.ts                  Compares stable semver strings and builds GitHub release URLs for pi-web app update checks.
lib/auth-throttle.ts               Global exponential backoff for password authentication failures.
lib/bash-output.ts                 Provides safe, size-limited reading of saved bash output log files, rejecting symlinks and paths outside the temp directory.
lib/bounded-form-data.ts           Parses multipart request bodies into FormData while enforcing a byte limit on the full wire payload, including chunked requests.
lib/browser-notifications.ts       Provides browser notification delivery for extension UI requests, via service worker or page notifications with fallback.
lib/chat-phase-label.ts            Produces the status line shown during an agent turn, choosing a translated label from the current phase and tool activity, with compaction taking precedence.
lib/chat-scroll-position.ts        Defines the scroll-position types for a chat view and finds the entry at the viewport top to anchor restoration.
lib/clipboard.ts                   Copies a string to the system clipboard, falling back to a hidden textarea where the async Clipboard API is unavailable.
lib/compaction-summary.ts          Parses a compaction summary into its body text and lists of read and modified file paths.
lib/custom-ui-terminal.ts          Builds the headless ExtensionUiHost that gives extension widgets and custom views a fixed-size, non-suspending render surface for browser output.
lib/debug-noop.ts                  Replaces the debug package in browser bundles with a no-op so micromark's dev build skips its per-token logging.
lib/default-cwd.ts                 Builds the daily scratch folder path, ~/omp-cwd-<YYYYMMDD>, that the "Use default directory" option opens.
lib/diff-syntax.ts                 Tokenizes split-view diff hunks into syntax-highlighted old and new source fragments, and gates highlighting by total patch size.
lib/directory-browser.ts           Server-side helpers that let the web UI browse, normalize, resolve, and create directories on the worker's filesystem.
lib/form-dialog.ts                 Ask form: SDK parse -> browser shape, browser state -> form data, picture loading.
lib/format-tokens.ts               Compact token count for status chips: 1234 → "1k", 2_500_000 → "2.5M".
lib/frontmatter.ts                 Parses YAML frontmatter from Markdown documents and formats its values and titles for display.
lib/git-status.ts                  Parses git porcelain v1 status output into entries and classifies each file as untracked, conflicted, deleted, renamed, added, or modified.
lib/git-types.ts                   Defines TypeScript types for git file status, repository status responses, and per-file diff results used by the code map.
lib/global-settings-file.ts        Updates legacy plugin settings in JSON files under a lock.
lib/goal-mode.ts                   Manages the /goal command for omp-frond, restoring goal mode state and driving continuation turns through GoalRuntime.
lib/hold-scroll-target.ts          Keeps a scrolled-to element at a fixed offset from the top of its scroller while rows above it mount and change height, until the offset stops moving or the reader scrolls.
lib/image-attachments.ts           Validates base64 image attachments for agent messages, enforcing count, MIME type, and a 10MB decoded size limit.
lib/initial-navigation.ts          Parses the URL's cwd, session, and sidebar parameters into an initial navigation state, and applies per-tab session memory after mount to avoid hydration mismatches.
lib/inline-tool-display.ts         Parses shell tool-dispatch metadata and derives inline display targets and result summaries for chat tool calls, including GitNexus impact risk.
lib/json-response.ts               Builds JSON HTTP responses for API handlers, gzip-compressing bodies of at least 1 KB when the client accepts gzip.
lib/jsonc.ts                       JSON with comments and trailing commas, as hand-edited config files use it (pi's `models.json`, VS Code's and Zed's settings, `opencode.jsonc`, and the snippets people paste from them).
lib/key-serializer.ts              One promise chain per key, kept on globalThis under `storeKey`: route handlers are bundled separately and hot reload re-evaluates modules, so a module-level map would give each copy its own chain.
lib/lazy.ts                        Wraps `compute` so it runs on the first call and later calls return that result.
lib/markdown-list-continuation.ts  Computes the Enter-key edit for Markdown list items in a textarea, continuing the list or clearing an empty item.
lib/minimap-preview-lock.ts        Per-browser choice of the minimap's lock toggle: while locked, hovering the minimap does not open the turn preview.
lib/models-cache.ts                Caches per-working-directory model listings, including thinking levels and role assignments, with a 60-second expiry and in-flight load deduplication.
lib/models-config-store.ts         Reads, normalizes, and atomically writes the models.json provider configuration, refusing to overwrite unreadable files.
lib/node-cli.ts                    Locates the bundled npm and npx CLI scripts so they can run directly through Node.js without a shell.
lib/notice-text.ts                 Splits an extension notice into prose and block-character art runs, such as terminal QR codes, so the art keeps its monospace grid layout.
lib/npm-source.ts                  Parses npm-prefixed pi package source strings into package name, spec, and pinned version for plugin update checks.
lib/npx.ts                         Npx runner used by skill install.
lib/open-external.ts               In a Tauri desktop webview, window.open(url, "_blank") opens a new webview window instead of a system browser tab, which would silently break OAuth login.
lib/open-in-file-manager.ts        Spawns the platform's file manager command to open a directory, with a loopback Host-header check guarding who can trigger it.
lib/optimization-preferences.ts    Reads and writes the browser-local switches for features that trade storage or work for speed, and notifies subscribers when one changes.
lib/panel-layout.ts                Defines width constants and clamping rules that keep the sidebar, right panel, and chat area sized within the viewport.
lib/perf.ts                        Optional server-side request timing for slow-path diagnosis.
lib/popup-placement.ts             Computes whether a popup opens above or below its anchor and caps its height to the space available there.
lib/prompt-recovery.ts             Builds stable keys identifying user messages by their text and image content, so prompts can be matched during recovery.
lib/provider-usage-types.ts        Client-safe shape of GET /api/provider-usage: the subscription quota of the account behind the current session's model, as omp's status line shows it.
lib/push-client.ts                 Client-side Web Push subscription.
lib/python-format-shared.ts        Client-safe rules of the Python eval formatter: which formatters exist and how the per-browser setting is stored.
lib/quoted-selection.ts            Builds a Markdown block quote from selected text, prefixed by an intro line and followed by a question.
lib/read-tool-display.ts           Builds a preview of a read tool's output, extracting URL envelope metadata or markdown and row-prefix formatting for display.
lib/regular-file.ts                Reads the text of a regular file without blocking on FIFOs or devices, enforcing an optional size limit for synchronous server reads.
lib/scroll-watch.ts                Detects two scroll faults from a stream of container samples: the offset falling while follow is on, and follow staying off at the bottom.
lib/search-tree.ts                 Converts flat search-result file paths into a sorted, deduplicated directory tree for displaying results.
lib/settings-api.ts                Defines the TypeScript types for the settings and MCP server configuration API, shared by the web client and server.
lib/settings-navigation.ts         Persists each settings section's last-chosen item in browser storage, keyed per project, so the settings page reopens where the user left off.
lib/shell-pipeline.ts              Starts a new line, indented two spaces, after each `;` and before each `&&`, `||` and `|` that joins commands in a shell line.
lib/shell-words.ts                 Splits one pasted shell command into words, the way a POSIX shell would before running it, without expanding anything.
lib/skill-frontmatter.ts           Toggles the disable-model-invocation key in a skill file's YAML frontmatter, editing only that line so other formatting stays intact.
lib/skill-lock.ts                  Annotates discovered agent skills with install provenance by reading global and project skill lock files and matching each skill's install root.
lib/slash-display.ts               Display-only restoration for the exact envelope emitted by pi's `_expandSkillCommand`.
lib/snapshot-lines.ts              Indexes the file lines that read, edit and write calls in a transcript showed, by file path and snapshot tag, so an edit's preview can show the lines it touches.
lib/source-scan.ts                 Finds the line breaks of JavaScript, JSON and Python source that fall outside strings, comments and template literals, and splits live source there for highlighting and formatting.
lib/stream-block-times.ts          When each block of a streaming reply first appeared.
lib/streaming-presentation.ts      Paces the growing final content block of a streaming assistant message so text reveals gradually while completed blocks and replacements remain authoritative.
lib/syntax-lines.ts                Tokenizes source text with Prism into one token list per line, and compares token lists by content so unchanged lines can skip rendering.
lib/tab-session.ts                 Per-tab "open session" memory.
lib/text-preview.ts                Reads a UTF-8-safe chunk of a text file at a given offset for the file preview endpoint, trimming any split multibyte character.
lib/theme.ts                       The browser only chooses light, dark, or the system's scheme; omp's `theme.light` / `theme.dark` settings choose the palette painted for each (`lib/omp-theme.ts`).
lib/transcript-metrics.ts          Sizes of transcript boxes that the components draw from these values and the row height estimator prices from them, so the two cannot drift apart.
lib/transcript-notices.ts          Client-safe: the lines the chat draws under a message.
lib/types.ts                       Shared TypeScript types.
lib/web-auth.ts                    Issues sessions for password-protected web requests, storing hashed token files that expire and revoke with credential changes.
lib/web-push.ts                    VAPID keys + web-push notification sending.
lib/worker-client.ts               Proxies HTTP requests from the web app to a configured worker process, authenticating with its token and streaming back the response.
lib/worker-control.ts              Connects to the local worker launcher over HTTP to list and restart the workers it supervises, bypassing proxies so the bearer token stays local.
lib/workspace-memory.ts            Stores and restores each workspace's last-open session in browser storage, plus a per-tab session continuation.
```
