# Browser client

Mobile keyboard, audio, composer run states, the file tree, source view, uploads, the sidebar breakpoint, old-Safari compatibility and theming.

## Mobile software keyboard

- `useViewportHeight()` in `hooks/useViewportHeight.ts` writes `visualViewport.height` to `--app-viewport-height` on `<html>` while a field is focused and the visual viewport is more than `KEYBOARD_MIN_HEIGHT_PX` (60) shorter than `innerHeight / visualViewport.scale`. Smaller shrinks are browser toolbars. The hook compares against the zoom-corrected height so iOS auto-zoom and pinch zoom do not count as a keyboard. "Focused field" means a focused `input`, `select`, `textarea` or content-editable element.
- Any other state removes the property and `data-keyboard-open`, and under `display-mode: standalone` `app/globals.css` defaults the property to `100vh`. Every update also calls `window.scrollTo(0, 0)` when the page is shifted and the viewport scale is within 0.01 of 1.
- The hook reads the geometry on the next animation frame after `visualViewport` `resize` and `scroll`, and window `resize`, `focusin`, `focusout` and `pageshow`. It also reads it after `compositionstart`, `compositionupdate`, `compositionend`, `input` and `keyup` on a focused field, because an IME candidate bar can resize the keyboard without a `visualViewport` event. Every trigger also starts one chain of re-reads at `SETTLE_DELAYS_MS` (48, 120, 240, 420 and 720 ms); a trigger arriving mid-chain does not restart it. The comment above `SETTLE_DELAYS_MS` gives the WebKit reason.
- `useViewportHeight()` sets `<html data-keyboard-open>` in the same check. Under `(max-width: 640px), (pointer: coarse) and (max-height: 500px)`, `app/globals.css` then:
  - hides `.extension-status-shelf`, `.chat-input-controls` and `.new-session-context`;
  - sets `.chat-content` bottom padding to 0 and `.chat-input-shell` bottom padding to 6 px;
  - keeps `.chat-input-controls` while it contains an open model list in the preset widget (`:not(:has(.role-widget [role="listbox"]))`, a rule of its own so a browser without `:has()` drops only that rule).
- Outside that media query, `html[data-keyboard-open]` still removes the safe-area bottom padding of `.terminal-extra-keys` and `.sidebar-sheet` (`app/sidebar-menu.css`).
- `components/MobilePwaLayout.test.mjs` asserts that each class the keyboard rules target exists on its component, and that `app/layout.tsx` sets `viewportFit: "cover"`, `interactiveWidget: "resizes-content"` and `statusBarStyle: "default"`.
- The preset widget's popup hangs from its button with `usePopupPlacement()` and flips to the side with room. On a phone `ModelPresetSwitcher` shifts it to 8 px from the screen's left edge and sizes it to `min(440px, 100vw - 16px)`.
- Bottom-fixed mobile UI sits inside `--app-viewport-height`, not at `bottom: 0`: `.sidebar-container` and `.right-panel-container` are pinned to the top with that height (`app/globals.css`), `AppShell` sizes its root to it, and `.sidebar-sheet-layer` (`app/sidebar-menu.css`) is a layer of that height with the sheet at its bottom.

## Screen wake lock

- `ChatWindow` calls `useScreenWakeLock(agentRunning)` (`hooks/useScreenWakeLock.ts`), so the screen stays on while the shown session's run is under way and is released when the run ends or the window unmounts. The hook uses `navigator.wakeLock.request("screen")`, which keeps the screen on but not the CPU or network.
- Browsers release the lock whenever the page is hidden; the hook requests it again on `visibilitychange` while the page is visible and the run continues. A browser without the API, or one that refuses the request, leaves the screen to its normal timeout.

## Completion sound

- `hooks/useAudio.ts` stores the toggle in `localStorage` as `omp-sound-enabled` and reuses one `AudioContext`. `AppShell` owns the hook, so a chime can play for a session whose `ChatWindow` is not mounted.
- Browser autoplay policy means sound must be unlocked from a user gesture. `ChatWindow` passes `unlockAudio` to `ChatInput` as `onAudioUnlock`, and calls it itself when it sends a quoted selection. `unlockAudio` resumes a suspended context briefly.
- The context is never closed, because a context created outside a gesture stays silent on Safari. `AUDIO_IDLE_SUSPEND_MS` (1 s) after the last `resume()` settles, the hook suspends the context unless a newer `resume()` or a hold is outstanding. Turning sound off suspends it at once.
- `ChatWindow` calls `holdAudio()` while its session's `agentRunning` is true and releases the hold when the run ends or the window unmounts. The context stays running during a run, so the chime does not depend on resuming a suspended context.
- A chime whose `resume()` took longer than `AUDIO_STALE_CHIME_MS` (3 s) is dropped. A chime requested while sound is off, or turned off before the resume settled, is dropped too.
- Completion chimes come from three places:
  - `ChatWindow` plays the tone from `onAgentEnd` for a run that was not aborted.
  - `ChatWindow` plays it when an extension dialog appears on a clear screen (`extensionDialogChime()` in `lib/extension-dialog-chime.ts`); a dialog that replaces another stays quiet.
  - `SessionSidebar` calls `onBackgroundTaskDone` when the running-session snapshot shows a session other than the selected one finished; `AppShell` plays the tone if sound is on.
- An aborted run plays no tone and raises no notification. `rpc-manager.ts` sets `lastRunAborted` on a terminal `agent_end` whose `aborted` flag is set or whose last assistant message has `stopReason: "aborted"`, and marks the event and the following `prompt_done` with `aborted: true`. It skips the completion listener that sends the "Task finished" push when `lastRunAborted` is set. `completionNotification()` in `lib/session-notifications.ts` returns null for `aborted`, so `AppShell` shows no browser notification.

## Composer run states

- `data-shimmer` on `.chat-input-controls` carries omp's resolved `display.shimmer` mode (`classic` or `kitt`, or `disabled` when motion effects are off; `lib/session-composer.ts`). `ChatInput` sets it only while the session is streaming or switching models. `.chat-composer-value` and the toolbar model selector then animate with `chat-composer-shimmer`, only inside `[data-chat-animations]` (set by `ChatWindow`) and under `prefers-reduced-motion: no-preference`. `classic` highlights with the composer accent; `kitt` highlights with `--danger` and alternates direction. The highlight is a gradient pseudo-element that translates under the label, whose glyphs are a static `-webkit-mask-clip: text` mask, so the loop runs on the compositor; a browser without that mask keeps the plain label.
- When a run ends, Compact and the tools button take the place Stop held in the controls row. `ChatInput` ignores a pointer click on them for `RUN_END_CLICK_GUARD_MS` (600 ms) after the run ended (`isRunEndStrayClick()`), so the second click of a double-click on Stop does not land on them. A keyboard activation (`event.detail` 0) is never ignored.

## Composer controls row

- `.chat-input-controls` (`components/ChatInput.tsx`) is one row at every width: the model widget (`.chat-controls-start`), the context meter and cache marker (`.chat-controls-meter`) and Stop, the "more controls" button and the compact and sound controls (`.chat-controls-end`). It never wraps and never splits into two rows on a phone.
- The row gives up detail only when it lacks room, in this order (`controlsShedLevel()` in `lib/composer-controls-fit.ts` picks the step from the measured widths and the row's width):
  1. the meter's "Context" word (`.chat-context-label`);
  2. the word on the Compact button (`.chat-compact-label`);
  3. the meter's "used / limit" figures (`.chat-context-figures`), keeping the bar and the percentage;
  4. the role tag, which keeps its first letter and its colour (`RoleTag` with `shortenable`; `.role-tag-rest` hides the rest);
  5. the model name, which truncates with an ellipsis down to `5ch` (`.chat-composer-value`);
  6. the meter's bars, which shrink from 58 px to 14 px together (`.chat-context-stack`, holding the context bar and any subscription usage bars stacked on it); this is what a phone-sized streaming row needs, because Stop stays whole;
  7. compact and sound, which move behind a one-icon "more controls" button when that frees room. A row that holds only Stop and sound stays at step 6, because the button is as wide as the sound toggle.
- The meter's warning and critical colour and its triangle stay at every step. Stop stays in the row while a run streams and is never shortened; the title and accessible name of every shortened control keep the full text.
- `ChatInput` sets `data-shed` (0 to 7) on the row. `app/globals.css` hides one more piece per step with `:not([data-shed="…"])` rules, and shows the collapsed controls as a popup that hangs from the row's right edge. `measureShedWidths()` measures the row's max-content width at each step with `data-shed` (and, for steps 5 to 7, `data-name-min`) set in turn, in one synchronous pass. It runs when the row's text or the phone breakpoint changes (`controlsSignature()`) and when `document.fonts` finishes loading a font; a resize only compares the row's width with those numbers (`ResizeObserver`), so a boundary width always gives the same step.
- While the on-screen keyboard is up the row is hidden (see [Mobile software keyboard](#mobile-software-keyboard)); `fitControls()` skips a row of width 0 and measures again when the row returns.
- The compact menu hangs from the controls' right edge on a phone and in the collapsed popup (`.chat-compact-anchor`), and from its own button elsewhere.

## File tree

- Nothing watches the file system. The explorer (`components/FileExplorer.tsx`) reloads its root, every open folder and git status when `explorerRefreshKey` changes in `AppShell`, and when its own `treeRefreshKey` changes. The triggers are:
  - a run ends (`handleAgentEnd`);
  - a tool ends, at most once per `TOOL_END_REFRESH_MS` (1 s), for every tool except those in `READ_ONLY_TOOL_NAMES` (`read`, `grep`, `glob`; `handleToolEnd`);
  - the window gets focus (`FileExplorer` listens for `focus`);
  - the sidebar's refresh button (`handleExplorerRefresh`);
  - an upload that wrote at least one file, from the explorer or the composer (`onFilesUploaded`).
- A reload keeps the open folders. A collapsed folder that was listed before is marked unlisted and lists again when it is next opened.
- `createExpandedPathsMemory()` in `lib/file-tree-expansion.ts` keeps each cwd's open folders for the life of the page, for at most `EXPANDED_PATHS_MEMORY_LIMIT` (20) cwds; saving a cwd makes it the most recent and drops the oldest past the limit. A cwd change saves the outgoing set and restores the incoming one; an unmounting explorer saves its set too. Upload highlights, summary, conflict and error reset on a cwd change. A restored folder mounts open and lists itself; a folder that no longer exists is never listed.
- The sidebar's "Show ignored files" button toggles `showHidden`, saved per browser by `saveShowIgnoredFiles()` in `lib/sidebar-prefs.ts` (`frond:sidebar-files-show-ignored`) and restored after hydration. When on, listings request `hidden=1`. `TreeNode` dims an entry whose `hidden` reason is set and inherits the reason inside a hidden directory. Changing the switch reloads open folders at once and marks collapsed ones unlisted. `FileExplorer.hidden-entries.test.mjs` covers the dimming.
- Right-clicking a row of the tree (a long-press where the browser reports one as a context menu) opens `SidebarMenu` from `FileExplorer`: "Open as project" (folders only; `openFolderAsProject()` in `SessionSidebar`, which validates the folder through `/api/cwd/validate` like a custom path and toasts a refusal), "Add to composer" (files and folders; calls the same `onAtMention` as the row's hover button, so `AppShell.handleAtMention` inserts the closed `@` mention from `buildAtMentionText()` at the composer's caret through `ChatInput`'s `insertText` and closes the sidebar on phones), "Copy path" (absolute), "Copy relative path" (to the explorer's cwd), and "Open in file manager". The last shows only when `GET /api/open-in-explorer` reports the server can raise a window for this browser.

## Uploads

- The explorer's Upload button, a file dropped on the explorer, a file dropped on the chat and the composer's attach button all upload through `uploadFiles()` in `lib/file-upload-client.ts` to `POST /api/files/<cwd>?type=upload`.
- The explorer posts `?type=upload-check` first and asks whether to replace or skip a conflicting name. A file dropped on a folder row goes into that folder; the deepest row under the pointer wins, and a drop anywhere else, file rows included, goes to the cwd. Folders are skipped with a notice.
- `ChatWindow` uploads non-image files with strategy `skip`, so a chat upload never replaces a file. It inserts an `@` mention for every name the response lists as uploaded or skipped, and warns about skipped names. Images attach to the prompt. Folders are skipped with a notice.
- The attach button's file input has no `accept` list when `ChatInput` has `onAttachFiles`; it passes the selection to `ChatWindow`, which treats it as a drop. Without `onAttachFiles` it accepts `image/*`.

## Slash commands

- The composer's palette lists what `getAvailableSlashCommands()` (`lib/rpc-manager.ts`) returns from `get_commands`: omp's discovery, then `BROWSER_NATIVE_SLASH_COMMANDS` (`fork`, `goal`, `copy`) and `FROND_ONLY_SLASH_COMMANDS` (`reload`), which the browser handles in `handleBuiltinSlashCommand`. Those take precedence over omp's entry of the same name, so the palette shows the browser's description and omits subcommands the browser ignores. Descriptions come from the server in English. omp's `/model` (alias `/models`) keeps omp's palette entry: a bare `/model` or `/models` opens the composer's model widget (see [models and credentials](models-and-auth.md)), and `/model <selector>` runs omp's text handler through `execute_slash_command`. `/session` and `/rename` also keep omp's entry, with its subcommands and argument hint.
- Some browser commands differ from omp's command of the same name. `/copy` writes the last assistant message to the clipboard (`get_last_assistant_text`, then `navigator.clipboard.writeText`) and ignores its arguments; omp's TUI `/copy` opens a picker for text or code from the conversation and accepts `code`, `cmd`, `link` and `local`, none of which the browser implements. A bare `/session` or `/session info` opens the Session panel (`sessionSlashAction()` in `lib/session-slash-command.ts`) instead of printing text; the panel shows the fields of omp's TUI `/session` ([sessions](sessions.md#session-panel)). `/session delete` asks first on the session's own sidebar row, the confirmation the row menu's Delete uses (`SessionSidebarControl.confirmDelete()`), and then omp's text handler deletes the file and starts a new session in the same runtime; the browser follows the new session id. A reply that is streaming refuses it with `slash.notWhileStreaming`. `/session pin [account]` runs in omp's text handler and pins a stored OAuth login of the current model's provider to this chat; it is unrelated to the sidebar's pin, which keeps a chat at the top of the list. `/rename [title]` runs in omp's text handler and generates a title when none is given. `/reload` reloads the chat's resources, tools, models and slash commands through the guarded `reload` command, so it asks about a warm prompt cache first ([prompt cache](prompt-cache.md#confirming-cache-loss)); omp's nearest command, `/reload-plugins`, runs as omp's text handler and asks the same way.
- Each entry carries `allowArgs` (omp's flag for builtins; set per browser handler for the commands above; unset for extension, skill, prompt and file commands), `input.hint` and `subcommands`. `isStreamingBuiltinSlashCommand()` (`lib/slash-command-streaming.ts`) names the builtins that run while a response streams; the server marks them `availableWhileStreaming`, and `ChatInput` uses the same function on the typed message.
- `SLASH_DISPOSITIONS` (`lib/slash-dispositions.ts`) classifies every omp builtin by registry name: `omp` (omp's text mode runs it), `frond` (a frond UI answers it; the entry's `note` says how it differs from omp, and the mapping does not make it an implementation of omp's command) or `unsupported` (only omp's TUI implements it). `lib/slash-dispositions.test.mjs` walks omp's `BUILTIN_SLASH_COMMANDS_INTERNAL` and fails on a builtin missing from the table, an alias that differs from the registry's, or a kind the registry contradicts, so an SDK upgrade cannot add a command silently.
- `getAvailableSlashCommands()` lists each `unsupported` builtin with `notImplemented: true`, after every discovered command: an extension, custom, file, skill, MCP or prompt command of the same name keeps the name, because omp's text mode skips TUI-only builtins. The palette shows a "not implemented" badge on the entry, and `SlashArgumentPanel` shows "Not implemented in frond" and the entry's hint instead of subcommands.
- Typing an `unsupported` command never reaches the model. `handleBuiltinSlashCommand`, `handleSend` and the streaming send in `hooks/useAgentSession.ts` call `findRefusedSlashCommand()` against the loaded palette (an unloaded palette still refuses) before any round trip or session creation, show an error notice "/<name> is not implemented in frond" (typed name, so an alias shows as typed; strings `slash.*`, translated) and keep the text in the composer. `AgentSessionWrapper` in `lib/rpc-manager.ts` throws the same refusal for `prompt`, `steer`, `follow_up` and `execute_slash_command` text, so another client cannot forward it either. Names are matched exactly and in full, so `/skill:review` and `/exit:now` are not refused.
- Hints follow the notice: `/exit` and `/quit` (`/q`) say to close the tab; `/restart` names the restart button ("Restart worker" in the worker picker of the new-session bar); `/collab` says to open the chat on another device; `/join` says to run `omp join <link>` in a terminal; `/leave` says to leave from the omp terminal that joined. Every other `unsupported` command has no hint. [`slash-dispositions.test.mjs`](../../lib/slash-dispositions.test.mjs), [`slash-command-discovery.test.mjs`](../../lib/slash-command-discovery.test.mjs) and [`browser-native-slash-commands.test.mjs`](../../hooks/browser-native-slash-commands.test.mjs) cover the table, the palette marking and the refusal.
- Once a space follows a known command name, `resolveSlashArgumentHelp()` (`lib/slash-arguments.ts`) finds the command by name or alias and `SlashArgumentPanel` opens above the composer. It shows the hint, the description, "Takes no arguments" when `allowArgs` is false, and the subcommands whose name starts with the typed text. A chosen subcommand (typed name followed by a space) replaces the command's hint with the subcommand's `usage`. The panel stays closed for multi-line text.
- Tab, or Enter with text typed after the command name, completes the highlighted subcommand through `completeSlashSubcommand()`; Enter with nothing typed, or after the subcommand is spelled out, sends as before (with Ctrl+Enter send mode, Enter completes). Up and Down move the highlight, Escape hides the panel until the text changes. [`slash-arguments.test.mjs`](../../lib/slash-arguments.test.mjs), [`SlashArgumentPanel.test.mjs`](../../components/SlashArgumentPanel.test.mjs) and [`ChatInput.test.mjs`](../../components/ChatInput.test.mjs) cover resolution, rendering and keys.
- `/compact` and `/handoff` are parsed by `parseCompactSlashCommand()` and run through frond's compact controls and result dialog instead of `execute_slash_command`; [Compaction](sessions.md#compaction) lists how that differs from omp's text handler.

## Source view and tables

- `GET /api/files/…?type=read` names a file's language with `fileLanguage()` in `lib/file-language.ts` (`FILE_LANGUAGES`, plus `Dockerfile`, `.env` and `Makefile` names) and answers `text` for any other extension. `FileViewer` passes the name to Prism, which renders an unregistered name as plain text without an error.
- `worker/api/files/[...path]/language-route.test.mjs` pins the table: every value except `text` must be a registered refractor grammar, only `html` and `markdown` languages (extensions `htm`, `html`, `md`, `mdx`) enable Preview and open in it, and `.vue`, `.svelte` and `.astro` use `markup`. `.m` and `.conf` map to nothing and stay `text`: Objective-C and MATLAB share `.m`, and nginx, Apache and tmux configs are not INI.
- `FileViewer` stops highlighting when the loaded source exceeds `SOURCE_HIGHLIGHT_MAX_LINES` (1,000) lines or `SOURCE_HIGHLIGHT_MAX_CHARS` (32,000) characters, and renders the lightweight view instead, except in diff or preview mode when those apply.
- The server reads text in chunks of `TEXT_PREVIEW_MAX_BYTES` (256 KiB, `lib/file-types.ts`); the viewer's Load more fetches the next chunk.
- `.csv` and `.tsv` files (`isDelimitedTablePath()`) open in Preview as `components/DelimitedTable.tsx`, even while only the first chunk is loaded; Source stays available and a restored mode wins. `lib/delimited-table.ts` parses RFC 4180 records leniently: quoted delimiters, `""`, line breaks in quotes, LF and CRLF, a BOM, blank lines skipped. A `.tsv` splits on tabs. A `.csv` takes a comma unless `,`, `;`, tab or `|` splits the first 20 records of the first 64 KiB more consistently (ties go to the earlier candidate). The first record is the header.
- For a partly loaded file the parser drops a last record that no line break outside quotes ends; it appears when the next chunk loads. `measureColumnWidths()` sizes each column from at most `MEASURE_SAMPLE_ROWS` (500) evenly strided rows, between `MIN_COLUMN_WIDTH` (64) and `MAX_COLUMN_WIDTH` (420) px. `visibleRowRange()` picks the rows to render for the scroll position.

## Sidebar breakpoint

- `useIsMobile()` (`hooks/useIsMobile.ts`) is true at `(max-width: 640px)`, the same breakpoint as `app/globals.css`. When it flips, `AppShell` sets the sidebar closed on mobile and restores `desktopSidebarOpenRef` on desktop. `desktopSidebarOpenRef` starts from the URL's `sidebarCollapsed` and changes only when the sidebar toggle is used on desktop, so drawer toggles, backdrop clicks and toolbar actions on mobile leave it alone.

## Old Safari (iOS 16.2)

- `/` renders entirely on the client, so one script chunk the browser cannot parse is a blank page. Next 16 targets Safari 16.4+; the `browserslist` in `package.json` lowers Safari and iOS to 16.2 so SWC turns class `static {}` blocks into private static fields. That covers Next's client runtime; other node_modules keep their syntax unless listed in `transpilePackages` (mermaid and `@mermaid-js/parser` are, for their lazy diagram chunks). Keep the other browserslist entries at Next's defaults.
- Never write a RegExp lookbehind (`(?<=`, `(?<!`) in client code: SWC cannot downlevel it and Safari parses it only from 16.4. `lib/markdown.ts` emulates its leading lookbehinds with `replaceNotPrecededBy()`. A lookbehind built at runtime (`new RegExp("(?<=…)")` in `try`) fails only when run; that is how `lib/gfm-autolink-email-loader.cjs` fixes `mdast-util-gfm-autolink-literal`'s email regex. The loader is registered for webpack and Turbopack in `next.config.ts` and fails the build if that regex changes upstream.

## Transcript render window

- While the view follows the tail, `getNextWindowCount` in `lib/chat-lazy-load.ts` keeps at most `TAIL_RENDER_WINDOW` committed row shells; the window counts transcript rows, so Token Flow can exceed it with fewer history entries. Older rows stay loaded and the sentinel re-pages them.
- `ChatTranscript` passes the first row of the search target (`searchEntryId`) or the saved-scroll anchor (`restoreEntryId`) to `getVisibleRenderWindow` as `retainedIndex`, which extends the window back to that row and mounts it. `ChatWindow` holds both ids until the jump lands, so a loaded hit or anchor outside the tail window still scrolls into place.
- `ChatWindow` ends a search jump or a restore only when the target element is mounted, or when its entry is in the loaded history yet has no element. A target whose page landed before its render committed waits for that render. Fetch limits (`LOAD_OLDER_PAGE_TAIL`, `RESTORE_ENTRY_BUDGET`) are separate and unchanged.
- Following the tail stops when a streaming final text reply grows until its top reaches the top of the transcript viewport. `AssistantMessageView` marks a streaming reply with `data-follow-stop` when `isFinalTextReply` holds: its last block is non-empty text, it has no tool call and no `stopReason` other than `stop`. `followTarget` in [`scroll-follow.ts`](../../lib/scroll-follow.ts) then limits the glide to the offset that puts the marked reply's top `CHAT_REPLY_TOP_INSET` below the viewport top. When the glide comes to rest there, the follower calls `onStop`: `useAgentSession` clears `stickToTailRef` and pauses follow (the jump-to-bottom button appears). The follower ignores that reply's marker afterwards, so the reply does not stop follow again after the user resumes. A text block that grows tall before a tool call joins the same message is not told apart ahead of time, so it also stops follow.

## Process details

- In collapsed process details, `TokenFlowFold` displays cache reads on the right in Flow mode, and `FoldTokenTotals` lists them last in Text mode.
- The **Combine input and cache writes** switch in `UiSettings` adds those counts for individual model requests and collapsed process details in Flow and Text modes. It defaults to off, persists in this browser, and leaves cache reads separate.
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

The default stacks (`--font-ui-default`, `--font-mono-default`) are system fonts; no request ever goes to a font CDN, at build or at run time. frond serves three fonts itself, and the browser fetches each only when text on screen uses it:

- Atkinson Hyperlegible Next Variable and JetBrains Mono Variable come from `@fontsource-variable/*` (devDependencies; the build copies the `wght.css` files' woff2 into `.next/static/media`, `app/layout.tsx` imports them). They load only when a font list in Settings names them.
- Symbols Nerd Font Mono (Nerd Fonts' icons-only face, `public/fonts/symbols-nerd-font/`, with its licence and icon-set notices) is the last family of the default stacks (the Cell family in the monospace one), so a custom list reaches it too through `fontFamilyOverride()`. Its `@font-face` in `app/globals.css` has a `unicode-range` of the private-use areas (`U+E000-F8FF`, `U+F0001-F1AF0`), so it downloads when an icon glyph is on screen. The Mono face gives every glyph one em of advance, which suits text, so the interface stack uses it as is; the monospace stack uses a second `@font-face`, `Symbols Nerd Font Mono Cell`, with the same file at `size-adjust: 60%`, so an icon is one cell of a 0.6 em monospace font wide and a terminal line keeps its grid. It is a fallback, not an entry in the font picker.
