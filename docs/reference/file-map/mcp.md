# MCP settings and session connections

Files that the reference doc [mcp.md](../mcp.md) names. Back to the [file map](../file-map.md).

```
hooks/useSessionReload.ts   Settings panels' session reload, asking first while the chat's cache is warm.
lib/mcp-command.ts          Decides which composer `/mcp` commands the built-in handles: bare `/mcp` opens Settings and reconnecting subcommands run on the worker, unless a third-party command or prompt template owns the name.
lib/mcp-config-key.ts       Derives the stable per-process HMAC key that identifies an `mcp.json` entry's content, used by the project MCP listing.
lib/mcp-secrets.ts          Secret classification and masking for MCP server entries.
lib/mcp-server-display.ts   Display helpers that escape hidden characters and format MCP server commands, targets, and config problems for the trust dialog and Settings.
lib/mcp-tool-display.ts     Display names for MCP tools.
lib/project-mcp-listing.ts  Builds a read-only preview of project MCP server configurations, masking secrets and flagging unreadable or unsafe config files for the code map.
worker/api/mcp/route.ts     GET/PATCH/PUT Reads and writes the user and project MCP server config files, redacting secrets and validating edits before saving.
```

## Related by imports

No reference doc names these files, but most of the files they import or that import them are named above.

```
components/ProjectTrustDialog.tsx  A React dialog that asks the user to trust a project's repository before its MCP servers and other resources load, and that lists the project paths and MCP configuration it covers.
lib/inline-tool-display.ts         Parses shell tool-dispatch metadata and derives inline display targets and result summaries for chat tool calls, including GitNexus impact risk.
```
