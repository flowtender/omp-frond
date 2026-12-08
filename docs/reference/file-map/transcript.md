# Transcript rendering

Files that the reference doc [transcript.md](../transcript.md) names. Back to the [file map](../file-map.md).

```
components/ChatInput.tsx                Input bar + model/role/thinking/tools/compact controls. (also: client, composer-draft-sync)
components/ChatTranscript.tsx           Renders the chat message transcript in React, combining message rows, tool results, token flow, notices, and scroll-anchor behavior for the session view. (also: session-dock)
components/ChatWindow.tsx               Chat composition + completion sound wrapper. (also: session-dock)
components/CodemodeToolView.tsx         A React component that renders the list of tool calls a codemode script made, with status icons, durations, costs, and a button to reveal calls folded beyond the first 20.
components/FindHitRail.tsx              Draws a tick in a strip beside the transcript for each conversation find hit, at the hit's place in the conversation; clicking one jumps to it.
components/MarkdownBody.tsx             Markdown renderer.
components/MessageView.tsx              Renders one message (user/assistant/toolCall/toolResult). (also: session-dock, subagents)
components/ProcessDetailsGroup.tsx      A collapsible React component that groups a turn's chat messages, model requests, tool calls, and token usage into one expandable transcript fold, with a flow-mode variant that draws the group along a token-flow wire.
components/ReorderSlide.tsx             Wraps keyed children and, when `order` changes, slides each child marked `data-slide-id` from where it was drawn to its new place with a transform animation.
components/StickyPromptToggle.tsx       Renders the button on a floating prompt that pushes it to the side, and the pull-tab that brings it back.
components/TokenFlow.tsx                A React component that renders a token-usage flow diagram, showing input, output, and cache token counts around a model icon, with optional live animation and collapsible fold support.
components/ToolCallIcons.tsx            Draws a batch of tool calls as handoff icons: a running call sparks, a failed call is tinted, and an icon-only call opens its card on click.
components/TranscriptFind.tsx           Renders the conversation find bar at the top of the transcript column: query field, occurrence count, previous and next, a thinking-and-tools toggle, and a magnifier that opens it on phones.
components/TranscriptNotices.tsx        Renders muted inline notice lines for transcript events such as cache misses and model changes, and translates them into display text.
components/TranscriptViewportRow.tsx    A React component that virtualizes chat transcript rows by unmounting off-screen content while preserving their height, keeping rows mounted when pinned, focused, selected, or expanded by the reader.
components/WireDraw.tsx                 Draws a live token-flow rail in with compositor-only scale and opacity animations on overlay pieces, while the real rail stays hidden until the overlay's timer ends.
components/useTranscriptFold.ts         Animates the collapse and expand of transcript sections: the content tilts about its top edge while the rows below follow it, with bracket sweeps in flow mode.
hooks/useChatAnimations.ts              Stores the chat animation toggle, duration and card glow style in localStorage; its hooks return the effective animation length, zero when motion is off or reduced.
hooks/useFindHighlights.ts              Marks the conversation find's hits in the mounted transcript: a tint and rule on each hit block, and highlights on the matched text.
hooks/useFlowWidth.ts                   Tracks the transcript column's width for the token-flow wires and re-renders only them when it changes.
hooks/useSettling.ts                    Lets a card tell its transcript row that its height is still changing (a fetch, a diagram render) and when it has stopped, through bubbling DOM events.
hooks/useStickyPrompt.ts                React hooks and persisted setters for floating the latest prompt at the top of the transcript, and for pushing a floating prompt aside.
hooks/useStreamingSelector.ts           Provides React hooks that subscribe components to slices of the streaming chat store and pace the reveal of streamed reply text.
hooks/useStreamingStats.ts              Estimates a streaming reply's token count from its blocks and smooths its tokens-per-second rate while it streams.
hooks/useStuckRow.ts                    Reports whether a sticky transcript row is floating at the top of the scroller, by watching the empty marker ChatTranscript places at the row's place in the flow.
hooks/useTranscriptFind.ts              Holds the conversation find bar's state: instant hits in the loaded messages, the server's hits for the rest of the branch, and the occurrence the reader is on.
hooks/useTranscriptRowHeights.ts        Gives each transcript on screen its own row-height cache and warmup queue, created by the component that owns its scroll container and read by its rows.
lib/apply-patch.ts                      Rendering support for Codex-style `apply_patch` tools (e.g.
lib/cache-miss-markers.ts               Omp's cache-miss marker per assistant entry (history routes + live message_end).
lib/chat-transcript.ts                  Builds the chat transcript rows for an agent conversation by partitioning messages into visible items and folding runs of tool calls, model requests, and results between user-facing text.
lib/codemode-view.ts                    Display helpers for pi's `codemode` tool, whose calls carry a JavaScript script and whose results list the tool calls the script made.
lib/entry-notices.ts                    Notices for model usage and model/thinking/service-tier changes, per message.
lib/find-highlights.ts                  Locates the blocks and text a conversation find hit marks in the mounted transcript, and announces the current hit.
lib/find-rail.ts                        Places conversation find hits along the transcript's height for the find rail and buckets them into ticks.
lib/flow-wires.ts                       Builds the token-flow wires' fixed-shape SVG paths from the transcript's width alone, measuring no row, gap or neighbour.
lib/fold-motion.ts                      Computes a transcript fold's content tilt, the shifts of the rows below it and the scroll offsets of a collapse.
lib/markdown-blocks.ts                  Splits streaming markdown into top-level blocks at safe blank-line boundaries, so finished blocks are not reparsed as chunks arrive.
lib/message-display.ts                  Provides the display helpers for assistant messages in the chat transcript, covering thinking previews and pieces, block filtering, answer splitting, and error or truncation notices.
lib/message-keys.ts                     Assigns stable React render keys to chat messages so unchanged messages stay mounted when the session file is reread.
lib/patch.ts                            Parses unified diff text into split-view rows with line numbers, hunk gaps, and file paths, and renders single-column diffs for the UI.
lib/project-tree.ts                     Projects the session tree into a shallow navigation structure for the client, pruning metadata-only branches and collapsing single-child chains.
lib/prompt-prefill.ts                   Reads provider-reported prompt progress and final input timing from OpenAI-compatible stream frames.
lib/row-expansion.ts                    Names the expansion state a transcript row renders in, so its measured height is stored per state, and signals when that state changes.
lib/row-height-cache.ts                 Remembers the last measured height of each row of one transcript by render key, so a row that unmounts or scrolls away gets its real height back as a placeholder.
lib/row-height-estimate.ts              Estimates the rendered height of a transcript row from its text and the column width, so a row that was never measured still gets a plausible placeholder.
lib/row-height-store.ts                 Persists each conversation's measured transcript layouts in the browser's IndexedDB; every operation quietly does nothing where IndexedDB is unavailable.
lib/row-selection.ts                    Tracks which mounted transcript rows a text selection touches, so scrolling away does not unmount selected text.
lib/row-warmup.ts                       Mounts one transcript's rows that have no measured height one at a time in idle slices, then rewrites every placeholder height in one pass with the scroll pinned.
lib/session-search.ts                   Scans recent session transcript files line by line for a literal query, returning matched message snippets with a title-match fallback.
lib/stream-token-rate.ts                Where a streaming reply's tokens-per-second measurement starts: when its first tokens showed, and how many there were.
lib/streaming-tool-args.ts              Parses the JSON arguments of a tool call that is still streaming, withholding a split escape so a half-arrived `\u00` never decodes into other text.
lib/tool-call-expansion.ts              Counts failed tool calls and their nested child failures, and remembers which tool-call cards the user has expanded across remounts, letting components subscribe to it.
lib/tool-fields.ts                      A tool call's arguments as flat fields, for the card that shows them as a table instead of a JSON blob.
lib/transcript-find.ts                  Finds a literal query in a conversation's messages, as the blocks to jump to; the browser and the server's find route share it.
lib/turn-duration.ts                    Computes how long a finished agent turn took, excluding idle gaps, and formats that duration for the chat display.
lib/turn-written-files.ts               Derives the distinct files an assistant turn actually wrote from successful write, edit, and apply_patch tool calls.
worker/api/sessions/[id]/find/route.ts  GET ?q=&deep=&hideThinking=&leafId= — the blocks of the session's whole active branch that match a literal query.
```

## Related by imports

No reference doc names these files, but most of the files they import or that import them are named above.

```
components/CardBloom.tsx                   Renders a radial glow that blooms across a chat card from where its wire meets the top edge, timed to the wire's sparks when one feeds the card.
components/ImagePreview.tsx                A React component that wraps children in a button which opens a modal dialog showing the full-size image, with focus restoration and keyboard close.
components/ModelTokenFlow.tsx              Draws a request's model row of the token flow, with live token estimate, rate and wire spark while its reply streams.
components/OmpUpdateIndicator.tsx          A client-side React indicator that shows an OMP update badge and a dialog with changelog, install, and copy-command actions.
components/OptimizationsSettings.tsx       Renders the optimizations settings panel: the switch for saving measured transcript row heights in this browser, with the space they use and a button to clear them.
components/SessionSearch.tsx               A React sidebar component that runs debounced full-text searches over sessions and renders the matching results as selectable rows.
components/SidebarIcons.tsx                Exports the session sidebar's stroke icons, drawn on a 24-unit grid in `currentColor`, for rows, group headers, menus and the files tab.
components/SparkOutline.tsx                Renders the ring that a spinning light orbits around the model icon while a reply streams.
components/WireSpark.tsx                   Animates a bead and its trail along a token-flow wire rail using translate and opacity keyframes sampled from the rail's path.
hooks/useTokenDisplay.ts                   React hook that persists and subscribes to the user's token display mode (flow, text, or off) via localStorage.
lib/animation-clock.ts                     Starts follower animations on a leader animation's clock once the leader is ready, and leaves them on their own clocks if the leader is cancelled first.
lib/diff-syntax.ts                         Tokenizes split-view diff hunks into syntax-highlighted old and new source fragments, and gates highlighting by total patch size.
lib/file-links.ts                          Resolves local file hrefs and click events into normalized filesystem paths, keeping in-app previews for Frond's HTTP origin.
lib/hold-scroll-target.ts                  Keeps a scrolled-to element at a fixed offset from the top of its scroller while rows above it mount and change height, until the offset stops moving or the reader scrolls.
lib/live-request-wires.ts                  Tracks which live model requests are still drawing their wires, so a tool handoff waits only for the request it follows.
lib/optimization-preferences.ts            Reads and writes the browser-local switches for features that trade storage or work for speed, and notifies subscribers when one changes.
lib/played-keys.ts                         Remembers the most recent keys of effects that play once, so a row that remounts does not play its effect again.
lib/prompt-recovery.ts                     Builds stable keys identifying user messages by their text and image content, so prompts can be matched during recovery.
lib/row-height-estimate.worker.ts          Web Worker that prices transcript rows from their text with OffscreenCanvas text metrics, so estimating a long conversation never blocks the main thread.
lib/row-height-estimator.ts                Sends rows to the estimate worker and returns their heights; a failed or unsupported worker yields no estimates, never main-thread work.
lib/row-height-layouts.ts                  Decides which stored transcript layouts of one conversation to keep: expired ones go, then the emptiest, never the one in use.
lib/snapshot-lines.ts                      Indexes the file lines that read, edit and write calls in a transcript showed, by file path and snapshot tag, so an edit's preview can show the lines it touches.
lib/streaming-presentation.ts              Paces the growing final content block of a streaming assistant message so text reveals gradually while completed blocks and replacements remain authoritative.
lib/tool-names.ts                          Tool-name predicates shared by the chat views.
lib/transcript-metrics.ts                  Sizes of transcript boxes that the components draw from these values and the row height estimator prices from them, so the two cannot drift apart.
lib/transcript-notices.ts                  Client-safe: the lines the chat draws under a message.
lib/wire-draw.ts                           Splits a wire rail's path data into straight and curved pieces with the share of the rail's length each covers, so a draw-in can reveal them one by one.
worker/api/sessions/[id]/context/route.ts  GET ?leafId= — context for a specific leaf.
worker/api/sessions/search/route.ts        GET Serves a GET endpoint that searches session transcripts by query string, reading from the sidebar's cached session catalog.
```
