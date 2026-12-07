# Browser client

Files that the reference doc [client.md](../client.md) names. Back to the [file map](../file-map.md).

```
app/layout.tsx                  Root Next.js layout that sets page metadata, PWA icons and viewport, imports global styles, and applies the saved theme before paint.
components/DelimitedTable.tsx   Renders a virtualized, scrollable table view of parsed CSV or TSV files, with a sticky header and line-number gutter.
components/FileExplorer.tsx     File tree inside sidebar.
hooks/useAudio.ts               Completion sound + browser AudioContext unlock.
hooks/useIsMobile.ts            Responsive breakpoint hook.
hooks/useKeyboardShortcuts.ts   Provides global keyboard shortcuts for stopping the agent on Esc, creating sessions with Ctrl+Alt+N, and focusing the composer on typing. (also: sidebar)
hooks/useScreenWakeLock.ts      React hook that keeps the screen on while `active` is true and the page is visible, re-requesting the lock after the browser drops it.
hooks/useViewportHeight.ts      React hook that syncs the app height to the visual viewport so the composer stays above an open mobile keyboard.
lib/chat-lazy-load.ts           Computes chat scroll position, render-window sizes, and paging limits for lazily loaded conversation history. (also: transcript)
lib/composer-controls-fit.ts    Decides how far the composer's controls row shortens for the width it has.
lib/delimited-table.ts          Client-safe parsing and layout for the file viewer's table of a `.csv` / `.tsv` file (components/DelimitedTable.tsx).
lib/extension-dialog-chime.ts   Decides when an extension dialog appearing on screen plays the attention chime.
lib/file-language.ts            HTML and Markdown also enable FileViewer's preview; templates use markup instead.
lib/file-tree-expansion.ts      How many folders' open directories the file tree keeps in page memory.
lib/file-types.ts               Maps file extensions to MIME types and size limits, letting the preview code decide how to render images, audio, video, and documents.
lib/file-upload-client.ts       Browser upload to /api/files, shared by explorer and chat drops.
lib/markdown.ts                 Shared markdown helpers. (also: transcript)
lib/scroll-follow.ts            Glides a scroll container toward where a streaming tail should rest, with a critically damped spring. (also: transcript)
lib/session-composer.ts         Builds the model, thinking level, and shimmer snapshot that a session composer shows, either restored from saved entries or read live from a running session. (also: models-and-auth)
lib/session-notifications.ts    Decides whether a finished run or a blocking extension request raises a browser notification, and what it says.
lib/session-slash-command.ts    Tells which of omp's `/session` forms the browser answers itself: the stats panel, the delete confirmation, or none (omp's text handler runs).
lib/settings-navigation.ts      Persists each settings section's last-chosen item in browser storage, keyed per project, so the settings page reopens where the user left off.
lib/sidebar-prefs.ts            Per-browser sidebar preferences: the active tab (sessions or files), the user's explicit project group expand/collapse choices, the archive view's folded projects, whether the pinned section is collapsed, whether the fi… (also: sidebar)
lib/slash-arguments.ts          Reads the slash command typed in the composer and says what its arguments look like: the hint, subcommands still possible, and the subcommand already chosen.
lib/slash-command-streaming.ts  Names of the built-in slash commands the composer runs at once while a response streams.
lib/slash-dispositions.ts       Classifies every omp builtin slash command as run by omp, replaced by a frond UI, or refused as not implemented.
lib/stacked-dialog.ts           Escape and focus for dialogs that can open above another one, such as the trust dialog opened from Settings › MCP.
```

## Related by imports

No reference doc names these files, but most of the files they import or that import them are named above.

```
components/AuthSessionGuard.tsx    A client component that polls the session endpoint and redirects expired users to the login page with a return path.
components/DismissButton.tsx       Close button for an inline error or result notice.
components/FileIcons.tsx           File icon helpers.
components/FileViewer.tsx          File content in a tab.
components/ModelOptionList.tsx     A provider-grouped list of models with each provider's subscription usage, a filter box and a save-as-default star, for popups that pick a model.
components/PwaRegistration.tsx     Registers the service worker, which caches assets in production builds and nothing in development.
components/SidebarMenu.tsx         A portaled popup menu component for the session sidebar that renders as a desktop dropdown or a phone bottom sheet, with item lists, an optional filter field, and keyboard shortcuts.
components/SlashArgumentPanel.tsx  Popup above the composer that shows the arguments of the slash command being typed: its hint, whether it takes any, and subcommands to pick.
hooks/useDragDrop.ts               Shared drag/drop state.
lib/chat-phase-label.ts            Produces the status line shown during an agent turn, choosing a translated label from the current phase and tool activity, with compaction taking precedence.
lib/file-fuzzy.ts                  Pure helpers for the chat input's @ file autocomplete.
lib/search-tree.ts                 Converts flat search-result file paths into a sorted, deduplicated directory tree for displaying results.
lib/text-preview.ts                Reads a UTF-8-safe chunk of a text file at a given offset for the file preview endpoint, trimming any split multibyte character.
lib/theme.ts                       The browser only chooses light, dark, or the system's scheme; omp's `theme.light` / `theme.dark` settings choose the palette painted for each (`lib/omp-theme.ts`).
```
