import test from 'node:test';
import assert from 'node:assert/strict';
import {libraryCompletionSource,readSymbolLibrary,searchLibrarySymbols} from '../../src/features/symbol-library/library.ts';
import {applySymbolCompletion,searchSymbols} from '../../src/features/completion/symbol-search.ts';
import {migratePresetPayload,readPresetLayers,serializePresetState} from '../../src/features/presets/storage.ts';
import {preparePresetMacros} from '../../src/features/presets/invalidation.ts';
import {resolvePresets} from '../../src/features/presets/presets.ts';
import {selectLayersForContext} from '../../src/features/presets/targets.ts';
const A='20261202000000-book001',B='20261202000000-book002',def='20261202000000-concept';
const markup=(name,meaning,blockId=def)=>`// @typst-symbol ${name} ${JSON.stringify({meaning,blockId})}`;

test('library mirrors working scope; metadata follows the actual winning macro',()=>{
  const global={scope:'global',macros:{fieldGain:'12',phaseMark:'beta',text:'ignored'},preamble:markup('fieldGain','工作空间增益')};
  const localA={scope:'notebook',target:{kind:'notebook',id:A},macros:{fieldGain:'25'},preamble:markup('fieldGain','笔记本增益定义')};
  const localB={scope:'notebook',target:{kind:'notebook',id:B},macros:{fieldGain:'36'}};
  const layers=[global,localA,localB];
  const a=readSymbolLibrary(layers,{notebookId:A}),b=readSymbolLibrary(layers,{notebookId:B}),unknown=readSymbolLibrary(layers,{});
  assert.equal(a.notebookKnown,true);assert.equal(unknown.notebookKnown,false);
  assert.deepEqual(searchLibrarySymbols(a,'笔记本增益'),[{name:'fieldGain',scope:'notebook',definition:'25',shadowed:['global'],concept:{meaning:'笔记本增益定义',blockId:def}}]);
  assert.equal(searchLibrarySymbols(a,'beta')[0].name,'phaseMark');
  assert.equal(searchLibrarySymbols(a,def)[0].name,'fieldGain');
  assert.deepEqual(searchLibrarySymbols(b,'笔记本增益'),[]);assert.equal(b.rows[0].definition,'36');
  assert.equal(unknown.rows[0].definition,'12');assert.equal(unknown.rows[0].scope,'global');
  assert.ok(!a.rows.some(x=>x.name==='text'));
});

test('only currently defined macro names complete in Typst and Typst-only entries cannot edit LaTeX',()=>{
  const good=readSymbolLibrary([{scope:'global',macros:{fieldGain:'25'}}],{});
  const source=libraryCompletionSource(good),matches=searchSymbols('fieldg',{source,dialect:'typst'});
  assert.equal(matches[0].entry.typst,'fieldGain');
  assert.deepEqual(searchSymbols('fieldg',{source,dialect:'katex'}),[]);
  assert.equal(applySymbolCompletion('fieldg',{from:0,to:6},matches[0].entry,'katex'),null);
  assert.equal(applySymbolCompletion('fieldg+1',{from:0,to:6},matches[0].entry,'typst'),'fieldGain+1');
  assert.deepEqual(searchSymbols('fieldg',{source:libraryCompletionSource(readSymbolLibrary([],{})),dialect:'typst'}),[]);
});

test('canonical preset backup restores concepts and exact macro dependencies after deletion',()=>{
  const original={version:3,layers:{global:{macros:{fieldGain:'91',independent:'alpha'}}},scoped:[
    {scope:'notebook',target:{kind:'notebook',id:A},macros:{fieldGain:'25',onlyScoped:'31'},
      preamble:[markup('fieldGain','notebook gain'),markup('onlyScoped','exclusive concept')].join('\n')},
  ]};
  const use={notebookId:A};
  const parse=payload=>{const result=migratePresetPayload(payload);assert.equal(result.ok,true);return result.state;};
  const read=serialized=>{const result=readPresetLayers(serialized);assert.ok(result);return result;};
  const prepared=(layers,source)=>preparePresetMacros(source,resolvePresets(selectLayersForContext(layers,use)).macros);
  const backup=serializePresetState(parse(original)),before=read(backup);
  const reset=read(serializePresetState(parse({...original,scoped:[]})));
  const changed=structuredClone(original);changed.scoped[0].macros.fieldGain='58';delete changed.scoped[0].macros.onlyScoped;
  const modified=read(serializePresetState(parse(changed)));
  assert.deepEqual(prepared(before,'fieldGain'),[{name:'fieldGain',value:'25'}]);
  assert.deepEqual(prepared(modified,'fieldGain'),[{name:'fieldGain',value:'58'}]);
  assert.deepEqual(prepared(reset,'fieldGain'),[{name:'fieldGain',value:'91'}]);
  assert.deepEqual(prepared(modified,'independent'),prepared(before,'independent'));
  assert.equal(searchLibrarySymbols(readSymbolLibrary(modified,use),'exclusive concept').length,0);
  assert.equal(searchSymbols('onlySc',{source:libraryCompletionSource(readSymbolLibrary(modified,use)),dialect:'typst'}).length,0);
  const restored=read(serializePresetState(parse(JSON.parse(backup))));
  assert.deepEqual(restored,before);
  assert.deepEqual(readSymbolLibrary(restored,use),readSymbolLibrary(before,use));
});

test('duplicate concepts, foreign destinations and oversized registries fail closed',()=>{
  const definitions={alphaMacro:'12',betaMacro:'15'};
  const library=readSymbolLibrary([{scope:'global',macros:definitions,preamble:[markup('alphaMacro','a'),markup('alphaMacro','duplicate'),markup('betaMacro','b','https://example.test'),markup('missing','not a macro')].join('\n')}],{});
  assert.equal(library.invalidMetadata,3);assert.ok(library.rows.every(x=>x.concept===undefined));
  const many=Object.fromEntries(Array.from({length:257},(_,i)=>[`macro${i}`,'1']));
  const oversized=readSymbolLibrary([{scope:'global',macros:many}],{});
  assert.equal(oversized.overflow,true);assert.deepEqual(oversized.rows,[]);
});
