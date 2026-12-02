# Serve custom tool icons by content hash

## Status

Proposed, 2026-12-02. To be tested with custom and project-scoped tools before acceptance.

## Context

`components/ToolBlockIcon.tsx` chose an icon from a hardcoded list of kinds keyed by tool name, and read `/tool-icons/<kind>.svg` from `public/`. A custom tool, an extension, an MCP server or a project could not have its own icon. omp's `CustomTool` and extension `ToolDefinition` types have no icon field, and `get_tools` returns only name, description and enabled state, so the SDK offers nothing to read.

A tool's icon has to reach the browser as a URL it can cache. An icon file may sit in the user's agent directory, in a project's `.omp/` directory or next to a tool's source file, so the browser cannot name files by path: a path from the browser would let a request read any file.

## Decision

- The worker builds a per-chat **icon index** (`lib/tool-icons-service.ts`, `GET /api/tool-icons?cwd=&sessionId=&openingId=`). The index maps exact tool names, MCP server names and name patterns to `{ url, color? }`. The browser (`hooks/useToolIconIndex.ts`, `components/ToolIconProvider.tsx`) loads it for the chat's folder and session, and `ToolBlockIcon` asks it before using a built-in icon.
- Each icon is an SVG of at most 64 KiB. The worker stores it under the SHA-256 of its bytes and serves it at `/api/tool-icons/<hash>.svg` with `Cache-Control: immutable`. The browser sends no path, so a request can name only a stored icon. The store lives on `globalThis.__ompToolIcons` and holds the newest 512 icons.
- Sources, first match wins, for a tool in the chat's session:
  1. The tool's own `icon`: a string or `{ icon, color }`, or a function that returns one, with a 2 s limit. The string is SVG markup or an SVG path relative to the tool's source file.
  2. An `.svg` with the tool file's name in the tool file's folder.
  3. The project's `.omp/tool-icons/`, then the user's `<agent dir>/tool-icons/`. Each has `tool-icons.json` entries (`tool` name pattern, `mcp` server name or `source` path pattern, each with an `icon` file inside that folder and an optional theme `color`), then files named `<tool name>.svg`.
  4. The built-in icon `ToolBlockIcon` picks from the tool name.
- Without a live session the index holds only what names alone can decide: the icon folders' name files, `tool` and `mcp` entries. `source`, the tool's own `icon` and the file beside the tool need the session's tool list.
- An untrusted project's icon folder is not read, as for its tools and MCP servers ([ADR 0003](0003-gate-project-code-before-agent-start.md)). A map entry's file has to stay inside its folder after links resolve.
- Icons stay alpha masks over a theme colour, as the built-in ones are. `color` names one of six theme tokens (`TOOL_ICON_COLORS` in `lib/tool-icon-index.ts`); an unknown name is dropped.

## Consequences

A user or project can give a tool an icon by dropping a file in a folder. An extension author can ship one with the tool and can compute it. omp ignores the extra `icon` member, so a tool that sets it works unchanged in the terminal.

Only SVG masks are supported: an icon has one colour, the theme colour it names or the danger colour on error. A multi-colour icon would need an `<img>` route and a rule for error state.

The `icon` member is a Frond convention, not an SDK contract. A later SDK field of the same name with another meaning would collide.

The store is in memory. After a worker restart a page that still holds an old URL gets 404 until it reloads the index (a chat change or a reload of the page).

A saved chat without a live session shows no `source`, own-`icon` or beside-the-tool icons.

The trial should show:

- whether tool authors set `icon` or prefer a file beside the tool;
- whether name patterns in `tool-icons.json` cover MCP servers without `mcp` entries;
- whether the 404 after a worker restart is noticed;
- whether one-colour masks are enough.
