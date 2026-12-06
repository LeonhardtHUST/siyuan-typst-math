import assert from 'node:assert/strict';
import test from 'node:test';
import {setImmediate} from 'node:timers/promises';
import {createFormulaReadPanel} from '../../src/features/agent-api/panel.ts';
import {buildEquationOutline} from '../../src/features/equation-reference/outline.ts';
import {indexFormulaSnapshot} from '../../src/features/formula-index/index.ts';

class Element extends EventTarget {
  attributes = new Map();
  children = [];
  textContent = '';
  #disabled = false;
  get disabled() { return this.#disabled; }
  set disabled(value) {
    const wasDisabled = this.#disabled;
    this.#disabled = value;
    if (wasDisabled && !value) this.dispatchEvent(new Event('enabled'));
  }
  setAttribute(name, value) { this.attributes.set(name, value); }
  append(...children) { this.children.push(...children); }
  click() { if (!this.disabled) this.dispatchEvent(new Event('click')); }
}

const id = n => `20261204000000-${String(n).padStart(7, '0')}`;
const documentId = id(99);
const sources = Array.from({length: 21}, (_, i) => `synthetic match ${i}`);
const available = 'v1 · 仅当前文档 / 只读 / 已保存快照';
const unavailable = '无法准备只读查询。';

for (const failure of ['synchronous diagnostics throw', 'asynchronous session rejection']) {
  test(`formula read panel recovers from ${failure} after a successful run`, {timeout: 5000}, async t => {
    const captured = {
      formulas: indexFormulaSnapshot(documentId, [...sources, 'excluded'].map((source, i) => ({
        node: null, blockId: id(i), kind: 'block', source,
      }))),
      outline: buildEquationOutline([]),
    };
    assert.equal(captured.formulas.ok, true);
    const sentinel = new Error(`synthetic private detail: ${failure}`);
    const observation = {
      status: 'observed-compile-error', origin: 'matching-loaded-formula', errorCount: 1, userRanges: ['1:1'],
    };
    let phase = 'initial';
    const calls = [];
    const panel = createFormulaReadPanel({createElement: () => new Element()}, documentId, () => captured, () => true, index => {
      calls.push(index);
      const diagnostics = new Map();
      if (phase === 'failed') {
        if (failure === 'synchronous diagnostics throw') throw sentinel;
        diagnostics.get = () => { throw sentinel; }; // Read by the real session after its asynchronous digest.
      } else if (phase === 'retry') {
        diagnostics.set(index.rows[0].locator, observation);
      }
      return diagnostics;
    });
    t.after(() => panel.close());
    const {element} = panel;
    const select = (name, value = '1') => {
      const child = element.children.find(item => item.attributes.get(name) === value);
      assert.ok(child, `missing ${name}`);
      return child;
    };
    const control = name => select(`data-agent-query-${name}`);
    const run = control('run'), output = control('result'), status = select('role', 'status');
    const actions = ['next', 'inspect', 'suggest-typst', 'suggest-latex'].map(control);
    const expectControls = (runDisabled, ...actionsDisabled) => {
      assert.deepEqual([run, ...actions].map(button => button.disabled), [runDisabled, ...actionsDisabled]);
    };
    const start = count => {
      const finished = new Promise(resolve => run.addEventListener('enabled', resolve, {once: true}));
      run.click();
      assert.equal(calls.length, count, 'the adapter must run in the click, not a later microtask');
      assert.equal(calls.at(-1), captured.formulas);
      return finished;
    };
    const readPage = (expectedSources, hasNext) => {
      const reply = JSON.parse(output.textContent);
      assert.partialDeepStrictEqual(reply, {version: 1, ok: true, op: 'search', documentId});
      assert.deepEqual(reply.rows.map(row => row.source), expectedSources);
      if (hasNext) assert.match(reply.nextCursor, /^[0-9a-f-]{36}$/);
      else assert.equal(reply.nextCursor, null);
      return reply.rows[0];
    };

    panel.refresh();
    assert.equal(element.hidden, false);
    element.open = true;
    control('text').value = 'synthetic match';
    await start(1);
    assert.equal(status.textContent, available);
    const initial = readPage(sources.slice(0, 20), true);
    assert.deepEqual(initial.diagnostics, {status: 'not-captured'});
    expectControls(false, false, false, false, false);

    phase = 'failed';
    const failed = start(2); // Revoke an existing result without an input change or refresh.
    assert.equal(output.textContent, '');
    if (failure === 'asynchronous session rejection') await failed;
    await setImmediate(); // Surface any uncaught event error and let failure handlers finish.
    assert.equal(status.textContent, unavailable);
    expectControls(false, true, true, true, true);
    for (const action of actions) action.dispatchEvent(new Event('click')); // Even direct dispatch has no old session/cursor.
    assert.equal(output.textContent, '');
    assert.equal(status.textContent, unavailable);
    assert.equal(calls.length, 2, 'failure must not schedule another run');

    phase = 'retry';
    const retried = start(3); // A real button click is ignored while disabled.
    expectControls(true, true, true, true, true);
    assert.equal(status.textContent, '');
    assert.equal(output.textContent, '');
    await retried;
    assert.equal(status.textContent, available);
    const current = readPage(sources.slice(0, 20), true);
    assert.deepEqual(current, {...initial, diagnostics: observation});
    expectControls(false, false, false, false, false);
    actions[0].click();
    assert.equal(readPage(sources.slice(20), false).blockId, id(20));
    expectControls(false, true, false, false, false);
    assert.equal(calls.length, 3);
  });
}
