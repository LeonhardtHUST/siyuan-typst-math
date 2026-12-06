import test from 'node:test';
import assert from 'node:assert/strict';
import { prepareNativeKatexExport } from '../../../src/features/formula-export/native-katex-export.ts';

class Script extends EventTarget {
  constructor(src='',id=''){super();this.src=src;this.id=id;this.tagName='SCRIPT';}
  remove(){this.removed=true;}
}
function fixture(scripts=[]) {
  const location=new URL('https://127.0.0.1:6808/stage/build/desktop/');
  const document={scripts,defaultView:{location},getElementById:id=>scripts.find(script=>script.id===id)??null,
    createElement(tag){assert.equal(tag,'script');return new Script();},
    head:{append(script){scripts.push(script);}}};
  return document;
}
const href=path=>`https://127.0.0.1:6808/stage/protyle/js/katex/${path}.min.js?v=0.19.0`;

test('waits for the native pending core and mhchem elements without appending duplicate scripts',async()=>{
  const core=new Script(href('katex')),mhchem=new Script(href('mhchem'));
  const d=fixture([core,mhchem]), {signal}=new AbortController();
  const render=prepareNativeKatexExport(d,'{"\\\\x":"x"}',signal);
  let settled=false;void render.then(()=>{settled=true;},()=>{settled=true;});
  await new Promise(setImmediate);
  assert.equal(settled,false);
  core.id='protyleKatexScript';
  d.defaultView.katex={version:'0.19.0',renderToString(tex){assert.equal(tex,'\\ce{H2O}');return '<math><mi>H</mi></math>';}};
  core.dispatchEvent(new Event('load'));
  await new Promise(setImmediate);
  assert.equal(settled,false);
  assert.equal(d.scripts.length,2);
  mhchem.id='protyleKatexMhchemScript';mhchem.dispatchEvent(new Event('load'));
  const ready=await render;
  assert.equal(ready.version,'0.19.0'); ready.assertCurrent();
  d.defaultView.katex.renderToString=()=>'<math></math>';
  assert.throws(()=>ready.assertCurrent(),{code:'stale'});
});

test('inverse load order verifies mhchem on the current evaluator and same-version replacements reset the epoch',async()=>{
  const d=fixture(), {signal}=new AbortController();
  const pending=prepareNativeKatexExport(d,'{}',signal);
  await new Promise(setImmediate);
  const core=d.scripts[0];assert.equal(core.src.split('?')[0],href('katex').split('?')[0]);
  const renderer=()=>({version:'0.19.0',ready:false,renderToString(tex){
    if(this.ready && tex==='\\ce{H2O}')return '<math><mi>H</mi></math>';
    throw new Error('addon is not registered on this instance');
  }});
  d.defaultView.katex=renderer();core.dispatchEvent(new Event('load'));
  await new Promise(setImmediate);
  const addon=d.scripts[1], first=d.defaultView.katex;
  first.ready=true;addon.dispatchEvent(new Event('load'));
  const ready=await pending;
  d.defaultView.katex=renderer();
  assert.throws(ready.assertCurrent,{code:'stale'});
  await assert.rejects(prepareNativeKatexExport(d,'{}',signal),{code:'resource'});
  d.defaultView.katex.ready=true;
  const later=await prepareNativeKatexExport(d,'{}',signal);
  assert.notEqual(later.epoch,ready.epoch);
  assert.equal(later.epoch,(await prepareNativeKatexExport(d,'{}',signal)).epoch);
});

test('abort does not tear down a host-owned pending evaluator and foreign script IDs are refused',async()=>{
  const native=new Script(href('katex'));
  const d=fixture([native]), control=new AbortController();
  const promise=prepareNativeKatexExport(d,'{}',control.signal);
  const rejected=assert.rejects(promise,{name:'AbortError'});
  await new Promise(setImmediate); control.abort(); await rejected;
  assert.equal(native.removed,undefined);
  assert.equal(d.scripts.length,1);
  const foreign=fixture([new Script('https://example.invalid/stage/protyle/js/katex/katex.min.js','protyleKatexScript')]);
  await assert.rejects(prepareNativeKatexExport(foreign,'{}',new AbortController().signal),{code:'resource'});
});

test('macros are data only; object-literal code is not evaluated',async()=>{
  const fixtureHost=fixture();
  await assert.rejects(prepareNativeKatexExport(fixtureHost,"{'\\\\alpha':'x',}",new AbortController().signal),{code:'context'});
  assert.equal(fixtureHost.scripts.length,0);
});
