# worker/api/sessions

Files that no reference doc names, grouped by directory and filename prefix. Back to the [file map](../file-map.md).

```
worker/api/sessions/[id]/auto-name/route.ts                   POST Handles the POST request that auto-generates and saves a title for a session by starting its RPC runtime, holding a project policy lease while the title is written.
worker/api/sessions/[id]/context/route.ts                     GET ?leafId= — context for a specific leaf.
worker/api/sessions/[id]/entries/[entryId]/thinking/route.ts  GET Returns a thinking block's text from an assistant message in a session, looked up by session ID, entry ID, and block index.
worker/api/sessions/[id]/export/route.ts                      GET Exported HTML for a session.
worker/api/sessions/[id]/fork/route.ts                        POST Serves POST requests that fork a session's current branch into a new session file for the sidebar's Fork action.
worker/api/sessions/[id]/route.ts                             GET/PATCH/DELETE Session.
worker/api/sessions/[id]/state/route.ts                       GET Serves a session's live RPC state, reporting whether it is running or returning 404 for unknown sessions.
worker/api/sessions/delete/route.ts                           POST Validates and deletes the requested session ids in bulk, keeping running sessions.
worker/api/sessions/route.ts                                  GET List all sessions.
worker/api/sessions/search/route.ts                           GET Serves a GET endpoint that searches session transcripts by query string, reading from the sidebar's cached session catalog.
```
