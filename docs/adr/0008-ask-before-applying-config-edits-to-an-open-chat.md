# Ask before applying config edits to an open chat

## Status

Proposed, 2026-12-01.

## Context

Settings › MCP edits `mcp.json` files, and Settings › Prompts ([ADR 0010](0010-edit-prompt-files-by-choosing-the-file.md)) edits prompt files. Neither needs a chat. An open chat can still use the edit: `session.reloadMCPServers()` reconnects its MCP servers, and `session.refreshBaseSystemPrompt()` rebuilds its system prompt. Either can change the chat's tool list or system prompt and discard its prompt cache.

The first draft of this decision stopped Settings from touching any chat. Before that, the MCP panel sent `reload_mcp` to the open chat after every save without saying which chat it changed. A chat can still pick up an edit without being asked: the SDK re-runs prompt discovery whenever it rebuilds the prompt, for example on a tool-list change, a model switch or `reload()`.

The worker already holds back `reload`, `reload_mcp`, `restart_mcp_server` and model changes while the prompt cache is warm, answering 409 `prompt_cache_warm` until the request carries `confirmCacheLoss` (`assertPromptCacheLossConfirmed()` in `lib/prompt-cache.ts`; the dialog is `PromptCacheLossDialog`).

## Decision

- Settings saves write configuration only. A save never reaches a chat on its own.
- After a save, Settings offers to apply the edit to the open chat and names that chat. Declining leaves the chat on its previous configuration; new chats read the edit when they start.
- Applying MCP edits sends `reload_mcp`. Applying a prompt edit sends a new `refresh_system_prompt` command that calls `refreshBaseSystemPrompt()`. Both go through the existing prompt-cache check, so a warm cache shows the prompt-cache-loss dialog before the change.
- Live MCP state belongs to the chat. `lib/rpc-manager.ts` keeps the `mcpManager` that `createAgentSession()` returns on the session wrapper; the chat's MCP panel shows each server's status, tool count and masked error and reconnects one server through `restartServer(name)`.
- MCP sign-in and sign-out stay in Settings › MCP and need no chat. An open chat uses a new or removed credential the next time its server connects.

## Consequences

The user chooses whether a Settings edit changes the chat they have open, and the dialog names the chat and states the cache cost.

A chat can still rebuild its prompt on its own and read an edit made since it started. Settings cannot prevent that, and the warning says only what an explicit apply does.

`docs/reference/mcp.md`, `docs/reference/prompt-cache.md`, tickets 149 and 150, `hooks/useSessionReload.ts` and the MCP panel change to match.

The trial should show:

- whether users apply the edit from the offer or dismiss it and start a new chat;
- whether the chat's name in the offer is enough for users to know which chat changes;
- whether a refresh of the system prompt discards the cache in practice or often leaves the prompt unchanged.
