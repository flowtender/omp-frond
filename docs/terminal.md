# Workspace Terminals

The Explorer terminal action opens or focuses a terminal for its selected cwd
in the right panel's existing tab bar. Each terminal tab keeps the cwd it was
created with. Files still mount only their active viewer; terminal panels stay
mounted behind inactive tabs, hidden panels, and session or project switches.

## Lifecycle

- Each new tab generates a random terminal ID before creation. Creation with
  the same ID and cwd is idempotent, including React Strict Mode's repeated
  effects. An existing ID cannot be reused for another cwd.
- `sessionStorage` retains terminal IDs, cwds, and the active terminal layout
  across refresh. Restored tabs first check the existing server instance and
  never silently start replacement processes after expiry or server restart.
- A new PTY gets a 120-second connection lease. Subscribing cancels expiry;
  the last subscriber leaving starts a new 120-second grace period. This also
  collects creations that never establish their initial connection.
- Hiding a panel, switching tabs, and unmounting a component only disconnect
  clients. Explicitly terminating a tab waits for creation and in-flight input
  before deleting the PTY. Restart waits for termination before creating a new
  ID. Failed termination leaves the tab available to retry.
- A shell exit closes the SSE stream and retains its output and exit code in
  the browser. Unobserved server records expire after the same grace period.
- Explicit termination and expiry signal the shell, escalating to SIGKILL after
  two seconds if it ignores SIGHUP. Server shutdown force-kills shells immediately.

## Transport

Output events carry a monotonically increasing UTF-16 offset in SSE `id`.
Reconnections use `Last-Event-ID` (or `after` on an explicit reconnect) and send
only the missing suffix. The server keeps at most 128 KiB of UTF-16 code units;
an older cursor triggers a terminal reset and bounded history replay. This is
bounded output history, not a serialized full-screen terminal snapshot. Slow
SSE consumers are disconnected once their response queue fills.

On restored tabs and reconnects, xterm's asynchronous rendering of the first
output snapshot suppresses input, including replies to device and cursor queries
already present in history. Keystrokes during that brief rendering are dropped
too. The first connection to a newly created shell is different: its startup
queries have not been answered yet, so replies are forwarded normally. Live
output after a snapshot is also answered normally.

Input and resizes are serialized. Pending adjacent input is batched so remote
connections do not require one round trip per keystroke; large pastes are split
without splitting Unicode characters. Failed input is not retried because its
delivery may be ambiguous. Reconnect attaches to the same process with a fresh
writer; restart explicitly replaces the process.

On Linux, the Bun worker uses Bun's native PTY rather than `node-pty`'s Node
TTY stream. On macOS and Windows, the worker still uses `node-pty`
`1.2.0-beta.15`, loaded when a terminal is created. `bin/prepare-terminal.js`
repairs the macOS spawn-helper executable bits during installation. Empty or
non-JSON API errors show the HTTP status and direct users to the server log.

If a native binary cannot load, run
`npm rebuild node-pty --build-from-source --ignore-scripts=false --foreground-scripts` from the
installation directory (for npx, the cache directory containing `node_modules`).
On Debian/Ubuntu, install `python3` and `build-essential` first. This forces a
source build instead of reusing a missing or incompatible prebuilt binary.
Restart omp-frond after repair.

## Touch extra keys

- `TerminalPanel` shows `TerminalExtraKeys` as the panel's last grid row when `useTerminalExtraKeysVisible()` is true: a `(pointer: coarse)` device in portrait. Because the soft keyboard makes the viewport wider than tall, portrait comes from `screen.orientation.type`, then `window.orientation`, and only then from `innerHeight >= innerWidth`. The terminal grid row sits above the keys, so xterm's `ResizeObserver` refits above them.
- `TERMINAL_EXTRA_KEY_ROWS` in `lib/terminal-extra-keys.ts` defines two rows: `ESC / - HOME ↑ END PGUP` and `TAB CTRL ALT ← ↓ → PGDN`. The left and right keys show `↓` and `↑` rotated 90°, since the font's latin subset has `↑` and `↓` but no `←` or `→`.
- The buttons call `preventDefault()` on pointer and mouse down, so the hidden xterm textarea keeps focus and the soft keyboard stays open. Arrow, Page Up and Page Down keys repeat after 400 ms at 50 ms intervals while pressed. `html[data-keyboard-open]` removes the row's safe-area bottom padding.
- `terminalExtraKeySequence()` turns a key into an escape sequence, using xterm's `applicationCursorKeysMode` for unmodified arrows, Home and End. `TerminalPanel` sends the sequence with `terminal.input(sequence, true)`, the path `onData` takes for typed input, so the same connection and `disableStdin` checks apply.
- CTRL and ALT are one-shot: a tap arms the modifier, and the next extra key or the next single character typed on the soft keyboard consumes it (`applyTerminalModifiers()` in the `onData` handler).

## Theme and font size

- The sun or moon button in the terminal header switches the terminals between dark (default) and light, apart from the app theme. `lib/terminal-theme.ts` stores the choice in `localStorage` under `pi-web:terminal-theme`; `useTerminalTheme()` shares it among all open terminals and applies another tab's choice on the `storage` event.
- A change sets `terminal.options.theme` on the live xterm instead of recreating it, so the shell and its event stream continue. `.terminal-panel[data-terminal-theme="light"]` overrides the panel's `--terminal-*` CSS variables in `app/globals.css`; `--terminal-bg` must equal the `background` of each palette in `TERMINAL_XTERM_THEMES`.
- The terminal has no font-size setting. `terminalFontSize()` in `hooks/useChatAppearance.ts` derives it from the chat font size: the chat size minus the chat default plus `TERMINAL_FONT_SIZE_DEFAULT` (13). The chat range of 12 to 24 px gives 11 to 23 px. A change sets `terminal.options.fontSize` on the live xterm and calls `fitAndResize`; the refit's `onResize` sends the new columns and rows to the PTY, as a window resize does.

## Environment

The shell inherits the worker's environment

- without `PORT`, `NODE_ENV`, `NEXT_*` and `OMP_FROND_PASSWORD`
- plus `TERM=xterm-256color`, `COLORTERM=truecolor`, and `LANG=C.UTF-8` when the host sets no locale.

The sanitizing is `sanitizeProjectCommandEnvironment()` in `bin/child-environment.js`; see [ADR 0001](adr/0001-isolate-project-command-environments.md).

## Verification

Run `bun run test lib/terminal-manager.test.mjs` for PTY lifecycle, leases, and
SSE output cursors.
