import test from 'node:test';
import assert from 'node:assert/strict';
import {maxTypstSourceBytes,openTypstOriginal,serializeTypstDraft,typstFileName,workingCopyName} from '../../src/features/typst-document/working-copy.ts';
const encoder=new TextEncoder(), decoder=new TextDecoder();
const file=(name,bytes)=>({name,size:bytes.byteLength,async arrayBuffer(){return bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength);}});
const text=(name,source)=>file(name,encoder.encode(source));

test('only explicitly selected safe .typ File metadata is accepted',async()=>{
  let reads=0;
  const never=name=>({name,size:4,async arrayBuffer(){reads++;throw Error('must not read');}});
  for(const name of ['../test.typ','/hidden.typ','x\\child.typ','x.typ.exe','.typ','NUL.typ','COM².typ','space .typ','a\u202e.typ']){
    assert.equal(typstFileName(name),false,name);
    assert.deepEqual(await openTypstOriginal(never(name)),{ok:false,reason:'name'});
  }
  assert.deepEqual(await openTypstOriginal({...never('visible.typ'),size:maxTypstSourceBytes+1}),{ok:false,reason:'size'});
  assert.equal(reads,0);
  assert.equal(typstFileName('示例.TYP'),true);
  for(const original of ['demo.typ',`${'A'.repeat(40)}-working-copy.TYP`,'demo-working-copy.typ','示例.TYP']){
    assert.notEqual(workingCopyName(original).toLowerCase(),original.toLowerCase());
    assert.equal(typstFileName(workingCopyName(original)),true);
  }
});

test('work copy normalizes UTF-8 line endings, rejects corrupt input and enforces byte bounds',async()=>{
  const source='\uFEFF= 中文\r\n测试😀\r', opened=await openTypstOriginal(text('lecture.typ',source));
  assert.equal(opened.original.text,'= 中文\n测试😀\n');
  const draft=serializeTypstDraft(opened.original.text+'#set text(12pt)\r\n');
  assert.equal(decoder.decode(draft.bytes),'= 中文\n测试😀\n#set text(12pt)\n');
  assert.deepEqual(await openTypstOriginal(file('broken.typ',Uint8Array.of(0xff))),{ok:false,reason:'encoding'});
  assert.deepEqual(await openTypstOriginal(text('broken.typ','ab\u0000')),{ok:false,reason:'encoding'});
  assert.deepEqual(serializeTypstDraft('a\ud800Z'),{ok:false,reason:'encoding'});
  assert.deepEqual(serializeTypstDraft('中'.repeat(Math.floor(maxTypstSourceBytes/3)+1)),{ok:false,reason:'size'});
  assert.deepEqual(await openTypstOriginal({...text('short.typ','x'),size:2}),{ok:false,reason:'read'});
});

test('explicit same-name re-selection detects same-length external change without replacing the baseline',async()=>{
  const initial=text('formula.typ','#let seed = 12\r\n'),opened=await openTypstOriginal(initial);
  const baseline=opened.original;
  assert.equal(await baseline.compare(initial),'same');
  assert.equal(await baseline.compare(text('formula.typ','#let seed = 56\r\n')),'different');
  assert.equal(await baseline.compare(text('formula.typ','#let seed = 12\n')),'different','byte changes do not hide behind normalization');
  assert.equal(await baseline.compare({name:'other.typ',size:3,async arrayBuffer(){assert.fail('different name must not be read');}}),'other-name');
  assert.equal(baseline.text,'#let seed = 12\n');
  assert.equal(await baseline.compare(initial),'same');
});
