import test from 'node:test';
import assert from 'node:assert/strict';
import { createCompileContextKey } from '../../../src/renderer/cache.ts';
import { captureExportSnapshot, createDocumentExportRunner, FormulaExportFailure } from '../../../src/features/formula-export/document-export-job.ts';
const compileImage = {svg:'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 7 9"><path d="M0 0h7v9z"/></svg>',width:7,height:9,baselineEm:-0.2};
const doc = (formulas) => ({docId:'synthetic-doc',title:'研究笔记',formulas});
const math = (id, source = 'a+b', display = 'inline') => ({id,source,display});
const work = () => new AbortController();

test('snapshot reads original order/source/display once and rejects ambiguous slots', () => {
  const f = math('sample:1', ' 数学  \n ');
  const input = doc([f]);
  const snap = captureExportSnapshot(input);
  f.source = 'different'; input.formulas.push(math('sample:2')); input.title='changed';
  assert.deepEqual(snap, doc([math('sample:1',' 数学  \n ')]));
  assert.ok(Object.isFrozen(snap) && Object.isFrozen(snap.formulas) && Object.isFrozen(snap.formulas[0]));
  assert.throws(()=>captureExportSnapshot(doc([math('x'),math('x')])),{name:'FormulaExportFailure',code:'context'});
  assert.throws(()=>captureExportSnapshot(doc([math('<x>')])),{code:'context'});
  assert.throws(()=>captureExportSnapshot(doc(Array.from({length:12001}, (_,i)=>math(`f${i}`)))),{code:'budget'});
});

test('full context drives intra-job dedup and valid incremental cache reuse', async () => {
  const runner = createDocumentExportRunner();
  const input = doc([math('1'),math('2'),math('3','a+b','block'),math('4','a+b'),math('5','a+b')]);
  let settings = 'from-snapshot-a';
  let calls = 0;
  const progress = [];
  const options = {signal:work().signal, progress:p=>progress.push({...p}), prepare(f){
    return {key:createCompileContextKey({source:f.source,display:f.display,mode:'math',presetVersion:settings,
      dependencies:f.id==='4'?{'read.csv':'changed'}:{}, themeVersion:f.id==='5'?'different-color':'dark'}),
    async render(){calls++;return compileImage;}};
  }};
  const a = await runner.run(input,options);
  assert.deepEqual(a.stats,{total:5,failed:0,reused:1,rendered:4});
  assert.deepEqual(progress.map(p=>p.completed),[0,1,2,3,4,5]);
  assert.equal(a.rows[0].imageKey,a.rows[1].imageKey);
  assert.equal(new Set(a.rows.map(r=>r.imageKey)).size,4);
  assert.equal(a.images[0].image.baselineEm,-0.2);
  const b = await runner.run(input,options);
  assert.deepEqual(b.stats,{total:5,failed:0,reused:5,rendered:0});
  assert.equal(calls,4);
  settings = 'from-snapshot-b';
  assert.equal((await runner.run(input,options)).stats.rendered,4);
  assert.equal(calls,8);
});

test('identical failures settle each occurrence and are retried on a later run', async () => {
  const runner = createDocumentExportRunner();
  const input = doc([math('bad:1'),math('bad:2'),math('resource:3'),math('good:4','c+d'),math('invalid:5','bad svg shape')]);
  let renderBad = 0, recovered = false;
  const options = {signal:work().signal, prepare: f=>{
    if (f.id.startsWith('resource')) throw new FormulaExportFailure('resource');
    return {key:f.source, async render(){
      if(f.id.startsWith('bad')) {renderBad++;if(!recovered)throw new Error('sensitive transport details');}
      if(f.id.startsWith('invalid'))return {...compileImage, height:NaN};
      return compileImage;
    }};
  }};
  const first = await runner.run(input,options);
  assert.deepEqual(first.failures,[{id:'bad:1',code:'compile'},{id:'bad:2',code:'compile'},{id:'resource:3',code:'resource'}, {id:'invalid:5',code:'presentation'}]);
  assert.ok(!JSON.stringify(first.failures).includes('transport details'));
  assert.equal(first.rows.length,5);
  assert.equal(first.images.length,1);
  recovered = true;
  const second = await runner.run(input,options);
  assert.equal(second.stats.failed,2);
  assert.equal(second.stats.rendered,1);
  assert.equal(renderBad,2);
});

test('abort (including dispose) settles jobs despite non-cooperative render and publishes no partial increment', async () => {
  const runner = createDocumentExportRunner();
  for(const method of ['cancel','dispose']) {
    const controller = work();
    let start, release;
    const started = new Promise(r=>{start=r});
    const slow = new Promise(r=>{release=r});
    let calls=0;
    const input = doc([math('1',method+' first'),math('2',method+' slow')]);
    const options = {signal:controller.signal,prepare:f=>({key:f.source, async render(){calls++;if(f.id==='2'){start();return slow;}return compileImage;}})};
    const attempt = runner.run(input,options);
    await started;
    const rejected = assert.rejects(attempt,{name:'AbortError'});
    if (method==='cancel') controller.abort(); else runner.clear();
    await rejected; // non-cooperative promise has not resolved yet
    release(compileImage);
    const result = await runner.run(input,{...options,signal:work().signal});
    assert.deepEqual(result.stats,{total:2,failed:0,reused:0,rendered:2});
    assert.equal(calls,4);
  }
});
