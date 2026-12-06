# Sessions, transcripts and live events

Files that the reference doc [sessions.md](../sessions.md) names. Back to the [file map](../file-map.md).

```
components/CompactControl.tsx          Renders the composer's compact button, which opens a menu of compaction modes and a help dialog or stops an in-progress compaction.
components/SessionSidebar.tsx          Session tree + FileExplorer. (also: sidebar)
hooks/useAgentSession.ts               Messages + streaming + SSE + fork/navigate/reconciliation logic. (also: transcript, client, composer-draft-sync, extensions-and-tools, mcp, session-dock, subagents)
hooks/useSessionInfo.ts                Reads omp's own session stats and `/session` details for the open chat while the Session panel shows.
hooks/useSubagentTranscript.ts         Follows one subagent's transcript: a running subagent through its event stream, with the reply in progress in a streaming store and its running tools as live results; a finished one through a single transcript read. (also: subagents)
lib/agent-event-stream.ts              Opens a server-sent events stream for one agent session, applying backpressure, coalescing tool updates and reply deltas, and closing when the session shuts down.
lib/agent-event-wire.ts                Filters and reshapes agent session events into the slimmer payloads the Frond browser client receives; server-only, since it imports the SDK.
lib/blob-images.ts                     Maps images that omp stored in its content-addressed blob directory to `/api/blobs/<hash>` URLs and reads them back with a sniffed MIME type.
lib/chat-disabled-skills.ts            Snapshots the skills a chat starts without into its session file and hides them from that chat's settings overlay.
lib/chat-model-roles.ts                Snapshots a chat's model roles into its session file and applies them as that chat's settings overlay.
lib/compact-modes.ts                   omp's one-off compaction modes (`session/compact-modes.ts` in the SDK), kept here because the browser cannot bundle the SDK.
lib/message-signatures.ts              Strips provider signature fields from message content blocks so browser-facing copies omit model-context signatures.
lib/normalize.ts                       NormalizeToolCalls() — field name mismatch between file format and our types.
lib/rpc-manager.ts                     AgentSessionWrapper + registry + startRpcSession. (also: mcp, prompt-cache, prompt-files, client, extensions-and-tools, models-and-auth, session-dock, subagents, transcript)
lib/session-family.ts                  Wraps each session in a family row for the sidebar, sorted by latest activity.
lib/session-forget.ts                  Cleans up after a deleted session file: re-attaches the forks that named it as parent and drops its sidebar pin, archive entry and unsent draft.
lib/session-fork-name.ts               Builds the display name for a forked session copy, pairing a shortened source title with a random hex suffix so the copy can be told apart in the sidebar tree.
lib/session-fork.ts                    Writes a session fork to disk as a named copy of a session's branch, beside the source, without starting an agent.
lib/session-info-view.ts               Turns omp's session stats and `/session` details into the label and value rows of the Session panel.
lib/session-info.ts                    Reads the parts of omp's `/session` panel the session stats lack: builds, modes, provider, append-only context and prompt cache.
lib/session-list-scanner.ts            Cache session-list metadata without building the SDK's unused allMessagesText. (also: sidebar)
lib/session-reader.ts                  Session listing + path cache + buildSessionContext adapter. (also: sidebar, transcript)
lib/session-reparent.ts                Rewrites child session files so they point to a new parent, or to none, after their parent session is deleted.
lib/session-run-hint.ts                The sidebar's running state for the session an open chat shows, and what the chat should do when that changes.
lib/session-title.ts                   Thin wrapper over omp's own title generator.
lib/streaming-message.ts               Reduces streaming assistant message events into live partial-reply state, plus an external store for React subscriptions. (also: transcript)
worker/api/agent/[id]/events/route.ts  GET SSE stream. (also: subagents)
worker/api/blobs/[hash]/route.ts       GET Serves an image from omp's content-addressed blob directory, checked by byte sniffing and a size cap.
```

## Related by imports

No reference doc names these files, but most of the files they import or that import them are named above.

```
components/CompactHelpDialog.tsx             A modal help dialog that explains each chat compaction mode's purpose, pros, cons, and focus so users can pick one from the compact menu.
lib/agent-event-connection.ts                Manages a single EventSource to an agent session, including the readiness handshake, timeouts, and passive reconnect scheduling for the client.
lib/model-presets.ts                         Omp's model presets: list, create, edit, delete, activate into a scope.
lib/session-liveness.ts                      Maintains per-session liveness leases and a global provider registry that keeps browser-selected sessions from being idle-evicted.
lib/slash-display.ts                         Display-only restoration for the exact envelope emitted by pi's `_expandSkillCommand`.
worker/api/agent/new/route.ts                POST Starts a new agent session in a working directory and sends its first message.
worker/api/sessions/[id]/auto-name/route.ts  POST Handles the POST request that auto-generates and saves a title for a session by starting its RPC runtime, holding a project policy lease while the title is written.
worker/api/sessions/[id]/fork/route.ts       POST Serves POST requests that fork a session's current branch into a new session file for the sidebar's Fork action.
```
