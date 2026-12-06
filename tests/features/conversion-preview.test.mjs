import assert from 'node:assert/strict';
import test from 'node:test';
import { previewFormulaConversion as preview } from '../../src/features/conversion/preview.ts';

test('preview preserves original bytes and makes converted Typst intent explicit',()=>{
  const source='  \\frac{1}{2}  ';
  const result=preview('f',source,'latex-to-typst');
  assert.equal(result.source,source);
  assert.equal(result.target,'\\t{frac(1, 2)}');
  assert.equal(result.status,'converted');
  assert.equal(preview('f',result.target,'typst-to-latex').target,'\\frac{1}{2}');
  assert.equal(preview('f','\\t{x}','typst-to-latex').target,'x');
});

test('single-column cases preview round-trips through the exact Typst prefix and rows',()=>{
  const source='\\begin{cases} a \\\\ b \\end{cases}';
  const forward=preview('f',source,'latex-to-typst');
  assert.equal(forward.status,'converted');
  assert.equal(forward.source,source);
  assert.equal(forward.target,'\\t{cases(a, b)}');
  const reverse=preview('f',forward.target,'typst-to-latex');
  assert.equal(reverse.status,'converted');
  assert.equal(reverse.source,'\\t{cases(a, b)}');
  assert.equal(reverse.target,source);
  assert.equal(preview('f',reverse.target,'latex-to-typst').target,forward.target);
});

for (const [noteId,source,typst] of [
  ['left-right-bar',String.raw`\begin{cases} \left| \text{|} \right| \\ b \end{cases}`,String.raw`\t{cases(|"|"|, b)}`],
  ['left-right-paren',String.raw`\begin{cases} \left( \text{)} \right) \\ b \end{cases}`,String.raw`\t{cases((")"), b)}`],
]) {
  test(`cases preview preserves quoted closing punctuation in ${noteId}`,()=>{
    const forward=preview('f',source,'latex-to-typst');
    assert.equal(forward.status,'converted');
    assert.equal(forward.source,source);
    assert.equal(forward.target,typst);
    assert.deepEqual(forward.notes.map(note=>note.id),[noteId]);
    const reverse=preview('f',typst,'typst-to-latex');
    assert.equal(reverse.status,'converted',reverse.reason);
    assert.equal(reverse.source,typst);
    assert.equal(reverse.target,source);
    assert.deepEqual(reverse.notes,forward.notes);
  });
}

test('mixed cases preview refuses and preserves the exact wrapper and whitespace',()=>{
  const source='  \\t{cases(a & x > 0; b, x lt.eq 0)}  ';
  const result=preview('f',source,'typst-to-latex');
  assert.equal(result.status,'refused');
  assert.equal(result.source,source);
  assert.equal(result.target,source);
});

test('malformed fixed-call preview retains the wrapped source without a conversion candidate',()=>{
  const source=' \t\\t{sqrt(frac(a, b, c))}\n ';
  const {reason,...result}=preview('f',source,'typst-to-latex');
  assert.deepEqual(result,{
    id:'f',source,target:source,status:'refused',changes:[],notes:[],subsetIds:[],
  });
  assert.match(reason,/frac.*只接受.*2/);
});

test('unterminated Typst string preview retains the exact wrapper without a conversion candidate',()=>{
  const source=' \t'+String.raw`\t{x + "abc\"}`+'\n ';
  assert.deepEqual(preview('f',source,'typst-to-latex'),{
    id:'f',source,target:source,status:'refused',reason:'字符串未闭合',changes:[],notes:[],subsetIds:[],
  });
});

test('raw, wrong direction for explicit Typst, unclosed wrappers, and unsupported retain exact source',()=>{
  const values=[['  \\traw{#let a = 1}  ','typst-to-latex'],['\\t{x}','latex-to-typst'],['\\t{x','typst-to-latex'],
    ['\\unknown command','latex-to-typst'],['x'.repeat(24_577),'latex-to-typst']];
  for(const [source,direction] of values){
    const row=preview('f',source,direction);
    assert.equal(row.status,'refused');
    assert.equal(row.source,source);
    assert.equal(row.target,source);
  }
});
