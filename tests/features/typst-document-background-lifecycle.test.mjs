import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {getEventListeners} from 'node:events';
import test from 'node:test';
import {setImmediate} from 'node:timers/promises';
import {createDocumentCompilePanel} from '../../src/features/typst-document/compile-panel.ts';

class SyntheticElement extends EventTarget {
  attributes = new Map();
  children = [];
  textContent = '';
  disabled = false;
  hidden = false;

  setAttribute(name, value) { this.attributes.set(name, value); }
  removeAttribute(name) { this.attributes.delete(name); }
  append(...children) { this.children.push(...children); }
  replaceChildren(...children) { this.children = children; }
}

const source = '#include "chapter.typ"\n';
const chapter = '= Synthetic chapter\n';

function fixture(t) {
  const host = new EventTarget();
  const document = Object.assign(new EventTarget(), {
    defaultView: host,
    visibilityState: 'visible',
    createElement: () => new SyntheticElement(),
  });
  const edit = document.createElement('textarea');
  edit.value = source;
  const bytes = new TextEncoder().encode(chapter);
  const deps = Object.freeze([Object.freeze({
    path: 'chapter.typ', bytes, role: 'source',
    sha256: createHash('sha256').update(bytes).digest('hex'),
  })]);
  const services = [], attempts = [];
  const create = () => {
    const service = {
      disposals: 0,
      dispose() { service.disposals++; },
      compilePdf(input, signal, dependencies) {
        const reply = Promise.withResolvers();
        const attempt = {service, input, signal, dependencies, reply, aborts: 0};
        // Observe abort, but deliberately leave resolution under test control even after disposal.
        signal.addEventListener('abort', () => { attempt.aborts++; });
        attempts.push(attempt);
        return reply.promise;
      },
    };
    services.push(service);
    return service;
  };
  const panel = createDocumentCompilePanel(document, edit, () => 'draft.typ', () => true, create, () => deps);
  t.after(() => panel.close()); // Also cancels the real idle timer on assertion failure.

  const control = name => {
    const element = panel.element.children.find(child => child.attributes.has(`data-typst-document-${name}`));
    assert.ok(element, `missing panel control: ${name}`);
    return element;
  };
  const run = control('compile');
  return {
    host, document, panel, services, attempts,
    pdf: control('pdf'), status: control('compile-status'), diagnostics: control('diagnostics'),
    stop: control('cancel-compile'), release: control('release-compiler'),
    visibility(state) {
      document.visibilityState = state;
      document.dispatchEvent(new Event('visibilitychange'));
    },
    pagehide() { host.dispatchEvent(new Event('pagehide')); },
    startPdf() {
      assert.equal(run.disabled, false);
      const before = attempts.length;
      run.dispatchEvent(new Event('click'));
      assert.equal(attempts.length, before + 1);
      const attempt = attempts[before];
      assert.equal(attempt.input, source);
      assert.equal(attempt.dependencies, deps, 'pass through the same dependency selection');
      return attempt;
    },
    assertDraftPreserved() {
      assert.equal(edit.value, source);
      assert.equal(deps[0].bytes, bytes);
      assert.equal(new TextDecoder().decode(bytes), chapter);
    },
  };
}

async function succeed(attempt, message) {
  attempt.reply.resolve({
    kind: 'success',
    bytes: new TextEncoder().encode('%PDF-1.7\n').buffer,
    diagnostics: [{severity: 'warning', message, messageLength: message.length,
      messageTruncated: false, package: null, path: null, range: null}],
  });
  // Drain the panel's promise continuation and finally without waiting for idle eviction.
  await setImmediate();
}

function assertOutputCleared(f) {
  assert.equal(f.pdf.disabled, true);
  assert.equal(f.diagnostics.children.length, 0);
  assert.equal(f.stop.hidden, true);
  assert.equal(f.release.disabled, true);
}

function assertLifetime(attempt, disposals, aborts) {
  assert.equal(attempt.service.disposals, disposals);
  assert.equal(attempt.aborts, aborts);
  assert.equal(attempt.signal.aborted, aborts > 0);
}

test('hidden visibility aborts pending PDF; a late success cannot revive it', async t => {
  const f = fixture(t);
  const old = f.startPdf();
  assert.match(f.status.textContent, /正在编译/);
  assert.equal(f.stop.hidden, false);

  f.visibility('visible');
  assertLifetime(old, 0, 0);
  f.visibility('hidden');
  assertLifetime(old, 1, 1);
  assertOutputCleared(f);
  assert.match(f.status.textContent, /已释放编译内存/);
  const sleepStatus = f.status.textContent;

  // Browsers can deliver both lifecycle events for the same transition.
  f.pagehide();
  f.visibility('hidden');
  await succeed(old, 'stale warning');
  assertLifetime(old, 1, 1);
  assertOutputCleared(f);
  assert.equal(f.status.textContent, sleepStatus);
  f.assertDraftPreserved();

  f.visibility('visible');
  await setImmediate();
  assert.equal(f.services.length, 1);
  assert.equal(f.attempts.length, 1);
  assert.equal(f.status.textContent, sleepStatus);
  assertOutputCleared(f);

  const fresh = f.startPdf();
  assert.notEqual(fresh.service, old.service);
  assert.equal(f.services.length, 2);
  await succeed(fresh, 'fresh warning');
  assert.match(f.status.textContent, /PDF 已生成/);
  assert.equal(f.pdf.disabled, false);
  assert.equal(f.diagnostics.children.length, 1);
  assert.match(f.diagnostics.children[0].textContent, /fresh warning/);
  f.assertDraftPreserved();
  f.panel.close();
  assertLifetime(old, 1, 1);
  assertLifetime(fresh, 1, 0);
});

test('host pagehide clears a completed PDF; close detaches both roots and suppresses a late success', async t => {
  const f = fixture(t);
  assert.equal(getEventListeners(f.document, 'visibilitychange').length, 1);
  assert.equal(getEventListeners(f.host, 'pagehide').length, 1);
  const completed = f.startPdf();
  await succeed(completed, 'completed warning');
  assert.equal(f.pdf.disabled, false);
  assert.equal(f.diagnostics.children.length, 1);
  assertLifetime(completed, 0, 0);

  assert.equal(f.document.visibilityState, 'visible');
  f.pagehide();
  assertLifetime(completed, 1, 0);
  assertOutputCleared(f);
  assert.match(f.status.textContent, /已释放编译内存/);
  f.assertDraftPreserved();

  f.visibility('visible');
  await setImmediate();
  assert.equal(f.services.length, 1);
  assert.equal(f.attempts.length, 1);
  const pendingAtClose = f.startPdf();
  assert.notEqual(pendingAtClose.service, completed.service);
  assert.equal(f.services.length, 2);
  f.panel.close();
  assert.equal(getEventListeners(f.document, 'visibilitychange').length, 0);
  assert.equal(getEventListeners(f.host, 'pagehide').length, 0);
  assertLifetime(pendingAtClose, 1, 1);
  assertOutputCleared(f);
  assert.equal(f.status.textContent, '');

  f.visibility('hidden');
  f.pagehide();
  await succeed(pendingAtClose, 'late warning after close');
  assertOutputCleared(f);
  assert.equal(f.status.textContent, '');
  assertLifetime(completed, 1, 0);
  assertLifetime(pendingAtClose, 1, 1);
});
