import assert from 'node:assert/strict';
import test from 'node:test';
import {createSnippetPreferenceStore,decodeSnippetPreferences,defaultSnippetPreferences,readSnippetPreferenceFile} from '../../src/features/snippets/preferences.ts';

const replace = (base,id,values) => ({...base,items:base.items.map(item=>item.id===id?{...item,...values}:item)});
const stored = data => ({missing:false,data});

test('only declared local shortcuts, unique entries, and bounded literal categories are valid', () => {
  const base=defaultSnippetPreferences();
  assert.deepEqual(decodeSnippetPreferences(base),{ok:true,value:base});
  assert.deepEqual(decodeSnippetPreferences(replace(base,'mat',{shortcut:'2'})),{ok:false,reason:'duplicate-shortcut'});
  for(const v of [{...base,version:2},{...base,comment:'preserve unknown'},replace(base,'mat',{shortcut:'Ctrl+S'}),
    replace(base,'mat',{category:'a'.repeat(65)}),replace(base,'mat',{category:'x\nclash'}),replace(base,'mat',{id:'template-script'})]) {
    assert.deepEqual(decodeSnippetPreferences(v),{ok:false,reason:'invalid'});
  }
  const custom=replace(base,'mat',{category:'  矩阵 <b>literal</b>  ',shortcut:null});
  const decoded=decodeSnippetPreferences({...custom,items:[...custom.items].reverse()});
  assert.equal(decoded.value.items[0].category,'矩阵 <b>literal</b>');
  assert.equal(decoded.value.items[0].shortcut,null);
});

test('store writes only changes based on fresh validated state and confirms readback', async()=>{
  let value=null,reads=0,writes=0;
  const initial=defaultSnippetPreferences();
  const next=replace(initial,'mat',{category:'线代',shortcut:'7'});
  const store=createSnippetPreferenceStore({read:async()=>{reads++;return value===null?{missing:true}:stored(value);},write:async next=>{writes++;value=next;return true;}});
  assert.deepEqual(await store.read(),{ok:true,value:initial});
  assert.equal(reads,1);
  assert.deepEqual(await store.save(initial,initial),{ok:true,value:initial});
  assert.equal(reads,2);
  assert.equal(writes,0);
  assert.deepEqual(await store.save(initial,next),{ok:true,value:next});
  assert.equal(reads,4);
  assert.equal(writes,1);
  assert.deepEqual(await store.save(initial,replace(initial,'mat',{shortcut:'8'})),{ok:false,reason:'conflict'});
  assert.equal(writes,1);
  assert.deepEqual(value,next);
  value={...next,version:2};
  assert.deepEqual(await store.save(next,initial),{ok:false,reason:'invalid'});
  assert.equal(writes,1);
});

for (const [description, readback, confirmed] of [
  ['missing', () => ({missing:true}), false],
  ['present matching defaults', () => stored(defaultSnippetPreferences()), true],
  ['present malformed defaults', () => stored({...defaultSnippetPreferences(),version:2}), false],
  ['present nonmatching preferences', prior => stored(prior), false],
]) {
  test(`restore to defaults after write ack: ${description} readback`, async () => {
    const defaults=defaultSnippetPreferences();
    const prior=replace(defaults,'mat',{category:'线代',shortcut:'7'});
    let receipt=stored(prior);
    const calls=[];
    const store=createSnippetPreferenceStore({
      read:async()=>{calls.push(['read']);return receipt;},
      write:async value=>{calls.push(['write',value]);receipt=readback(prior);return true;},
    });
    const result=await store.save(prior,defaults);
    assert.deepEqual(calls,[['read'],['write',defaults],['read']]);
    assert.deepEqual(result,confirmed?{ok:true,value:defaults}:{ok:false,reason:'unconfirmed'});
  });
}

test('single-flight writes and failed readback never report a saved preference', async()=>{
  const initial=defaultSnippetPreferences(), desired=replace(initial,'mat',{shortcut:'7'});
  let resolve;
  const gate=new Promise(r=>resolve=r);
  const store=createSnippetPreferenceStore({read:async()=>stored(initial),write:async()=>{await gate;return true;}});
  const pending=store.save(initial,desired);
  assert.deepEqual(await store.save(initial,desired),{ok:false,reason:'busy'});
  resolve();
  assert.deepEqual(await pending,{ok:false,reason:'unconfirmed'});
  assert.deepEqual(await store.read(),{ok:true,value:initial});
});

test('host read uses a bounded fresh response and only explicit missing-file codes create defaults',async()=>{
  const response=(value,status=200)=>new Response(JSON.stringify(value),{status});
  let seen;
  assert.deepEqual(await readSnippetPreferenceFile(async (url,init)=>{
    seen={url,init};
    return response({code:404,msg:'missing'},202);
  },'siyuan-typst-math'),{missing:true});
  assert.equal(seen.url,'/api/file/getFile');
  assert.equal(seen.init.cache,'no-store');
  assert.equal(seen.init.credentials,'same-origin');
  assert.equal(JSON.parse(seen.init.body).path,'/data/storage/petal/siyuan-typst-math/snippet-preferences.json');
  await assert.rejects(()=>readSnippetPreferenceFile(async()=>response({code:403,msg:'denied'},202),'test'));
  await assert.rejects(()=>readSnippetPreferenceFile(async()=>response({x:'x'.repeat(8192)}),'test'));
  await assert.rejects(()=>readSnippetPreferenceFile(()=>{throw Error('must not request');},'../../notes'),/Unknown plugin storage path/);
});
