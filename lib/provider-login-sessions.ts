/**
 * Tracks in-flight provider logins so a disconnect can cancel them and run only after they settle.
 *
 * Closing the login stream aborts the SDK flow, but a flow that already holds its result stores the credential anyway. Removal therefore waits for the login to settle, and a login that was revoked removes whatever it stored.
 */

/** How long a disconnect waits for a revoked login to settle before it removes the credential regardless. */
const SETTLE_TIMEOUT_MS = 5_000;

export interface ProviderLoginHandle {
  /** True once a disconnect has cancelled this login; its result must not be kept. */
  readonly revoked: boolean;
  /** Marks the login as settled (credential stored or discarded); call exactly once, in a `finally`. */
  finish(): void;
}

interface ActiveLogin {
  abort: () => void;
  revoked: boolean;
  settled: Promise<void>;
  finish: () => void;
}

interface ProviderLoginState {
  logins: Set<ActiveLogin>;
  /** Disconnects in progress; new logins are refused while this is above zero. */
  removals: number;
}

declare global {
  var __ompProviderLogins: Map<string, ProviderLoginState> | undefined;
}

function registry(): Map<string, ProviderLoginState> {
  return (globalThis.__ompProviderLogins ??= new Map());
}

function stateFor(provider: string): ProviderLoginState {
  const map = registry();
  let state = map.get(provider);
  if (!state) {
    state = { logins: new Set(), removals: 0 };
    map.set(provider, state);
  }
  return state;
}

function dropIfIdle(provider: string): void {
  const state = registry().get(provider);
  if (state && state.logins.size === 0 && state.removals === 0) registry().delete(provider);
}

/**
 * Registers a login for `provider`; `abort` cancels the underlying flow.
 * Returns undefined while a disconnect of that provider is running.
 */
export function beginProviderLogin(provider: string, abort: () => void): ProviderLoginHandle | undefined {
  const state = stateFor(provider);
  if (state.removals > 0) return undefined;
  const { promise: settled, resolve: settle } = Promise.withResolvers<void>();
  const login: ActiveLogin = {
    abort,
    revoked: false,
    settled,
    finish: () => {
      state.logins.delete(login);
      settle();
      dropIfIdle(provider);
    },
  };
  state.logins.add(login);
  return { get revoked() { return login.revoked; }, finish: login.finish };
}

/**
 * Runs a credential removal for `provider` with no login in flight.
 *
 * Refuses new logins for the duration, revokes and aborts running ones, and waits for them to
 * settle (bounded by `settleTimeoutMs`) so none can store a credential after `remove` returns.
 * A login still running after the timeout removes its own result when it settles.
 */
export async function removeProviderCredentials<T>(
  provider: string,
  remove: () => Promise<T>,
  settleTimeoutMs = SETTLE_TIMEOUT_MS,
): Promise<T> {
  const state = stateFor(provider);
  state.removals++;
  try {
    const running = [...state.logins];
    for (const login of running) {
      login.revoked = true;
      login.abort();
    }
    if (running.length > 0) {
      const { promise: timeout, resolve: expire } = Promise.withResolvers<void>();
      const timer = setTimeout(expire, settleTimeoutMs);
      await Promise.race([Promise.all(running.map((login) => login.settled)), timeout]);
      clearTimeout(timer);
    }
    return await remove();
  } finally {
    state.removals--;
    dropIfIdle(provider);
  }
}
