# worker/api/sessions

Files that no reference doc names, grouped by directory and filename prefix. Back to the [file map](../file-map.md).

```
worker/api/sessions/[id]/entries/[entryId]/thinking/route.ts  GET Returns a thinking block's text from an assistant message in a session, looked up by session ID, entry ID, and block index.
worker/api/sessions/[id]/route.ts                             GET/PATCH/DELETE Session.
worker/api/sessions/[id]/state/route.ts                       GET Serves a session's live RPC state, reporting whether it is running or returning 404 for unknown sessions.
worker/api/sessions/route.ts                                  GET List all sessions.
```
