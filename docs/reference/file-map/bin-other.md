# bin: other

Files that no reference doc names, grouped by directory and filename prefix. Back to the [file map](../file-map.md).

```
bin/next-with-worker.js   Runs `next` under the worker supervisor; `next dev` first waits for the previous SDK worker to release its agent-home lock.
bin/omp-frond-options.js  Parses the launcher's command line and environment into port, hostname, password and TLS options, and holds the help text.
bin/omp-frond.js          Launches omp-frond: checks the runtime versions, handles the web password, then supervises the SDK worker and `next start`.
bin/password-prompt.js    Terminal password entry for `omp-frond --authenticated` and `--reset-password`.
bin/prepare-terminal.js   Sets the executable bits on node-pty's macOS spawn-helper binaries at install time.
bin/runtime.js            Checks Node and Bun versions, locates the Bun executable, and exempts loopback addresses from proxies.
bin/tls-forwarder.js      Terminates HTTPS on the public listener and forwards requests and upgrades to a loopback-only `next start`.
bin/worker-supervisor.js  Starts, restarts and stops the local SDK worker and the web server, and serves the loopback control API the web server uses.
```
