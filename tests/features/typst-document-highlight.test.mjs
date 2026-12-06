import test from 'node:test';
import assert from 'node:assert/strict';
import {documentHighlightTokens} from '../../src/features/typst-document/highlight.ts';

test('full-document highlight marks markup and code without rewriting UTF-16 source',()=>{
  const source='= 标题 😀\n#let x = "字\\\"串"\n#image("logo.png") $x + 1$\n/*a/*b*/c*/\n// note\nhttps://example.test\n```typ\n#hidden "a"\n```\n\\#escaped\n';
  const rows=documentHighlightTokens(source);assert.ok(rows);
  assert.equal(rows.map(x=>x.text).join(''),source);
  let offset=0;for(const row of rows){assert.equal(row.from,offset);assert.equal(row.text,source.slice(row.from,row.to));offset=row.to;}
  assert.deepEqual(rows.filter(x=>x.kind!=='plain').map(x=>[x.kind,x.text]),[
    ['keyword','='],['keyword','#let'],['string','"字\\\"串"'],['command','#image'],['string','"logo.png"'],
    ['symbol','$'],['symbol','$'],['comment','/*a/*b*/c*/'],['comment','// note'],['string','```typ\n#hidden "a"\n```'],
  ]);
});

test('unterminated constructs display literal source and overly large mirror work falls back',()=>{
  for(const text of ['/* unterminated 😀','```typ\n#let','"no close\n=a','====','\\']){
    assert.equal(documentHighlightTokens(text).map(x=>x.text).join(''),text);
  }
  assert.equal(documentHighlightTokens('x'.repeat(16_385)),null);
  assert.equal(documentHighlightTokens('#x '.repeat(1_100)),null);
  assert.equal(documentHighlightTokens('x'.repeat(16_384)).length,1);
});
