# MCP settings and session connections

Settings edits configuration files; an open chat connects through omp’s SDK. A listed or **ON** server is configured to be enabled, not necessarily connected.

## Settings › MCP

[`McpSettings`](../../components/SettingsConfig.tsx) has **User** and **Project** tabs; the User tab works without a project. **+ Add OMP server** adds a draft stdio entry named `new-server` (numbered if taken). **Delete** removes the selected entry from the draft. **Save MCP** saves the scope’s editable list. Use the name field and put just that server’s JSON object in the textarea, not the enclosing `mcpServers` map. **ON/OFF** writes immediately, separately from the JSON draft. Preview rows from other project files cannot be edited or deleted here, but can be switched by name without editing the source file.

For a remote server (one with a `url`) the editor also shows **Sign in**, **Sign out** and, in an open chat, **Reconnect**; see [OAuth sign-in](#oauth-sign-in).

The trust dialog can open over Settings. See [Settings dialog stack](client.md#settings-dialog-stack) for focus and Escape behavior.

[`worker/api/mcp/route.ts`](../../worker/api/mcp/route.ts) serves `/api/mcp`:

| Method | Behavior |
| --- | --- |
| `GET` | Reads `<getAgentDir()>/mcp.json` and, if `cwd` is supplied, `<cwd>/.omp/mcp.json`. Adds read-only previews from inventoried project sources, skipping names already listed in the project tab. Does not run SDK discovery, resolve values, or connect. An out-of-roots `cwd` is rejected with 403. |
| `PATCH` | Passes `{ scope, name, enabled }` to the SDK’s `setMcpServerEnabled`. It prefers the native row’s file when known, then checks the project and user files. For a name without a writable entry, it adjusts the user’s `disabledServers` or `enabledServers`. Those lists also determine the displayed effective state: disable wins over force-enable. |
| `PUT` | Replaces the scope’s `mcpServers` from `{ scope, servers }`, preserving other top-level fields and unexposed properties of matching entries. It reads again under the SDK’s `withFileLock`, writes atomically with `writePrivateFileAtomicSync`, and invalidates the SDK filesystem cache. It rejects duplicate names and a pasted `mcpServers` wrapper. `validateServer` checks Frond’s permitted fields and calls the SDK’s `validateServerName` and `validateServerConfig`. Names are trimmed on save; the SDK accepts up to 100 characters, with letters, digits, dots, colons, hyphens, underscores and single interior spaces. |

Native reads are bounded to regular files of at most 1 MiB and 200 entries per file. A project file’s resolved path must be within the allowed roots and the worker opens that target with `noFollow`. JSON syntax failures use fixed messages rather than quoting file contents. Env and header values are replaced with `••••••••`; nested auth/OAuth strings and numbers are also redacted. The route masks credential-shaped parts of commands, arguments and URLs. On save, `restoreRedactedValues` restores a masked field only if it matches the projection of the value still on disk; if editing a redaction, re-enter the stored value or replace the field with its new complete value.

[`MobilePwaLayout.test.mjs`](../../components/MobilePwaLayout.test.mjs) compares the `.mcp-*` selectors in `app/settings.css` with the class names in the Settings panel source in both directions.

For route tests, follow [`route.test.mjs`](../../worker/api/mcp/route.test.mjs): set `PI_CODING_AGENT_DIR` to a temporary agent directory before loading the route, and use a temporary project added to the allowed roots. Do not exercise write fixtures against a real agent home.

## Project trust preview

The [project trust dialog](../project-trust.md) uses [`readProjectMcpListing`](../../lib/project-mcp-listing.ts) to inspect the primary project file and the MCP files in the executable resource inventory. It reads at most 32 project files and lists at most 200 servers across them, with a 1 MiB limit per file. It reports file problems such as `link-outside`, `link-dangling`, `not-a-file` and `too-many-servers`; it never resolves values or connects, regardless of the trust decision. See [the trust ADR](../adr/0003-gate-project-code-before-agent-start.md) for the decision and runtime policy.

`describeServer` flags leading `!` in `commandFields`, recognizes `${VAR}` (including defaults) and bare environment names in `variableReferences`, and flags references to `OMP_FROND_PASSWORD` in `webPasswordField`. It looks at stdio env or remote headers and client-secret fields, as appropriate to the previewed transport. `replacesGlobal` flags a command or URL entry whose name also appears in the native user config files; these are preview hints, not SDK validation. [`mcpConfigKey`](../../lib/mcp-config-key.ts) identifies the entry’s content with a per-process HMAC of canonical JSON, with a depth cap of 64. [`mcp-server-display.ts`](../../lib/mcp-server-display.ts) formats targets and escapes hidden characters; [`mcp-secrets.ts`](../../lib/mcp-secrets.ts) masks by shape (for example, URL userinfo, credential-like query parameters, API-key flags and bearer values) for both trusted and untrusted previews.

The pinned SDK’s `src/discovery/helpers.ts` and `src/discovery/mcp-json.ts` expand `${VAR}` and `${VAR:-default}` in discovered values, including command, arguments, working directory and URL. During connection, `MCPManager` uses `src/config/resolve-config-value.ts` for stdio env and HTTP/SSE headers: a leading `!` runs a command; otherwise an exact nonempty environment value takes precedence over the literal. There is no `$VAR` interpolation or special `$$`/`$!` escape syntax in those resolution steps. The preview describes what was written, not the result of either step.

## Connecting and reconnecting

[`startRpcSession`](../../lib/rpc-manager.ts) passes the session’s settings to `createAgentSession`; the SDK’s `MCPManager` owns discovery and connections. With `hasUI: true`, SDK startup can defer discovery while the chat opens (`src/sdk.ts`). Frond overlays `mcp.enableProjectConfig: false` for untrusted openings. See [project trust](../project-trust.md) for the trust decision and [session lifecycle](sessions.md#agentsession-lifecycle-librpc-managerts) for the shutdown deadline and when a reload is refused.

- After a Settings save or toggle succeeds, the panel refreshes its listing and [`useSessionReload`](../../hooks/useSessionReload.ts) sends `reload_mcp` to the open chat, if any. This command refuses while a response is running and asks before proceeding when the prompt cache is warm. Keeping the cache skips the reconnect; it does not undo the file edit. The worker calls `session.reloadMCPServers()` to reconnect the chat’s own manager and rebind its MCP tools; the SDK does nothing if the session borrows a manager or MCP is disabled.
- The worker's `execute_slash_command` handler reconnects the session after a successful native `/mcp add`, `remove`, `rm`, `enable`, `disable` or `reload` (`isMcpReconnectCommand` in [`lib/mcp-command.ts`](../../lib/mcp-command.ts)). While the session is idle it first asks the way `reload_mcp` does: a warm prompt cache holds the command back until the request carries `confirmCacheLoss`, before the config changes. If the session is busy it skips both the question and the reconnect and says so. A command that fails still asks first.
- In the composer, a bare `/mcp` opens Settings and the six reconnecting subcommands go to `execute_slash_command` through the cache-loss question; keeping the cache runs nothing. `/mcp reauth`, `unauth` and `reconnect` open Settings › MCP and show a notice, because omp's text mode cannot run a browser sign-in for this page. These three paths use [`bareMcpOpensSettings`](../../lib/mcp-command.ts), which reads the awaited command list, not a guess: native `source: "builtin"`, legacy `builtin:mcp`, or no exact `mcp` command qualifies. A list that could not be loaded, a third-party command or prompt template named `mcp`, and the other subcommands (`login`, `logout`) go through the normal prompt path. A reconnecting subcommand typed during a run is queued like any message, since only a bare `/mcp` is intercepted while streaming. [`mcp-slash-command.test.mjs`](../../hooks/mcp-slash-command.test.mjs) and [`ChatInput.test.mjs`](../../components/ChatInput.test.mjs) cover composer dispatch.

Settings has no MCP connection test or connection-status view, and previews only the inventoried alternate project files, not every server the SDK can discover.

## OAuth sign-in

[`worker/api/mcp/oauth/route.ts`](../../worker/api/mcp/oauth/route.ts) serves `/api/mcp/oauth` for the server named by the query `name`, `scope` (`user` or `project`) and, for a project server, `cwd`, `sessionId` and `openingId`:

| Method | Behavior |
| --- | --- |
| `GET` | Starts the SDK's `reauthorizeMcpServer` through [`signInMcpServer`](../../lib/mcp-oauth.ts) and streams server-sent events: `started` (with the flow's `token`), `auth` (the address to open, plus any instructions), `progress`, then one of `success`, `cancelled` or `error`. Closing the stream aborts the flow. |
| `POST` | Takes JSON `{ token, code }` and gives the pasted redirect address to the flow that `token` names; answers 404 when no such flow is running. |
| `DELETE` | Runs `signOutMcpServer`, which removes the server's stored credential, including the one bound to its URL, and its `auth` block from the config file. Answers `{ cleared }`. |

The flow does not need an open chat. The `auth` event carries the SDK's full authorization address (`info.url`), not `launchUrl`, which is a loopback address on the machine running the worker. The panel opens it and always shows [`OAuthPastePanel`](../../components/OAuthPastePanel.tsx) for the address the browser ends on, so sign-in works when the browser is on another machine; the SDK's loopback callback still finishes it when both are the same machine. [`PastedInputChannel`](../../lib/mcp-oauth-flows.ts) queues pasted values for the flow, and `globalThis.__ompMcpOAuthFlows` maps each token to its channel until the flow ends.

`findMcpServerForAuth` resolves a name to the project entry before the user one. The route refuses a request whose tab differs from the entry it resolved, and refuses a project server unless `getChatProjectPolicy` reports the project trusted and `mcp.enableProjectConfig` is not `false`, as for a chat. `signInMcpServer` returns its failures as an outcome with the server URL's credentials (`urlSecretParts`) and the pasted address masked.

After a sign-in or sign-out, the panel reloads its listing and sends `reload_mcp` to the open chat, with the cache-loss question. **Reconnect** sends the same command; it reconnects every server of the chat, because the SDK has no per-session accessor for one server's connection. [`mcp-oauth.test.mjs`](../../lib/mcp-oauth.test.mjs) and [`route.test.mjs`](../../worker/api/mcp/oauth/route.test.mjs) run the flow against the fake OAuth server in [`mcp-oauth-server.mjs`](../../lib/__fixtures__/mcp-oauth-server.mjs).

## Tools

`get_tools` in [`rpc-manager.ts`](../../lib/rpc-manager.ts) marks a tool `declarationHidden` when it is enabled but not in the SDK’s active declaration set. It can still be callable, for instance through the SDK’s bash command bridge; [`rpc-manager-mcp.test.mjs`](../../lib/rpc-manager-mcp.test.mjs) covers that path and direct invocation.

In the pinned SDK, `createMCPToolName` (`src/mcp/tool-bridge.ts`) mints `mcp__<server>_<tool>`. It lowercases the parts, replaces runs outside `[a-z0-9_]` with underscores, collapses and trims underscores, strips a redundant server prefix from the tool, and uses a deterministic hash suffix when capping an overlong name at 64 characters. Server names differing only by hyphens versus underscores stay distinct as config names but can mint the same tool prefix and share an eval namespace (`src/mcp/eval-namespaces.ts`). Do not split the registry key to recover the originals: [`mcpToolLabel`](../../lib/mcp-tool-display.ts) shows `server/tool` on cards only when result details supply `{ serverName, mcpToolName }` or `{ server, tool }`. Running calls without those details show the registered name.

For model-emitted `mcp__<server>__<tool>` names, the SDK's `canonicalMCPToolNameCandidates` tries each doubled separator as a possible boundary and re-mints the name. Dispatch accepts a candidate only if it matches a registered tool exactly.
