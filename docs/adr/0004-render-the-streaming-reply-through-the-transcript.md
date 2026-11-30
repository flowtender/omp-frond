# Render the streaming reply through the transcript

## Status

Accepted, 2026-11-29.

## Context

The reply that is still streaming rendered in `StreamingReply`, outside `ChatTranscript`. It drew one whole-message `MessageView` that held the live model row and every block. The committed message rendered through `buildChatTranscript` and `ChatTranscript`, which split it into rows (model, chat, thinking and call parts, folds, handoffs) with keys of the form `<message key>-<kind>-<part kind>-<part start>`.

React cannot move DOM between two parents. When `message_end` committed the reply, the streamed copy unmounted and the committed rows mounted. That cancelled the sparks, prose fades and entrances running on the reply, and the changed document height made the scroll follower jump to the bottom. `useSequencedReply`, `presentingReply`, `visibleReplyStarts` and `wasStreamed` existed to hide the swap by delaying it and by skipping the new row's entrance.

The streaming reply was kept outside `ChatTranscript` so that a chunk re-rendered only that component and not every row.

## Decision

- `StreamingTranscript` (`components/StreamingTranscript.tsx`) subscribes to the streaming store through `usePacedStreamingMessage` and appends the streaming message, or a waiting placeholder, to the committed messages. It builds the transcript from that list and renders `ChatTranscript` with `streamingIndex` set to the live message's index. A chunk re-renders `StreamingTranscript` and the components below it.
- The live message takes the index the committed message will take. `messageRenderKeys` keys a message without an entry id by its position after the last loaded entry, so the key is the same before and after `message_end`, and the committed row keeps its DOM.
- Rows draw live through props, not through a separate renderer. `ChatTranscript` passes `isStreaming` to the message's `MessageView` rows, and the model row is `ModelTokenFlow`, which adds the token estimate, rate and wire spark while `streaming` is true. The estimate and rate come from `useStreamingStats`. A thinking block's duration comes from `lib/stream-block-times.ts`, because the blocks of one reply render in separate components.
- Settled rows stay cheap per chunk through the `MessageView` memo comparator. It compares `transcriptPart` by value and `pairedToolCalls` by content, because the builder creates new objects on every build.
- `StreamingReply`, `useSequencedReply`, `presentingReply`, `visibleReplyStarts` and `wasStreamed` are removed.

## Consequences

- The final reply's DOM survives `message_end`. `components/ChatWindow.process-details.test.mjs` asserts it.
- A chunk now rebuilds the transcript with `buildChatTranscript` (linear in the message count) and re-renders every `ChatTranscript` row element. Settled `MessageView` rows skip rendering through the memo, but the work per chunk grows with the transcript length until the builder or the row list becomes incremental.
- When `isStreaming` turns off at commit, prose fades still running on the last words end at once; the previous design held the streamed copy until the fades finished.
- At the end of a run the process messages still move into Process details and remount, as before.
