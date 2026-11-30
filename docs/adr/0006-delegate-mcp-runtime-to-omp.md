# Delegate MCP runtime to omp

## Status

Accepted, 2026-11-30.

## Context

The omp SDK discovers MCP servers and connects them when it starts a session. The browser needs configuration controls and previews without starting connections or exposing credentials. [ADR 0003](0003-gate-project-code-before-agent-start.md) governs project trust before the worker admits project MCP configuration.

## Decision

omp-frond delegates MCP discovery, credentials, connections, and tool registration to the omp SDK. omp-frond owns browser controls, native configuration editing, and redacted previews that do not resolve values or connect. Browser actions that need live MCP state or reconnects use the SDK interface for the selected session, not a process-global manager.

## Consequences

omp-frond does not maintain a parallel MCP runtime. If a feature needs a capability the SDK does not expose, omp-frond will evaluate that gap when the feature is needed.

A session that borrows a manager rather than owning one cannot reconnect through the SDK: `session.reloadMCPServers()` is a no-op for it, so a process-global manager would leave browser-driven reloads silent failures. Reconnects therefore go through the selected session's own manager.

Project MCP configuration is admitted only for trusted openings. For untrusted openings, `lib/rpc-manager.ts` overlays `mcp.enableProjectConfig: false` on the session settings, so the SDK does not load project MCP servers.
