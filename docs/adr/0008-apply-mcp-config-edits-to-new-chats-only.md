# Apply MCP config edits to new chats only

## Status

Proposed, 2026-12-01. To be tested with users before acceptance. Refines [ADR 0006](0006-delegate-mcp-runtime-to-omp.md).

## Context

Settings › MCP edits `mcp.json` files, which needs no chat. After each save, toggle, sign-in or sign-out, the panel also sent `reload_mcp` to the open chat. The worker's `session.reloadMCPServers()` then disconnected and rediscovered every server of that chat, which changed its tool list and discarded its prompt cache. The panel does not show which chat it reconnects, so a settings edit changed a chat the user had not chosen.

`createAgentSession()` returns the `mcpManager` the session owns, and `session.reloadMCPServers()` reconnects that same object. The manager reports each server's status, tool names, last error and built-in drops, and `restartServer(name)` reconnects one server.

OAuth sign-in does not need a chat. `reauthorizeMcpServer` stores the credential in the SDK's auth storage, and `MCPManager` looks the credential up there whenever it connects a server.

## Decision

- Settings › MCP edits configuration and signs servers in and out. It never reconnects, reloads or reads the state of an open chat. A new chat reads the configuration when it starts.
- Live MCP state belongs to the chat. `lib/rpc-manager.ts` keeps the `mcpManager` that `createAgentSession()` returns on the session wrapper, and the chat shows each server's status, tool count and masked error from it. Reconnecting a server also happens in the chat, through `restartServer(name)`.
- Sign-in and sign-out stay in Settings › MCP. An open chat uses a new or removed credential the next time its server connects.

## Consequences

An edit in Settings no longer discards a chat's prompt cache, and a chat's system prompt and tool list change only for MCP reasons the SDK itself produces: a slow server mounting after startup, or a server changing its own tool list.

The panel cannot show whether a saved config connects until a chat starts. A connection test that needs no chat is possible through the SDK's throwaway-manager path and is not part of this decision.

`docs/reference/mcp.md`, tickets 149 and 150, and the `reload_mcp` calls in `hooks/useSessionReload.ts` and the MCP panel change to match.

The trial should show:

- whether users look for a chat's MCP status in the chat toolbar rather than in Settings;
- whether it confuses them that a Settings edit does not change the chat they have open;
- whether they notice that a new chat is needed for an edit to take effect;
- whether a per-server Reconnect in the chat covers what the old reload after a Settings edit did.
