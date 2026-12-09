import assert from 'node:assert/strict';
import test from 'node:test';
import { resolveEditorTypstDraft } from '../../src/features/formula-editor/preview-source.ts';
import { prepareBlockFormulaMarkdown } from '../../src/features/formula-editor/block-writeback.ts';

test('preview strips Typst wrappers exactly once, preserving draft offsets and raw family', () => {
  assert.deepEqual(resolveEditorTypstDraft('\\t{x+17}','typst'),{content:'x+17',raw:false,offset:3});
  assert.deepEqual(resolveEditorTypstDraft('\\traw{#rect(width: 45pt, height: 9pt)}','typst'),{
    content:'#rect(width: 45pt, height: 9pt)',raw:true,offset:6,
  });
  assert.deepEqual(resolveEditorTypstDraft('x+17','typst'),{content:'x+17',raw:false,offset:0});
  assert.equal(resolveEditorTypstDraft('\\frac{1}{2}','katex'),null);
  assert.equal(resolveEditorTypstDraft('\\traw{#rect()','typst'),null);
  // Shift+Enter 留在包装后的尾部换行不应让包装识别失效。
  assert.deepEqual(resolveEditorTypstDraft('\\t{x+17}\n\n','typst'),{content:'x+17',raw:false,offset:3});
});

test('block replacement plan is pure and preserves exact delimiter and IAL including braces in values', () => {
  const before='$$\r\n\\t{x+y}\r\n$$\r\n{: id="fixture" custom-protected="a}b"}\r\n';
  assert.equal(prepareBlockFormulaMarkdown(before,'\\t{x+y}','\\t{x+z}'),before.replace('x+y','x+z'));
  assert.equal(prepareBlockFormulaMarkdown(before,'x+y','\\t{x+z}'),null);
  assert.equal(prepareBlockFormulaMarkdown(before,'\\t{x+y}','a\n$$\nb'),null);
  assert.equal(prepareBlockFormulaMarkdown('ordinary text','ordinary text','x'),null);
});
