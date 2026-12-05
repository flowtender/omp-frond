# Isolate project command environments from the web host

## Status

Accepted, 2026-11-28.

## Context

The launcher and the web server run with environment variables that configure the host: `PORT`, `NODE_ENV`, `NEXT_*`, and `OMP_FROND_PASSWORD`. Every command run for a user-selected project runs in the SDK worker: a `!` shell command, the agent's bash tool, the terminal, a git operation. If such a command inherited the host variables, a project's own dev server would pick up the web server's `PORT` and `NODE_ENV`, and any project command could read the web login password.

omp's bash executor (`exec/bash-executor.ts`) does not remove them. It builds the shell environment from the worker's environment, and its native shell inherits the worker's OS environment whatever the caller passes: a per-command `env` only adds or overrides variables, and `delete process.env.X` inside the worker does not reach the shell. The one place a variable can be removed before a command sees it is the environment the worker is started with.

## Decision

omp-frond removes `PORT`, `NODE_ENV`, `NEXT_*` and `OMP_FROND_PASSWORD` from the environment of every process that runs for a project. The name list lives in `bin/child-environment.js`, a CommonJS module because the launcher uses it before Bun is resolved. `sanitizeProjectCommandEnvironment()` applies it in three places:

- **The SDK worker.** `spawnLocalWorker()` in `bin/worker-supervisor.js` starts the local worker from the sanitized launcher environment, and also drops `OMP_FROND_AUTH_FILE`, `OMP_FROND_TLS_CERT` and `OMP_FROND_TLS_KEY`. Every SDK-run command, including the agent bash tool, `!` commands, extension subprocesses and plugin installs, inherits that environment. A worker the operator starts (`OMP_FROND_WORKER_*`) keeps the operator's environment.
- **The built-in terminal** (`shellEnvironment()` in `lib/terminal-manager.ts`). It applies the same sanitizing, then adds `TERM` and `COLORTERM`, and a default `LANG` when none is set.
- **Processes omp-frond spawns itself** (`lib/npx.ts`, `lib/plugin-updates.ts`, `lib/open-in-file-manager.ts`, the session export route, and git operations through `projectGitEnvironment()`). Git additionally runs with `LC_ALL=C`, because omp-frond parses git's English diagnostics. Skill commands (`lib/npx.ts`) also lose every variable whose name looks like a credential (`API_KEY`, `TOKEN`, `SECRET`, `PASSWORD`, `CREDENTIAL`, `AUTH` and similar). Plugin update checks keep npm configuration and run git with `GIT_TERMINAL_PROMPT=0` so a check never waits for credentials.

## Consequences

- A project's own servers and tools see the environment they would see outside omp-frond, minus the variables the operator exported for the launcher.
- A variable the operator exports in the launch shell and wants projects to see under one of the removed names does not reach them.
- Third-party extensions start their own subprocesses from the worker's environment; this policy is not a sandbox.
- The worker's control token reaches the worker as a file (`OMP_FROND_WORKER_TOKEN_FILE`), never as an environment variable, because omp's native shell would pass an environment variable to every agent command. The local launcher writes the file to a private temporary directory and removes it once the worker reports ready; an external worker's operator supplies the file, for example as a Docker secret.

## Notes

- 2026-12-04: omp-frond no longer spawns `lib/plugin-updates.ts` or checks plugins for updates; the module is deleted, so the list of spawned processes and the sentence about plugin update checks no longer apply.
