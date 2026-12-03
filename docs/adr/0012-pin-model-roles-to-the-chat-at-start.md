# Pin model roles to the chat at start

## Status

Proposed, 2026-12-02.

## Context

A model preset is a `modelRoles` map plus an optional `defaultThinkingLevel` (`lib/model-presets.ts`). Activating one writes the roles into the global or project settings layer, so every chat and every new chat resolves its roles against the same configuration. Two open chats cannot run on different providers.

A chat's session file records its main model (`model_change` entries, read by `lib/session-reader.ts`) and each subagent's resolved model (`PersistedSessionInit.resolvedModel`). It records no role map. A resumed chat gets its main model back, while `smol`, `slow`, `plan` and the subagent roles resolve against the settings in force on the day of resume.

The goal is that each chat draws on a different provider's quota, chosen by the user.

## Decision

- A chat's roles are fixed when the chat starts. The composer's preset selector chooses the roles for the next chat; the choice lives in the browser's `localStorage`, not in omp's config, so it never becomes a second place that decides a chat's models.
- At start the worker appends a `model-roles` custom entry (`SessionManager.appendCustomEntry`) holding `{ presetName?, modelRoles, defaultThinkingLevel? }`. The entry is a snapshot: editing or deleting the preset afterwards does not move existing chats. `presetName` is optional so a hand-edited role set is stored the same way.
- When the worker creates or resumes a chat, it applies the latest `model-roles` entry as that chat's `Settings.overlay({ modelRoles, defaultThinkingLevel })` (`lib/rpc-manager.ts`). Subagents inherit the overlay because the task executor derives a child's settings from its owner's.
- With a chat open, selecting a preset switches that chat's main model and roles and appends a new `model-roles` entry; the latest entry wins. The existing prompt-cache-loss check applies first ([ADR 0008](0008-ask-before-applying-config-edits-to-an-open-chat.md)).
- The selector never writes project settings. Global config keeps its own model roles and presets, edited in Settings, and is the fallback for a chat with no `model-roles` entry.
- Every chat gets its own `Settings.overlay()` when it starts, with or without an entry, because the SDK passes the session's settings object to its tools and subagents at creation and cannot replace it later. Reads fall through to global and project settings live. A setting the chat writes (such as `/extended-context`) stays in the overlay and is not saved; Frond appends a notice saying so to the slash command's output.
- Forking a chat copies its `model-roles` entry to the fork.

## Consequences

Each chat keeps its providers across resume, restart and preset edits, and two chats can use two quotas at once.

The roles that decide a chat's models now live in two places: global config for chats without an entry, the session file for the rest. The Settings tab's role display describes only the former.

The trial should show:

- whether `Settings.overlay()` accepts `modelRoles` and `defaultThinkingLevel`, and whether every role lookup, including the task tool's, reads the chat's overlay rather than the process-wide settings;
- whether the custom entry survives resume, fork and compaction;
- whether a snapshot stale against an edited preset confuses users, which would call for showing the preset name and a "differs from preset" marker.
