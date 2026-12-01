# worker/api/auth

Files that no reference doc names, grouped by directory and filename prefix. Back to the [file map](../file-map.md).

```
worker/api/auth/all-providers/route.ts       GET API-key provider list.
worker/api/auth/api-key/[provider]/route.ts  GET/POST/DELETE Provider API key status/storage.
worker/api/auth/login/[provider]/route.ts    POST/GET OAuth/device-code SSE | POST manual code.
worker/api/auth/logout/[provider]/route.ts   POST OAuth logout.
worker/api/auth/providers/route.ts           GET OAuth + API-key provider lists for the Models panel.
```
