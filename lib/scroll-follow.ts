/** Glides a scroll container toward its bottom with a critically damped spring, so streamed content arrives as motion instead of a snap. */

/** Spring rate in rad/s; the glide settles in roughly 5.8 / OMEGA seconds. */
const OMEGA = 14;
/** Longest frame step the spring integrates, so a backgrounded tab does not jump on return. */
const MAX_STEP_SECONDS = 0.05;
/** Distance in px and speed in px/s below which the glide lands on the target. */
const SETTLE_DISTANCE = 0.5;
const SETTLE_SPEED = 5;
/** Larger gap between scrollTop and the last written position means something else scrolled. */
const EXTERNAL_SCROLL_TOLERANCE = 1.5;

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

export interface ScrollFollower {
  /** Start or keep gliding the container toward its bottom; snaps when animations are off. */
  follow(container: HTMLElement): void;
  /** Stop gliding and leave the container where it is. */
  cancel(): void;
  /**
   * The next follow() lands on the bottom at once, then the glide resumes. Meant for a session's first open,
   * where content settling after the first scroll must not glide; the request lapses after the first paint.
   */
  snapNextFollow(): void;
}

export function createScrollFollower(): ScrollFollower {
  let container: HTMLElement | null = null;
  let frame = 0;
  let lastTime = 0;
  let lastWritten = 0;
  let state: SpringState = { position: 0, velocity: 0 };
  let snapNext = false;
  let snapExpiry = 0;

  const bottom = (element: HTMLElement) => Math.max(0, element.scrollHeight - element.clientHeight);

  const tick = (now: number) => {
    frame = 0;
    if (!container) return;
    const target = bottom(container);
    // A write from anywhere else (a shrinking viewport, a restored position) becomes the new start.
    if (Math.abs(container.scrollTop - lastWritten) > EXTERNAL_SCROLL_TOLERANCE) {
      state = { position: container.scrollTop, velocity: 0 };
    }
    const dt = Math.min((now - lastTime) / 1000, MAX_STEP_SECONDS);
    lastTime = now;
    state = stepSpring(state, target, dt);
    const settled = Math.abs(target - state.position) < SETTLE_DISTANCE && Math.abs(state.velocity) < SETTLE_SPEED;
    container.scrollTop = settled ? target : state.position;
    lastWritten = container.scrollTop;
    if (settled) {
      state = { position: lastWritten, velocity: 0 };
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
        next.scrollTop = bottom(next);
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
