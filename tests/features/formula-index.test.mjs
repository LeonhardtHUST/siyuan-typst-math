import test from 'node:test';
import assert from 'node:assert/strict';
import {indexFormulaSnapshot,locateIndexedFormula} from '../../src/features/formula-index/index.ts';

const a='20261202200000-doc0001', b='20261202200000-doc0002', x='20261202200000-math001', y='20261202200000-math002';
const make=(node,blockId,kind,source,owner)=>({node,blockId,kind,source,owner});

test('block locator is derived from host identity and not document order, source similarity, or restarts',()=>{
  const first=make('first element',x,'block','x^2'),copy=make('copy',y,'block','x^2');
  const saved=indexFormulaSnapshot(a,[first,copy]).rows[0].locator;
  const rebuilt=indexFormulaSnapshot(a,[copy,{...first,node:'rebuilt element'}]);
  assert.deepEqual(locateIndexedFormula(rebuilt,saved),{ok:true,node:'rebuilt element'});
  assert.deepEqual(locateIndexedFormula(indexFormulaSnapshot(a,[copy]),saved),{ok:false,reason:'stale'});
  assert.deepEqual(locateIndexedFormula(indexFormulaSnapshot(a,[{...first,source:'x^3'}]),saved),{ok:false,reason:'stale'});
  assert.deepEqual(locateIndexedFormula(indexFormulaSnapshot(b,[first]),saved),{ok:false,reason:'stale'});
  assert.deepEqual(locateIndexedFormula(indexFormulaSnapshot(a,[copy,first,{...first,node:'duplicate'}]),saved),{ok:false,reason:'ambiguous'});
});

test('inline slot depends on exact observed sibling sequence; copied duplicates and duplicate owners are ambiguous',()=>{
  const owner={};
  const left=make('first',x,'inline','a',owner),right=make('second',x,'inline','b',owner),other=make('elsewhere',y,'inline','b',{});
  const initial=indexFormulaSnapshot(a,[left,other,right]);
  const target=initial.rows[2].locator;
  assert.deepEqual(locateIndexedFormula(indexFormulaSnapshot(a,[other,left,right]),target),{ok:true,node:'second'});
  for(const rows of [[right,left],[left,{...right,source:'c'}],[left],[{...left,source:'changed'},right]]){
    assert.deepEqual(locateIndexedFormula(indexFormulaSnapshot(a,rows),target),{ok:false,reason:'stale'});
  }
  for(const rows of [[left,right,{...right,node:'copy'}],[left,{...right,owner:{}}]]){
    assert.deepEqual(locateIndexedFormula(indexFormulaSnapshot(a,rows),target),{ok:false,reason:'ambiguous'});
  }
  assert.deepEqual(initial.rows.map(r=>r.locator.slot),[0,0,1]);
});

test('invalid identities and snapshot budgets fail atomically',()=>{
  assert.deepEqual(indexFormulaSnapshot('not-a-doc',[]),{ok:false,reason:'unknown-document'});
  assert.deepEqual(indexFormulaSnapshot(a,[make({},'','inline','x')]),{ok:false,reason:'unlocatable'});
  assert.deepEqual(indexFormulaSnapshot(a,[make({},x,'block','x'.repeat(512*1024+1))]),{ok:false,reason:'over-budget'});
  assert.deepEqual(indexFormulaSnapshot(a,Array.from({length:2049},()=>make({},x,'inline','x'))),{ok:false,reason:'over-budget'});
});
