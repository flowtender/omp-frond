# Contributing to omp-frond

[中文](./docs/CONTRIBUTING.zh-CN.md)

This repository contains omp-frond, a browser front end for the [omp (oh-my-pi)](https://github.com/can1357/oh-my-pi) coding agent.

## Where a change belongs

- **Frond UI, server, and docs**: open an issue or pull request in `flowtender/omp-frond`. Open an issue first for anything larger than a bug fix.
- **OMP SDK behavior** (sessions, tools, prompts, retries, or SDK APIs): report it to [can1357/oh-my-pi](https://github.com/can1357/oh-my-pi). This repository consumes the SDK as an exact pinned package.
- **SDK version changes**: a version bump is not proof of compatibility. SDK upgrades follow the process in [docs/upstream-maintenance.md](./docs/upstream-maintenance.md).

## Before you open a pull request

- **For a feature, open an issue first** that describes the use case.
- **Keep it to one change per pull request.** Split unrelated fixes into separate pull requests.
- **For a bug fix, explain how to reproduce it** on the base branch and why the change fixes the cause rather than a symptom.
- **Run the checks:** `bun run typecheck`, `bun run lint`, and `bun run test`. Do not run `bun run build` or `next build` during development (see [AGENTS.md](./AGENTS.md)). Do not run `bun test` without --parallel at all.
- **Translate new UI text.** Add new strings to every locale the app uses ([Internationalization](./docs/i18n.md)).
- **Read and update the relevant docs.** [architecture.md](./architecture.md) describes the code layout and [docs/reference/](./docs/README.md#reference) describes each area's behavior. Read the documents for every area you change, and update them in the same pull request ([AGENTS.md](./AGENTS.md) has the documentation rules). Run `bun run docs:check`.
- **Avoid new runtime dependencies.** If one is needed, say why.
