# lib: row-*

Files that no reference doc names, grouped by directory and filename prefix. Back to the [file map](../file-map.md).

```
lib/row-height-estimate.worker.ts  Web Worker that prices transcript rows from their text with OffscreenCanvas text metrics, so estimating a long conversation never blocks the main thread.
lib/row-height-estimator.ts        Sends rows to the estimate worker and returns their heights; a failed or unsupported worker yields no estimates, never main-thread work.
lib/row-height-layouts.ts          Decides which stored transcript layouts of one conversation to keep: expired ones go, then the emptiest, never the one in use.
lib/row-height-store.ts            Persists each conversation's measured transcript layouts in the browser's IndexedDB; every operation quietly does nothing where IndexedDB is unavailable.
```
