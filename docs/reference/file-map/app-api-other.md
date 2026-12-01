# app/api: other

Files that no reference doc names, grouped by directory and filename prefix. Back to the [file map](../file-map.md).

```
app/api/app-update/route.ts            GET Serves the app's update status by checking the npm registry for the latest pi-web version, caching the result for twelve hours.
app/api/updates/route.ts               GET/POST Exposes GET and POST endpoints that report omp-frond update status and install available updates for the web UI.
app/api/workers/[id]/restart/route.ts  POST Restarts a launcher-managed worker by ID, first refusing with a 409 when it has running sessions or a warm prompt cache unless forced.
app/api/workers/route.ts               GET The workers new conversations can start on.
```
