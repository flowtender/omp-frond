# Edit prompt files by choosing the file

## Status

Proposed, 2026-12-01.

## Context

A session's system prompt comes from files omp discovers:

- `SYSTEM.md` and `SYSTEM_TEMPLATE.md` from two providers (omp 19.4.0): omp's own (`.omp` in the nearest ancestor of the session's cwd up to the repository root, and the user agent directory; priority 100) and the agent directories (`.agent` and `.agents` at every ancestor up to the repository root, and `~/.agent` and `~/.agents`; priority 70).
- `APPEND_SYSTEM.md` and `TITLE_SYSTEM.md`.
- The `systemPromptTemplates` setting, which maps a model-name fragment to a template file. omp reads it only when no `SYSTEM.md` or `SYSTEM_TEMPLATE.md` applies.

omp uses one file per block. A project file beats a user file, a literal beats a template within a level, and provider priority decides between directories of the same level and kind. A global/project toggle cannot say which of these files an edit changes.

omp's loader caches file contents for the life of the process (`readFile` in the SDK's `capability/fs.ts`) and lists only files that exist and are non-empty. It skips an empty `SYSTEM.md` and an empty or whitespace-only `SYSTEM_TEMPLATE.md`. A whitespace-only `SYSTEM.md` wins and blanks the prompt. For `APPEND_SYSTEM.md` and `TITLE_SYSTEM.md` omp takes the first file that exists, so an empty project file still hides the user file. Templates use `{{ value }}`, `{% if %}` and `{% for %}`; the SDK rejects Handlebars syntax with a line and column.

Prompt files are data, not code. [Project trust](../project-trust.md) loads them for untrusted projects, and a project with only `.omp/APPEND_SYSTEM.md` never reaches the trust gate.

## Decision

- Settings › Prompts has one view per block: base prompt (`SYSTEM.md` and `SYSTEM_TEMPLATE.md` together), append prompt, title prompt, and model templates. Each view has a tab bar, and the selected tab is the file the editor writes.
- The tab bar opens on the file omp uses. A tab is highlighted when its file is the one in effect, grey when another file overrides it (whether or not it exists), and white when it is an empty candidate nothing overrides.
- Tabs run from lowest priority on the left to highest on the right. The base and title views, and the model templates view, start with a read-only "Bundled" tab that shows omp's own prompt (the SDK's `system-prompt.md` or `title-system.md`), the text a file replaces. It is highlighted when no file replaces it and grey when one does. The append view has none, because omp has no bundled append prompt. The tab has a copy button; omp's bundled base prompt is a template, so the user copies it into a `SYSTEM_TEMPLATE.md` tab or a model template, not a `SYSTEM.md`.
- omp-frond lists candidate paths itself, because omp does not expose the paths that do not exist yet. It always lists omp's own project and user files for the block and adds files that exist under other providers' directories. It takes the winner and the overridden files from omp's own capability loader, never from a second implementation of the rule.
- A "+" tab at the right end adds a scope. It suggests the session's cwd, the nearest `.omp` directory, the repository root and the user directory, and accepts a typed directory. A typed directory must be a config directory omp reads for that block and must lie under the allowed file roots; the route refuses every other directory.
- Model templates have their own tab set, one tab per user-level `systemPromptTemplates` entry (the global `config.yml`), named by its model pattern. "+" adds an entry from the model registry or a typed fragment, and the user types the template's file name. The SDK's `validateSystemPromptTemplates` validates the map. A new template file defaults to `<agent dir>/prompts/<file name>`, a path [ADR 0003](0003-gate-project-code-before-agent-start.md) does not gate. The route rechecks that the final path lies directly inside `<agent dir>/prompts/`. Project-level entries are not edited: omp accepts only absolute or `~/` template paths, so a project's `.omp/config.yml` cannot name a template inside its checkout without a machine-specific path. This waits on an upstream submission allowing project-relative paths.
- The worker reads each file from disk, not through omp's cache, and returns the file's sha256. A save sends the hash it loaded. When the hash no longer matches, the route answers 409 with the current content and the editor offers a force save. The worker writes atomically and then invalidates omp's cache entry for the path.
- Writes to prompt files are not trust-gated. The risk is the text reaching the model, which the user chooses to write.
- Saving an empty file leaves omp treating the file as absent. Saving a whitespace-only base prompt asks for confirmation, because omp then sends a blank system prompt.
- The editor previews a template draft by rendering it through omp's `buildSystemPrompt`. With a chat open it uses that chat's tools, skills, rules and context files; otherwise it uses default tools. The preview is labelled as an approximation.
- Applying a saved file to an open chat follows [ADR 0008](0008-ask-before-applying-config-edits-to-an-open-chat.md).

Rejected: a backup of the old file with a notice, and a hard block on a stale save. A force-save dialog needs no merge tool and keeps the user's choice visible.

## Consequences

The user sees which file wins and which one an edit changes. The editor can create an override in any scope omp reads.

omp-frond mirrors omp's candidate directories and provider order. An SDK upgrade can change them, so `docs/upstream-maintenance.md` lists the check and a test pins the winner rule against the loader for each provider and for empty and whitespace-only files.

The hash check does not stop an external edit made between the check and the write; the window is one atomic rename.

The preview with an open chat depends on inputs the wrapper can reach. It can differ from the live prompt where a `before_agent_start` handler or an extension changes it.
