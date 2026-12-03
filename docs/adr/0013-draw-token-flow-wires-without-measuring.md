# Draw token-flow wires without measuring

## Status

Accepted, 2026-12-02.

## Context

Flow mode drew its wires in one pass over the transcript DOM (`useTokenFlowConnections`, now removed). After every layout change it measured each row and card with `getBoundingClientRect()`, computed each wire's path from the measured boxes of the row before and the row after, and wrote it into the SVG. Three things followed from measuring neighbours:

- The wires had to undo motion the layout did not own: an entrance's slide, the float and sideways move of the latest prompt, and a fold in motion, whose rows could not be measured until it ended.
- Gaps between rows and cards differed (margins, footers, group padding). The measuring code absorbed the differences, so no one fixed them.
- Every resize, scroll and mutation of the transcript scheduled a measuring pass on the thread that also runs React and scroll following.

Wires only ever sit on two rails, a quarter and three quarters of the transcript column, and there are a few kinds of wire row: input to model to output, model to tool calls, model to user, an open fold's two rows, a collapsed fold and a compaction.

## Decision

- A wire is a fixed shape drawn inside the row that owns it. Its path depends only on the width of the transcript column, which `useFlowWidth` observes once for the whole column, and on constants for the row's designed height (`lib/flow-wires.ts`). A row never reads another row's or card's box.
- Each wire row owns the space around its content (`--flow-gap` above and below), with no margin on the cards beside it, so every wire starts and ends at a card's edge. A difference in spacing between two places is a layout defect to fix in the stylesheet, not a case for the wire code.
- What a row needs from its neighbours is derived from the order of the transcript's rows, not from their boxes: the rail an open-fold row or a collapsed fold arrives on and leaves on, whether the wire ends in an arrow, and which card the live request's wire runs into (`lib/flow-rails.ts`). `ChatTranscript` passes them to the rows as props.
- The wire from the last user handoff to the composer is drawn inside the spacer after the transcript and fills it, whatever its height.
- A fold's wires belong to its rows, so they move with the rows that the fold's motion tilts and slides (see [ADR 0007](0007-animate-only-on-the-compositor.md)); nothing waits for the motion to end or announces the final layout.

## Consequences

- The wire code reads no DOM and runs no pass after layout, scroll or mutation. A resize of the column re-renders only the wire components.
- The sparks and draw-ins still sample a rail's path in px; the path changes only when the column's width does.
- A handoff row that grows past its designed height (wrapped tool icons) stretches its SVG vertically; its corners become slightly elliptical there, and its stroke keeps its width (`vector-effect: non-scaling-stroke`).
- The numbers that `lib/flow-wires.ts` repeats from the stylesheet (`--flow-gap`, the rows' content heights) must change together.
- A transcript that is shorter than the viewport draws no wire into the empty space above the composer, except under "Keep latest prompt at top", whose spacer the wire fills.
- The subagent panel draws the model row's wire with the same width observation and has no rows around it.
