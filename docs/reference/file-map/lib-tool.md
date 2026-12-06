# lib: tool-*

Files that no reference doc names, grouped by directory and filename prefix. Back to the [file map](../file-map.md).

```
lib/tool-execution-events.ts    Recognizes `tool_execution_*` events of calls that another tool made; imported by browser code, so it must not import the SDK.
lib/tool-execution-progress.ts  Extracts the latest non-empty text line from a tool's partial result, normalized and truncated to 500 characters, for displaying live execution progress.
lib/tool-finish-order.ts        Orders runs of tool calls by when each tool finished, keeping a call that is still running last, in call order.
```
