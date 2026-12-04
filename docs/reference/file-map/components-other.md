# components: other

Files that no reference doc names, grouped by directory and filename prefix. Back to the [file map](../file-map.md).

```
components/BranchNavigator.tsx         In-session branch switcher.
components/CardWaves.tsx               Renders translucent bands of the session colour that slide back and forth across a chat card.
components/ConfigSlider.tsx            React slider whose value changes only by dragging its thumb or pressing keys on it, never by the wheel, a track tap or a page scroll.
components/DirectoryPicker.tsx         A React modal dialog that lets users browse server directories, navigate up or into folders, and create or select a directory.
components/ExtensionSourcePane.tsx     Read-only source viewer for a standalone extension's files, with a file picker, syntax-highlight and Prettier formatting toggles.
components/FrontmatterCard.tsx         React component that renders a markdown file's frontmatter as a card, showing title, tags, and key-value rows with links for URLs.
components/GoalBar.tsx                 Shows the session's goal above the composer: its objective, running or paused state, and tokens left or used.
components/ModelPresetSwitcher.tsx     Composer widget that names the model, role and reasoning level a chat runs on, and edits the chat's model roles, active role and reasoning together from one popup.
components/ModelRoleRows.tsx           Per-role model picker + thinking strip, shared by roles and preset drafts.
components/NewSessionContextBar.tsx    The bar in the new-session page header where a fresh composer picks its project, worktree and worker, each pick restarting the composer in that folder.
components/OmpWordmark.tsx             A React component rendering the omp wordmark, an inline SVG pi-shaped mark with a gradient beside a bold label.
components/OptimizationsSettings.tsx   Renders the optimizations settings panel: the switch for saving measured transcript row heights in this browser, with the space they use and a button to clear them.
components/PiWebTitle.tsx              A clickable sidebar brand that scrambles "omp" into the app and oh-my-pi SDK versions, then back, for the Pi web UI's sidebar.
components/PlugGlyph.tsx               Renders an SVG plug icon path for React components needing a power or connection glyph.
components/PromptCacheLossDialog.tsx   Asks before a model/thinking/reload change discards a warm prompt cache.
components/PromptEditorDialog.tsx      Asks the Prompts editor's two questions, force-saving over a changed file and saving a blank base prompt, as a dialog above Settings.
components/ProviderIcon.tsx            Maps model provider IDs to brand icons and renders each as an SVG, with an initials badge for unknown providers.
components/ProviderUsageStats.tsx      Renders provider usage windows and free-reset counts as compact stats-bar readouts, tooltip lines, and popover rows.
components/RoleTag.tsx                 Renders a model role's tag in the colour omp's theme gives the role.
components/SelectorRow.tsx             A menu row component that selects on click and shows a default-marker star or a hover-revealed save-as-default button in its right gutter.
components/SessionTree.tsx             A virtualized sidebar tree component that renders session families grouped by project, pinned sessions, and footer links, keeping only scroll position, viewport size, focus, and drag state locally while all other state …
components/SettingsIcons.tsx           Renders the stroke icons that mark rows in Settings: collapsing braces and the compaction recycle arrows.
components/SidebarMenu.tsx             A portaled popup menu component for the session sidebar that renders as a desktop dropdown or a phone bottom sheet, with item lists, an optional filter field, and keyboard shortcuts.
components/SidebarToast.tsx            A React component rendering the session sidebar's auto-dismissing one-line toast with optional Undo and View actions, pausing its countdown on hover or focus.
components/TerminalExtraKeys.tsx       Renders a touch-friendly toolbar of terminal extra keys with sticky CTRL and ALT modifiers and auto-repeating arrow and page keys.
components/TerminalPanel.tsx           Terminal tab in the right-hand file panel.
components/ThinkingIcon.tsx            Renders an SVG lightbulb icon that glows gold when active, for toggling a thinking or reasoning mode in the UI.
components/TranscriptBlock.tsx         Renders a styled transcript box in React, tagging it with a context or response kind for CSS hooks.
components/TurnWrittenFiles.tsx        A React client component that shows a popover dialog listing the files a chat turn wrote, letting users open each one in the preview pane.
components/WorkerPicker.tsx            Client-side picker component that lets users select a worker for a new session and start or restart it, with confirmation prompts when a restart would interrupt a running job or cache.
components/WorktreeCreateForm.tsx      Renders the inline form where users type a branch name and create a new git worktree, with optional cancel and error display.
components/session-catalog-helpers.ts  Merges a refreshed catalogue row into the on-screen session, clearing stale optional fields the spread would keep.
components/terminal-tab-state.ts       Defines the terminal tab data shape, creates new tabs, and validates saved tab state from storage for the web terminal UI.
```
