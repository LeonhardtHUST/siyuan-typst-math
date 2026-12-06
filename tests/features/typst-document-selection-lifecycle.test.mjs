import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {getEventListeners, once} from 'node:events';
import test from 'node:test';
import {showTypstDocumentDialog} from '../../src/features/typst-document/dialog.ts';

// No ownerDocument/layout APIs: the real highlighter opts out on a stand-in DOM.
class SyntheticElement extends EventTarget {
  attributes = new Map();
  children = [];
  textContent = '';
  disabled = false;
  hidden = false;
  #value = '';
  #readOnly = false;

  setAttribute(name, value) { this.attributes.set(name, value); }
  removeAttribute(name) { this.attributes.delete(name); }
  append(...children) {
    for (const child of children) child.parent = this;
    this.children.push(...children);
  }
  replaceChildren() {
    for (const child of this.children) child.parent = null;
    this.children = [];
  }
  remove() {
    if (this.parent) this.parent.children = this.parent.children.filter(child => child !== this);
    this.parent = null;
  }
  showModal() {}
  focus() {}
  click() { assert.fail('never invoke a native picker or download'); }

  get value() { return this.#value; }
  set value(next) {
    this.#value = next;
    if (this.type === 'file' && next === '') this.files = null;
  }
  get readOnly() { return this.#readOnly; }
  set readOnly(next) {
    this.#readOnly = next;
    // Await observable redraw after real asynchronous SHA-256, without polling.
    if (!next) this.dispatchEvent(new Event('editable'));
  }
}

const encode = text => new TextEncoder().encode(text);
const draft = '= In-memory draft\n#include "chapter.typ"\n#let rows = csv("data.csv")\n';
const batchA = [
  ['chapter.typ', '= Chapter A — π\n', 'source'],
  ['data.csv', 'id,value\n1,42\n', 'asset'],
];

function selectedFile(name, text, reads, read = bytes => Promise.resolve(bytes.buffer.slice(0))) {
  const bytes = encode(text);
  return {
    name, size: bytes.byteLength,
    arrayBuffer() {
      reads.push(name);
      return read(bytes);
    },
  };
}

function fixture(t, {initialDraft = draft, projectSupported = false} = {}) {
  const host = new EventTarget();
  const document = Object.assign(new EventTarget(), {
    body: new SyntheticElement(), defaultView: host, visibilityState: 'visible',
    createElement(tag) {
      const element = new SyntheticElement();
      if (projectSupported && tag === 'input') element.webkitdirectory = false;
      return element;
    },
  });
  const attempts = [];
  let closes = 0;
  const close = showTypstDocumentDialog(document, () => { closes++; }, () => ({
    disposals: 0,
    dispose() { this.disposals++; },
    compilePdf(source, signal, dependencies) {
      const reply = Promise.withResolvers();
      attempts.push({source, signal, dependencies, reply, service: this});
      return reply.promise; // Can deliberately succeed after cancellation/disposal.
    },
  }));
  t.after(close);

  const [dialog] = document.body.children;
  const descendants = element => [element, ...element.children.flatMap(descendants)];
  const control = name => {
    const element = descendants(dialog).find(child => child.attributes.has(`data-typst-document-${name}`));
    assert.ok(element, `missing dialog control: ${name}`);
    return element;
  };
  const picker = control('dependency-picker'), edit = control('source'), run = control('compile');
  edit.value = initialDraft;
  edit.dispatchEvent(new Event('input'));
  return {
    document, host, control, get closes() { return closes; },
    edit, run, attempts, pdf: control('pdf'), diagnostics: control('diagnostics'),
    status: control('status'), summary: control('dependencies'), compileStatus: control('compile-status'),
    select(files) {
      picker.files = files;
      picker.dispatchEvent(new Event('change'));
      assert.equal(picker.files, null, 'consume only the explicit selection and reset the picker');
      assert.equal(edit.readOnly, true);
      assert.equal(run.disabled, true);
    },
    startPdf() {
      assert.equal(run.disabled, false);
      const before = attempts.length;
      run.dispatchEvent(new Event('click'));
      assert.equal(attempts.length, before + 1);
      return attempts[before];
    },
    discardDraft() {
      control('close').dispatchEvent(new Event('click'));
      const discard = control('discard');
      assert.equal(discard.hidden, false);
      discard.dispatchEvent(new Event('click'));
    },
  };
}

function assertBatchA(attempt) {
  assert.equal(attempt.source, draft);
  assert.deepEqual(attempt.dependencies, batchA.map(([path, text, role]) => ({
    path, role, bytes: encode(text), sha256: createHash('sha256').update(text, 'utf8').digest('hex'),
  })));
}

function succeed(attempt, message) {
  attempt.reply.resolve({kind: 'success', bytes: encode('%PDF-1.7\n').buffer, diagnostics: [
    {severity: 'warning', message, messageLength: message.length,
      messageTruncated: false, package: null, path: null, range: null},
  ]});
}

// Neither the reply nor an aborted read has a timer. Drain their short
// continuation chains (inner await, outer await, then/catch/finally).
async function drainMicrotasks() {
  for (let turn = 0; turn < 8; turn++) await Promise.resolve();
}

test('only the active dialog can launch and reset file pickers', async t => {
  const f = fixture(t, {initialDraft: '', projectSupported: true}), clicks = [], reads = [];
  const controls = [
    ['open', 'file'], ['compare', 'compare-file'],
    ['project', 'project-picker'], ['dependencies-open', 'dependency-picker'],
  ].map(([name, pickerName]) => {
    const button = f.control(name), input = f.control(pickerName);
    input.click = () => { clicks.push([name, input.value, input.files]); };
    return {button, input};
  });
  const [open, compare, project] = controls;
  const previousFiles = [], previousValue = 'synthetic selection';
  const seedPicker = input => { input.value = previousValue; input.files = previousFiles; };

  assert.equal(open.button.disabled, false);
  seedPicker(open.input);
  open.button.dispatchEvent(new Event('click'));
  const originalText = '= In-memory original\n';
  const editable = once(f.edit, 'editable');
  open.input.files = [selectedFile('original.typ', originalText, reads)];
  open.input.dispatchEvent(new Event('change'));
  await editable;
  assert.equal(f.edit.value, originalText);
  assert.equal(compare.button.disabled, false);
  seedPicker(compare.input);
  compare.button.dispatchEvent(new Event('click'));
  assert.deepEqual(clicks, [['open', '', null], ['compare', '', null]], 'reset each live picker before clicking it');

  assert.equal(project.button.hidden, false);
  for (const {button} of controls) assert.equal(button.disabled, false);
  f.control('close').dispatchEvent(new Event('click'));
  assert.deepEqual(f.document.body.children, []);
  assert.equal(f.closes, 1);

  clicks.length = 0;
  for (const {button, input} of controls) {
    seedPicker(input);
    button.dispatchEvent(new Event('click'));
  }
  assert.deepEqual(clicks, [], 'retired controls must not click any fake picker');
  for (const {input} of controls) {
    assert.equal(input.value, previousValue, 'retired controls must not reset picker values');
    assert.equal(input.files, previousFiles, 'retired controls must not clear picker selections');
  }
  assert.deepEqual(reads, ['original.typ']);
  assert.deepEqual(f.attempts, []);
});

test('dependency replacement is atomic and closing during a later selection suppresses late reads and output', async t => {
  const f = fixture(t), reads = [];
  f.select(batchA.map(([path, text]) => selectedFile(path, text, reads)));
  await once(f.edit, 'editable');
  assert.deepEqual(reads, ['chapter.typ', 'data.csv']);
  const summaryA = f.summary.textContent;
  assert.match(summaryA, /2 份依赖：chapter\.typ、data\.csv/);
  const initial = f.startPdf();
  assertBatchA(initial);
  succeed(initial, 'batch A warning');
  await drainMicrotasks();
  assert.equal(f.pdf.disabled, false);
  assert.match(f.compileStatus.textContent, /PDF 已生成/);
  assert.match(f.diagnostics.children[0].textContent, /batch A warning/);

  // B's first file is a valid replacement of an A path. The second read
  // starts only after the reader validated and hashed that first file.
  reads.length = 0;
  const bad = Promise.withResolvers(), started = Promise.withResolvers();
  f.select([
    selectedFile('chapter.typ', '= Incomplete replacement B\n', reads),
    selectedFile('broken.csv', 'id\n2\n', reads, () => { started.resolve(); return bad.promise; }),
  ]);
  assert.equal(f.pdf.disabled, true);
  assert.deepEqual(f.diagnostics.children, []);
  await started.promise;
  assert.deepEqual(reads, ['chapter.typ', 'broken.csv']);
  const ready = once(f.edit, 'editable');
  bad.reject(new Error('synthetic selected read failed'));
  await ready;
  assert.match(f.status.textContent, /未替换依赖：文件读取失败/);
  assert.equal(f.edit.value, draft);
  assert.equal(f.summary.textContent, summaryA);
  assert.equal(f.pdf.disabled, true, 'failed replacement does not restore a stale PDF');
  const retry = f.startPdf();
  assertBatchA(retry);

  // C starts with a deferred valid file. Closing must abort before the
  // reader advances to the second file when the outstanding read resolves.
  reads.length = 0;
  const late = Promise.withResolvers(), lateText = '= Late chapter C\n';
  f.select([
    selectedFile('late.typ', lateText, reads, () => late.promise),
    selectedFile('unread.csv', 'id\n3\n', reads),
  ]);
  assert.deepEqual(reads, ['late.typ']);
  assert.equal(retry.signal.aborted, true, 'starting a selection invalidates the pending compile');
  assert.equal(getEventListeners(f.document, 'visibilitychange').length, 1);
  assert.equal(getEventListeners(f.host, 'pagehide').length, 1);
  f.discardDraft();
  assert.deepEqual(f.document.body.children, []);
  assert.equal(f.closes, 1);
  assert.equal(getEventListeners(f.document, 'visibilitychange').length, 0);
  assert.equal(getEventListeners(f.host, 'pagehide').length, 0);
  const closedStatus = f.status.textContent, closedSummary = f.summary.textContent;

  // Observe the real digest only at the late boundary. If cancellation
  // regresses, wait for any queued hash before checking the downstream read.
  const digest = t.mock.method(globalThis.crypto.subtle, 'digest');
  late.resolve(encode(lateText).buffer);
  succeed(retry, 'stale warning');
  await drainMicrotasks();
  await Promise.all(digest.mock.calls.map(call => call.result));
  await drainMicrotasks();
  assert.deepEqual(reads, ['late.typ'], 'never read the second selected file after close');
  assert.equal(f.status.textContent, closedStatus);
  assert.equal(f.summary.textContent, closedSummary);
  assert.equal(f.edit.value, draft);
  assert.equal(f.pdf.disabled, true);
  assert.equal(f.compileStatus.textContent, '');
  assert.deepEqual(f.diagnostics.children, []);
  f.run.dispatchEvent(new Event('click')); // Even a synthetic event on the detached control is inert.
  assert.equal(f.attempts.length, 2);
  assert.equal(retry.service.disposals, 1);
  assert.deepEqual(f.document.body.children, []);
  assert.equal(f.closes, 1);
});
