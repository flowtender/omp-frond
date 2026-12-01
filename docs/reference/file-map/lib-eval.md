# lib: eval-*

Files that no reference doc names, grouped by directory and filename prefix. Back to the [file map](../file-map.md).

```
lib/eval-code-format.ts    Formats JavaScript and Python notebook cells for display, using Prettier in the browser and a server endpoint for Python with a per-source cache.
lib/eval-format.worker.ts  Web Worker that formats a whole JavaScript eval cell with Prettier, so a large cell never blocks the main thread.
lib/eval-whole-format.ts   Formats a complete eval cell in one request, JavaScript in a Web Worker and Python on the server, and caches the answer for the cell's source and settings.
```
