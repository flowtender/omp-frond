# Subagents and background jobs

Files that the reference doc [subagents.md](../subagents.md) names. Back to the [file map](../file-map.md).

```
lib/inline-tool-display.ts          Parses shell tool-dispatch metadata and derives inline display targets and result summaries for chat tool calls, including GitNexus impact risk.
lib/root-irc-bus.ts                 Gives each root chat session its own agent id and routes IRC addressed to omp's single main agent to the sender's root.
lib/session-stats.ts                Aggregates token, cost, and message counts across every entry in a session file, including compaction and usage entries, for accurate session statistics. (also: transcript)
lib/session-timing.ts               Estimates active session time from timestamped log entries, excluding idle gaps that end at user input.
lib/subagent-snapshots.ts           Merges live subagent snapshots into the session's bounded history, running ones first.
worker/api/sessions/stats/route.ts  POST Answers batched POST requests with usage totals for each requested session, reusing cached summaries until new entries arrive.
```
