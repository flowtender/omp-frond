# Animate only on the compositor

## Status

Proposed, 2026-12-01.

## Context

The live token-flow animations drew on the main thread. The wire sparks and the draw-in of a wire animated `stroke-dashoffset` on SVG paths, and the orbit around the model icon animated the dash of an SVG `rect` under a `drop-shadow` filter. Each frame repainted the SVG's invalidated area, and several wires drawing at once repainted several such areas per frame on the thread that also runs React, layout and scroll following.

`transform` and `opacity` animations, whether written in CSS or with `Element.animate()`, can run on the compositor without main-thread work per frame. Animating other properties (`stroke-dashoffset`, `background-position`, `box-shadow`, `filter`, `outline`, `height`, `width`, custom properties) costs style, layout or paint on every frame.

## Decision

- Animations and eye candy animate only `transform` (including `translate`, `rotate` and `scale`) and `opacity`.
- An effect that needs another look is built from static content moved by those two properties. The orbit around the model icon is a conic gradient rotated under a static ring mask (`components/SparkOutline.tsx`). A wire spark is beads translated along keyframes sampled from the rail's path (`components/WireSpark.tsx`, `lib/wire-spark.ts`). A wire draws in as overlay pieces that scale or fade in (`components/WireDraw.tsx`, `lib/wire-draw.ts`).
- These techniques count as compositor work and need no justification:
  - **Static clips and masks.** A `mask`, `mask-image`, `clip-path` or `overflow: hidden` with `border-radius` that never changes, on an element or an ancestor of an element animated by `transform` or `opacity`. The browser rasterizes the mask once, and the animated content moves under it. The orbit's ring mask is one. Animating the mask or clip itself (`clip-path`, `mask-position`, `mask-size`) is not covered.
  - **Animated images and textures.** An animated GIF, WebP, APNG or AVIF, or a texture such as a pre-rendered gradient sprite, used as the content of an element that is placed with `transform` and `opacity`. The compositor advances an animated image's frames without the main thread. Each frame change re-rasterizes the image's tiles, so the cost grows with its pixel area and frame rate, and its colours are fixed in the file, so it cannot follow `--session-ink`.
  - **Stacks of alpha-blended elements.** Several translucent elements layered at one place, each animating only `transform` and `opacity`, such as the beads of a wire spark or the bands of the card waves. The compositor blends them on the GPU, and the cost grows with the covered pixel area times the number of layers.
  - **Static shadows and filters.** A `box-shadow` that never changes is rasterized once with its box. A `filter` that never changes, on a wrapper whose content animates by `transform` or `opacity`, is applied by the compositor to the wrapper's render surface each frame: it adds GPU work and no main-thread work. The orbit's `drop-shadow` is one.
- Layout changes are allowed when they happen once, at the state change. Animating a layout property (`height`, `width`, `margin`, `top`, `bottom`) frame by frame is not. The layout takes its final state at once, and the motion is emulated with `transform` on the content and on the elements after it, sliding them from where the old layout had them. `components/useTranscriptFold.ts` does this for the fold's tilt and slide.
- Any animation of another property carries a comment at its keyframes, transition or `animate()` call that names the property and why no transform or opacity version works. An animation without that comment is a defect.
- The decision covers motion that plays on its own or marks an event: entrances, loops, glows, draw-ins, folds, popovers and toasts. Pointer-state colour changes (hover, focus, pressed) are outside it.
- Scroll offset writes that follow content, such as the transcript's scroll follower, are not animation and stay on the main thread.

## Consequences

- A new animation is reviewed for its properties, and the reviewer looks for the comment when it uses any other.
- Wires, sparks and the orbit cost no repaint per frame. Their geometry is computed once per layout change, not once per frame.
- Some looks change: a spark is a comet of beads and not a dash, a wire corner fades in and does not draw along its length, and the orbit moves at constant angular speed, so it is faster at the corners of the icon.
- Animations that do not yet follow the decision need migrating or a justification comment: `chat-composer-shimmer` (`background-position`, infinite), `chat-attention-ring` (`outline`), `notice-shelf-in` and `notice-shelf-out` (`height`, margins), `session-info-pop` in `components/AppShell.tsx` (`filter`, `background`, `box-shadow`), `saved-pop` and `saved-check-draw` (`box-shadow`, `stroke-dashoffset`), `scroll-fade-start` and `scroll-fade-end` (custom properties on a scroll timeline), the bracket `width` and spacer `height` animations in `components/useTranscriptFold.ts`, `chat-wire-arrow` (`opacity` on an SVG path, which the compositor does not take), and the `height` and `bottom` transitions in `app/sidebar.css`.
