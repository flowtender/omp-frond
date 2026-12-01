/**
 * Holds the redirect addresses a browser pastes back into running MCP OAuth sign-ins, keyed by a per-flow token.
 *
 * The flow's loopback callback listens on the machine running the worker, which a remote browser cannot reach, so the user pastes the address the browser was redirected to.
 */

/** Pasted values for one sign-in; a value pasted while the flow is not waiting is kept for its next request. */
export class PastedInputChannel {
  #queued: string[] = [];
  #waiter: ((value: string) => void) | undefined;

  push(value: string): void {
    const waiter = this.#waiter;
    if (!waiter) {
      this.#queued.push(value);
      return;
    }
    this.#waiter = undefined;
    waiter(value);
  }

  /** Resolves with the next pasted value; rejects when `signal` aborts. */
  next(signal?: AbortSignal): Promise<string> {
    const queued = this.#queued.shift();
    if (queued !== undefined) return Promise.resolve(queued);
    if (signal?.aborted) return Promise.reject(signal.reason);
    const { promise, resolve, reject } = Promise.withResolvers<string>();
    const onAbort = () => {
      this.#waiter = undefined;
      reject(signal?.reason);
    };
    signal?.addEventListener("abort", onAbort, { once: true });
    this.#waiter = (value) => {
      signal?.removeEventListener("abort", onAbort);
      resolve(value);
    };
    return promise;
  }
}

declare global {
  var __ompMcpOAuthFlows: Map<string, PastedInputChannel> | undefined;
}

function flows(): Map<string, PastedInputChannel> {
  return (globalThis.__ompMcpOAuthFlows ??= new Map());
}

/** Registers a sign-in; the browser quotes `token` when it pastes. Call `close` once the flow settles. */
export function openMcpOAuthFlow(): { token: string; channel: PastedInputChannel; close: () => void } {
  const token = crypto.randomUUID();
  const channel = new PastedInputChannel();
  flows().set(token, channel);
  return { token, channel, close: () => { flows().delete(token); } };
}

/** Hands a pasted value to the sign-in `token` names; false when no such sign-in is running. */
export function submitMcpOAuthInput(token: string, value: string): boolean {
  const channel = flows().get(token);
  if (!channel) return false;
  channel.push(value);
  return true;
}
