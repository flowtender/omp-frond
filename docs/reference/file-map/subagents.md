# Subagents and background jobs

Files that the reference doc [subagents.md](../subagents.md) names. Back to the [file map](../file-map.md).

```
lib/session-stats.ts                Aggregates token, cost, and message counts across every entry in a session file, including compaction and usage entries, for accurate session statistics. (also: transcript)
lib/session-timing.ts               Estimates active session time from timestamped log entries, excluding idle gaps that end at user input.
lib/subagent-snapshots.ts           Merges live subagent snapshots into the session's bounded history, running ones first.
lib/task-tool-display.ts            Parses omp task-tool results and async delivery reports into display cards, attaching deferred results to the transcript entries that spawned them.
worker/api/sessions/stats/route.ts  POST Answers batched POST requests with usage totals for each requested session, reusing cached summaries until new entries arrive.
```
