import assert from 'node:assert/strict';
import test from 'node:test';
import { setImmediate as drain } from 'node:timers/promises';
import { buildEquationOutline } from '../../src/features/equation-reference/outline.ts';
import { openFormulaIndexDialog } from '../../src/features/formula-index/dialog.ts';
import { indexFormulaSnapshot } from '../../src/features/formula-index/index.ts';

const documentId = '20261202200000-doc0001';
const blockId = '20261202200000-math001';
const timeoutError = new DOMException('Synthetic deadline', 'TimeoutError');

// Only the dialog controls are modeled; the fixture has no loaded formulas or host APIs.
class Element extends EventTarget {
  attributes = new Set();
  children = [];
  style = {};
  value = '';
  textContent = '';
  disabled = false;
  hidden = false;
  open = false;
  setAttribute(key) { this.attributes.add(key); }
  append(...children) { this.children.push(...children); }
  replaceChildren() { this.children = []; }
  showModal() { this.open = true; }
  focus() {}
  remove() {}
}

function find(node, key) {
  if (node.attributes.has(key)) return node;
  for (const child of node.children) {
    const match = find(child, key);
    if (match) return match;
  }
}

function open(t, { preAborted = false } = {}) {
  const deadlines = [], reads = [];
  t.mock.method(AbortSignal, 'timeout', ms => {
    assert.equal(ms, 12_000);
    const deadline = new AbortController();
    if (preAborted) deadline.abort(timeoutError);
    deadlines.push(deadline);
    return deadline.signal;
  });
  const root = { querySelectorAll: () => [] };
  const document = {
    body: new Element(),
    createElement: () => new Element(),
    defaultView: { MutationObserver: class { observe() {} disconnect() {} } },
  };
  const close = openFormulaIndexDialog({ document, root, documentId, current: () => true, admit: () => true, closed() {} },
    (doc, id, signal) => {
      assert.equal(doc, document);
      const { promise, resolve } = Promise.withResolvers();
      reads.push({ id, signal, resolve });
      return promise; // Intentionally never observes the abort signal.
    });
  t.after(close);
  const [dialog] = document.body.children;
  const control = key => find(dialog, `data-${key}`);
  return { deadlines, reads, control };
}

const click = node => node.dispatchEvent(new Event('click'));
const saved = (source, events = []) => ({
  ok: true,
  formulas: indexFormulaSnapshot(documentId, [{ node: null, blockId, kind: 'block', source }]),
  outline: buildEquationOutline(events, documentId),
});

function assertRetryReady(control) {
  assert.equal(control('index-saved').disabled, false, 'rebuild ready without settling the stalled read');
  assert.equal(control('index-related').disabled, false);
  assert.equal(control('index-live').hidden, true);
  assert.match(control('index-read').textContent, /仅查看已加载公式/);
  const panel = control('index-agent-query');
  assert.equal(panel.hidden, true);
  panel.open = true;
  const run = control('agent-query-run');
  click(run); // Exercise the session guard even though the panel is hidden.
  assert.equal(run.disabled, false, 'no saved snapshot is available to start a session');
  panel.open = false;
  assert.equal(control('agent-query-inspect').disabled, true);
  assert.equal(control('agent-query-result').textContent, '');
  assert.equal(control('index-results').children.length, 0);
}

test('saved rebuild times out before its reader settles, and a late result cannot replace a fresh rebuild', async t => {
  const { deadlines, reads, control } = open(t);
  const rebuild = control('index-saved');
  click(rebuild);
  assert.deepEqual(reads.map(read => read.id), [documentId]);
  assert.equal(rebuild.disabled, true);
  assert.equal(control('index-related').disabled, true);
  assert.equal(control('index-live').hidden, false);
  assert.equal(reads[0].signal.aborted, false);

  deadlines[0].abort(timeoutError);
  await drain();
  assert.equal(reads[0].signal.reason, timeoutError);
  assertRetryReady(control);
  assert.equal(reads.length, 1, 'timeout does not retry automatically');

  click(rebuild);
  assert.deepEqual(reads.map(read => read.id), [documentId, documentId]);
  assert.equal(reads[1].signal.aborted, false);
  reads[1].resolve(saved('FreshSavedSource'));
  await drain();
  assert.equal(rebuild.disabled, false);
  assert.equal(control('index-agent-query').hidden, false);
  assert.match(control('index-read').textContent, /重建完成/);
  const [freshRow] = control('index-results').children;
  assert.match(freshRow.children[0].textContent, /FreshSavedSource/);

  reads[0].resolve(saved('LateSavedSource'));
  await drain();
  assert.equal(control('index-results').children.length, 1);
  assert.equal(control('index-results').children[0], freshRow);
  assert.equal(control('index-agent-query').hidden, false);
  assert.match(control('index-read').textContent, /重建完成/);
  assert.equal(rebuild.disabled, false);
  assert.equal(reads.length, 2);
});

test('timeout during the first direct-related read adopts no partial snapshot and starts no later target', async t => {
  const { deadlines, reads, control } = open(t);
  const first = '20261202200000-doc0002', second = '20261202200000-doc0003';
  const references = [first, second].map((id, i) => ({
    kind: 'reference', blockId: `20261202200000-ref000${i + 1}`, label: `${id}#eq:m`,
  }));
  click(control('index-saved'));
  reads[0].resolve(saved('InitialSavedSource', references));
  await drain();
  const related = control('index-related');
  assert.equal(related.hidden, false);
  click(related);
  reads[1].resolve(saved('PartialSavedSource', references));
  await drain();
  assert.deepEqual(reads.map(read => read.id), [documentId, documentId, first]);
  assert.equal(related.disabled, true);

  deadlines[1].abort(timeoutError);
  await drain();
  assert.equal(reads[2].signal.reason, timeoutError);
  assertRetryReady(control);
  reads[2].resolve(saved('LateTarget'));
  await drain();
  assert.deepEqual(reads.map(read => read.id), [documentId, documentId, first]);
  assertRetryReady(control);
});

test('an already-expired timeout never calls the saved reader', async t => {
  const { reads, control } = open(t, { preAborted: true });
  click(control('index-saved'));
  await drain();
  assert.deepEqual(reads, []);
  assertRetryReady(control);
});
