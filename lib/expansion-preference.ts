/** Persists per-kind expansion modes for thinking, tool, process, and compaction panels, plus per-tool overrides of the tool mode (including icon-only), in browser storage and exposes them to React components. A scope provider replaces those modes inside one subtree. */

import { createContext, useContext, useMemo, useSyncExternalStore } from "react";

export type ExpansionKind = "thinking" | "tools" | "process" | "compaction";
export type ExpansionMode = "expanded" | "collapsed" | "failed" | "automatic" | "icon";

/** Modes that stand in for the browser-wide preferences inside a subtree, such as a subagent's transcript. */
export type ExpansionScope = Partial<Record<ExpansionKind, ExpansionMode>>;
const ExpansionScopeContext = createContext<ExpansionScope | null>(null);
export const ExpansionScopeProvider = ExpansionScopeContext.Provider;

/** The modes that replace the browser-wide preferences where the caller renders, or null outside any scope. */
export function useExpansionScope(): ExpansionScope | null {
  return useContext(ExpansionScopeContext);
}

const defaults: Record<ExpansionKind, ExpansionMode> = {
  thinking: "collapsed",
  tools: "collapsed",
  process: "automatic",
  compaction: "collapsed",
};
const eventName = "frond-expansion-preference-changed";
const storageKey = (kind: ExpansionKind) => `frond-expansion-${kind}`;

function validMode(kind: ExpansionKind, value: string | null): value is ExpansionMode {
  return value === "expanded" || value === "collapsed"
    || (kind === "tools" && (value === "failed" || value === "icon"))
    || (kind === "process" && value === "automatic");
}

export function getExpansionPreference(kind: ExpansionKind): ExpansionMode {
  if (typeof window === "undefined") return defaults[kind];
  try {
    const value = window.localStorage.getItem(storageKey(kind));
    if (validMode(kind, value)) return value;
    if (kind === "thinking" && value === null) {
      return window.localStorage.getItem("frond-thinking-expanded") === "true" ? "expanded" : "collapsed";
    }
  } catch {}
  return defaults[kind];
}

export function setExpansionPreference(kind: ExpansionKind, mode: ExpansionMode): void {
  if (typeof window === "undefined" || !validMode(kind, mode)) return;
  try {
    window.localStorage.setItem(storageKey(kind), mode);
  } catch {
    return;
  }
  window.dispatchEvent(new Event(eventName));
}

export function subscribeExpansionPreference(listener: () => void): () => void {
  window.addEventListener(eventName, listener);
  window.addEventListener("storage", listener);
  return () => {
    window.removeEventListener(eventName, listener);
    window.removeEventListener("storage", listener);
  };
}

export function useExpansionPreference(kind: ExpansionKind): ExpansionMode {
  const scoped = useContext(ExpansionScopeContext)?.[kind];
  const stored = useSyncExternalStore(
    subscribeExpansionPreference,
    () => getExpansionPreference(kind),
    () => defaults[kind],
  );
  return scoped ?? stored;
}

const toolOverridesKey = "frond-expansion-tool-overrides";
type ToolOverrides = Readonly<Record<string, ExpansionMode>>;
let toolOverridesCache: { raw: string | null; overrides: ToolOverrides } = { raw: null, overrides: Object.create(null) };

function readToolOverrides(): ToolOverrides {
  let raw: string | null = null;
  try {
    raw = window.localStorage.getItem(toolOverridesKey);
  } catch {}
  if (raw === toolOverridesCache.raw) return toolOverridesCache.overrides;
  const overrides: Record<string, ExpansionMode> = Object.create(null);
  try {
    for (const [name, mode] of Object.entries(JSON.parse(raw ?? "{}"))) {
      if (typeof mode === "string" && validMode("tools", mode)) overrides[name] = mode;
    }
  } catch {}
  toolOverridesCache = { raw, overrides };
  return overrides;
}

/** One tool's mode: its own override, else the mode every tool without an override follows. */
export function getToolExpansionPreference(toolName: string): ExpansionMode {
  if (typeof window === "undefined") return defaults.tools;
  return readToolOverrides()[toolName] ?? getExpansionPreference("tools");
}

export function setToolExpansionPreference(toolName: string, mode: ExpansionMode): void {
  if (typeof window === "undefined" || !validMode("tools", mode)) return;
  try {
    window.localStorage.setItem(toolOverridesKey, JSON.stringify({ ...readToolOverrides(), [toolName]: mode }));
  } catch {
    return;
  }
  window.dispatchEvent(new Event(eventName));
}

/** Sets the mode of every tool, including ones that load later, and drops the per-tool overrides. */
export function setAllToolExpansionPreferences(mode: ExpansionMode): void {
  if (typeof window === "undefined" || !validMode("tools", mode)) return;
  try {
    window.localStorage.removeItem(toolOverridesKey);
    window.localStorage.setItem(storageKey("tools"), mode);
  } catch {
    return;
  }
  window.dispatchEvent(new Event(eventName));
}

export function useToolExpansionPreference(toolName: string): ExpansionMode {
  const scoped = useContext(ExpansionScopeContext)?.tools;
  const stored = useSyncExternalStore(
    subscribeExpansionPreference,
    () => getToolExpansionPreference(toolName),
    () => defaults.tools,
  );
  return scoped ?? stored;
}

/** Modes of several tools, in order; the array is rebuilt only when one of them changes. */
export function useToolExpansionPreferences(toolNames: readonly string[]): ExpansionMode[] {
  const scoped = useContext(ExpansionScopeContext)?.tools;
  const count = toolNames.length;
  const joined = useSyncExternalStore(
    subscribeExpansionPreference,
    () => toolNames.map(getToolExpansionPreference).join(","),
    () => "",
  );
  return useMemo(() => {
    if (scoped) return Array.from({ length: count }, () => scoped);
    return joined ? joined.split(",") as ExpansionMode[] : [];
  }, [joined, scoped, count]);
}
