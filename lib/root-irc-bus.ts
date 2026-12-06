/**
 * Gives each root chat session its own agent id and routes IRC addressed to omp's single main agent to the sender's root.
 * omp's `IrcBus` assumes one root per process, named `MAIN_AGENT_ID`; the worker hosts many.
 */

import { IrcBus, type IrcBusApi, type IrcSend, type IrcWaitFilter } from "@oh-my-pi/pi-coding-agent/irc/bus";
import type { IrcDeliveryReceipt, IrcMessage } from "@oh-my-pi/pi-coding-agent/irc/irc-types";
import { type AgentRef, AgentRegistry, type AgentRegistryApi, MAIN_AGENT_ID } from "@oh-my-pi/pi-coding-agent/registry/agent-registry";
import type { CustomMessage } from "@oh-my-pi/pi-coding-agent/session/messages";

/** The registry id of the root agent of chat session `sessionId`. */
export function rootAgentId(sessionId: string): string {
  return `frond:${sessionId}`;
}

/**
 * Delegates to omp's bus, except that a message to `MAIN_AGENT_ID` goes to the sender's root, and agent-to-agent
 * traffic shows as a relay card on the roots that own it (omp's own relay only reaches `MAIN_AGENT_ID`).
 */
export class RootRoutingIrcBus implements IrcBusApi {
  readonly #inner: IrcBusApi;
  readonly #registry: AgentRegistryApi;

  constructor(inner: IrcBusApi, registry: AgentRegistryApi = AgentRegistry.global()) {
    this.#inner = inner;
    this.#registry = registry;
  }

  async send(msg: IrcSend): Promise<IrcDeliveryReceipt> {
    const to = this.#route(msg);
    if (to === undefined) {
      return { to: msg.to, outcome: "failed", error: `Agent "${msg.from}" belongs to no chat session, so "${MAIN_AGENT_ID}" names no agent for it.` };
    }
    const routed = { ...msg, to };
    const receipt = await this.#inner.send(routed);
    if (receipt.outcome !== "failed") this.#relay(routed);
    return receipt;
  }

  park(msg: Omit<IrcMessage, "id" | "ts">): IrcMessage {
    return this.#inner.park({ ...msg, to: this.#route(msg) ?? msg.to });
  }

  sentSince(from: string, to: string, sinceTs: number): boolean {
    return this.#inner.sentSince(from, to, sinceTs);
  }

  unansweredSends(from: string, sinceTs: number) {
    return this.#inner.unansweredSends(from, sinceTs);
  }

  lastMessageAt(from: string, to: string): number | undefined {
    return this.#inner.lastMessageAt(from, to);
  }

  wait(agentId: string, filter: IrcWaitFilter, timeoutMs: number, signal?: AbortSignal, options?: { drainPending?: boolean }) {
    return this.#inner.wait(agentId, filter, timeoutMs, signal, options);
  }

  take(agentId: string, from?: string): IrcMessage | undefined {
    return this.#inner.take(agentId, from);
  }

  unreadCount(agentId: string): number {
    return this.#inner.unreadCount(agentId);
  }

  recordReply(from: string, to: string): void {
    this.#inner.recordReply(from, to);
  }

  /** The recipient id, with `MAIN_AGENT_ID` replaced by the sender's root while no agent holds that id. */
  #route(msg: Pick<IrcMessage, "from" | "to">): string | undefined {
    if (msg.to !== MAIN_AGENT_ID || this.#registry.get(MAIN_AGENT_ID)) return msg.to;
    return this.#rootOf(msg.from)?.id;
  }

  /** The root agent whose session tree `id` belongs to; a root is its own. */
  #rootOf(id: string): AgentRef | undefined {
    const seen = new Set<string>();
    for (let ref = this.#registry.get(id); ref && !seen.has(ref.id); ref = this.#registry.get(ref.parentId ?? "")) {
      if (ref.kind === "main") return ref;
      const rootSessionId = ref.history?.rootSessionId;
      if (rootSessionId) return this.#registry.get(rootAgentId(rootSessionId));
      seen.add(ref.id);
    }
    return undefined;
  }

  /** Shows a message between two non-root agents on each root that owns one of them, as omp's `#relayToMainUi` does for its one root. */
  #relay(msg: Pick<IrcMessage, "from" | "fromLabel" | "to" | "body">): void {
    const fromRoot = this.#rootOf(msg.from);
    const toRoot = this.#rootOf(msg.to);
    // A root endpoint already shows the message: its send tool call or its delivered turn.
    if (fromRoot?.id === msg.from || toRoot?.id === msg.to) return;
    const record: CustomMessage = {
      role: "custom",
      customType: "irc:relay",
      content: `[IRC \`${msg.from}\` → \`${msg.to}\`]\n\n${msg.body}`,
      display: true,
      details: { from: msg.from, ...(msg.fromLabel ? { fromLabel: msg.fromLabel } : {}), to: msg.to, body: msg.body },
      attribution: "agent",
      timestamp: Date.now(),
    };
    for (const root of new Set([fromRoot, toRoot])) {
      try {
        root?.session?.emitIrcRelayObservation(record);
      } catch {
        // Display-only, like omp's relay: a closing root must not fail a delivered send.
      }
    }
  }
}

/** Installs {@link RootRoutingIrcBus} as omp's process-global bus, around the bus omp already created, if any. */
export function installRootRoutingIrcBus(): void {
  const existing = IrcBus.existing();
  if (existing instanceof RootRoutingIrcBus) return;
  IrcBus.installGlobal(new RootRoutingIrcBus(existing ?? new IrcBus()));
}
