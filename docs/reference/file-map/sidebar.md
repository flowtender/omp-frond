# Session sidebar

Files that the reference doc [sidebar.md](../sidebar.md) names. Back to the [file map](../file-map.md).

```
components/MermaidBlock.tsx            Renders Mermaid diagram source as an interactive SVG preview, with source toggling, SVG download, and a zoomable modal viewer.
components/file-tab-state.ts           Stores and restores per-workspace file tab state, including parking inactive workspaces and saving viewer state against revisions.
lib/activity-bus.ts                    Fans changes to session activity (running, awaiting input, catalogue, pins, prompt caches, drafts) out to stream subscribers, sending each only the topics it asked for.
lib/activity-client.ts                 Shares one /api/events stream per tab among every component watching an activity topic, reconnecting when the set of topics changes.
lib/activity-frames.ts                 Reads the current frame of each activity topic from the module that owns its state.
lib/highlight-queue.ts                 Prism tokenizes a code fence in the render that shows it: about 5-10 ms per 1,000 characters of TypeScript on a desktop (a 32 KB file takes 180 ms).
lib/new-session-context.ts             Where a new session starts, and what the bar above a fresh composer offers to change it: the project and, at the top of a git checkout, its worktrees.
lib/omp-theme.ts                       Builds the web UI's theme palettes by mapping resolved terminal theme colors to CSS variables, with contrast-adjusted text and session accents.
lib/prism-languages.ts                 react-syntax-highlighter's `Prism` build imports refractor/all, which registers every Prism language (about 300) when its module is evaluated: ~650 ms of the first render at 4x CPU throttling on every page load, code on…
lib/session-links.ts                   Links that open a session or a fresh composer of this Frond, and the click rule that keeps an ordinary session-link click inside the page.
lib/session-row-context-menu.ts        Defines the window event name and payload type for session row context menus, and dispatches that event so a listener can claim the menu.
lib/session-tree.ts                    Flat row model of the sidebar's session tree.
lib/session-ui-state.ts                Persists the sidebar's pins, archive, project order and names to a locked, atomically replaced JSON file for the web UI.
lib/session-view-cache.ts              Bounded in-memory snapshot of one session's rendered view, so switching back to a recently visited session shows history immediately while a background freshness check runs.
lib/sidebar-actions.ts                 What a session row's menu offers (and a project group's name entries), as plain data the sidebar turns into labelled items.
lib/terminal-theme.ts                  Defines the dark and light xterm color palettes and the parser that resolves the saved terminal theme choice.
worker/api/events/route.ts             GET Streams session activity topics (running, awaiting input, catalogue version, pins and archive, prompt caches, draft revisions) as server-sent events, sending only the topics the client names.
worker/api/sessions/ui-state/route.ts  GET/POST Serves the sidebar's pins, archive, project order and project names, reading and updating them for the session list UI.
```

## Related by imports

No reference doc names these files, but most of the files they import or that import them are named above.

```
components/ProjectWorktreePicker.tsx  A React component that lets users pick a project and git worktree, open menus to switch or create or remove worktrees, and reports the chosen target to its owner.
components/TabBar.tsx                 Tab bar for open files and terminals.
hooks/useGroupDrag.ts                 Pointer-driven hook that lets users drag project group headers to reorder groups in the session tree, with long-press activation for touch and pen input.
hooks/usePrismLanguages.ts            A React hook that loads all Prism syntax languages on demand and reports when highlighters can render colored code.
hooks/useTerminalTheme.ts             Terminal's own dark/light choice (localStorage).
hooks/useTheme.ts                     Theme state.
lib/clipboard.ts                      Copies a string to the system clipboard, falling back to a hidden textarea where the async Clipboard API is unavailable.
lib/file-viewer-state.ts              Defines the viewer state shape and display mode types, plus a helper choosing the starting display mode for the file viewer.
lib/key-serializer.ts                 One promise chain per key, kept on globalThis under `storeKey`: route handlers are bundled separately and hot reload re-evaluates modules, so a module-level map would give each copy its own chain.
lib/workspace-memory.ts               Stores and restores each workspace's last-open session in browser storage, plus a per-tab session continuation.
worker/api/agent/running/route.ts     GET Currently-running session ids + live prompt-cache statuses.
worker/api/theme/route.ts             GET Serves the web theme configuration as JSON for a requested working directory, after verifying the request and that the directory lies within allowed file roots.
```
