# worker/api: other

Files that no reference doc names, grouped by directory and filename prefix. Back to the [file map](../file-map.md).

```
worker/api/agent/[id]/bash-output/route.ts                 GET Serves session-referenced bash output temp files over GET, either inline with a size cap or as a streamed attachment download.
worker/api/agent/[id]/form-media/[token]/[index]/route.ts  GET A picture of an open ask form.
worker/api/display-settings/route.ts                       GET Serves the web client's display preferences, such as whether thinking blocks and cache-miss markers appear, after checking the request and working-directory path.
worker/api/model-presets/activate/route.ts                 POST Write a preset into the role setup + switch the open chat.
worker/api/model-roles/resolve/route.ts                    POST Resolves a chat's pinned role snapshot to the models its roles run, without writing anything.
worker/api/models-config/catalog/route.ts                  GET Models.dev pricing presets.
worker/api/project-trust/route.ts                          GET/POST Serves GET and POST endpoints that read and record project trust decisions and their MCP listings for a validated working directory.
worker/api/push/config/route.ts                            GET VAPID public key.
worker/api/push/subscribe/route.ts                         POST Register a web-push subscription.
```
