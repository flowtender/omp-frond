# Session dock

[`SessionDock`](../../components/SessionDock.tsx) shows the todo list, subagents and background jobs of the selected session over the chat column. [`AppShell`](../../components/AppShell.tsx) mounts it inside `.chat-session-column`, which is its positioning and measuring box. [`ChatWindow`](../../components/ChatWindow.tsx) hands `subagents`, `backgroundJobs` and `todoPhases` up through `onSubagentsChange`, `onBackgroundJobsChange` and `onTodoPhasesChange`, and clears them on unmount.

## Todo data

- `AgentSessionWrapper` in [`lib/rpc-manager.ts`](../../lib/rpc-manager.ts) reads omp's list with `AgentSession.getTodoPhases()`. omp raises no event when the list changes, so the wrapper compares the serialized list after each `message_end`, `tool_execution_end` and `agent_end` and emits `{ type: "todo_phases", phases }` only when it differs.
- Subscribing replays the current list when the SDK session has `getTodoPhases`, and `get_state.todoPhases` carries it. [`useAgentSession`](../../hooks/useAgentSession.ts) replaces its `todoPhases` from the event and from both state reads.
- A saved session with no live runtime has no todo list: its state read returns 404 and opening an idle chat opens no event stream (see [sessions](sessions.md)).
- [`rpc-manager-shutdown.test.mjs`](../../lib/rpc-manager-shutdown.test.mjs) covers the change detection, the replay and `get_state`.

## Layout

- The dock is floating when each side that has a panel has room for it: 288 px plus two 16 px gaps between the window edge and the transcript (the right side also gives up the 36 px minimap strip). [`useDockGeometry`](../../hooks/useDockGeometry.ts) measures the transcript (`data-transcript-content`) and the composer (`data-chat-composer`) in `ChatWindow`; before the transcript mounts, the width from [`useChatAppearance`](../../hooks/useChatAppearance.ts) stands in. Otherwise, and on every mobile viewport, the dock uses edge drawers.
- Floating, [`useDockPlacement`](../../hooks/useDockPlacement.ts) (a browser-local setting in the UI settings, next to the chat content width; default `beside`) picks the position. `beside` puts the panels against the transcript's sides with their bottom edges 16 px above the composer. `margins` puts them near the window edges at the top.
- Floating: the todo checklist ([`TodoChecklistPreview`](../../components/MessageView.tsx), the card the transcript shows too) sits left of the transcript. [`SubagentPanel`](../../components/SubagentPanel.tsx) sits right of it with running and finished subagents and background jobs. Both stay in place while the transcript scrolls. Each header carries a caret that collapses the panel to its header so it stops covering a wide diff: `SessionDock` holds the todo's collapsed state and `SubagentPanel` its own.
- Drawers: the todo slides in from the left edge and the subagent panel from the right edge. Each drawer is as tall as its content, up to the transcript's height, and rests just above the composer (`bottom` from `useDockGeometry`, passed to `EdgeDrawer` as `--drawer-bottom`); an open subagent detail fills the full height. Each keeps a tab visible at the edge, level with the drawer's bottom (todo progress, running activity count). Tapping the tab toggles the drawer, dragging it pulls the drawer open or closed and releases past 35 % open. The backdrop, the close button and Escape close it. A closed drawer is `inert`. Only one drawer is open at a time.
- Switching between floating and drawers remounts the subagent panel, which closes an open subagent detail.

## Result flight

When omp delivers an `async-result` message, [`ChatTranscript`](../../components/ChatTranscript.tsx) passes the ids it answers (`asyncResultSourceIds` in [`lib/task-tool-display.ts`](../../lib/task-tool-display.ts): each job id and its agent id) to `TranscriptGrowth` as `flightFrom`. [`flyFromDock`](../../lib/dock-flight.ts) looks for dock rows marked `data-dock-source` with one of those ids (`dockSourceProps`, set by `SubagentPanel` on subagent rows and background job rows). When a row and the new message are both on screen, the message appears at the row's size and place and moves to its own while fading in, and a fixed copy of each row moves to the message's place while fading out. Both animate only `transform` and `opacity` ([ADR 0007](../adr/0007-animate-only-on-the-compositor.md)). With no visible row (closed drawer, dock hidden) the message plays the ordinary entrance; with chat animations off it plays none.

`ChatWindow` passes `undeliveredJobs(backgroundJobs, messages)` up instead of the raw list, so a background job's row leaves the dock once its result is in the transcript. Subagent rows stay.

## Link to the spawning card

[`useSpawnLink`](../../hooks/useSpawnLink.ts) runs while a floating subagent row is hovered or focused. It looks up the transcript element whose `data-tool-call-id` equals the subagent's `parentToolCallId`, sets `data-dock-linked` on it (an outline in `app/globals.css`) and measures a connector from the card to the row, drawn as the dock's `.session-dock-link` SVG. It re-measures on scroll and resize. When the card is outside the viewport or not mounted, only the row highlight remains. `ToolCallBlock` and `TranscriptToolResult` in [`MessageView`](../../components/MessageView.tsx) set `data-tool-call-id`. Background jobs carry no tool call id and are not linked.
