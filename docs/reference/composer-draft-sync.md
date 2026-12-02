# Composer draft sync

`ChatInput` in `components/ChatInput.tsx` shares unsent text and attached images with other devices viewing the same saved session. `sharedSessionDraftId()` in `lib/session-draft-shared.ts` enables sync only for draft keys that match `SESSION_ID_PATTERN`. Drafts under `new:`, `initial:`, `parked-new:` and path-like keys stay in browser memory. `promoteNewSession()` in `hooks/useAgentSession.ts` moves the provisional draft to the saved session id before the composer remounts.

## Browser copy

- `ChatInput` loads its draft from `lib/draft-store.ts`, copies edits into that store, and asks the sync to save. When the sync adopts a remote draft, `applyRemoteDraft()` updates both the store and the composer. Draft images carry `{ data, mimeType }`; `ChatInput` builds a local `data:` preview URL for each received image.
- `flushStoredDrafts()` saves only text for saved-session keys in `localStorage` under `omp-frond:draft:` and keeps up to 50 drafts. It removes the stored entry if the text is empty, exceeds 20,000 UTF-16 code units, is held, or matches an already-issued command. The store schedules a flush after 300 ms and flushes pending text on `pagehide` and when the tab becomes hidden. These flushes write browser storage, not the worker draft. After a reload, the composer can recover text from browser storage and can recover attachments only by adopting the worker draft.
- While a built-in slash command runs, `ChatInput` calls `holdStoredDraft()` to remove its browser-storage entry and pause local persistence. If the command was handled but the composer did not clear it, `suppressIssuedCommandDraft()` keeps that exact text out of browser storage until it changes. The composer can still display the text from memory; neither helper changes the worker's draft.
- When `promoteNewSession()` moves a `new:` draft to a saved session, `rekeyDraft()` in `lib/draft-store.ts` removes the old key and merges with any draft already at the saved key. It places the saved-session text first and the provisional text after it, separated by a blank line when both contain text. It combines valid images in the same order, up to the attachment limit.

## Worker copy and HTTP contract

`writeSessionDraft()` in `lib/session-draft-store.ts` writes `{ revision, value, images }` to `<agentDir>/frond-drafts/<id>.json` with `writePrivateFileAtomicSync()`. The worker reads the previous revision and writes the next one synchronously, without a lockfile; requests in the same process cannot interleave those steps. A missing file reads as an empty draft at revision `0`. A clear writes an empty record at the next revision. The store caches up to 16 parsed records and checks the file stamp before reusing one.

`worker/api/sessions/[id]/draft/route.ts` serves `GET` and `PUT` at `/api/sessions/[id]/draft` with `Cache-Control: no-store`:

- `GET ?since=N` returns `{ revision, unchanged: true }` only when `N` equals the stored revision. Otherwise it returns `{ revision, unchanged: false, value, images }`.
- `PUT` replaces the whole draft with `{ value, images }` and returns only `{ revision }`. `parseSharedSessionDraftRequest()` requires string text and at most `MAX_ATTACHED_IMAGES` (10) images, each passing `isBase64ImageWithinLimits()`.
- Both methods return `400` for an invalid id and `404` when `resolveSessionPath()` cannot find the session. `PUT` returns `400` for invalid JSON or draft data, `403` for an untrusted request and `415` without a JSON content type. Both methods return `500` for a corrupt draft record; a write reads the previous record first and leaves a corrupt file intact.

The single-session `DELETE` route and `deleteSessions()` in `lib/session-delete.ts` call `forgetSessionDrafts()` after removing the session files. Draft cleanup failures are logged; a removed draft file, unlike an empty record, resets the revision to `0` if the id is reused.

## Stream updates and concurrent edits

- `getSessionDraftSync()` in `lib/session-draft-sync.ts` keeps one `SessionDraftSync` per saved session in the browser so pending saves survive composer remounts. `useSharedSessionDraft()` in `hooks/useSharedSessionDraft.ts` requests a refresh on attach, then watches the `composer-draft` topic of the [activity stream](sidebar.md#activity-stream) and requests another refresh when the frame names a revision above `SessionDraftSync.knownRevision`. The sync coalesces edits behind a 400 ms save timer and schedules a 5 s retry on save failure. Once detached, the sync reads from the local draft store. When detached and clean, `settle()` drops its held server snapshot and `attach()` reloads that snapshot from the local store.
- When the first full read returns, `receive()` keeps local text or images if present, or if the draft differs from the snapshot taken when the read started. A clear during that read counts as a change. Otherwise it adopts the worker draft.
- After the first read, `refresh()` skips polling while the local draft differs from the last snapshot the browser saw or saved. A refresh requested while a poll is in flight sets `refreshQueued`, and the sync polls once more after that poll and its flush finish, so a revision announced mid-poll (such as the clear from a send) is applied. `receive()` also discards a response if the draft became dirty during the read, a save is in flight, or the revision is not newer. The worker does not merge concurrent edits: the last `PUT` wins. A `404` retires that browser sync and stops its polling and saves.

## Sending and restoring a draft

`ChatInput` clears its text and images before calling the send handler. The sync saves the empty draft if it differs from the last snapshot, so another device can observe the clear. When `useAgentSession` determines that the send failed, `restoreSubmission()` restores text and images to the sending draft key rather than the currently selected session. `mergeRestoredSubmissionDraft()` in `lib/draft-store.ts` puts rejected text before newer text and merges valid images up to the attachment cap. `ChatInput` writes the restored draft to the local store immediately so it survives a remount; restores applied to the open composer go through the normal sync path. [Sending a prompt](sessions.md#sending-a-prompt) describes how the hook resolves ambiguous delivery before restoring a draft.
