# worker/api/agent

Files that no reference doc names, grouped by directory and filename prefix. Back to the [file map](../file-map.md).

```
worker/api/agent/[id]/bash-output/route.ts                 GET Serves session-referenced bash output temp files over GET, either inline with a size cap or as a streamed attachment download.
worker/api/agent/[id]/form-media/[token]/[index]/route.ts  GET A picture of an open ask form.
worker/api/agent/new/route.ts                              POST Starts a new agent session in a working directory and sends its first message.
worker/api/agent/running/route.ts                          GET Currently-running session ids + live prompt-cache statuses.
```
