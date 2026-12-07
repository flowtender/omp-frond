# hooks: other

Files that no reference doc names, grouped by directory and filename prefix. Back to the [file map](../file-map.md).

```
hooks/createLocalSettingsStore.ts  Shared localStorage store behind those per-browser settings.
hooks/useApplyOffer.ts             Holds the chat a saved edit was made for, fixed when the edit is saved, so a later chat switch cannot redirect the offer to apply it.
hooks/useChatScrollMode.ts         Stores the chat scroll mode preference, either "follow" or "anchor", persisted in localStorage and shared with React components.
hooks/useEnterSendMode.ts          A React hook and shared store that persist the Enter-to-send preference, letting chat inputs choose between plain Enter or Ctrl+Enter.
hooks/useFilesPlacement.ts         React hook and store that persist the desktop sidebar's file browser placement, below sessions or in a tab, across browser tabs.
hooks/useFormattedEvalCode.ts      A React hook that formats an eval cell: finished pieces while it streams, then the whole cell once it is complete.
hooks/useHeaderControls.ts         Creates persisted, cross-component visibility toggles for the header's theme and language switches, read via React hooks.
hooks/useI18n.tsx                  Provides React context for the UI locale, including persisted language selection, browser-language detection, and translation lookup.
hooks/useMcpOAuth.ts               Runs an MCP server's OAuth sign-in and sign-out over `/api/mcp/oauth` and exposes the step the sign-in waits on.
hooks/useMobileCloseRequest.ts     React hook that wires the browser's CloseWatcher API so Android Back triggers an open surface's close handler without touching history.
hooks/useModelPresets.ts           A React hook that loads omp's model presets for a working directory, re-reading them when the model configuration changes.
hooks/usePopupPlacement.ts         React hook that tracks whether a popup anchored to an element opens above or below it, and how tall it may be.
hooks/useProviderUsage.ts          A React hook that polls the server each minute for the subscription usage of the active model's provider account and of every other provider account.
hooks/usePythonFormat.ts           A React hook module that stores the user's Python formatting preference in local storage, syncs it across browser tabs, and reports which formatters the server has installed.
hooks/useScrollDebug.ts            Logs scroll faults to the console, with the code that last wrote the scroll offset, when `localStorage["omp-frond:scroll-debug"]` is "1".
hooks/useScrollbarVisibility.ts    React hook that shows a scrollable element's scrollbar on hover or scroll and hides it after a short delay.
hooks/useSessionReload.ts          Settings panels' session reload, asking first while the chat's cache is warm.
hooks/useSessionUiState.ts         React hook that syncs sidebar session pin, archive, and order state with the server, applying writes optimistically and queueing them in order.
hooks/useShowCostWithUsage.ts      A React hook and persisted setter that let users keep cash cost visible alongside subscription usage.
hooks/useSidebarMotion.ts          Provides the timed phase state, the derived fold and archive-view visibility rules, and the transform slide of the files section for the sidebar's files-section and archive-view animations.
hooks/useSnapshotLines.ts          Provides the transcript's file-line lookup to tool cards, so a streaming edit can show the lines it replaces.
hooks/useToolDisplayPreference.ts  React hook and setter that persist per-tool display toggles to localStorage and sync them across components and tabs.
hooks/useWireIncoming.ts           Marks the transcript item the live request's wire runs into, so its card blooms in time with the wire's spark.
```
