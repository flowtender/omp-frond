# components: other

Files that no reference doc names, grouped by directory and filename prefix. Back to the [file map](../file-map.md).

```
components/AccessConfig.tsx            Password lock panel inside the settings modal.
components/AnsiText.tsx                A React component that converts ANSI escape sequences into styled HTML via the ansi_up library for rendering terminal-style widget output in the browser.
components/AuthSessionGuard.tsx        A client component that polls the session endpoint and redirects expired users to the login page with a return path.
components/BranchNavigator.tsx         In-session branch switcher.
components/CacheGlyph.tsx              Database drum used for prompt-cache status and token counts.
components/CardBloom.tsx               Renders a radial glow that blooms across a chat card from where its wire meets the top edge, timed to the wire's sparks when one feeds the card.
components/CardWaves.tsx               Renders translucent bands of the session colour that slide back and forth across a chat card.
components/CompactHelpDialog.tsx       A modal help dialog that explains each chat compaction mode's purpose, pros, cons, and focus so users can pick one from the compact menu.
components/DirectoryPicker.tsx         A React modal dialog that lets users browse server directories, navigate up or into folders, and create or select a directory.
components/DismissButton.tsx           Close button for an inline error or result notice.
components/EnabledModelsSection.tsx    Per-model enabledModels switches + controller hook + new-model badge.
components/ExtensionMoreHint.tsx       Shows "+N more" beside an extension dialog or custom view when N others are open behind it, and nothing when none are.
components/ExtensionSourcePane.tsx     Read-only source viewer for a standalone extension's files, with a file picker, syntax-highlight and Prettier formatting toggles.
components/FileIcons.tsx               File icon helpers.
components/FileViewer.tsx              File content in a tab.
components/FontSettings.tsx            React component rendering the UI and mono font family name fields, each with a weight slider and reset button, for the Fonts & layout settings section.
components/FrontmatterCard.tsx         React component that renders a markdown file's frontmatter as a card, showing title, tags, and key-value rows with links for URLs.
components/GoalBar.tsx                 Shows the session's goal above the composer: its objective, running or paused state, and tokens left or used.
components/ImagePreview.tsx            A React component that wraps children in a button which opens a modal dialog showing the full-size image, with focus restoration and keyboard close.
components/NewSessionContextBar.tsx    The bar in the new-session page header where a fresh composer picks its project, worktree and worker, each pick restarting the composer in that folder.
components/OAuthPastePanel.tsx         A React panel that shows OAuth sign-in paste instructions and a box for the redirected address or code, with Enter and button submission rules.
components/OmpUpdateIndicator.tsx      A client-side React indicator that shows an OMP update badge and a dialog with changelog, install, and copy-command actions.
components/OmpWordmark.tsx             A React component rendering the omp wordmark, an inline SVG pi-shaped mark with a gradient beside a bold label.
components/OptimizationsSettings.tsx   Renders the optimizations settings panel: the switch for saving measured transcript row heights in this browser, with the space they use and a button to clear them.
components/PiWebTitle.tsx              A clickable sidebar brand that scrambles "omp" into the app and oh-my-pi SDK versions, then back, for the Pi web UI's sidebar.
components/PlugGlyph.tsx               Renders an SVG plug icon path for React components needing a power or connection glyph.
components/ProjectTrustDialog.tsx      A React dialog that asks the user to trust a project's repository before its MCP servers and other resources load, and that lists the project paths and MCP configuration it covers.
components/ProjectWorktreePicker.tsx   A React component that lets users pick a project and git worktree, open menus to switch or create or remove worktrees, and reports the chosen target to its owner.
components/PromptCacheLossDialog.tsx   Asks before a model/thinking/reload change discards a warm prompt cache.
components/ProviderIcon.tsx            Maps model provider IDs to brand icons and renders each as an SVG, with an initials badge for unknown providers.
components/ProviderUsageStats.tsx      Renders provider usage windows and free-reset counts as compact stats-bar readouts, tooltip lines, and popover rows.
components/PwaRegistration.tsx         Registers the production service worker and removes leftover ones and their caches in development.
components/SearchableSelect.tsx        React dropdown component that filters a list of options by search text, supports keyboard navigation, and places its popup above or below the trigger.
components/SelectorRow.tsx             A menu row component that selects on click and shows a default-marker star or a hover-revealed save-as-default button in its right gutter.
components/SessionSearch.tsx           A React sidebar component that runs debounced full-text searches over sessions and renders the matching results as selectable rows.
components/SessionTree.tsx             A virtualized sidebar tree component that renders session families grouped by project, pinned sessions, and footer links, keeping only scroll position, viewport size, focus, and drag state locally while all other state …
components/SettingsScopeToggle.tsx     Switches a settings page between the global config and the current project's own, and names the directory each one writes to.
components/SkillsConfig.tsx            Modal for loaded/search/installable skills.
components/SparkOutline.tsx            Renders the animated SVG border spark that orbits the model icon while a reply streams.
components/StreamingTranscript.tsx     Appends the reply still streaming to the chat transcript as its last message, so it renders through the same rows and keys as when it commits.
components/SystemPromptPanel.tsx       Renders a scrollable panel that displays a system prompt, or a loading, empty, or prompt-to-load placeholder message.
components/TabBar.tsx                  Tab bar for open files and terminals.
components/TerminalExtraKeys.tsx       Renders a touch-friendly toolbar of terminal extra keys with sticky CTRL and ALT modifiers and auto-repeating arrow and page keys.
components/TerminalPanel.tsx           Terminal tab in the right-hand file panel.
components/ThinkingIcon.tsx            Renders an SVG lightbulb icon that glows gold when active, for toggling a thinking or reasoning mode in the UI.
components/TranscriptBlock.tsx         Renders a styled transcript box in React, tagging it with a context or response kind for CSS hooks.
components/TranscriptGrowth.tsx        Fades and slides newly arrived transcript content in once per key, staggering tool outputs.
components/TurnWrittenFiles.tsx        A React client component that shows a popover dialog listing the files a chat turn wrote, letting users open each one in the preview pane.
components/WorkerPicker.tsx            Client-side picker component that lets users select a worker for a new session and start or restart it, with confirmation prompts when a restart would interrupt a running job or cache.
components/WorktreeCreateForm.tsx      Renders the inline form where users type a branch name and create a new git worktree, with optional cancel and error display.
components/enabled-models-helpers.ts   Pure helper functions that filter enabled-model rows and derive bulk and per-provider toggle state for the models settings UI.
components/models-config-helpers.ts    Form-state helpers for the models config panel: model cost draft parsing, compat flag updates, header row serialization, and tracking of provider and model renames so enabled-model references can follow them on save.
components/session-catalog-helpers.ts  Merges a refreshed catalogue row into the on-screen session, clearing stale optional fields the spread would keep.
components/terminal-tab-state.ts       Defines the terminal tab data shape, creates new tabs, and validates saved tab state from storage for the web terminal UI.
```
