# lib: file-*

Files that no reference doc names, grouped by directory and filename prefix. Back to the [file map](../file-map.md).

```
lib/file-dirent.ts          Resolves whether a directory entry is a directory, falling back to a stat call when the entry type is unknown.
lib/file-explorer-state.ts  Persists the file explorer's open or closed state in browser local storage, defaulting to open when storage is unavailable.
lib/file-upload.ts          Validates uploaded file names, detects conflicting targets in a directory, and safely replaces existing regular files for upload requests.
```
