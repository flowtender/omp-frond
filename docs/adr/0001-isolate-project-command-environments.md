# Isolate project command environments from the web host

## Status

Proposed, 2026-11-28.

## Context

The web server and the worker run with environment variables that configure the host: `PORT`, `NODE_ENV`, `NEXT_*`, and `OMP_FROND_PASSWORD`. A command that omp-frond runs for a user-selected project, such as a `!` shell command, the agent's bash tool or a git operation, is that project's work. If it inherited the host variables, a project's own dev server would pick up the web server's `PORT` and `NODE_ENV`, and any project command could read the web login password.

## Decision

omp-frond removes `PORT`, `NODE_ENV`, `NEXT_*` and `OMP_FROND_PASSWORD` from the environment of every command it runs for a project (`sanitizeProjectCommandEnvironment()` in `lib/child-environment.ts`). Git operations additionally run with `LC_ALL=C`, because omp-frond parses git's English diagnostics. The agent bash tool and `!` commands run through `lib/project-command-env.ts`, which applies the same sanitizing, adds omp's `bin` directory to `PATH`, and releases a command whose process tree does not exit shortly after an abort. Variables a project command sets itself still take effect.

Other processes omp-frond starts follow their purpose:

- **The built-in terminal** is the user's own shell, so it keeps the host environment except `OMP_FROND_PASSWORD` (`shellEnvironment()` in `lib/terminal-manager.ts`). It adds `TERM` and `COLORTERM`, and a default `LANG` when none is set.
- **Skill commands** (`lib/npx.ts`) get the sanitized environment and additionally lose every variable whose name looks like a credential (`API_KEY`, `TOKEN`, `SECRET`, `PASSWORD`, `CREDENTIAL`, `AUTH` and similar).
- **Plugin update checks** (`lib/plugin-updates.ts`) get the sanitized environment, keep npm configuration, and run git with `GIT_TERMINAL_PROMPT=0` so a check never waits for credentials.

## Consequences

- A project's own servers and tools see the environment they would see outside omp-frond.
- Third-party extensions start their own subprocesses and keep control of those environments; this policy is not a sandbox.
