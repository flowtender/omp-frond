# Subagents and background jobs

Files that the reference doc [subagents.md](../subagents.md) names. Back to the [file map](../file-map.md).

```
lib/inline-tool-display.ts                                    Parses shell tool-dispatch metadata and derives inline display targets and result summaries for chat tool calls, including GitNexus impact risk.
lib/live-tool-results.ts                                      Folds a run's tool execution events into the live results of its running tools, keyed by tool call id, for the main chat and the subagent peek.
lib/root-irc-bus.ts                                           Gives each root chat session its own agent id and routes IRC addressed to omp's single main agent to the sender's root.
lib/session-stats.ts                                          Aggregates token, cost, and message counts across every entry in a session file, including compaction and usage entries, for accurate session statistics. (also: transcript)
lib/session-timing.ts                                         Estimates active session time from timestamped log entries, excluding idle gaps that end at user input.
lib/subagent-event-source.ts                                  Follows one running subagent's live omp session for an SSE stream: reads its transcript, reply in progress and running tools in one step, then forwards its events without repeating what that read showed.
lib/subagent-snapshots.ts                                     Merges live subagent snapshots into the session's bounded history, running ones first.
worker/api/agent/[id]/subagents/[subagentId]/events/route.ts  GET Streams one running subagent of a live chat as server-sent events: its transcript and live state on connect, then its session events.
worker/api/sessions/stats/route.ts                            POST Answers batched POST requests with usage totals for each requested session, reusing cached summaries until new entries arrive.
```
