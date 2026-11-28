# omp-frond - Development Notes

## Quick Start

```bash
bun install
bun run dev   # port 30141
```

Typecheck: `bun run typecheck`
Lint: `bun run lint`
Tests: `bun run test`
Docs: `bun run docs:check` (see Documentation below)
**Never run `bun run build` during dev** — pollutes `.next/` and breaks `bun run dev`.
Exception: `bun run desktop:build` (via `scripts/stage-desktop.mjs`) is safe — it builds
into `src-tauri/server/.next` through `OMP_FROND_DIST_DIR` and never touches the dev `.next/`.

### Checking the UI in a browser without the password lock

The dev server on 30141 uses the real agent dir, so it is usually locked
(`omp-frond-auth.json`). For a visual check, run a second dev server on a throwaway
agent dir; it starts unlocked and never touches the real config:

```bash
AGENT_DIR=$(mktemp -d /tmp/omp-frond-verify.XXXXXX)/agent && mkdir "$AGENT_DIR"
NODE_ENV=development PI_CODING_AGENT_DIR="$AGENT_DIR" OMP_FROND_DIST_DIR=.next-verify \
  bun bin/next-with-worker.js dev --turbopack -H 127.0.0.1 -p 30142
```

- `PI_CODING_AGENT_DIR` moves both omp's agent dir and the password store
  (`bin/web-auth-store.js`). The empty dir means default settings: no sessions,
  no providers, omp's default `theme.light`/`theme.dark`.
- `OMP_FROND_DIST_DIR=.next-verify` keeps it off the main server's `.next/`. It is
  gitignored, and its `tsconfig.json` includes are already present, so Next does not
  rewrite that file. Use this name: another one makes Next add new includes there.
- `NODE_ENV=development` is required when the shell exports `NODE_ENV=production`:
  `next dev` then fails every CSS file with "Module parse failed: Unexpected character '@'".
- In dev, the Next "Compiling…" badge sits over the sidebar's Settings button and
  blocks clicks there; focus the button and press Enter instead.
- Stop the server and `rm -rf` the temp dir afterwards.

### Everything runs on Bun

`@oh-my-pi/pi-*` is published as **TypeScript sources** and imports `bun:sqlite`,
so Node cannot load it at all (`ERR_UNSUPPORTED_NODE_MODULES_TYPE_STRIPPING`).
The server half of omp-frond therefore only runs on Bun; `bin/omp-frond.js` finds a
Bun binary and re-executes `next start` through it.

Two consequences worth remembering:

- `next.config.ts` externalizes **every** `@oh-my-pi/*` request as an ESM
  `import`, not `commonjs`. The SDK's `exports` map declares only an `import`
  condition, so a `require()` of it cannot resolve — that is what
  "Cannot find module '@oh-my-pi/pi-coding-agent'" during *Collecting page data*
  means. `serverExternalPackages` alone is not sufficient: it misses the SDK's
  own transitive entry points.
- `bun test`, not `node --test`. The test files are `node:test`-based and Bun
  runs them; Node cannot import the SDK the tests exercise.
- `bun run test` runs `bun test --parallel`, which gives every file a fresh
  global. Under plain `bun test` all files share one process, and the SDK's
  agent dir (frozen at first load), the omp runtime and the allowed-roots
  caches leak from file to file. bunfig has no switch for that, hence the
  script. `bunfig.toml` preloads `scripts/test-preload.mjs`, which points
  `PI_CODING_AGENT_DIR` at a throwaway directory so no test touches the real
  `~/.omp/agent`. The project's `.omp/config.yml` adds a bash-interceptor rule
  that refuses `bun test` and points agents at `bun run test`.

## Architecture

`architecture.md` describes the processes (launcher, Next.js web server, Bun SDK worker), data ownership and the code map. `CONTEXT.md` defines the domain terms used in code and docs.

## Documentation

Each kind of fact has one home. Link to it; do not copy it.

| File | Holds |
| --- | --- |
| `architecture.md` | the current target architecture only: processes, data ownership, boundaries, code map |
| `docs/adr/` | one decision per file with its reasons; index in `docs/adr/README.md` |
| `docs/reference/` | verified behavior per area of the code, naming the files and symbols that own it; `file-map.md` is generated from the source headers |
| `docs/*.md` | user and operator guides (authentication, HTTPS, Docker, terminal, worktrees, project trust, i18n) and maintenance notes |
| `CONTEXT.md` | glossary of domain terms |
| `AGENTS.md` | commands, environment traps, and these rules; each trap is at most three lines and points to its home |

Rules:

1. A change that alters documented behavior updates that document in the same change. Before finishing, search `architecture.md` and `docs/reference/` for the routes, files and symbols you touched.
2. A decision with trade-offs gets an ADR (follow the `architecture-decisions` skill), and `architecture.md` changes to the new target in the same change. Rationale, rejected options and dates stay out of `architecture.md` and `docs/reference/`.
3. `docs/reference/` and `architecture.md` name files and symbols, never line numbers or issue numbers. Debugging steps and rejected attempts go in commit messages.
4. A note that no one has checked against the code is deleted, not kept behind a disclaimer. If it needs re-investigating, open an issue on GitHub.
5. Every file under `docs/` is linked from `docs/README.md`; every ADR is listed in `docs/adr/README.md`.
6. Each sentence names who acted, the concrete action, what it acted on and where. Use specific verbs instead of slang or umbrella words, and cite evidence by location.
7. Run `bun run docs:check` after editing any markdown file and fix everything it reports. It checks relative links and heading anchors, orphaned docs, the ADR index, and that the paths, `globalThis.__` symbols and `bun run` scripts named in `AGENTS.md`, `architecture.md`, `CONTEXT.md` and `docs/reference/` exist. It is separate from `bun run lint`.
8. Every `.ts` and `.tsx` file under `app/`, `worker/`, `lib/`, `components/` and `hooks/` (tests excepted) opens with a one-sentence `/** … */` header comment, above its imports and after any `"use client"` line. It states what the file is for in a concrete sentence of at most 20 words: the thing it holds or does, and for whom, with a specific verb (not "handles", "manages" or "utilities"), no file name, no history, no line or issue numbers. For a route file, leave the HTTP methods out; the map reads them from the exports. Anything longer (design reasons, caveats) goes after the first sentence in the same comment or beside the code it explains. When a change alters what a file is for, rewrite its header in the same change.
9. `docs/reference/file-map.md` is generated from those headers by `bun run docs:map`; never edit it by hand and never keep a separate list of descriptions. Use it to find where something lives: search it for the feature, route or noun you are after (for example `grep -i "prompt cache" docs/reference/file-map.md`), then read the files it names. After adding, renaming or deleting a source file, or rewording a header, run `bun run docs:map`. `bun run docs:check` fails on a file without a header and on a stale map.

## Traps

- **Session registry on `globalThis`** (`__ompSessions`): a module-level `Map` does not survive Next.js hot reload. See [sessions](docs/reference/sessions.md).
- **Fork** never calls `AgentSession.fork()`; it copies through a separate `SessionManager`. See [sessions](docs/reference/sessions.md).
- **`SessionManager.open()`, `forkFrom()`, `continueRecent()`, `setSessionName()`, `newSession()` and `flush()` are async.** Await them.
- **Credentials or `models.yml` change:** call `refreshOmpRuntime()` and `invalidateModelsCache()`. `invalidateOmpRuntime()` strands live sessions on the old registry; use it only for plugin changes. See [models and auth](docs/reference/models-and-auth.md).
- **`enabledModels` patterns** are never compared as strings; `lib/model-scope.ts` resolves them through the SDK. See [models and auth](docs/reference/models-and-auth.md).
- **Extensions** bind through omp's `initializeExtensions()`; do not reimplement its action set. See [sessions](docs/reference/sessions.md).
- **The `ask` tool** ships a parsed form shape to the browser, never raw HTML. See [extensions and tools](docs/reference/extensions-and-tools.md).
- **`proxy.ts` and `app/`** must not import the omp SDK, and `bin/web-auth-store.js` stays CommonJS with `bin/web-auth-store.d.ts` in step. See [server](docs/reference/server.md).
- **API-key endpoints** never return the raw key.
- **Client code** never contains a RegExp lookbehind (`(?<=`, `(?<!`); Safari 16.2 cannot parse it. See [client](docs/reference/client.md).
- **`pi` identifiers** (`.pi` paths, `pi-web:` persisted ids, `globalThis.__piSessions`, SDK imports) are not renamed mechanically: some are compatibility contracts. Check the route and the SDK adapter first.

## choosing when to use gitnexus

for a local change with known callers, use the language server for definitions, references, and renames. verify the affected behavior with focused tests. a graph query is not a prerequisite to editing or committing.

use the gitnexus cli when tracing an unfamiliar flow across components, changing a shared contract, or planning a refactor whose callers are unclear. from the repo root, use `gitnexus list` to confirm the checkout and `gitnexus status` to check index freshness. use `gitnexus query` to find flows and `gitnexus impact` to find callers worth inspecting; confirm the relevant paths in source. a high risk rating is a reason to inspect those paths, not a verdict on the proposed change. zero callers or an unknown rating is not proof that nothing depends on a symbol.

this project policy takes precedence over workflow rules in generated gitnexus notes and skills. refresh the index with `node .gitnexus/run.cjs analyze --index-only` unless you intend to regenerate those files.

<!-- gitnexus:start -->
# GitNexus — Code Intelligence

This project is indexed by GitNexus as **omp-frond**.

> Index stale? Run `node .gitnexus/run.cjs analyze --index-only` from the project root — it auto-selects an available runner. No `.gitnexus/run.cjs` yet? Bootstrap with `npx`, `bunx`, or `pnpm dlx` — e.g. `bunx gitnexus@latest analyze` (npm 11 npx crash; #1939).

## Resources

| Resource | Use for |
| --- | --- |
| `gitnexus://repo/omp-frond/context` | Codebase overview, check index freshness |
| `gitnexus://repo/omp-frond/clusters` | All functional areas |
| `gitnexus://repo/omp-frond/processes` | All execution flows |
| `gitnexus://repo/omp-frond/process/{name}` | Step-by-step execution trace |

## CLI

| Task | Read this skill file |
| --- | --- |
| Understand architecture / "How does X work?" | `.claude/skills/gitnexus-exploring/SKILL.md` |
| Blast radius / "What breaks if I change X?" | `.claude/skills/gitnexus-impact-analysis/SKILL.md` |
| Trace bugs / "Why is X failing?" | `.claude/skills/gitnexus-debugging/SKILL.md` |
| Rename / extract / split / refactor | `.claude/skills/gitnexus-refactoring/SKILL.md` |
| Tools, resources, schema reference | `.claude/skills/gitnexus-guide/SKILL.md` |
| Index, status, clean, wiki CLI commands | `.claude/skills/gitnexus-cli/SKILL.md` |

<!-- gitnexus:end -->

<!-- BEGIN:nextjs-agent-rules -->

# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
