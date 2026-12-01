# Session sidebar

Files that the reference doc [sidebar.md](../sidebar.md) names. Back to the [file map](../file-map.md).

```
components/MermaidBlock.tsx            Renders Mermaid diagram source as an interactive SVG preview, with source toggling, SVG download, and a zoomable modal viewer.
components/file-tab-state.ts           Stores and restores per-workspace file tab state, including parking inactive workspaces and saving viewer state against revisions.
lib/activity-bus.ts                    Fans changes to session activity (running, awaiting input) out to stream subscribers, sending each only the topics it asked for.
lib/activity-client.ts                 Shares one /api/events stream per tab among every component watching an activity topic, reconnecting when the set of topics changes.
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
worker/api/events/route.ts             GET Streams session activity topics (running, awaiting input) as server-sent events, sending only the topics the client names.
worker/api/sessions/ui-state/route.ts  GET/POST Serves the sidebar's pins, archive, project order and project names, reading and updating them for the session list UI.
```
