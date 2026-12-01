# Browser client

Audio, old-Safari compatibility and theming.

## Completion sound
- `hooks/useAudio.ts` stores the toggle in `localStorage` as `omp-sound-enabled` and reuses one `AudioContext`.
- Browser autoplay policy means sound must be unlocked from a user gesture; `ChatInput` calls the unlock hook from interactive controls, and `ChatWindow` plays the tone from `onAgentEnd`.
- `ChatWindow` also plays the tone when an extension dialog appears on a clear screen (`extensionDialogChime()` in `lib/extension-dialog-chime.ts`); a dialog that replaces another stays quiet. Both sounds are skipped while the toggle is off.

## Old Safari (iOS 16.2)

- `/` renders entirely on the client, so one script chunk the browser cannot parse is a blank page. Next 16 targets Safari 16.4+; the `browserslist` in `package.json` lowers Safari and iOS to 16.2 so SWC turns class `static {}` blocks into private static fields. That covers Next's client runtime; other node_modules keep their syntax unless listed in `transpilePackages` (mermaid and `@mermaid-js/parser` are, for their lazy diagram chunks). Keep the other browserslist entries at Next's defaults.
- Never write a RegExp lookbehind (`(?<=`, `(?<!`) in client code: SWC cannot downlevel it and Safari parses it only from 16.4. `lib/markdown.ts` emulates its leading lookbehinds with `replaceNotPrecededBy()`. A lookbehind built at runtime (`new RegExp("(?<=…)")` in `try`) fails only when run; that is how `lib/gfm-autolink-email-loader.cjs` fixes `mdast-util-gfm-autolink-literal`'s email regex. The loader is registered for webpack and Turbopack in `next.config.ts` and fails the build if that regex changes upstream.

## Transcript render window

- While the view follows the tail, `getNextWindowCount` in `lib/chat-lazy-load.ts` keeps at most `TAIL_RENDER_WINDOW` committed row shells; the window counts transcript rows, so Token Flow can exceed it with fewer history entries. Older rows stay loaded and the sentinel re-pages them.
- `ChatTranscript` passes the first row of the search target (`searchEntryId`) or the saved-scroll anchor (`restoreEntryId`) to `getVisibleRenderWindow` as `retainedIndex`, which extends the window back to that row and mounts it. `ChatWindow` holds both ids until the jump lands, so a loaded hit or anchor outside the tail window still scrolls into place.
- `ChatWindow` ends a search jump or a restore only when the target element is mounted, or when its entry is in the loaded history yet has no element. A target whose page landed before its render committed waits for that render. Fetch limits (`LOAD_OLDER_PAGE_TAIL`, `RESTORE_ENTRY_BUDGET`) are separate and unchanged.

## Process details

- In collapsed process details, `TokenFlowFold` displays cache reads on the right in Flow mode, and `FoldTokenTotals` lists them last in Text mode.
- The **Combine input and cache writes in collapsed details** switch in `UiSettings` adds the two counts in either mode. It defaults to off, persists in this browser, and leaves individual requests and cache reads unchanged.
- The radio groups under **Chat** in `UiSettings` set how thinking, tools, process details, and compaction open by default.

## Settings dialog stack

- `SettingsConfig` uses `listenForPanelEscape` in `lib/stacked-dialog.ts` to close on an unhandled Escape in the document's bubble phase. `ProjectTrustDialog` uses `openStackedDialog` to stop Escape in the capture phase, so only the top dialog closes. Both leave IME cancellation alone, including Safari's key code 229. The window's `handleGlobalEscape` in `hooks/useKeyboardShortcuts.ts` skips handled events, so dismissing Settings does not also stop a run.
- Both move focus into the dialog when it opens. The stacked dialog restores focus to its opener if still connected; Settings also leaves focus alone if it moved elsewhere and does not refocus a text field on coarse pointers.

## CSS Variables (`app/globals.css`)

Both themes come from omp's own theme files — `titanium` (omp's default dark
theme) and `light` — so the browser and the TUI read as one product.

```
--bg --bg-panel --bg-hover --bg-selected --border
--text --text-muted --text-dim
--accent --accent-hover --user-bg --assistant-bg --tool-bg --bg-subtle
--success --danger --warning
--font-mono
```

`--font-mono` is a system stack on purpose: a local-first tool must not fetch a
font from a CDN at build or at runtime.
