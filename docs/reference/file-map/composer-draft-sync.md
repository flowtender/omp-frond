# Composer draft sync

Files that the reference doc [composer-draft-sync.md](../composer-draft-sync.md) names. Back to the [file map](../file-map.md).

```
hooks/useSharedSessionDraft.ts           A React hook that keeps a saved session's composer draft synchronized across devices by re-reading it when the activity stream reports a newer revision, and returns a save trigger.
lib/draft-store.ts                       Local draft persistence helpers.
lib/session-delete.ts                    Bulk session deletion for a project group or the archive. (also: sessions)
lib/session-draft-shared.ts              Client-safe rules of a saved session's shared composer draft.
lib/session-draft-store.ts               Server store of each saved session's shared draft.
lib/session-draft-sync.ts                Keeps the composer draft in step with other devices (client).
worker/api/sessions/[id]/draft/route.ts  GET/PUT Serves a saved session's shared composer draft over GET with revision-based polling and PUT for saving, so every viewing device stays in sync.
```

## Related by imports

No reference doc names these files, but most of the files they import or that import them are named above.

```
components/AccessConfig.tsx          Password lock panel inside the settings modal.
lib/image-attachments.ts             Validates base64 image attachments for agent messages, enforcing count, MIME type, and a 10MB decoded size limit.
worker/api/sessions/delete/route.ts  POST Validates and deletes the requested session ids in bulk, keeping running sessions.
```
