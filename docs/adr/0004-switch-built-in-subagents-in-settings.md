# Switch built-in subagents in a settings file

## Status

Proposed, 2026-11-28.

## Context

omp-frond ships its own subagent implementation (`lib/subagents.ts`) with built-in profiles defined as constants. Every other profile is a markdown file, whose `enabled: false` frontmatter switches it off. A built-in has no file to carry that key. Switching one off by writing a same-name file would freeze a full copy of its prompt and leave a file that other runtimes reading the same directories also see.

## Decision

Both switches live in `<agent dir>/agents/settings.json` (`lib/subagent-settings.ts`):

- `builtInEnabled` turns the integrated subagent feature on. It is off unless the file says `true`, and an unreadable file reads as off.
- `disabledBuiltIns` lists built-in profile names that are switched off. Names keep their spelling and position and are matched case-insensitively. A name no built-in claims is kept, because it usually comes from a newer build. An unreadable file fails open here, so built-in profiles do not vanish from the Agents panel.

A built-in is not editable in place. Changing its prompt, tools or model means saving a same-name profile file, which replaces the built-in and carries its own `enabled` key.

## Consequences

- Disabling a built-in writes no `.md` file, and its prompt keeps tracking the version omp-frond ships.
- A session keeps the profile list it was created with. A disabled built-in cannot be started because the spawn check re-reads the setting, but it stays advertised until the session reloads.
