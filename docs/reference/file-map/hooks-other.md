# hooks: other

Files that no reference doc names, grouped by directory and filename prefix. Back to the [file map](../file-map.md).

```
hooks/useFormattedEvalCode.ts    A React hook that formats an eval cell: finished pieces while it streams, then the whole cell once it is complete.
hooks/useI18n.tsx                Provides React context for the UI locale, including persisted language selection, browser-language detection, and translation lookup.
hooks/usePopupPlacement.ts       React hook that tracks whether a popup anchored to an element opens above or below it, and how tall it may be.
hooks/useProviderUsage.ts        A React hook that polls the server each minute for the subscription usage report of the active model's provider account.
hooks/useResizablePanel.ts       A React hook that makes a panel resizable by pointer drag or keyboard, clamping its width to window limits and persisting the user's choice in local storage.
hooks/useScrollDebug.ts          Logs scroll faults to the console, with the code that last wrote the scroll offset, when `localStorage["omp-frond:scroll-debug"]` is "1".
hooks/useScrollbarVisibility.ts  React hook that shows a scrollable element's scrollbar on hover or scroll and hides it after a short delay.
hooks/useSessionUiState.ts       React hook that syncs sidebar session pin, archive, and order state with the server, applying writes optimistically and queueing them in order.
hooks/useSidebarMotion.ts        Provides the timed phase state and the derived fold and archive-view visibility rules for the sidebar's files-section and archive-view animations.
hooks/useTokenDisplay.ts         React hook that persists and subscribes to the user's token display mode (flow, text, or off) via localStorage.
```
