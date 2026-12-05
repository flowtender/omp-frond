# gate project code before agent start

## status

accepted, 2026-11-27.

## context

The OMP SDK imports project tool modules and calls their factories before its tool approval policy runs. omp-frond starts agents on a worker from new chats and saved transcripts, including transcripts written outside omp-frond. A read-only transcript does not authorize code execution on that worker.

## decision

omp-frond inventories paths for project custom tools, extensions, hooks and MCP without loading project code. When a chat opens with executable resources and no standing decision, omp-frond asks the user to trust or distrust this opening, or always trust or distrust the project root. The worker checks project consent before admitting project code to a live agent. A per-opening choice is not a transcript property and does not authorize another opening. Permanent decisions are keyed to the canonical repository root and shared by its subdirectories and verified linked worktrees. A directory outside Git uses its own canonical path. The tool policy still governs individual calls after code is loaded.

## consequences

An empty executable-resource directory and a project with data-only skills, rules or prompts do not trigger a prompt. The worker does not carry forward old path-keyed trust as authorization for a wider repository. A permanent allow authorizes new or changed resources in that repository and its linked worktrees; the dialog names this scope before the user chooses it.

## amendment, 2026-12-01

The gate also covers one project setting that is data, not code. `systemPromptTemplates` in a project's `.omp/settings.json` or `.omp/config.yml` makes omp read a file and send its text to the model provider, and the file can be anywhere the server can read. omp-frond lists an entry as a project resource (kind `template`) unless its path is inside the repository checkout or the agent folder (`lib/project-resource-inventory.ts`). A project with such an entry then needs a trust decision, and restricted mode drops the project settings layer, so the entry is ignored. This makes the statement in consequences that a project with data-only prompts triggers no prompt untrue for that entry; skills, rules, `SYSTEM.md`, `SYSTEM_TEMPLATE.md`, `APPEND_SYSTEM.md` and `AGENTS.md` still trigger none.

## amendment, 2026-12-04

The gate also covers a project's `auth.accountPolicies` and `task.agentAccountPools` values. omp reads those from the project settings layer and uses them to select which stored provider account, and so which credentials, a chat or a subagent runs under; a repository must not choose that on its own. omp-frond lists a non-empty list or pool map in `.omp/settings.json` or `.omp/config.yml` as a project resource (kind `accountPolicies`, `lib/project-resource-inventory.ts`). A project with one then needs a trust decision, and restricted mode drops the project settings layer, so an untrusted opening uses the global values. The Settings page saves `auth.accountPolicies` at global scope only, because the process-wide auth storage does not apply a project's list yet.

## amendment, 2026-12-05

The last sentence of the 2026-12-04 amendment no longer holds. A trusted project's `auth.accountPolicies` now applies: a chat whose project sets its own list opens with its own `AuthStorage` and `ModelRegistry` (`openSessionAuth()` in `lib/omp-runtime.ts`), and every other chat keeps the process-wide storage that follows the global list. An untrusted opening keeps the process-wide storage because it never sees the project layer. Settings › Providers › Account Policies saves at project scope too.

## amendment, 2026-12-05 (language servers and debug adapters)

The gate also covers a project's `lsp.*` and `dap.*` files. omp reads them at the chat's working directory and its `.omp` folder with no trust input, and starts their `command` on the first `lsp` or `debug` call or on a write or edit of a file type a configured server handles; omp-frond lists a non-empty file as a project resource (kinds `lsp` and `dap`, `lib/project-resource-inventory.ts`). The SDK offers no way to ignore those files, so restricted mode removes the tools that start them: `startRpcSession()` passes `enableLsp: false`, which removes the `lsp` tool and the diagnostics and format steps of write and edit, and overlays `debug.enabled: false` on that chat's settings, which removes the `debug` tool. Subagents of the chat inherit `enableLsp`. A trusted chat keeps both tools.
