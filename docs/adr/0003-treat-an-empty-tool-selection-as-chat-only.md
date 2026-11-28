# Treat an empty tool selection as Chat only

## Status

Proposed, 2026-11-28.

## Context

A session whose active tool list happens to be empty still loads extensions, skills, prompt templates and themes, and still builds omp's base system prompt. A user who turns every tool off wants a plain chat with the model, with none of that loaded.

## Decision

An explicitly empty tool selection (`toolNames: []`) means **Chat only**. A Chat-only session loads no extensions, skills, prompt templates or themes (`CHAT_ONLY_RESOURCE_LOADER_OPTIONS` in `lib/chat-only.ts`). Its system prompt is the contents of the discovered context files (`AGENTS.md` and similar), joined in discovery order, with nothing from omp or omp-frond added. `lib/rpc-manager.ts` passes `toolNames: []` with `restrictToolNames: true` to the SDK.

A pinned tool selection is stored in the session's transcript as a `pi-web:tool-selection` custom entry, because omp's session format does not persist it (`lib/session-tool-selection.ts`). A later entry with `cleared: true` retracts an earlier pin, since the transcript is append-only.

## Consequences

- A Chat-only session never imports or runs extension code.
- Moving a session across the Chat-only boundary rebuilds its wrapper, because a wrapper built with extensions cannot drop them and a Chat-only wrapper has none to enable.
- Transcripts written by omp-frond carry `pi-web:tool-selection` entries; the entry type name is a persisted identifier and is not renamed.
