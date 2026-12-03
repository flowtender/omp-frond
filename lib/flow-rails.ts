/** Derives the rail each token-flow wire row leaves and arrives on from the order of the transcript's rows. */

import type { ChatTranscriptItem, TranscriptRow } from "./chat-transcript";
import type { Rail } from "./flow-wires";
import type { AgentMessage } from "./types";

/** What a transcript item draws that a wire can touch: the rail it takes in on, the rail it hands on, and whether it is a card rather than a wire row. */
export interface FlowUnit {
  enter: Rail;
  exit: Rail;
  block: boolean;
}

const INPUT: FlowUnit = { enter: "right", exit: "right", block: true };
const OUTPUT: FlowUnit = { enter: "left", exit: "left", block: true };
const MODEL: FlowUnit = { enter: "right", exit: "left", block: false };
const HANDOFF: FlowUnit = { enter: "left", exit: "right", block: false };

type FoldRow = Extract<TranscriptRow, { kind: "fold" }>;

/** The units an item draws, in order; none for an item with no card or wire row of its own. */
export function itemUnits(item: ChatTranscriptItem, message: AgentMessage | undefined): FlowUnit[] {
  switch (item.kind) {
    case "user": return [INPUT];
    case "input": return message?.role === "custom" ? [] : [INPUT];
    // A result whose call is loaded is drawn as that call's card.
    case "result": return item.call ? [] : [INPUT];
    case "compaction": return [HANDOFF, INPUT];
    case "model": return [MODEL];
    case "user-handoff": return [HANDOFF];
    case "assistant":
      if (item.part.kind === "call") return [HANDOFF];
      return item.part.kind === "status" ? [] : [OUTPUT];
    default: return [];
  }
}

export interface FoldEdges {
  /** The rail the wire arrives on, and the rail it must leave on for the element after the fold. */
  from: Rail;
  to: Rail;
  /** The wire ends in an arrow into a card that follows. */
  arrow: boolean;
  /** An open fold: the rail its opening row leaves on and whether that row ends in an arrow, and the rail its closing row arrives on. */
  openTo: Rail;
  openArrow: boolean;
  closeFrom: Rail;
}

export interface FlowEdges {
  /** Per item: its wire ends in an arrow into the card that follows. */
  arrow: Map<ChatTranscriptItem, boolean>;
  folds: Map<FoldRow, FoldEdges>;
  /** The item after the live request's model row, which the wire's spark runs into. */
  incoming: Set<ChatTranscriptItem>;
}

/** What follows position `index` in `sequence`: a fold (a pass-through wire), a unit, or nothing. */
function following<T>(sequence: readonly T[], index: number, unitsOf: (entry: T) => FlowUnit[] | "fold"): FlowUnit | "fold" | undefined {
  for (let next = index + 1; next < sequence.length; next++) {
    const units = unitsOf(sequence[next]);
    if (units === "fold") return "fold";
    if (units.length) return units[0];
  }
  return undefined;
}

export function flowEdges(rows: readonly TranscriptRow[], messages: readonly AgentMessage[], liveIndex?: number): FlowEdges {
  const arrow = new Map<ChatTranscriptItem, boolean>();
  const folds = new Map<FoldRow, FoldEdges>();
  const incoming = new Set<ChatTranscriptItem>();
  const unitsOfItem = (item: ChatTranscriptItem) => itemUnits(item, messages[item.index]);
  const unitsOfRow = (row: TranscriptRow) => row.kind === "fold" ? "fold" as const : unitsOfItem(row);
  const endsInCard = (next: FlowUnit | "fold" | undefined) => typeof next === "object" && next.block;

  const markArrows = <T extends ChatTranscriptItem>(sequence: readonly T[]) => {
    sequence.forEach((item, index) => {
      arrow.set(item, endsInCard(following(sequence, index, unitsOfItem)));
    });
  };

  rows.forEach((row, index) => {
    const next = following(rows, index, unitsOfRow);
    if (row.kind !== "fold") {
      arrow.set(row, endsInCard(next));
      if (row.kind === "model" && row.index === liveIndex) {
        const target = rows.slice(index + 1).find((later): later is ChatTranscriptItem => later.kind !== "fold" && unitsOfItem(later).length > 0);
        if (target) incoming.add(target);
      }
      return;
    }
    markArrows(row.items);
    let before: FlowUnit | undefined;
    for (let earlier = index - 1; earlier >= 0 && !before; earlier--) {
      const candidate = rows[earlier];
      if (candidate.kind !== "fold") before = unitsOfItem(candidate).at(-1);
    }
    const inner = row.items.flatMap(unitsOfItem);
    const from = before?.exit ?? "left";
    const to = typeof next === "object" ? next.enter : "left";
    const open = inner[0];
    folds.set(row, {
      from,
      to,
      arrow: endsInCard(next),
      openTo: open?.enter ?? to,
      openArrow: Boolean(open?.block),
      closeFrom: inner.at(-1)?.exit ?? open?.enter ?? from,
    });
  });
  return { arrow, folds, incoming };
}

/** The transcript ends with a user handoff, so the wire runs on to the composer. */
export function endsAtComposer(rows: readonly TranscriptRow[]) {
  return rows.at(-1)?.kind === "user-handoff";
}
