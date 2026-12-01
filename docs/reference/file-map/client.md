# Browser client

Files that the reference doc [client.md](../client.md) names. Back to the [file map](../file-map.md).

```
app/layout.tsx                 Root Next.js layout that sets page metadata, PWA icons and viewport, imports global styles, and applies the saved theme before paint.
components/DelimitedTable.tsx  Renders a virtualized, scrollable table view of parsed CSV or TSV files, with a sticky header and line-number gutter.
components/FileExplorer.tsx    File tree inside sidebar.
hooks/useAudio.ts              Completion sound + browser AudioContext unlock.
hooks/useIsMobile.ts           Responsive breakpoint hook.
hooks/useKeyboardShortcuts.ts  Provides global keyboard shortcuts for stopping the agent on Esc, creating sessions with Ctrl+Alt+N, and focusing the composer on typing. (also: sidebar)
hooks/useScreenWakeLock.ts     React hook that keeps the screen on while `active` is true and the page is visible, re-requesting the lock after the browser drops it.
hooks/useViewportHeight.ts     React hook that syncs the app height to the visual viewport so the composer stays above an open mobile keyboard.
lib/chat-lazy-load.ts          Computes chat scroll position, render-window sizes, and paging limits for lazily loaded conversation history.
lib/delimited-table.ts         Client-safe parsing and layout for the file viewer's table of a `.csv` / `.tsv` file (components/DelimitedTable.tsx).
lib/extension-dialog-chime.ts  Decides when an extension dialog appearing on screen plays the attention chime.
lib/file-language.ts           HTML and Markdown also enable FileViewer's preview; templates use markup instead.
lib/file-tree-expansion.ts     How many folders' open directories the file tree keeps in page memory.
lib/file-types.ts              Maps file extensions to MIME types and size limits, letting the preview code decide how to render images, audio, video, and documents.
lib/file-upload-client.ts      Browser upload to /api/files, shared by explorer and chat drops.
lib/markdown.ts                Shared markdown helpers. (also: transcript)
lib/session-composer.ts        Builds the model, thinking level, and shimmer snapshot that a session composer shows, either restored from saved entries or read live from a running session. (also: models-and-auth)
lib/session-notifications.ts   Decides whether a finished run or a blocking extension request raises a browser notification, and what it says.
lib/sidebar-prefs.ts           Per-browser sidebar preferences: the active tab (sessions or files), the user's explicit project group expand/collapse choices, the archive view's folded projects, whether the pinned section is collapsed, whether the fi… (also: sidebar)
lib/stacked-dialog.ts          Escape and focus for dialogs that can open above another one, such as the trust dialog opened from Settings › MCP.
```
