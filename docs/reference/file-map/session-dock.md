# Session dock

Files that the reference doc [session-dock.md](../session-dock.md) names. Back to the [file map](../file-map.md).

```
components/ChatWindow.tsx     Chat composition + completion sound wrapper. (also: transcript)
components/SessionDock.tsx    Floats todo and subagent panels in the transcript's margins, or pulls them in from the screen edges when narrow.
components/SubagentPanel.tsx  Renders the detail view for a single subagent, showing its live transcript, status, and progress metrics with a back-navigation control. (also: sessions, subagents)
hooks/useChatAppearance.ts    Provides a React hook that stores and applies chat content width and font size preferences, persisted to localStorage.
hooks/useDockGeometry.ts      Measures the chat column, the transcript's sides and the composer's top edge, in the column's own coordinates, as their layout changes.
hooks/useDockPlacement.ts     Stores in browser localStorage where the floating todo and subagent panels sit: beside the transcript or in the screen margins.
hooks/useSpawnLink.ts         Marks the transcript card that spawned a hovered subagent and measures a connector from that card to the subagent's row.
lib/dock-flight.ts            Flies a finished job's result block from its running row in the session dock to its place in the transcript, crossfading a copy of the row into the block.
lib/task-tool-display.ts      Parses omp task-tool results and async delivery reports into display cards, attaching deferred results to the transcript entries that spawned them. (also: subagents)
```
