import assert from 'node:assert/strict';
import test from 'node:test';
import { abortReason, createAbortScope, throwIfAborted, withAbortScope } from '../../src/libs/abort-compat.ts';

class TrackingParent extends EventTarget {
  aborted = false;
  listeners = new Set();
  addEventListener(type, listener, options) {
    assert.equal(type, 'abort');
    this.listeners.add(listener);
    super.addEventListener(type, listener, options);
  }
  removeEventListener(type, listener, options) {
    assert.equal(type, 'abort');
    this.listeners.delete(listener);
    super.removeEventListener(type, listener, options);
  }
  abort(reason) {
    if (this.aborted) return;
    this.reason = reason;
    this.aborted = true;
    this.dispatchEvent(new Event('abort'));
  }
}

test('first pre-aborted parent wins, even for a null reason', () => {
  const first = new TrackingParent();
  const second = new TrackingParent();
  first.abort(null);
  second.abort('loser');
  const scope = createAbortScope({ parents: [first, second], timeoutMs: 5000 });
  assert.equal(scope.signal.aborted, true);
  assert.equal(scope.timedOut, false);
  assert.equal(abortReason(scope.signal), null);
  let caught = Symbol('not-thrown');
  try { throwIfAborted(scope.signal); } catch (error) { caught = error; }
  assert.equal(caught, null);
  assert.equal(first.listeners.size + second.listeners.size, 0);
  scope.dispose();
});

test('parent cancellation detaches losers and clears timer before notifications', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const first = new TrackingParent(), second = new TrackingParent();
  const scope = createAbortScope({ parents: [first, second, first], timeoutMs: 50 });
  assert.equal(first.listeners.size, 1);
  const reason = { source: 'pane invalidation' };
  let notified = 0;
  scope.signal.addEventListener('abort', () => {
    assert.equal(first.listeners.size + second.listeners.size, 0);
    assert.equal(abortReason(scope.signal), reason);
    notified++;
    first.abort('re-entry');
  });
  second.abort(reason);
  t.mock.timers.tick(60);
  assert.equal(notified, 1);
  assert.equal(scope.timedOut, false);
});

test('deadline aborts without optional AbortSignal methods and is distinguishable', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const methods = [[AbortSignal, 'any'], [AbortSignal, 'timeout'], [AbortSignal.prototype, 'throwIfAborted']];
  const original = methods.map(([target, key]) => Object.getOwnPropertyDescriptor(target, key));
  for (const [target, key] of methods) Reflect.deleteProperty(target, key);
  try {
    const parent = new TrackingParent();
    const scope = createAbortScope({ parents: [parent], timeoutMs: 10 });
    assert.equal(scope.signal instanceof AbortSignal, true);
    t.mock.timers.tick(9);
    assert.doesNotThrow(() => throwIfAborted(scope.signal));
    t.mock.timers.tick(1);
    assert.throws(() => throwIfAborted(scope.signal), { name: 'TimeoutError' });
    assert.equal(scope.timedOut, true);
    assert.equal(parent.listeners.size, 0);
  } finally {
    methods.forEach(([target, key], index) => { if (original[index]) Object.defineProperty(target, key, original[index]); });
  }
});

test('operation settlement, rejection, and explicit disposal remove listeners without aborting', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const parent = new TrackingParent();
  let signal;
  assert.equal(await withAbortScope({ parents: [parent], timeoutMs: 10 }, next => {
    signal = next;
    assert.equal(parent.listeners.size, 1);
    return 42;
  }), 42);
  assert.equal(parent.listeners.size, 0);
  await assert.rejects(withAbortScope({ parents: [parent], timeoutMs: 10 }, () => { throw Error('request error'); }), /request error/);
  assert.equal(parent.listeners.size, 0);
  const scope = createAbortScope({ parents: [parent], timeoutMs: 10 });
  scope.dispose();
  scope.dispose();
  parent.abort();
  t.mock.timers.tick(100);
  assert.equal(scope.signal.aborted, false);
  assert.equal(signal.aborted, false);
});

test('an abort-shaped event cannot cancel a still-live native signal or consume its future subscription', () => {
  const parent = new AbortController();
  const scope = createAbortScope({ parents: [parent.signal] });
  parent.signal.dispatchEvent(new Event('abort'));
  assert.equal(scope.signal.aborted, false);
  const reason = Error('native cancellation');
  parent.abort(reason);
  assert.equal(abortReason(scope.signal), reason);
});

test('an upstream legacy signal without a reason receives a stable AbortError', () => {
  const parent = new TrackingParent();
  const scope = createAbortScope({ parents: [parent] });
  parent.abort();
  assert.throws(() => throwIfAborted(scope.signal), { name: 'AbortError' });
  assert.equal(abortReason(scope.signal), abortReason(parent));
  assert.equal(scope.timedOut, false);
});
