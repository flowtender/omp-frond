# Documentation for flowtender/omp-frond

This repository is a fork of [KD-MM2/omp-web](https://github.com/KD-MM2/omp-web).
Frond builds on the OMP adaptation in [ddallabenetta/omp-web](https://github.com/ddallabenetta/omp-web) and the UI in [agegr/pi-web](https://github.com/agegr/pi-web). Frond tracks SDK releases from [can1357/oh-my-pi](https://github.com/can1357/oh-my-pi).

## Start here

- [Fork overview and source installation](../README.md)
- [Architecture](../architecture.md)
- [Domain glossary](../CONTEXT.md)
- [Contributing and choosing the PR recipient](../CONTRIBUTING.md)

## Running the application

| Guide | Scope |
| --- | --- |
| [Authentication](authentication.md) | Browser login, cookies, password recovery, API access |
| [HTTPS](https.md) | Native TLS and reverse proxies |
| [Docker](docker.md) | Building this checkout and sharing the OMP data directory |
| [Workers](workers.md) | The SDK worker: supervision, restarts, external and restricted workers |
| [Terminal](terminal.md) | Terminal panel, its subprocess boundary, touch extra keys, theme and font size |
| [Worktrees](worktrees.md) | Project and worktree behavior |
| [Project trust](project-trust.md) | Browser-specific trust decisions for executable project resources |
| [Internationalization](i18n.md) | UI language support and translation contributions |

## Reference

Verified behavior of each area of the code. Each file names the files and symbols that own the behavior.

| File | Scope |
| --- | --- |
| [Sessions](reference/sessions.md) | Session lifecycle, branching, history and the event stream |
| [Prompt files](reference/prompt-files.md) | Candidate files for each prompt block, their states and hashes, the draft preview, and the block outline of a template |
| [Chat transcript](reference/transcript.md) | Rows and folds, paging, notices, streaming rendering and tool cards |
| [Session sidebar](reference/sidebar.md) | Project groups, pins and archive, catalogue scans, files layout and new-session context |
| [Composer draft sync](reference/composer-draft-sync.md) | Browser draft recovery and cross-device sync for a saved session |
| [Prompt cache](reference/prompt-cache.md) | Composer and sidebar markers, saved-session inference and cache-loss confirmation |
| [Settings panels](reference/settings-panels.md) | Settings navigation, shared controls, browser preferences and skill documents |
| [Models and credentials](reference/models-and-auth.md) | Shared omp runtime, model roles, `enabledModels`, provider credentials |
| [Tools and extensions](reference/extensions-and-tools.md) | Tool settings, project trust, plugins, skills, and extension UI |
| [Subagents](reference/subagents.md) | Live progress, background jobs, transcript results and session statistics |
| [Session dock](reference/session-dock.md) | Floating todo, subagents and background jobs beside the transcript, edge drawers and the spawning-card link |
| [MCP](reference/mcp.md) | Server configuration, project previews, session connections and tool names |
| [Server](reference/server.md) | Password access, file access, git child processes, worktrees, HTTP proxying |
| [File map](reference/file-map.md) | Source files by area, each area linking to its reference doc where one names the files |
| [Browser client](reference/client.md) | Mobile keyboard, audio, composer run states, file tree, uploads, source view and tables, sidebar breakpoint, old-Safari compatibility, theming |

## Maintenance

- [OMP SDK upgrades and compatibility checks](upstream-maintenance.md)
- [SDK parity](sdk-parity.md): which omp slash commands and settings frond runs, replaces, places or refuses, generated from frond's tables
- [Release ownership and deliberate publication](release.md)

## Architecture decisions

Decisions and their reasons are listed in the [ADR index](adr/README.md).
