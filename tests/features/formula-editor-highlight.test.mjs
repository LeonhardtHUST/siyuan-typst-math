import assert from 'node:assert/strict';
import test from 'node:test';
import {draftHighlightTokens, installDraftHighlight} from '../../src/features/formula-editor/highlight.ts';
import {createFormulaEditorDialog} from '../../src/features/formula-editor/dialog.ts';
import {createFormulaEditorModel} from '../../src/features/formula-editor/editor.ts';

function checkExact(source, dialect) {
  const tokens = draftHighlightTokens(source, dialect);
  assert.ok(tokens);
  let cursor = 0;
  for (const token of tokens) {
    assert.equal(token.from, cursor);
    assert.equal(token.to, cursor + token.text.length);
    assert.equal(token.text, source.slice(token.from, token.to));
    cursor = token.to;
  }
  assert.equal(cursor, source.length);
  assert.equal(tokens.map(t => t.text).join(''), source);
  return tokens;
}

test('draft scanner preserves literal CJK, Unicode offsets, whitespace and HTML-like source', () => {
  const source = 'sum(x) + "漢🧪<img src=x>"\n\t/* /* nested */ ) */\n';
  const t = checkExact(source, 'typst');
  assert.ok(t.some(x => x.kind === 'function' || x.kind === 'symbol'));
  assert.ok(t.some(x => x.kind === 'string' && x.text.includes('<img src=x>')));
  assert.ok(t.some(x => x.kind === 'comment' && x.text === '/* /* nested */ ) */'));
  assert.deepEqual(checkExact('', 'typst'), []);
});

test('explicit Typst draft wrapper wins over KaTeX context without changing literal text', () => {
  for (const prefix of ['\\t', '\\traw']) {
    const t = checkExact(prefix + '{"中文" /* unfinished', 'katex');
    assert.deepEqual(t[0], {from:0, to:prefix.length, text:prefix, kind:'command'});
    assert.equal(t[1].kind, 'bracket');
    assert.equal(t.at(-1).kind, 'comment');
  }
  const latex = checkExact('\\frac{2}{3}% 中文 (', 'katex');
  assert.equal(latex[0].kind, 'command');
  assert.equal(latex.at(-1).kind, 'comment');
});

test('fallback keeps the native surface on long input, dense token streams or a non-native DOM', () => {
  assert.equal(draftHighlightTokens('a'.repeat(16_385), 'typst'), null);
  assert.equal(draftHighlightTokens('1+'.repeat(1_025), 'typst'), null);
  assert.equal(draftHighlightTokens('\\t{' + '1+'.repeat(1_025) + '}', 'katex'), null);
  assert.equal(installDraftHighlight({}, {}), undefined);
});

test('indent options are accepted without a native DOM and never enable a partial mirror', () => {
  const indent = {options: () => ({mode: 'spaces', width: 2}), guides: () => true};
  assert.equal(installDraftHighlight({}, {}, {indent}), undefined);
  assert.equal(installDraftHighlight({}, {}, {indent, tokenize: draftHighlightTokens, matchBrackets: true}), undefined);
});

test('the draft dialog only receives indent options: plain Tab stays with the browser (focus), not indentation', () => {
  const createElement = (tag) => {
    const element = {tagName: tag.toUpperCase(), attributes: new Map(), listeners: [], children: [], textContent: '', value: '',
      parentNode: null, setAttribute(name, value) { this.attributes.set(name, String(value)); },
      getAttribute(name) { return this.attributes.get(name) ?? null; }, removeAttribute(name) { this.attributes.delete(name); },
      append(...nodes) { for (const node of nodes) { node.parentNode = this; this.children.push(node); } },
      removeChild(node) { this.children = this.children.filter((child) => child !== node); node.parentNode = null; return node; },
      focus() {}, addEventListener(type, listener) { this.listeners.push({type, listener}); },
      fire(type, event = {}) { for (const entry of this.listeners) if (entry.type === type) entry.listener(event); }};
    return element;
  };
  const document = {createElement, body: createElement('body')};
  const edits = [];
  const reads = {options: 0, guides: 0};
  const dialog = createFormulaEditorDialog(document, createFormulaEditorModel({id: 'b1', source: 'x + 1', dialect: 'typst', display: 'block'}), {
    onInput: (value) => edits.push(value), onSave() {}, onCancel() {}, onCopy() {}, onComposition() {},
    indentOptions: {options: () => { reads.options += 1; return {mode: 'tab', width: 4}; }, guides: () => { reads.guides += 1; return true; }},
  });
  const input = (() => { const found = []; const visit = (node) => { if (node.tagName === 'TEXTAREA') found.push(node); for (const child of node.children ?? []) visit(child); }; visit(dialog.element); return found[0]; })();
  let prevented = false;
  input.fire('keydown', {key: 'Tab', shiftKey: false, ctrlKey: false, metaKey: false, preventDefault() { prevented = true; }, stopPropagation() {}});
  assert.equal(prevented, false, 'Tab keeps its browser/host role in the draft dialog');
  assert.equal(input.value, 'x + 1');
  assert.deepEqual(edits, []);
  dialog.destroy();
});
