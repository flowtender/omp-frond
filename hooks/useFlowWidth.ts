/** Tracks the transcript column's width for the token-flow wires and re-renders only them when it changes. */

import { createContext, useContext, useLayoutEffect, useMemo, useSyncExternalStore, type RefObject } from "react";

export interface FlowWidth {
  subscribe: (listener: () => void) => () => void;
  get: () => number;
  /** Follows the width of `element` until the returned function is called. */
  observe: (element: Element) => () => void;
}

export function createFlowWidth(): FlowWidth {
  let width = 0;
  const listeners = new Set<() => void>();
  return {
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    get: () => width,
    observe(element) {
      const update = (next: number) => {
        if (next === width) return;
        width = next;
        for (const listener of listeners) listener();
      };
      update(element.getBoundingClientRect().width);
      const observer = new ResizeObserver(([entry]) => update(entry.contentRect.width));
      observer.observe(element);
      return () => observer.disconnect();
    },
  };
}

/** Without a provider the width is unknown and the wires draw nothing. */
export const FlowWidthContext = createContext<FlowWidth>({ subscribe: () => () => {}, get: () => 0, observe: () => () => {} });

export function useFlowWidth() {
  const store = useContext(FlowWidthContext);
  return useSyncExternalStore(store.subscribe, store.get, () => 0);
}

/** A width store following the element `ref` holds, for a column that draws token-flow wires while `enabled`. */
export function useObservedFlowWidth(ref: RefObject<Element | null>, enabled: boolean) {
  const store = useMemo(() => createFlowWidth(), []);
  useLayoutEffect(() => {
    const element = ref.current;
    return enabled && element ? store.observe(element) : undefined;
  }, [ref, enabled, store]);
  return store;
}
