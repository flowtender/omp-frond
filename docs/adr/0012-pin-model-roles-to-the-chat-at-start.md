# Pin model roles to the chat at start

## Status

Proposed, 2026-12-02.

## Context

A model preset is a `modelRoles` map plus an optional `defaultThinkingLevel` (`lib/model-presets.ts`). Activating one writes the roles into the global or project settings layer, so every chat and every new chat resolves its roles against the same configuration. Two open chats cannot run on different providers.

A chat's session file records its main model (`model_change` entries, read by `lib/session-reader.ts`) and each subagent's resolved model (`PersistedSessionInit.resolvedModel`). It records no role map. A resumed chat gets its main model back, while `smol`, `slow`, `plan` and the subagent roles resolve against the settings in force on the day of resume.

The goal is that each chat draws on a different provider's quota, chosen by the user.

## Decision

- A chat's roles are fixed when the chat starts. The composer's model widget chooses the roles for the next chat: it is one control for the model, role and reasoning controls that used to sit apart. The choice (a preset, or a hand-edited role set, and the role to start on) lives in the browser's `localStorage`, not in omp's config, so it never becomes a second place that decides a chat's models.
- At start the worker appends a `model-roles` custom entry (`SessionManager.appendCustomEntry`) holding `{ presetName?, modelRoles, defaultThinkingLevel? }`. The entry is a snapshot: editing or deleting the preset afterwards does not move existing chats. `presetName` is present only while the roles are exactly a preset's. A hand edit of any role's model or reasoning level stores the edited role set without a name; the composer labels such a snapshot "custom". A role selector carries its level (`provider/model:level`), so reasoning is edited per role.
- The browser reads the latest entry back with the chat (`SessionContext.chatModelRoles`) and resolves it against the model registry, so the composer shows the roles the chat runs on, not the global ones.
- With a chat open, the widget applies its pending changes in one `set_chat_model_roles` command: the roles to pin (when they changed), the role to run on and its reasoning level. The command switches the chat's main model and thinking level and appends a new `model-roles` entry; the latest entry wins. A switch of role or level alone appends nothing. The existing prompt-cache-loss check applies first and asks at most once for the whole change ([ADR 0008](0008-ask-before-applying-config-edits-to-an-open-chat.md)); it warns only when the chat's own model or reasoning level would change.
- The widget never writes project settings, or any config file. Global config keeps its own model roles and presets, edited in Settings, and is the fallback for a chat with no `model-roles` entry.
- Every chat gets its own `Settings.overlay()` when it starts, with or without an entry, because the SDK passes the session's settings object to its tools and subagents at creation and cannot replace it later. Reads fall through to global and project settings live. A setting the chat writes (such as `/extended-context`) stays in the overlay and is not saved; Frond appends a notice saying so to the slash command's output.
- Forking a chat copies its `model-roles` entry to the fork.

## Consequences

Each chat keeps its providers across resume, restart and preset edits, and two chats can use two quotas at once.

The roles that decide a chat's models now live in two places: global config for chats without an entry, the session file for the rest. The Settings tab's role display describes only the former.

The trial should show:

- whether `Settings.overlay()` accepts `modelRoles` and `defaultThinkingLevel`, and whether every role lookup, including the task tool's, reads the chat's overlay rather than the process-wide settings;
- whether the custom entry survives resume, fork and compaction;
- whether a snapshot stale against an edited preset confuses users, which would call for showing the preset name and a "differs from preset" marker;
- whether the "custom" label is enough when a hand-edited snapshot started from a preset, or users want to see which preset it came from.
