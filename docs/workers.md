# SDK workers

The Bun worker process hosts every agent session and every omp SDK call. The Next.js web server relays `/api` requests to it. See [architecture](../architecture.md) for how the processes fit together.

## Local worker

The launcher starts the worker and the web server as siblings. On Unix, `SIGHUP` to the launcher replaces only the web server; quitting the launcher stops both.

The control channel is authenticated TCP between the web server and the worker, not between the browser and the worker. A local worker binds loopback. A container worker uses a private network with no published control port. Cross-host deployment is not supported. A restricted worker requires explicit network and provider credential configuration, independent of the user's host agent home.

The launcher also listens on a loopback port behind a bearer token that only the web server's environment carries (`OMP_FROND_LAUNCHER_PORT`, `OMP_FROND_LAUNCHER_TOKEN`). The new-session bar's worker picker uses it through `/api/workers`: its restart button stops the local worker and starts it again on the same port and token, so changed tools or a rebuilt worker take effect without restarting the web server. While a session on the worker is running, `POST /api/workers/local/restart` answers 409 `{ busy: true }` until the request repeats with `{ "force": true }`.

## Conversations and workers

Each conversation belongs to one worker, and a worker can host multiple conversations. A browser tab follows the worker of the conversation it opens; two tabs on the same conversation attach to the same runtime. Selecting another conversation does not move either transcript. The sidebar selects a worker for new conversations. Saved sessions resume only on their owning worker.

## Agent home

The local worker uses the SDK's normal agent home so the OMP CLI can still browse its transcripts and configuration. Only one frond worker may own an agent home at a time.

## External worker

A worker supplied through `OMP_FROND_WORKER_*` is supervised by the operator, not by the launcher: the launcher neither starts nor restarts it, and leaves it running on exit. To run one, start `bun worker/main.ts` with an absolute `PI_CODING_AGENT_DIR`, `OMP_FROND_WORKER_ID`, and `OMP_FROND_WORKER_TOKEN_FILE`, the absolute path of a file holding a 32-byte lowercase hex token. The worker takes the token from a file because omp's bash shell inherits the worker's environment, so a token in an environment variable would reach every agent command. Give the web launcher the same worker ID and the bound `OMP_FROND_WORKER_PORT`, and the token itself as `OMP_FROND_WORKER_TOKEN`. The control port is never a browser endpoint.

## Build notes

Development uses Turbopack with worker-thread loaders under Bun. Production builds use webpack.

The desktop payload contains copies of the worker and web server sources. The root TypeScript check excludes those copies so it checks each source once, while still checking the generated Next route types.
