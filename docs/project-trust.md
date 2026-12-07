# Project trust in omp-frond

## Why omp-frond has a trust gate and `omp` does not

The `omp` CLI loads a repository's `.omp/extensions`, `.omp/hooks`, `.omp/tools`
and `.mcp.json` as a matter of course. You ran `omp` inside that repository, which
is itself the decision to execute it.

omp-frond reaches the same code from a browser tab. Clicking a project in the
sidebar — or having a session for it restored on page load — would otherwise
import and run repository-controlled code on the machine hosting the server,
without anything that reads as consent. So omp-frond keeps a trust store that omp
itself has no need for. The SDK's tool-call approval comes too late for this:
the SDK imports custom tool modules and calls their factories before it can ask
whether to run a tool call.

## What requires trust

Resources omp *executes*, and project settings that make omp read a file outside
the project or choose the provider account a chat uses:

| Kind | Paths |
| --- | --- |
| Extensions | `.omp/extensions`, `.pi/extensions`, `.claude/extensions`, `.agents/extensions`, `.codex/extensions` |
| Hooks | the `hooks/` directory and `hooks.json` under each of those config roots |
| Custom tools | the `tools/` directory under each of those config roots |
| Plugins | `.omp/plugins/installed_plugins.json` with at least one plugin, `.omp/plugins/node_modules` with an entry that is not hidden, and `.omp/plugin-overrides.json` with a non-empty `disabled`, `features` or `settings` entry. omp loads a project's plugins from the first two paths; the overrides disable an installed plugin or choose its features and settings for the project |
| MCP servers | `mcp.json`, `.mcp.json`, `.omp/.mcp.json`, `.omp/mcp.json`, `.pi/mcp.json`, `.claude/.mcp.json`, `.claude/mcp.json`, `.cursor/mcp.json`, `.vscode/mcp.json`, `.windsurf/mcp_config.json`, and MCP entries in `.gemini/settings.json` |
| Prompt template paths | a `systemPromptTemplates` entry in `.omp/settings.json` or `.omp/config.yml` that is not inside the checkout or the agent folder. `~` expands to the home folder and links are followed. A path with `..`, one that does not exist, and a value that is not a string count as outside |
| Account policies and pools | an `auth.accountPolicies` list with at least one entry, or a `task.agentAccountPools` map with at least one agent, under `auth:` / `task:` or as the dotted key, in `.omp/settings.json` or `.omp/config.yml`. An empty list or map, a value of another type and other `auth` or `task` settings do not count |
| Language servers and debug adapters | a non-empty `lsp.json`, `.lsp.json`, `lsp.yaml`, `.lsp.yaml`, `lsp.yml` or `.lsp.yml`, and the `dap.*` equivalents, in the chat's working directory or its `.omp` folder. omp reads these only there, not in `.claude` or in a parent folder. Each names a `command` that omp starts the first time the model calls the `lsp` or `debug` tool or writes a file a configured server handles. The SDK has no trust input for either, so restricted mode turns both tools off instead |

The inventory also checks extension entries in `.omp/config.yml` and
`.omp/config.yaml`, and extensions and hooks in `settings.json` under `.omp`,
`.pi` and `.claude`. It does not check the `packages` and `enabledPlugins` keys
of those files, because omp reads neither. It checks from the chat's
working directory up to the checkout root. The dialog lists the paths without
running the resources. The MCP detail panel groups previews by source file and
masks credentials. It flags references to host credentials, possible
replacement of a same-named user server, and files it could not inspect.
The SDK can still read some files the preview skips after you trust the project.

Skills, rules, prompts and `AGENTS.md` are **not** gated. They are data folded
into the system prompt, not modules the loader imports, and gating them would
break ordinary projects for no gain in execution safety. They remain a prompt-
injection surface, exactly as they are in the CLI.

That explicitly includes a project's `SYSTEM.md`, `SYSTEM_TEMPLATE.md`,
`APPEND_SYSTEM.md` and `TITLE_SYSTEM.md`: omp-frond loads them for a browser
session the way `omp` loads them for a terminal one, trusted project or not. A
template is rendered over the context omp already puts in the prompt and does not
run code. Gating them would also be a boundary in name only — a project carrying
nothing but `.omp/APPEND_SYSTEM.md` never requires trust in the first place.

The Settings › Prompts editor writes these files without asking for trust, on the same reasoning: it saves text that omp would load anyway, and a save to a project file does not run code.

The `systemPromptTemplates` setting differs: omp reads the file it names and
sends the text to the model provider, and a project's settings file can name any
path the server can read. omp-frond therefore treats an entry outside the checkout
and the agent folder as a resource that requires trust. Templates inside either
folder do not. See [ADR 0003](adr/0003-gate-project-code-before-agent-start.md).

The `auth.accountPolicies` and `task.agentAccountPools` settings are the other
ones. A project's list or map selects which stored provider account, and so which
credentials, a chat or subagent in that project uses, so omp-frond treats a
non-empty value as a resource that requires trust. An untrusted opening does not
see the value, so it uses the global one; a trusted opening whose project sets
its own list gets an auth storage that follows it. Settings › Providers › Account
Policies saves at project scope too, and a project's list applies to chats opened
after it is saved. A project's `task.agentAccountPools` is written only by hand
in the project file. See
[ADR 0003](adr/0003-gate-project-code-before-agent-start.md).

A project with none of the resources above never sees a prompt:
`requiresTrust` is false. Empty tool directories do not count. Its chats run
unrestricted, with the `lsp` and `debug` tools, unless **Never trust** covers
the project.

## What the gate actually does

When you open a new or saved chat, including one from the OMP TUI or Tern,
omp-frond asks for a decision if it finds executable project resources and
there is no permanent decision:

- **Trust for this chat** loads project resources for this opening only.
- **Don't trust for this chat** keeps them disabled for this opening only.
- **Always trust** allows project resources for future chats, including
  resources added later.
- **Never trust** keeps project resources disabled for future chats.

Closing the dialog without choosing leaves the transcript readable but does not
allow the worker to start or continue a live agent for the chat.

In restricted mode, omp-frond skips project executable discovery and hands
`createAgentSession`:

- `settings` — the user's settings without the project layer, so a project's
  `systemPromptTemplates` and every other project setting are ignored
- `preloadedExtensionPaths` — extensions discovered using user settings
- `preloadedCustomToolPaths` — user-level tools, excluding project tools
- `mcp.enableProjectConfig: false` — the SDK does not load MCP servers from
  project manifests
- `enableLsp: false` — the chat has no `lsp` tool, and no write or edit starts a
  language server for diagnostics or formatting. Subagents inherit it
- `debug.enabled: false`, overlaid on the settings for this chat only — the
  chat has no `debug` tool. The global and project settings files are not
  written

User-level extensions and tools in `~/.omp/agent` keep working throughout, so an
untrusted project is a *narrowed* session, not a crippled one.

A project-scope plugin still contributes its skills, commands, rules and
subagents in restricted mode: omp reads them as data from the project's plugin
registry, as it reads `.omp/skills`. Its MCP servers fall under
`mcp.enableProjectConfig: false`. Its extensions, tools and hooks do not load,
because restricted mode passes the preloaded lists above and turns extension
discovery off, so omp never scans the project's plugin registry for code.

To change the decision, click **Restricted mode** in the chat or, for a trusted
chat, **Project resource permissions** in the project's sidebar menu.
A change does not interrupt another client's live run. If the transcript has an
idle agent under the opposite policy, the worker replaces it before the next
live operation.

## What a permanent decision covers

omp-frond trusts a **Git repository**, not whichever folder the chat happens
to open in. **Always trust** and **Never trust** apply to the repository's
canonical root, subdirectories and registered linked worktrees. A separate
repository nested inside a trusted directory needs its own decision. Outside
Git, the decision applies only to the folder shown, with symlinks resolved.

The OMP SDK's resource lookup answers a different question: what can this
session load? For example, the SDK walks up to find project rules, but its
native `.omp/tools` and MCP loaders check paths at the working directory.
Those lookup rules do not grant consent or determine where frond stores it.
Using the repository boundary lets chats in the same repo share a decision
without extending that decision to unrelated checkouts.

## Folders that no longer exist

`GET` and `POST /api/project-trust` check the folder before they assess it: a
missing folder, a path that is not a directory, or one outside the allowed file
roots is refused (`400` or `403`, reason `cwd-denied` or `cwd-not-directory`).
The route never falls back to another folder, so a decision is never read or
recorded for a folder that is gone. `/api/models` answers differently for a
missing working directory: it infers the repository a removed worktree branched
from (`inferRemovedWorktree()` in `lib/worktree.ts`) and, before answering for it,
checks that repository against the allowed roots.

## Where the decision is stored

The worker keeps **for this chat** decisions in memory, not in the transcript.
Each one is bound to the chat opening, the agent directory, the repository root,
the folder and the session id, and expires after 12 hours without use; every use
renews it. An **Always trust** or **Never trust** choice discards the in-memory
decisions for that repository. Reopening a chat asks again if the checkout has
executable resources and no permanent decision.

Permanent decisions are stored on the worker in
`~/.omp/agent/omp-frond-project-decisions.json` by default, or in the configured
agent directory. The old `omp-frond-trusted-projects.json` or
`pi-web-trusted-projects.json` allow-list is not used for these decisions.
The file is written `0600` through the same atomic-replace helper used for
credentials. Deleting an entry clears that permanent decision; deleting the
file clears all permanent decisions. If the file cannot be read or parsed, the
status reports `decisionError` and the project stays untrusted until the file is
fixed.

## Relationship to the CLI

The store is omp-frond's own. Trusting a project in the browser does not change
what `omp` does in a terminal — the CLI already loads everything — and running
`omp` in a project does not mark it trusted for the browser.
