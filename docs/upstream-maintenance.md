# Maintaining the omp SDK

Frond maintains its UI on `trunk` and consumes the [omp SDK](https://github.com/can1357/oh-my-pi) as exact `@oh-my-pi/*` versions in `package.json`.
The UI projects credited in the [README](../README.md) are sources of inherited code, not streams that Frond tracks or syncs.

## Review an SDK upgrade

[Update omp dependency](https://github.com/flowtender/omp-frond/actions/workflows/update-omp.yml) checks the latest stable omp release daily at 08:17 UTC.
Run it on `trunk` from the Actions tab to check sooner.
The workflow reads the SDK pin from the default branch and opens a draft PR against that branch when all packages for a newer release are available.
The workflow leaves existing drafts for that version and base untouched.

1. Read the upstream release notes and check the draft’s lockfile and compatibility results. If no draft appears, compare the latest release with the pin in `package.json` and check the run log for unpublished packages.
2. Adapt frond to changed SDK APIs or events on the draft branch. Refresh `bun.lock` if needed and run `bun install --frozen-lockfile`, `bun run typecheck`, and `bun run test`.
3. Exercise the affected runtime paths before marking the PR ready. Keep checks focused on the behavior that changed, including sessions or extension UI when the release touches them.
4. Check that omp's system-prompt providers and priorities still match [`lib/prompt-sources.ts`](../lib/prompt-sources.ts), which lists candidates for `SYSTEM.md`, `SYSTEM_TEMPLATE.md`, `APPEND_SYSTEM.md` and `TITLE_SYSTEM.md`. In 19.4.0 only the `native` (priority 100) and `agents` (priority 70) providers supply them. A new provider or a changed priority changes which file wins, so update the candidate order and `lib/prompt-sources.test.mjs` before merging.
5. Run `lib/prompt-blocks.test.mjs` and `lib/prompt-variables.test.mjs`. A failure names a heading, template syntax or variable the bundled system prompt added, removed or renamed. Update the pinned outline in the first file and the variable tables in [`lib/prompt-variables.ts`](../lib/prompt-variables.ts), or change the scanner in [`lib/prompt-blocks.ts`](../lib/prompt-blocks.ts), so Settings › Prompts › Blocks still describes the new prompt.
6. Run `bun run docs:parity` and read the diff of [`sdk-parity.md`](sdk-parity.md): it shows the slash commands and the settings without UI metadata that the upgrade added or removed. `lib/slash-dispositions.test.mjs` and `lib/settings-catalogue.test.mjs` fail until each new one is classified in its table.

For a manual upgrade, branch from `trunk`, set every SDK pin in `package.json` to the same exact release, and refresh `bun.lock` with `bun install --lockfile-only`. Follow the same compatibility checks before merging.

The updater needs GitHub’s **Allow GitHub Actions to create and approve pull requests** setting. It uses the built-in token to open drafts, not to approve or merge them. SDK upgrades do not release frond; follow the [release process](release.md) separately.
