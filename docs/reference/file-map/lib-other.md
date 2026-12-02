# lib: other

Files that no reference doc names, grouped by directory and filename prefix. Back to the [file map](../file-map.md).

```
lib/animation-clock.ts             Starts follower animations on a leader animation's clock once the leader is ready, and leaves them on their own clocks if the leader is cancelled first.
lib/animation-queue.ts             Serializes animation steps so each starts only after the previous one settles or is cancelled, for UI callers.
lib/api-types.ts                   Declares the TypeScript types shared between the omp-frond web UI and its API for MCP, skill, and project trust settings.
lib/app-update.ts                  Compares stable semver strings and builds GitHub release URLs for pi-web app update checks.
lib/auth-throttle.ts               Global exponential backoff for password authentication failures.
lib/bash-output.ts                 Provides safe, size-limited reading of saved bash output log files, rejecting symlinks and paths outside the temp directory.
lib/bounded-form-data.ts           Parses multipart request bodies into FormData while enforcing a byte limit on the full wire payload, including chunked requests.
lib/browser-notifications.ts       Provides browser notification delivery for extension UI requests, via service worker or page notifications with fallback.
lib/chat-scroll-position.ts        Defines the scroll-position types for a chat view and finds the entry at the viewport top to anchor restoration.
lib/clipboard.ts                   Copies a string to the system clipboard, falling back to a hidden textarea where the async Clipboard API is unavailable.
lib/compaction-summary.ts          Parses a compaction summary into its body text and lists of read and modified file paths.
lib/custom-ui-terminal.ts          Builds the headless ExtensionUiHost that gives extension widgets and custom views a fixed-size, non-suspending render surface for browser output.
lib/debug-noop.ts                  Replaces the debug package in browser bundles with a no-op so micromark's dev build skips its per-token logging.
lib/default-cwd.ts                 Builds the daily scratch folder path, ~/omp-cwd-<YYYYMMDD>, that the "Use default directory" option opens.
lib/format-tokens.ts               Compact token count for status chips: 1234 → "1k", 2_500_000 → "2.5M".
lib/frontmatter.ts                 Parses YAML frontmatter from Markdown documents and formats its values and titles for display.
lib/git-types.ts                   Defines TypeScript types for git file status, repository status responses, and per-file diff results used by the code map.
lib/goal-mode.ts                   Manages the /goal command for omp-frond, restoring goal mode state and driving continuation turns through GoalRuntime.
lib/hold-scroll-target.ts          Keeps a scrolled-to element at a fixed offset from the top of its scroller while rows above it mount and change height, until the offset stops moving or the reader scrolls.
lib/i18n/registry.ts               Registers the built-in English, Simplified Chinese, and Traditional Chinese locale plugins and resolves browser language preferences to a supported locale.
lib/initial-navigation.ts          Parses the URL's cwd, session, and sidebar parameters into an initial navigation state, and applies per-tab session memory after mount to avoid hydration mismatches.
lib/inline-tool-display.ts         Parses shell tool-dispatch metadata and derives inline display targets and result summaries for chat tool calls, including GitNexus impact risk.
lib/json-response.ts               Builds JSON HTTP responses for API handlers, gzip-compressing bodies of at least 1 KB when the client accepts gzip.
lib/jsonc.ts                       JSON with comments and trailing commas, as hand-edited config files use it (pi's `models.json`, VS Code's and Zed's settings, `opencode.jsonc`, and the snippets people paste from them).
lib/lazy.ts                        Wraps `compute` so it runs on the first call and later calls return that result.
lib/markdown-list-continuation.ts  Computes the Enter-key edit for Markdown list items in a textarea, continuing the list or clearing an empty item.
lib/minimap-preview-lock.ts        Per-browser choice of the minimap's lock toggle: while locked, hovering the minimap does not open the turn preview.
lib/notice-text.ts                 Splits an extension notice into prose and block-character art runs, such as terminal QR codes, so the art keeps its monospace grid layout.
lib/npm-source.ts                  Parses npm-prefixed pi package source strings into package name, spec, and pinned version for plugin update checks.
lib/panel-layout.ts                Defines width constants and clamping rules that keep the sidebar, right panel, and chat area sized within the viewport.
lib/perf.ts                        Optional server-side request timing for slow-path diagnosis.
lib/popup-placement.ts             Computes whether a popup opens above or below its anchor and caps its height to the space available there.
lib/push-client.ts                 Client-side Web Push subscription.
lib/quoted-selection.ts            Builds a Markdown block quote from selected text, prefixed by an intro line and followed by a question.
lib/read-tool-display.ts           Builds a preview of a read tool's output, extracting URL envelope metadata or markdown and row-prefix formatting for display.
lib/regular-file.ts                Reads the text of a regular file without blocking on FIFOs or devices, enforcing an optional size limit for synchronous server reads.
lib/scroll-watch.ts                Detects two scroll faults from a stream of container samples: the offset falling while follow is on, and follow staying off at the bottom.
lib/settings-api.ts                Defines the TypeScript types for the settings and MCP server configuration API, shared by the web client and server.
lib/settings-navigation.ts         Persists each settings section's last-chosen item in browser storage, keyed per project, so the settings page reopens where the user left off.
lib/shell-pipeline.ts              Starts a new line, indented two spaces, after each `;` and before each `&&`, `||` and `|` that joins commands in a shell line.
lib/shell-words.ts                 Splits one pasted shell command into words, the way a POSIX shell would before running it, without expanding anything.
lib/skill-frontmatter.ts           Toggles the disable-model-invocation key in a skill file's YAML frontmatter, editing only that line so other formatting stays intact.
lib/slider-value.ts                Computes slider values from thumb drags and keys, snapped to the step and clamped to the range, for ConfigSlider.
lib/source-scan.ts                 Finds the line breaks of JavaScript, JSON and Python source that fall outside strings, comments and template literals, and splits live source there for highlighting and formatting.
lib/stream-block-times.ts          When each block of a streaming reply first appeared.
lib/syntax-lines.ts                Tokenizes source text with Prism into one token list per line, and compares token lists by content so unchanged lines can skip rendering.
lib/tab-session.ts                 Per-tab "open session" memory.
lib/todo-display.ts                Builds the title of a todo tool card from its call input: the new list's phases, or the task an update names.
lib/tool-execution-progress.ts     Extracts the latest non-empty text line from a tool's partial result, normalized and truncated to 500 characters, for displaying live execution progress.
lib/tool-finish-order.ts           Orders runs of tool calls by when each tool finished, keeping a call that is still running last, in call order.
lib/types.ts                       Shared TypeScript types.
lib/wire-draw.ts                   Splits a wire rail's path data into straight and curved pieces with the share of the rail's length each covers, so a draw-in can reveal them one by one.
lib/wire-spark.ts                  Samples a wire path into points and builds the translate and opacity keyframes that carry a spark's beads along it.
lib/worker-control.ts              Connects to the local worker launcher over HTTP to list and restart the workers it supervises, bypassing proxies so the bearer token stays local.
```
