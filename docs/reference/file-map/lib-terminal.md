# lib: terminal-*

Files that no reference doc names, grouped by directory and filename prefix. Back to the [file map](../file-map.md).

```
lib/terminal-client.ts      Browser side of /api/terminal (create, input, SSE).
lib/terminal-extra-keys.ts  Defines the extra-key bar layout and converts on-screen terminal key presses, with Ctrl and Alt modifiers, into the escape sequences a shell expects.
lib/terminal-input.ts       Converts browser keyboard events into terminal byte sequences and wraps pasted text in bracketed-paste markers for terminal emulators.
lib/terminal-manager.ts     Server-side PTY sessions with connection leases.
```
