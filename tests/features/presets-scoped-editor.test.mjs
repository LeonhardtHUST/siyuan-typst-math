import assert from 'node:assert/strict';
import test from 'node:test';
import {scopedDraft,scopedRevision,updateScopedPreset} from '../../src/features/presets/scoped-editor.ts';
import {readPresetLayers,serializePresetState} from '../../src/features/presets/storage.ts';
import {selectLayersForContext} from '../../src/features/presets/targets.ts';
import {resolvePresets} from '../../src/features/presets/presets.ts';

const formula={kind:'formula',id:'20261130012300-aaaaaaa'}, doc={kind:'document',id:'20261130012300-bbbbbbb'}, book={kind:'notebook',id:'20261130012300-ccccccc'};
const other={kind:'formula',id:'20261130012300-ddddddd'};
const layer=(target,value)=>({scope:target.kind,target,macros:{Rate:value}});
const initial=()=>({version:3,layers:{builtin:{preamble:'#let builtin = 0'},global:{macros:{Rate:'global'}}},scoped:[layer(doc,'doc'),layer(book,'book'),layer(formula,'old'),layer(formula,'formula'),layer(other,'other')]});
const macros=(state,ctx)=>resolvePresets(selectLayersForContext(readPresetLayers(serializePresetState(state)),ctx)).macros;
const ctx={notebookId:book.id,documentId:doc.id,formulaId:formula.id};

test('add, override, reset and inherit without changing unrelated slices',()=>{
  const state=initial();
  assert.deepEqual(scopedDraft(state,formula),{preamble:'',macros:'Rate = formula'});
  assert.equal(macros(state,ctx).Rate,'formula');
  const first=updateScopedPreset(state,formula,scopedRevision(state,formula),{preamble:'#let watts = 1',macros:'Rate = 8'}).state;
  assert.equal(macros(first,ctx).Rate,'8');
  assert.deepEqual(first.layers,state.layers);
  assert.deepEqual(first.scoped.filter(entry=>entry.target.id!==formula.id),state.scoped.filter(entry=>entry.target.id!==formula.id));
  const reset=updateScopedPreset(first,formula,scopedRevision(first,formula),{preamble:'',macros:''}).state;
  assert.equal(macros(reset,ctx).Rate,'doc');
  assert.equal(macros(reset,{...ctx,formulaId:other.id}).Rate,'other');
  const resetDoc=updateScopedPreset(reset,doc,scopedRevision(reset,doc),{preamble:'',macros:''}).state;
  assert.equal(macros(resetDoc,ctx).Rate,'book');
  const resetBook=updateScopedPreset(resetDoc,book,scopedRevision(resetDoc,book),{preamble:'',macros:''}).state;
  assert.equal(macros(resetBook,ctx).Rate,'global');
});

test('detect stale selected layer but allow a newer unrelated layer to survive',()=>{
  const state=initial(),revision=scopedRevision(state,formula),draft={preamble:'',macros:'Rate = 18'};
  const remote={...state,scoped:state.scoped.concat(layer(doc,'new'))};
  const merged=updateScopedPreset(remote,formula,revision,draft).state;
  assert.equal(macros(merged,{...ctx,formulaId:undefined}).Rate,'new');
  assert.equal(macros(merged,ctx).Rate,'18');
  remote.scoped.push(layer(formula,'remote'));
  assert.deepEqual(updateScopedPreset(remote,formula,revision,draft),{ok:false,reason:'conflict'});
});

test('scoped edit does not accept freeform paths, invalid macros, or implicit discard',()=>{
  const state=initial(),rev=scopedRevision(state,formula);
  for(const macros of ['Rate = 1\nRate = 2','no separator','1name = x','bad- = x','__proto__=x','Rate=']) {
    assert.deepEqual(updateScopedPreset(state,formula,rev,{preamble:'',macros}),{ok:false,reason:'invalid-macros'});
  }
  assert.deepEqual(updateScopedPreset(state,{kind:'formula',id:'../../wrong'},'[]',{preamble:'',macros:''}),{ok:false,reason:'invalid-target'});
});
