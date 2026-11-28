---
name: github-release
description: "Use for GitHub release prep, create, publish, or update in omp-frond, including versioned tags"
---

# GitHub Release

`docs/release.md` is the only description of how omp-frond is released: the channels, version choice, procedure, notes template and the settings to confirm first. Read it and follow it.

When you act on a release:

- Do not push a `v*` tag, run `gh release create` or `gh release edit`, or publish anything unless the user asked for that step. A tag starts the npm and desktop workflows.
- Use the version in `package.json`; never invent a version or overwrite an existing release.
- Derive each release-note bullet from the commit and its diff.
- Report the release URL, the tag, the commit range, the checks you ran, and each step you skipped. Claim a tag push, npm publication or desktop build only if its command or workflow succeeded.
