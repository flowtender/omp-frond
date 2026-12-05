/** Glides a scroll container toward where a streaming tail should rest, with a critically damped spring. */

import { CHAT_REPLY_TOP_INSET } from "./chat-lazy-load";

/** Spring rate in rad/s; the glide settles in roughly 5.8 / OMEGA seconds. */
const OMEGA = 14;
/** Longest frame step the spring integrates, so a backgrounded tab does not jump on return. */
const MAX_STEP_SECONDS = 0.05;
/** Distance in px and speed in px/s below which the glide lands on the target. */
const SETTLE_DISTANCE = 0.5;
const SETTLE_SPEED = 5;
/** Larger gap between scrollTop and the last written position means something else scrolled. */
const EXTERNAL_SCROLL_TOLERANCE = 1.5;
/** Space in px kept below the edit cursor when the glide stops at it. */
const CURSOR_MARGIN = 24;

export interface SpringState {
  position: number;
  velocity: number;
}

/** Exact critically damped step, stable for any dt. */
export function stepSpring(state: SpringState, target: number, dt: number, omega = OMEGA): SpringState {
  const offset = state.position - target;
  const push = state.velocity + omega * offset;
  const decay = Math.exp(-omega * dt);
  return {
    position: target + (offset + push * dt) * decay,
    velocity: (state.velocity - push * omega * dt) * decay,
  };
}

const bottomOf = (element: HTMLElement) => Math.max(0, element.scrollHeight - element.clientHeight);

export interface FollowTarget {
  /** Scroll offset the glide ends at. */
  top: number;
  /** The `data-follow-stop` element whose top limits `top`, when it does. */
  stop: Element | null;
}

/**
 * Where a follow glide ends. Usually the bottom; while an edit streams into a diff taller than what it has written
 * so far, just below the edit's last written line (`data-follow-cursor`) so the writing stays in view; and never
 * past the point where the last `data-follow-stop` element (a streaming final reply) meets the top of the viewport.
 * A stop element in `held` has already stopped a glide and no longer limits it.
 */
export function followTarget(element: HTMLElement, held: Element | null = null): FollowTarget {
  let top = bottomOf(element);
  const cursors = element.querySelectorAll("[data-follow-cursor]");
  const cursor = cursors[cursors.length - 1];
  if (cursor) {
    const cursorBottom = cursor.getBoundingClientRect().bottom - element.getBoundingClientRect().top + element.scrollTop;
    top = Math.min(top, Math.max(0, cursorBottom + CURSOR_MARGIN - element.clientHeight));
  }
  const stops = element.querySelectorAll("[data-follow-stop]");
  const stop = stops[stops.length - 1];
  if (!stop || stop === held) return { top, stop: null };
  const stopTop = Math.max(0, stop.getBoundingClientRect().top - element.getBoundingClientRect().top + element.scrollTop - CHAT_REPLY_TOP_INSET);
  return stopTop <= top ? { top: stopTop, stop } : { top, stop: null };
}

export interface ScrollFollowerOptions {
  /** Called when a glide has come to rest at a stop element's top; that stop never limits this follower again. */
  onStop?: () => void;
}

export interface ScrollFollower {
  /** Start or keep gliding the container toward its follow target; snaps when animations are off. */
  follow(container: HTMLElement): void;
  /** Stop gliding and leave the container where it is. */
  cancel(): void;
  /** Whether a scroll event at `scrollTop` came from this follower's latest write; each write is claimed once, and cancel() drops it. */
  claimScroll(scrollTop: number): boolean;
  /**
   * The next follow() lands on the target at once, then the glide resumes. Meant for a session's first open,
   * where content settling after the first scroll must not glide; the request lapses after the first paint.
   */
  snapNextFollow(): void;
}

export function createScrollFollower({ onStop }: ScrollFollowerOptions = {}): ScrollFollower {
  let container: HTMLElement | null = null;
  let frame = 0;
  let lastTime = 0;
  let lastWritten = 0;
  let state: SpringState = { position: 0, velocity: 0 };
  let snapNext = false;
  let snapExpiry = 0;
  let held: Element | null = null;
  let unclaimed: number | null = null;

  const tick = (now: number) => {
    frame = 0;
    if (!container) return;
    const { top: target, stop } = followTarget(container, held);
    // A write from anywhere else (a shrinking viewport, a restored position) becomes the new start.
    if (Math.abs(container.scrollTop - lastWritten) > EXTERNAL_SCROLL_TOLERANCE) {
      state = { position: container.scrollTop, velocity: 0 };
    }
    // A frame timestamp can precede the clock follow() read, and a negative step would run the spring backwards.
    const dt = Math.min(Math.max((now - lastTime) / 1000, 0), MAX_STEP_SECONDS);
    lastTime = now;
    state = stepSpring(state, target, dt);
    const settled = Math.abs(target - state.position) < SETTLE_DISTANCE && Math.abs(state.velocity) < SETTLE_SPEED;
    container.scrollTop = settled ? target : state.position;
    lastWritten = container.scrollTop;
    unclaimed = lastWritten;
    if (settled) {
      state = { position: lastWritten, velocity: 0 };
      if (stop) {
        held = stop;
        onStop?.();
      }
      return;
    }
    frame = requestAnimationFrame(tick);
  };

  return {
    follow(next) {
      const animated = next.closest("[data-chat-animations]") !== null
        && !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      if (!animated || snapNext) {
        snapNext = false;
        this.cancel();
        const { top, stop } = followTarget(next, held);
        next.scrollTop = top;
        unclaimed = next.scrollTop;
        if (stop) {
          held = stop;
          onStop?.();
        }
        return;
      }
      if (frame) {
        container = next;
        return;
      }
      container = next;
      state = { position: next.scrollTop, velocity: 0 };
      lastWritten = next.scrollTop;
      lastTime = performance.now();
      frame = requestAnimationFrame(tick);
    },
    cancel() {
      if (frame) cancelAnimationFrame(frame);
      frame = 0;
      unclaimed = null;
    },
    claimScroll(scrollTop) {
      if (unclaimed === null || Math.abs(scrollTop - unclaimed) > EXTERNAL_SCROLL_TOLERANCE) return false;
      unclaimed = null;
      return true;
    },
    snapNextFollow() {
      snapNext = true;
      cancelAnimationFrame(snapExpiry);
      // Two frames: the observers that report the opening layout run before the first paint.
      snapExpiry = requestAnimationFrame(() => {
        snapExpiry = requestAnimationFrame(() => { snapNext = false; });
      });
    },
  };
}
