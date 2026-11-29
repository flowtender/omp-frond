/** Detects two scroll faults from a stream of container samples: the offset falling while follow is on, and follow staying off at the bottom. */

export interface ScrollSample {
  time: number;
  scrollTop: number;
  scrollHeight: number;
  clientHeight: number;
  /** Whether follow is on, i.e. the tail is meant to stay in view. */
  following: boolean;
  /** Whether the user scrolled, pressed or typed a scroll key a moment ago. */
  userIntent: boolean;
}

export type ScrollAnomaly =
  | {
    kind: "scroll-decreased";
    from: ScrollSample;
    to: ScrollSample;
    /** The scroll offset the browser had to give up because the content shrank, as opposed to code writing it. */
    clampedByShrink: boolean;
  }
  | { kind: "follow-missed-at-bottom"; since: ScrollSample; to: ScrollSample };

/** Offset in px under which a change is layout rounding, not a scroll. */
const TOLERANCE = 1;
/** Time at the bottom with follow off before it counts as missed, so the scroll handler can still catch up. */
const MISSED_AFTER_MS = 400;

const maxScrollTop = (sample: ScrollSample) => Math.max(0, sample.scrollHeight - sample.clientHeight);
const atBottom = (sample: ScrollSample) => maxScrollTop(sample) - sample.scrollTop <= TOLERANCE;

export interface ScrollWatch {
  /** Feeds the next sample; returns the faults it revealed. */
  observe(sample: ScrollSample): ScrollAnomaly[];
}

export function createScrollWatch(): ScrollWatch {
  let previous: ScrollSample | undefined;
  let missedSince: ScrollSample | undefined;
  let missedReported = false;

  return {
    observe(sample) {
      const found: ScrollAnomaly[] = [];
      if (previous && previous.following && sample.following && !sample.userIntent
        && previous.scrollTop - sample.scrollTop > TOLERANCE) {
        found.push({
          kind: "scroll-decreased",
          from: previous,
          to: sample,
          clampedByShrink: sample.scrollTop >= maxScrollTop(sample) - TOLERANCE && sample.scrollHeight < previous.scrollHeight,
        });
      }

      const missing = !sample.following && !sample.userIntent && atBottom(sample);
      if (!missing) {
        missedSince = undefined;
        missedReported = false;
      } else {
        missedSince ??= sample;
        if (!missedReported && sample.time - missedSince.time >= MISSED_AFTER_MS) {
          missedReported = true;
          found.push({ kind: "follow-missed-at-bottom", since: missedSince, to: sample });
        }
      }
      previous = sample;
      return found;
    },
  };
}
