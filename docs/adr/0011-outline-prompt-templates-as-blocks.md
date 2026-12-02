# Outline prompt templates as blocks

## Status

Proposed, 2026-12-02.

## Context

omp's bundled system prompt is one 257-line Jinja template (SDK 19.4.0, `prompts/system/system-prompt.md`). It reads 35 variables. Twenty of them come from settings (`personality`, `encourageEdits`, `tui.renderMermaid`, `tui.renderSvg`, `tui.renderEmbeds`, `tui.autoGraph`, `tui.reactions`, `tools.intentTracing`, `task.eager` and others), and it switches whole sections on and off with `{% if %}` blocks. Editing a copy of it as one textarea ([ADR 0010](0010-edit-prompt-files-by-choosing-the-file.md)) leaves the user to find a section, see which setting controls it, and keep every `{% if %}` and `{% endif %}` paired while cutting or moving text.

The template's structure is regular but not simple:

- Headings come in three forms: `⁂ Group`, `#` and `##`, and `<critical>` blocks. Other XML tags (`<skills>`, `<generic-rules>`, `<domain-rules>`) only wrap loops over runtime data.
- A conditional can span several headings (`{% if "task" in tools %}` opens before `# Delegation` and closes after `## Delegation gates`), and one conditional can hold two headings (`# 2. Hand-off` and `# 2. Verify`). Cutting at headings alone would split `{% if %}` from its `{% endif %}`.
- The template syntax changed from Handlebars to Jinja in 19.4.0, and the heading set changed in 5 of the last 39 releases (checked 2026-12-02), once as a full restructure of the workflow section (18.19.0).

omp's template engine (`@oh-my-pi/pi-utils/template`) drops `{# … #}` comments and owns blank lines, so text can be commented out, moved or removed without leaving gaps.

## Decision

- Settings › Prompts gains a Blocks editor beside the existing Source textarea. Source stays the default and always shows exactly the saved text. The editor is offered for the bundled tab, `SYSTEM_TEMPLATE.md` tabs and model templates. Literal files (`SYSTEM.md`, append, title) are text the model receives as written, so they have no tags to outline or comment out.
- A block starts at a heading (`⁂ `, `#` to `######`) or a `<critical>` tag at the start of a line outside every `{% if %}`, `{% for %}`, `{% filter %}` or `{% block %}` scope, code fence and comment, or at a scope that opens with such a heading, or at a block that is turned off. `lib/prompt-blocks.ts` finds them with its own tag scanner, so every block is balanced and a template can be cut and rejoined at block starts without breaking a tag. A template whose tags do not pair up has no blocks; the editor names the line and leaves the fix to Source.
- A block owns the blocks after it with a deeper heading level. The text before the first heading is pinned.
- The editor opens a block as its own textarea, swaps a block (with the blocks it owns) with its sibling above or below, and turns a block off. Turning a block off wraps it in `{# disabled … #}`, which omp ignores and every editor shows; turning it on unwraps it. A block that already holds a comment cannot be wrapped, because a comment ends at its first `#}`.
- Each block lists the settings behind the variables it reads, from `lib/prompt-variables.ts`, and a chip opens that setting on its own page in Settings with the row outlined. The editor holds no copy of the setting controls.
- Tests pin what an SDK upgrade can change. `lib/prompt-blocks.test.mjs` pins the bundled prompt's outline (titles and levels), that blocks tile it exactly, and that turning off or moving any block still compiles with omp's engine. `lib/prompt-variables.test.mjs` fails when the bundled prompt reads a variable that is neither mapped to a setting nor listed as supplied by the session, and when a mapped setting no longer has an entry on the settings page.

Rejected: a fixed list of blocks kept in code. It would repeat the prompt's structure by hand, fail on about one release in eight, and describe none of a user's edited copy.

## Consequences

A user can find, disable, reorder and edit a section of the bundled prompt without reading all of it, and can reach the setting that changes what a section says.

The saved file is the whole template. An SDK upgrade changes omp's bundled prompt and leaves a user's copy as it was; the Bundled tab still shows the new text beside it.

An SDK upgrade that changes the bundled outline, its template syntax or its variables fails the two test files by name, and the fix is either to update the pinned outline and tables or to change the scanner.

The trial should show:

- whether users keep to Source or switch to Blocks for editing a copy of the bundled prompt;
- whether turning blocks off and moving them is used, or only reading and opening them;
- whether the chips are enough to find the setting behind a section, or the setting's current value needs to show beside the block.
