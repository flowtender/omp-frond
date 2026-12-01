"use client";

/** React hook that keeps the screen on while `active` is true and the page is visible, re-requesting the lock after the browser drops it. */

import { useEffect } from "react";

/**
 * Browsers release a screen wake lock whenever the page is hidden, so the lock is
 * requested again on `visibilitychange`. A browser without the Wake Lock API, or one
 * that refuses the request (low battery, no permission), leaves the screen to its timeout.
 */
export function useScreenWakeLock(active: boolean): void {
  useEffect(() => {
    if (!active || typeof navigator === "undefined" || !navigator.wakeLock) return;
    const wakeLock = navigator.wakeLock;
    let sentinel: WakeLockSentinel | null = null;
    let requesting = false;
    let cancelled = false;

    const acquire = async () => {
      if (cancelled || requesting || sentinel || document.visibilityState !== "visible") return;
      requesting = true;
      try {
        const granted = await wakeLock.request("screen");
        if (cancelled) {
          await granted.release().catch(() => {});
          return;
        }
        sentinel = granted;
        granted.addEventListener("release", () => {
          if (sentinel === granted) sentinel = null;
        });
      } catch {
        // Refused; the next visibility change tries again.
      } finally {
        requesting = false;
      }
    };

    void acquire();
    document.addEventListener("visibilitychange", acquire);
    return () => {
      cancelled = true;
      document.removeEventListener("visibilitychange", acquire);
      void sentinel?.release().catch(() => {});
      sentinel = null;
    };
  }, [active]);
}
