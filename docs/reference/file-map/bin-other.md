# bin: other

Files that no reference doc names, grouped by directory and filename prefix. Back to the [file map](../file-map.md).

```
bin/omp-frond-options.js  Parses the launcher's command line and environment into port, hostname, password and TLS options, and holds the help text.
bin/prepare-terminal.js   Sets the executable bits on node-pty's macOS spawn-helper binaries at install time.
bin/runtime.js            Checks Node and Bun versions, locates the Bun executable, and exempts loopback addresses from proxies.
bin/tls-forwarder.js      Terminates HTTPS on the public listener and forwards requests and upgrades to a loopback-only `next start`.
```
