# omp-frond architecture

omp-frond is a browser front end for the omp coding agent. It hosts agent sessions in a Bun worker process and shows them through a Next.js web app. The reasons behind each choice are in [docs/adr/](docs/adr/README.md).

## Processes

```
browser ── HTTP / SSE ──▶ Next.js web server ── authenticated loopback HTTP ──▶ SDK worker (Bun)
                          proxy.ts, app/                                          worker/main.ts, lib/rpc-manager.ts
                                ▲                                                     │
                                │ control port (bearer token)                         ▼
                          launcher (bin/)  ── spawns and supervises both ──▶   ~/.omp/agent (sessions, agent.db, config.yml)
```

- **Launcher** (`bin/omp-frond.js`, `bin/next-with-worker.js`, `bin/worker-supervisor.js`): starts the worker and the Next.js server as siblings, passes the web server the worker's port and token, and serves a loopback control port the web server uses to list and restart the local worker. `bin/tls-forwarder.js` terminates TLS in front of Next.js when HTTPS is enabled. `bin/web-auth-store.js` owns the password credential file; both the launcher and `proxy.ts` read it.
- **Web server** (`proxy.ts`, `app/`): `proxy.ts` checks the request host and the login cookie. `app/api/[...workerPath]/route.ts` relays every other `/api` request to the worker through `lib/worker-client.ts`. Routes the web server answers itself: `app/api/workers`, `app/api/web-access`, `app/api/app-update`, `app/api/updates`. It never imports the omp SDK.
- **SDK worker** (`worker/`): `worker/main.ts` listens on loopback (or on a private network for a restricted container worker), rejects requests without its bearer token and worker id, and holds a lock on the agent home so one worker owns it. `worker/api.ts` maps `/api/...` paths to the route modules under `worker/api/`. Every omp SDK call, every agent session, and every file or git operation on a project happens here.
- **Desktop shell** (`src-tauri/`): packages the web server and the worker with a bundled Bun and runs the same two processes.

Each conversation belongs to one worker, and a worker can host multiple conversations. Saved sessions resume only on their owning worker. See [worker ownership](docs/adr/0005-keep-conversation-ownership-with-shared-workers.md).

## Agent sessions

- `lib/rpc-manager.ts` keeps one `AgentSessionWrapper` per session id in `globalThis.__ompSessions`. Commands arrive through `worker/api/agent/[id]/route.ts`; events leave through the SSE route beside it, which opens `createAgentEventStream()` (`lib/agent-event-stream.ts`) and shapes each event with `lib/agent-event-wire.ts`.
- `lib/omp-runtime.ts` builds one `Settings`, `AuthStorage` and `ModelRegistry` per worker. Project settings come from `cloneForCwd()` on that shared `Settings`. A chat in a trusted project that sets its own `auth.accountPolicies` gets its own `AuthStorage` and `ModelRegistry` instead (`openSessionAuth()`), closed with the session.
- Browsing a session needs no wrapper: `lib/session-reader.ts` and `lib/session-list-scanner.ts` read the `.jsonl` transcripts directly.
- Extensions bind through omp's own `initializeExtensions()`. The browser implements `ExtensionUIContext` in `lib/rpc-manager.ts`; the `ask` tool's form is drawn from `lib/form-dialog.ts` and `components/FormDialog.tsx`.
- Project code runs only after the project is trusted (`lib/project-trust.ts`, [project trust](docs/project-trust.md)).
- The omp SDK owns MCP discovery, credentials, connections and tool registration for worker sessions. omp-frond edits native MCP configuration and serves redacted previews without resolving values or connecting. See [MCP runtime ownership](docs/adr/0006-delegate-mcp-runtime-to-omp.md).

## Browser

- `app/page.tsx` renders `components/AppShell.tsx`, which owns layout, URL state and tabs. Chat is `components/ChatWindow.tsx` and `components/ChatInput.tsx`, driven by `hooks/useAgentSession.ts`, which owns messages, the SSE connection, reconciliation and fork/branch navigation.
- The sidebar (`components/SessionSidebar.tsx`, `lib/session-tree.ts`) lists sessions by project; worktrees of one repository group under the repository (`lib/worktree.ts`).
- The reply that is streaming renders through the same transcript rows as a committed one: `components/StreamingTranscript.tsx` appends it to the messages at the index it will take, so its React keys do not change when it commits ([ADR 0004](docs/adr/0004-render-the-streaming-reply-through-the-transcript.md)).
- Per-browser preferences live in `localStorage` through `hooks/createLocalSettingsStore.ts`. Per-session composer drafts are shared across devices through `lib/session-draft-store.ts`.
- UI text comes from `lib/i18n/` ([i18n](docs/i18n.md)).

## Data ownership

| Data | Owner | Location |
| --- | --- | --- |
| Transcripts | omp | `<agent dir>/sessions/<encoded cwd>/*.jsonl` |
| Credentials | omp | `<agent dir>/agent.db` through `AuthStorage` |
| Model definitions | omp | `<agent dir>/models.yml` |
| Settings, model roles and presets, `enabledModels` | omp | `<agent dir>/config.yml`; a project's `.omp/config.yml` overrides it |
| Password lock | omp-frond | `<agent dir>/omp-frond-auth.json` (scrypt digest) |
| Project trust decisions | omp-frond | `<agent dir>/omp-frond-project-decisions.json` |
| Models already shown | omp-frond | `<agent dir>/omp-frond-seen-models.json` |
| Worker ownership lock | omp-frond | `<agent dir>/omp-frond-worker.lock` |

## Boundaries

- File access: `/api/files` serves only allowed roots (`lib/file-access.ts`): session cwds, their project roots, and roots registered when a location becomes browsable. A worker started with `OMP_FROND_WORKER_WORKSPACE` serves only that directory.
- Request security: `lib/request-security.ts` applies the host allow-list and cross-site checks to every `/api` request, in `proxy.ts` and again in the relay.
- The worker control channel is never a browser endpoint.
- Subprocess environments for project commands are sanitized ([ADR 0001](docs/adr/0001-isolate-project-command-environments.md)).

## Code map

Per-file purposes are in the [file map](docs/reference/file-map.md).

| Directory | Contents |
| --- | --- |
| `app/` | Next.js pages, the web server's own API routes, global CSS |
| `worker/` | the SDK worker: server, route table, route modules |
| `lib/` | server and client logic, one concern per file; `lib/rpc-manager.ts` is the worker's session core, `lib/types.ts` and `lib/api-types.ts` hold the wire types |
| `components/` | React components |
| `hooks/` | React hooks and local-storage settings stores |
| `bin/` | launcher, supervisor, password store, TLS forwarder (CommonJS, loaded before the app) |
| `scripts/` | build, release, desktop staging and documentation checks |
| `docs/` | user guides, reference, maintenance notes, ADRs |

## Decisions

- [Project command environments](docs/adr/0001-isolate-project-command-environments.md)
- [Enabled-model switches](docs/adr/0002-edit-enabled-models-with-minimal-pattern-edits.md)
- [Gating project code before the agent starts](docs/adr/0003-gate-project-code-before-agent-start.md)
- [Streaming reply rendering](docs/adr/0004-render-the-streaming-reply-through-the-transcript.md)
- [Worker ownership](docs/adr/0005-keep-conversation-ownership-with-shared-workers.md)
- [MCP runtime ownership](docs/adr/0006-delegate-mcp-runtime-to-omp.md)
