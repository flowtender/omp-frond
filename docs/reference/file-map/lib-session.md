# lib: session-*

Files that no reference doc names, grouped by directory and filename prefix. Back to the [file map](../file-map.md).

```
lib/session-archive.ts                Stores the frontend-only registry of archived session ids, letting users hide or restore sessions without touching their files.
lib/session-event-notice-settings.ts  Client-safe kinds, defaults and parsing of those switches.
lib/session-file-references.ts        Checks whether a file path or bash output path is referenced in a session's stored entries, returning false on any error or invalid session.
lib/session-liveness.ts               Maintains per-session liveness leases and a global provider registry that keeps browser-selected sessions from being idle-evicted.
lib/session-path.ts                   Produces a platform-normalized, case-folded-on-Windows key from a file path for matching session files.
lib/session-revision.ts               Opaque freshness revision for a session read, used by the client-side session view cache to decide whether a cached window is still current.
lib/session-stats-format.ts           Client-safe display of session usage for the toolbar's stats button and popover.
lib/session-title.ts                  Thin wrapper over omp's own title generator.
lib/session-ui-state-shared.ts        The sidebar's own UI state for sessions and projects: which session families are pinned or archived, which projects are pinned, the order of the project groups and the names the user gave projects.
```
