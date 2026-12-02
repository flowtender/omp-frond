/** Lets a card tell its transcript row that its height is still changing (a fetch, a diagram render) and when it has stopped, through bubbling DOM events. */

import { useLayoutEffect, useRef } from "react";

export const ROW_SETTLING_EVENT = "frond-row-settling";
export const ROW_SETTLED_EVENT = "frond-row-settled";

/** While `pending`, the element the returned ref is attached to counts as unsettled: its row stays mounted, and a settled event follows when `pending` ends. */
export function useSettling<T extends HTMLElement>(pending: boolean) {
  const ref = useRef<T>(null);
  useLayoutEffect(() => {
    const element = ref.current;
    if (!pending || !element) return;
    element.dispatchEvent(new Event(ROW_SETTLING_EVENT, { bubbles: true }));
    return () => void element.dispatchEvent(new Event(ROW_SETTLED_EVENT, { bubbles: true }));
  }, [pending]);
  return ref;
}
