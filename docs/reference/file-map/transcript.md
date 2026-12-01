# Transcript rendering

Files that the reference doc [transcript.md](../transcript.md) names. Back to the [file map](../file-map.md).

```
components/ChatInput.tsx              Input bar + model/role/thinking/tools/compact controls. (also: composer-draft-sync)
components/ChatTranscript.tsx         Renders the chat message transcript in React, combining message rows, tool results, token flow, notices, and scroll-anchor behavior for the session view.
components/CodemodeToolView.tsx       A React component that renders the list of tool calls a codemode script made, with status icons, durations, costs, and a button to reveal calls folded beyond the first 20.
components/MarkdownBody.tsx           Markdown renderer.
components/ProcessDetailsGroup.tsx    A collapsible React component that groups a turn's chat messages, model requests, tool calls, and token usage into one expandable transcript fold, with a flow-mode variant that draws the group along a token-flow wire.
components/TokenFlow.tsx              A React component that renders a token-usage flow diagram, showing input, output, and cache token counts around a model icon, with optional live animation and collapsible fold support.
components/TranscriptNotices.tsx      Renders muted inline notice lines for transcript events such as cache misses and model changes, and translates them into display text.
components/TranscriptViewportRow.tsx  A React component that virtualizes chat transcript rows by unmounting off-screen content while preserving their height, keeping rows mounted when pinned, focused, or expanded by the reader.
components/useTranscriptFold.ts       Animates the collapse and expand of transcript sections: the content tilts about its top edge while the rows below follow it, with bracket sweeps in flow mode.
hooks/useChatAnimations.ts            Stores the chat animation toggle, duration and card glow style in localStorage; its hooks return the effective animation length, zero when motion is off or reduced.
hooks/useStreamingSelector.ts         Provides React hooks that subscribe components to slices of the streaming chat store and pace the reveal of streamed reply text.
hooks/useStreamingStats.ts            Estimates a streaming reply's token count from its blocks and smooths its tokens-per-second rate while it streams.
hooks/useTokenFlowConnections.ts      A React layout hook that draws SVG connector paths between transcript rows, bubbles, and the composer in a token-flow view.
lib/apply-patch.ts                    Rendering support for Codex-style `apply_patch` tools (e.g.
lib/cache-miss-markers.ts             Omp's cache-miss marker per assistant entry (history routes + live message_end).
lib/chat-transcript.ts                Builds the chat transcript rows for an agent conversation by partitioning messages into visible items and folding runs of tool calls, model requests, and results between user-facing text.
lib/codemode-view.ts                  Display helpers for pi's `codemode` tool, whose calls carry a JavaScript script and whose results list the tool calls the script made.
lib/entry-notices.ts                  Notices for model usage and model/thinking/service-tier changes, per message.
lib/fold-motion.ts                    Computes the tilt of a transcript fold's content and the shifts of the rows below it.
lib/markdown-blocks.ts                Splits streaming markdown into top-level blocks at safe blank-line boundaries, so finished blocks are not reparsed as chunks arrive.
lib/message-display.ts                Provides the display helpers for assistant messages in the chat transcript, covering thinking previews and pieces, block filtering, answer splitting, and error or truncation notices.
lib/message-keys.ts                   Assigns stable React render keys to chat messages so unchanged messages stay mounted when the session file is reread.
lib/patch.ts                          Parses unified diff text into split-view rows with line numbers, hunk gaps, and file paths, and renders single-column diffs for the UI.
lib/project-tree.ts                   Projects the session tree into a shallow navigation structure for the client, pruning metadata-only branches and collapsing single-child chains.
lib/row-height-cache.ts               Remembers the last measured height of each transcript row by render key, so a row that unmounts or scrolls away gets its real height back as a placeholder.
lib/row-height-estimate.ts            Estimates the rendered height of a transcript row from its text and the column width, so a row that was never measured still gets a plausible placeholder.
lib/scroll-follow.ts                  Glides a scroll container toward its bottom with a critically damped spring, so streamed content arrives as motion instead of a snap.
lib/session-search.ts                 Scans recent session transcript files line by line for a literal query, returning matched message snippets with a title-match fallback.
lib/stream-token-rate.ts              Where a streaming reply's tokens-per-second measurement starts: when its first tokens showed, and how many there were.
lib/streaming-tool-args.ts            Parses the JSON arguments of a tool call that is still streaming, withholding a split escape so a half-arrived `\u00` never decodes into other text.
lib/tool-fields.ts                    A tool call's arguments as flat fields, for the card that shows them as a table instead of a JSON blob.
lib/turn-duration.ts                  Computes how long a finished agent turn took, excluding idle gaps, and formats that duration for the chat display.
lib/turn-written-files.ts             Derives the distinct files an assistant turn actually wrote from successful write, edit, and apply_patch tool calls.
```
