/** Scoped AbortSignal composition without optional WebKit APIs or global patches. */
export type AbortScopeOptions = Readonly<{
  parents?: readonly AbortSignal[];
  timeoutMs?: number;
}>;

export type AbortScope = Readonly<{
  signal: AbortSignal;
  timedOut: boolean;
  /** Stop following parents and clear the deadline; does not abort completed work. */
  dispose(): void;
}>;

// Legacy controllers may ignore abort(reason) or lack signal.reason. Retain the
// reason for our own scopes without wrapping or mutating the real signal (fetch
// needs the native object). Foreign legacy signals cannot reveal a lost reason.
const fallbackReasons = new WeakMap<AbortSignal, unknown>();

export function abortReason(signal: AbortSignal): unknown {
  if (fallbackReasons.has(signal)) return fallbackReasons.get(signal);
  const reason = signal.reason;
  if (reason !== undefined || !signal.aborted) return reason;
  const fallback = new DOMException("The operation was aborted", "AbortError");
  fallbackReasons.set(signal, fallback);
  return fallback;
}

export function throwIfAborted(signal?: AbortSignal | null): void {
  if (signal?.aborted) throw abortReason(signal);
}

export function createAbortScope(options: AbortScopeOptions = {}): AbortScope {
  const { parents = [], timeoutMs } = options;
  if (timeoutMs !== undefined && (!Number.isInteger(timeoutMs) || timeoutMs < 0 || timeoutMs > 0x7fff_ffff)) {
    throw new RangeError("Invalid abort deadline");
  }
  const controller = new AbortController();
  const signal = controller.signal;
  const sources = new Set(parents);
  const subscriptions = new Map<AbortSignal, () => void>();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let disposed = false;
  let timedOut = false;
  const dispose = () => {
    if (disposed) return;
    disposed = true;
    if (timer !== undefined) clearTimeout(timer);
    timer = undefined;
    for (const [parent, listener] of subscriptions) parent.removeEventListener("abort", listener);
    subscriptions.clear();
  };
  const abort = (reason: unknown, timeout: boolean) => {
    if (disposed) return;
    timedOut = timeout;
    // Release all inputs before user listeners may re-enter via controller.abort.
    dispose();
    fallbackReasons.set(signal, reason);
    controller.abort(reason);
  };

  // If several inputs have already aborted, the first in enumeration order wins.
  const alreadyAborted = [...sources].find(parent => parent.aborted);
  if (alreadyAborted !== undefined) {
    abort(abortReason(alreadyAborted), false);
  } else {
    for (const parent of sources) {
      // dispatchEvent('abort') alone does not mean the signal is aborted.
      const listener = () => { if (parent.aborted) abort(abortReason(parent), false); };
      subscriptions.set(parent, listener);
      parent.addEventListener("abort", listener);
    }
    if (timeoutMs !== undefined) {
      timer = setTimeout(() => abort(new DOMException("The operation timed out", "TimeoutError"), true), timeoutMs);
    }
  }
  return { signal, get timedOut() { return timedOut; }, dispose };
}

/** Keep the scope alive through the last awaited phase (including response body). */
export async function withAbortScope<T>(options: AbortScopeOptions, run: (signal: AbortSignal) => T | PromiseLike<T>): Promise<T> {
  const scope = createAbortScope(options);
  try {
    throwIfAborted(scope.signal);
    return await run(scope.signal);
  } finally {
    scope.dispose();
  }
}
