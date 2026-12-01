# hooks: other

Files that no reference doc names, grouped by directory and filename prefix. Back to the [file map](../file-map.md).

```
hooks/createLocalSettingsStore.ts  Shared localStorage store behind those per-browser settings.
hooks/useChatScrollMode.ts         Stores the chat scroll mode preference, either "follow" or "anchor", persisted in localStorage and shared with React components.
hooks/useDisplaySettings.ts        A shared client-side store that fetches omp's render-affecting display settings and exposes them to React components.
hooks/useDragDrop.ts               Shared drag/drop state.
hooks/useEnterSendMode.ts          A React hook and shared store that persist the Enter-to-send preference, letting chat inputs choose between plain Enter or Ctrl+Enter.
hooks/useFilesPlacement.ts         React hook and store that persist the desktop sidebar's file browser placement, below sessions or in a tab, across browser tabs.
hooks/useFontPreferences.ts        React hook and store that persist UI and mono font family and weight choices to localStorage and sync them to CSS variables.
hooks/useFormattedEvalCode.ts      A React hook that formats an eval cell: finished pieces while it streams, then the whole cell once it is complete.
hooks/useGroupDrag.ts              Pointer-driven hook that lets users drag project group headers to reorder groups in the session tree, with long-press activation for touch and pen input.
hooks/useHeaderControls.ts         Creates persisted, cross-component visibility toggles for the header's theme and language switches, read via React hooks.
hooks/useI18n.tsx                  Provides React context for the UI locale, including persisted language selection, browser-language detection, and translation lookup.
hooks/useMobileCloseRequest.ts     React hook that wires the browser's CloseWatcher API so Android Back triggers an open surface's close handler without touching history.
hooks/useModelPresets.ts           A React hook that loads the model presets for a chat and activates one into its project, reporting the result through a notice callback.
hooks/usePopupPlacement.ts         React hook that tracks whether a popup anchored to an element opens above or below it, and how tall it may be.
hooks/usePrismLanguages.ts         A React hook that loads all Prism syntax languages on demand and reports when highlighters can render colored code.
hooks/useProviderUsage.ts          A React hook that polls the server each minute for the subscription usage report of the active model's provider account.
hooks/usePythonFormat.ts           A React hook module that stores the user's Python formatting preference in local storage, syncs it across browser tabs, and reports which formatters the server has installed.
hooks/useResizablePanel.ts         A React hook that makes a panel resizable by pointer drag or keyboard, clamping its width to window limits and persisting the user's choice in local storage.
hooks/useScrollDebug.ts            Logs scroll faults to the console, with the code that last wrote the scroll offset, when `localStorage["omp-frond:scroll-debug"]` is "1".
hooks/useScrollbarVisibility.ts    React hook that shows a scrollable element's scrollbar on hover or scroll and hides it after a short delay.
hooks/useSessionEventNotices.ts    Which session-event lines the chat draws (localStorage).
hooks/useSessionUiState.ts         React hook that syncs sidebar session pin, archive, and order state with the server, applying writes optimistically and queueing them in order.
hooks/useShowCostWithUsage.ts      A React hook and persisted setter that let users keep cash cost visible alongside subscription usage.
hooks/useSidebarMotion.ts          Provides the timed phase state and the derived fold and archive-view visibility rules for the sidebar's files-section and archive-view animations.
hooks/useSnapshotLines.ts          Provides the transcript's file-line lookup to tool cards, so a streaming edit can show the lines it replaces.
hooks/useTerminalTheme.ts          Terminal's own dark/light choice (localStorage).
hooks/useTheme.ts                  Theme state.
hooks/useTokenDisplay.ts           React hook that persists and subscribes to the user's token display mode (flow, text, or off) via localStorage.
hooks/useToolDisplayPreference.ts  React hook and setter that persist per-tool display toggles to localStorage and sync them across components and tabs.
```
