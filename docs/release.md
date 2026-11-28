# Releasing omp-frond

A release is one version of `flowtender/omp-frond`, published through three channels from one pushed tag:

| Channel | Produced by | Result |
| --- | --- | --- |
| GitHub Release | the maintainer, with `gh release` | the tag's release page and its notes |
| npm package `omp-frond` | `.github/workflows/publish-npm.yml` | `omp-frond@<version>` with provenance |
| Desktop app | `.github/workflows/publish-desktop.yml` | macOS and Windows bundles attached to the tag's release, plus `latest.json` for the updater |

Both workflows start on any pushed tag matching `v*`. The npm workflow refuses to publish unless the tag equals the `version` in `package.json`; the desktop workflow takes its version from `package.json` and ignores the tag's name. Pushing a `v*` tag therefore starts every channel; push one only for a version you mean to publish.

## Versions

- `package.json` holds the version; the tag is `v<version>`. The first release is `0.1.0`.
- Choose the bump from `git log --oneline v<previous>..HEAD`: `feat:` commits make a minor release, only fixes make a patch. A published npm version cannot be reused, so decide before tagging.
- `bun run desktop:sync-version` copies the version into the Tauri configuration; the desktop workflow runs it, so the commit needs only `package.json`.

## Procedure

Run these from a clean checkout of `trunk`.

### 1. Preflight

```bash
git fetch origin
git status --short --branch
git rev-list --left-right --count trunk...origin/trunk    # expect: 0	0
gh auth status
bun run typecheck
bun run test
bun run docs:check
```

Confirm the version is free:

```bash
git ls-remote --tags origin v<version>        # expect: empty
npm view omp-frond@<version> version          # expect: E404
gh release view v<version> --repo flowtender/omp-frond   # expect: release not found
```

Do not run `bun run build` locally for a release. The workflows build on clean runners, and a local production build rewrites `.next/` and breaks a running `bun run dev`.

### 2. Bump and commit

```bash
npm version <version> --no-git-tag-version
git diff -- package.json
git commit -am "Release v<version>"
```

### 3. Tag and push

```bash
git tag -a v<version> -m "v<version>"
git push origin trunk v<version>
```

Push the tag by name. `git push --tags` also publishes tags fetched from contributor forks that are not on `origin`. If you need it, compare `git tag` with `git ls-remote --tags origin` first.

### 4. Wait for the workflows

```bash
gh run list --repo flowtender/omp-frond --limit 5
gh run watch <run-id> --repo flowtender/omp-frond
```

The npm registry can take a few minutes to show a new version: `npm view omp-frond@<version> version` may return E404 after a successful publish. Poll it; never publish the same version again.

### 5. Write the notes

Take the range from the previous release tag:

```bash
git log --format='%h%x09%s%n%b' v<previous>..v<version>
git diff --stat v<previous>..v<version>
```

Write the notes from these commits and their diffs, not from memory. Notes are English and follow this template, using only the sections that have entries, in this order:

```markdown
Prepared from commits in `v<previous>..v<version>`.

### Added

- [<short-sha>] <user-visible capability>

### Improved

- [<short-sha>] <refinement of existing behavior: UX, performance, compatibility>

### Fixed

- [<short-sha>] <bug that is now corrected, and what it did>

### Adapted to SDK updates

- [<short-sha>] <change made so omp-frond works with a new `@oh-my-pi/*` version>

### Internal

- [<short-sha>] <tests, CI, dependencies, packaging, release automation>
```

- Write each bullet in the past tense, from the user's side, with backticks around commands, package names, settings and selectors. Check each name against the code.
- A bullet carries the short hash of the commit that best supports it, in square brackets so GitHub links it. Merge an implementation-only commit into the user-visible change it belongs to.
- Put the version bump in `Internal`: ``Bumped the package to `omp-frond@<version>`.``
- Use the actual previous tag; never invent a range. Do not add an `Assets` section: GitHub lists the assets.
- Write the notes to a file outside the repository (`NOTES=$(mktemp)`), so the next `git status` does not show it.

### 6. Publish the notes

The desktop workflow creates the tag's release and attaches the bundles, so set the notes once that workflow has created it:

```bash
gh release edit v<version> --repo flowtender/omp-frond --title "v<version>" --notes-file "$NOTES"
```

Never use `--generate-notes`; it bypasses the template.

### 7. Verify

```bash
gh release view v<version> --repo flowtender/omp-frond --json name,tagName,isDraft,isPrerelease,url,assets
npm view omp-frond@<version> version
npm view omp-frond dist-tags
git ls-remote --tags origin
git status --short --branch
```

Expect: the release is not a draft and lists the macOS and Windows bundles and `latest.json`; npm resolves the exact version and `latest` points at it; `git ls-remote --tags origin` shows no tag you did not mean to publish; `trunk` equals `origin/trunk`.

## Before the first release

These settings are not yet confirmed; the first tag fails or misbehaves until each holds.

- npm trusted publishing: the `omp-frond` package on npm trusts `flowtender/omp-frond`, workflow `publish-npm.yml`, environment `npm`. The repository's `npm` environment permits the job. No npm token is stored in GitHub.
- Desktop signing: the repository secrets `TAURI_SIGNING_PRIVATE_KEY` and `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` exist, and the public key in `src-tauri/tauri.conf.json` matches them.
- Release ordering: the maintainer has confirmed that `gh release edit` replaces the title and body that `tauri-apps/tauri-action` writes (`omp-desktop v<version>`, "See the assets…").

The daily SDK compatibility pull request and the upstream review issues are described in [upstream maintenance](upstream-maintenance.md#github-automation-first-time-setup); they never bump the version, tag or publish.
