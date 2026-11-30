# Documentation for flowtender/omp-frond

This repository is a fork of [KD-MM2/omp-web](https://github.com/KD-MM2/omp-web).
It builds on the archived [ddallabenetta/omp-web](https://github.com/ddallabenetta/omp-web) and tracks the original [agegr/pi-web](https://github.com/agegr/pi-web). It embeds the
Oh My Pi SDK from [can1357/oh-my-pi](https://github.com/can1357/oh-my-pi); it is not the original Pi Web application
or proof of a new release of the upstream `omp-web` npm package.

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
| [Terminal](terminal.md) | Terminal panel and its subprocess boundary |
| [Worktrees](worktrees.md) / [简体中文](worktrees.zh-CN.md) | Project and worktree behavior |
| [Project trust](project-trust.md) | Browser-specific trust decisions for executable project resources |
| [Internationalization](i18n.md) | UI language support and translation contributions |

## Reference

Verified behavior of each area of the code. Each file names the files and symbols that own the behavior.

| File | Scope |
| --- | --- |
| [Sessions](reference/sessions.md) | Session lifecycle, branching, history and the event stream |
| [Chat transcript](reference/transcript.md) | Rows and folds, paging, notices, streaming rendering and tool cards |
| [Session sidebar](reference/sidebar.md) | Project groups, pins and archive, catalogue scans, files layout and new-session context |
| [Composer draft sync](reference/composer-draft-sync.md) | Browser draft recovery and cross-device sync for a saved session |
| [Models and credentials](reference/models-and-auth.md) | Shared omp runtime, model roles, `enabledModels`, provider credentials |
| [Tools and extensions](reference/extensions-and-tools.md) | Tool settings, project trust, plugins, skills, the `ask` form |
| [MCP](reference/mcp.md) | Server configuration, project previews, session connections and tool names |
| [Server](reference/server.md) | Password access, file access, worktrees, HTTP proxying |
| [File map](reference/file-map.md) | What the main routes, `lib/` modules, components and hooks are for |
| [Browser client](reference/client.md) | Audio, old-Safari compatibility, theming |

## Maintenance

- [Upstream streams, branch roles, SDK upgrades, and GitHub automation](upstream-maintenance.md)
- [Release ownership and deliberate publication](release.md)

## Architecture decisions

Decisions and their reasons are listed in the [ADR index](adr/README.md).

## Translated entry points

- [简体中文](README.zh-CN.md)
- [日本語](README.ja.md)
- [Русский](README.ru.md)
- [简体中文贡献指南](CONTRIBUTING.zh-CN.md)

The English README and maintenance guide are the canonical fork instructions.
Translated quickstarts must identify the same repository and Bun runtime;
installing `@agegr/pi-web` is not an installation of this fork.
