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
into `OMP_FROND_DIST_DIR` and never touches the dev `.next/`.

### Checking the UI in a browser without the password lock

The dev server on 30141 uses the real agent dir, so it is usually locked
(`omp-frond-auth.json`). For a visual check, run a second dev server on a throwaway
agent dir; it starts unlocked and leaves the real agent dir alone:

```bash
AGENT_DIR=$(mktemp -d /tmp/omp-frond-verify.XXXXXX)/agent && mkdir "$AGENT_DIR"
NODE_ENV=development PI_CODING_AGENT_DIR="$AGENT_DIR" OMP_FROND_DIST_DIR=.next-verify \
  bun bin/next-with-worker.js dev --turbopack -H 127.0.0.1 -p 30142
```

- `PI_CODING_AGENT_DIR` moves both omp's agent dir and the password store
  (`bin/web-auth-store.js`). The empty dir means default settings: no sessions,
  no providers, omp's default `theme.light`/`theme.dark`.
- omp's plugin tree and marketplace registry (`~/.omp/plugins`, `~/.omp/marketplaces.json`)
  follow `HOME`, not `PI_CODING_AGENT_DIR`. To show plugins, start the server with `HOME` set
  to a directory in the temp dir and seed it there, never under the real home.
- `OMP_FROND_DIST_DIR=.next-verify` keeps it off the main server's `.next/`. It is
  gitignored, and its `tsconfig.json` includes are already present, so Next does not
  rewrite that file. Use this name: another one makes Next add new includes there.
- A shell started by a running omp-frond inherits `OMP_FROND_WORKER_ID`, `OMP_FROND_WORKER_PORT`,
  `OMP_FROND_WORKER_TOKEN_FILE` and `OMP_FROND_LOCAL_WORKER`, and the launcher then refuses to start
  ("An external worker requires …"). Prefix the command with `env -u` for each of them.
- `NODE_ENV=development` is required when the shell exports `NODE_ENV=production`:
  `next dev` then fails every CSS file with "Module parse failed: Unexpected character '@'".
- In dev, the Next "Compiling…" badge sits over the sidebar's Settings button and
  blocks clicks there; focus the button and press Enter instead.
- Stop the server by its own PID (or `o2ctl services stop <name>`) and `rm -rf` the temp dir
  afterwards. Never `pkill -f` by pattern: it also matches the dev server on 30141 and the
  omp-frond the agent itself runs in.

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
| `architecture.md` | the current target architecture only: processes, data ownership, boundaries |
| `docs/adr/` | one decision per file with its reasons; index in `docs/adr/README.md` |
| `docs/reference/` | verified behavior per area of the code, naming the files and symbols that own it |
| `docs/reference/file-map.md`, `docs/reference/file-map/` | an index of areas and one page per area listing its source files, generated from the file headers and the paths the reference docs name |
| `docs/*.md` | user and operator guides and maintenance notes |
| `CONTEXT.md` | glossary of domain terms |
| `AGENTS.md` | commands, environment traps and these rules; each trap is at most three lines and points to its home |

### Finding code

Read `docs/reference/file-map.md` for the area that fits the feature, route or noun you need, then its page under `docs/reference/file-map/` and the files it names. Or search every page (`grep -ri "prompt cache" docs/reference/file-map/`). A page lists the files its reference doc names, then under "Related by imports" files no doc names whose imports mostly connect them to those; a file that fits no doc is grouped by directory and filename prefix.

### File headers

Every `.ts`, `.tsx` and `.js` file under `app/`, `worker/`, `bin/`, `lib/`, `components/` and `hooks/` (tests and `.d.ts` excepted) opens with a `/** … */` comment above its imports and after any `"use client"` or `"use strict"`. Its first sentence:

- says what the file holds or does, in at most 20 words, with a specific verb (not "handles", "manages" or "utilities");
- omits the file name, history, line and issue numbers, and, for routes, the HTTP methods (the map reads them from the exports).

Caveats and design reasons follow in later sentences or sit beside the code they explain. Rewrite the header in the same change that alters what the file is for. Run `bun run docs:map` after adding, renaming or deleting a file, rewording a header, or editing a reference doc that names source files; never edit the file map by hand or keep a separate list of descriptions.

### Writing docs

1. A change that alters documented behavior updates that document in the same change. Search `architecture.md` and `docs/reference/` for the routes, files and symbols you touched.
2. A decision with trade-offs gets an ADR (follow the `architecture-decisions` skill), and `architecture.md` changes to the new target in the same change. Rationale, rejected options and dates stay out of `architecture.md` and `docs/reference/`.
3. `architecture.md` and `docs/reference/` name files and symbols, never line or issue numbers. Debugging steps and rejected attempts go in commit messages.
4. Delete a note no one has checked against the code; if it needs re-investigating, ask the user, or open a GitHub issue.
5. Each sentence names who acted, the concrete action, what it acted on and where, with specific verbs and evidence cited by location.
6. Link every file under `docs/` from `docs/README.md` and every ADR from `docs/adr/README.md`.

### Checks

Run `bun run docs:check` after editing markdown or adding, renaming or deleting source files, and fix what it reports. It checks links and heading anchors, orphaned docs, the ADR index, that the paths, `globalThis.__` symbols and scripts named in the current docs exist, and that every source file has a header and the file map is current. It is separate from `bun run lint`.

## Traps

- **Session registry on `globalThis`** (`__ompSessions`): a module-level `Map` does not survive Next.js hot reload. See [sessions](docs/reference/sessions.md).
- **Fork** never calls `AgentSession.fork()`; it copies through a separate `SessionManager`. See [sessions](docs/reference/sessions.md).
- **`SessionManager.open()`, `forkFrom()`, `continueRecent()`, `setSessionName()`, `newSession()` and `flush()` are async.** Await them.
- **Credentials or `models.yml` change:** call `refreshOmpRuntime()` and `invalidateModelsCache()`; they refresh the shared registry in place, so live sessions keep working. Plugin changes call `clearPluginCaches(cwd)` (`lib/omp-plugins.ts`). See [models and auth](docs/reference/models-and-auth.md).
- **`enabledModels` patterns** are never compared as strings; `lib/model-scope.ts` resolves them through the SDK. See [models and auth](docs/reference/models-and-auth.md).
- **Extensions** bind through omp's `initializeExtensions()`; do not reimplement its action set. See [sessions](docs/reference/sessions.md).
- **Root agent ids:** every chat registers as `rootAgentId(sessionId)`, never omp's `MAIN_AGENT_ID`, or subagents' IRC reaches the newest chat. See [subagents](docs/reference/subagents.md#agent-ids-and-irc).
- **The `ask` tool** ships a parsed form shape to the browser, never raw HTML. See [extensions and tools](docs/reference/extensions-and-tools.md).
- **`proxy.ts` and `app/`** must not import the omp SDK, and `bin/web-auth-store.js` stays CommonJS with `bin/web-auth-store.d.ts` in step. See [server](docs/reference/server.md).
- **API-key endpoints** never return the raw key.
- **Client code** never contains a RegExp lookbehind (`(?<=`, `(?<!`); Safari 16.2 cannot parse it. See [client](docs/reference/client.md).
- **`pi` identifiers** (`.pi` paths, the `pi-web:session-row-contextmenu` event, `globalThis.__piSessions`, SDK imports) are not renamed mechanically: some are compatibility contracts. Check the route and the SDK adapter first.
- **SDK-facing behavior** (tools, extensions, subagents, MCP, trust, event lifecycles) is checked against the pinned `@oh-my-pi/*` source in `node_modules`; an inherited pi note or comment is not evidence. See [SDK upgrades](docs/upstream-maintenance.md).
- **`isPathWithinRoots()`** (`lib/path-security.ts`) is the only containment check behind file access; do not add a second one. See [server](docs/reference/server.md).
- **omp's plugin tree and marketplace registry** (`~/.omp/plugins`, `~/.omp/marketplaces.json`) follow `HOME`, which Bun caches at startup, so a test that writes them runs in a child bun under a fixture home: `enterFixtureHome()` in `scripts/test-fixture-home.mjs`. Never `rm` them from a test without it.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->
