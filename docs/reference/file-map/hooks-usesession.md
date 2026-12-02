# hooks: useSession*

Files that no reference doc names, grouped by directory and filename prefix. Back to the [file map](../file-map.md).

```
hooks/useSessionEventNotices.ts  Which session-event lines the chat draws (localStorage).
hooks/useSessionReload.ts        Settings panels' session reload, asking first while the chat's cache is warm.
hooks/useSessionUiState.ts       React hook that syncs sidebar session pin, archive, and order state with the server, applying writes optimistically and queueing them in order.
```
