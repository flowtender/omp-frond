# MCP settings and session connections

Files that the reference doc [mcp.md](../mcp.md) names. Back to the [file map](../file-map.md).

```
components/AppShell.tsx          Layout + URL state + tab management. (also: session-dock, sessions)
components/ApplyToChatOffer.tsx  Offers to apply a saved prompt-file or MCP edit to the chat that was open when it was saved, asking first while its prompt cache is warm. (also: prompt-cache, prompt-files)
components/McpStatusPanel.tsx    Lists the open chat's MCP servers with status, tool count and masked error, and reconnects one server or all of them.
components/OAuthPastePanel.tsx   A React panel that shows OAuth sign-in paste instructions and a box for the redirected address or code, with Enter and button submission rules.
lib/mcp-command.ts               Decides which composer `/mcp` commands the built-in handles: bare `/mcp` opens Settings and reconnecting subcommands run on the worker, unless a third-party command or prompt template owns the name.
lib/mcp-config-key.ts            Derives the stable per-process HMAC key that identifies an `mcp.json` entry's content, used by the project MCP listing.
lib/mcp-drafts.ts                Keeps MCP server edits that are unsaved or invalid in this browser's localStorage, per scope and project folder, so closing Settings does not lose them.
lib/mcp-oauth-flows.ts           Holds the redirect addresses a browser pastes back into running MCP OAuth sign-ins, keyed by a per-flow token.
lib/mcp-oauth.ts                 Finds an MCP server as omp does, runs its OAuth sign-in with pasted redirect input, and removes its stored sign-in.
lib/mcp-secrets.ts               Secret classification and masking for MCP server entries.
lib/mcp-server-display.ts        Display helpers that escape hidden characters and format MCP server commands, targets, and config problems for the trust dialog and Settings.
lib/mcp-status.ts                Reads a chat's MCP servers from the SDK manager for the chat's MCP panel, masking credentials that error texts quote.
lib/mcp-tool-display.ts          Display names for MCP tools.
lib/project-mcp-listing.ts       Builds a read-only preview of project MCP server configurations, masking secrets and flagging unreadable or unsafe config files for the code map.
worker/api/mcp/oauth/route.ts    GET/POST/DELETE Runs an MCP server's OAuth sign-in as an event stream and clears its stored sign-in.
worker/api/mcp/route.ts          GET/PATCH/PUT Reads and writes the user and project MCP server config files and lists the servers other files and plugins supply, redacting secrets and validating edits before saving.
```

## Related by imports

No reference doc names these files, but most of the files they import or that import them are named above.

```
components/McpOAuthStatus.tsx      Shows the step an MCP server's OAuth sign-in waits on, with a box for the redirected address.
components/ProjectTrustDialog.tsx  A React dialog that asks the user to trust a project's repository before its MCP servers and other resources load, and that lists the project paths and MCP configuration it covers.
```
