/** Builds the title of a todo tool card from its call input: the new list's phases, or the task an update names. */

import type { Translate } from "./chat-phase-label";

/** The todo tool's input as omp's schema defines it, or the legacy `{ ops: [...] }` batch of those. */
interface TodoCall {
  op?: string;
  task?: string | string[];
  phase?: string;
  items?: string[];
  list?: unknown;
  ops?: TodoCall[];
}

const strings = (value: string | string[] | undefined): string[] => [value ?? []].flat().filter((entry) => typeof entry === "string" && entry !== "");

function taskCount(count: number, t: Translate): string {
  return t(count === 1 ? "chat.todoTaskCountOne" : "chat.todoTaskCount", { count });
}

function opTitle(call: TodoCall, t: Translate): string {
  const verb = call.op ?? "";
  if (verb === "init") {
    let phases = "";
    if (Array.isArray(call.list)) {
      for (const entry of call.list) {
        const phase: unknown = entry?.phase;
        if (typeof phase === "string" && phase !== "") {
          phases = phases ? `${phases}, ${phase}` : phase;
        }
      }
    }
    return phases || taskCount(strings(call.items).length, t);
  }
  const named = strings(call.task ?? call.items);
  if (verb === "done" && named.length > 0) return named.map((name) => `✓\u00a0${name}`).join(" · ");
  const subject = verb === "append"
    ? [call.phase, taskCount(named.length, t)].filter(Boolean).join(" · ")
    : named.length === 1 ? named[0] : named.length > 1 ? taskCount(named.length, t) : call.phase;
  return [verb, subject].filter(Boolean).join(" ");
}

/** One line for the card header: empty when the input names nothing yet. */
export function todoCallTitle(input: unknown, t: Translate): string {
  const call = (input ?? {}) as TodoCall;
  const ops = Array.isArray(call.ops) ? call.ops : [call];
  return ops.map((op) => opTitle(op ?? {}, t)).filter(Boolean).join(" · ");
}
