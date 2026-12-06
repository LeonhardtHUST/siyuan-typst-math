import assert from 'node:assert/strict';
import test from 'node:test';
import {createDocumentWorkerPool} from '../../src/typst/document-worker-pool.ts';
const snapshot=(key)=>({key,packages:[]});
const request={source:'same code',display:'block',baseline:false};
const success=key=>({kind:'success',svg:key,inlineBaselineEm:null});
const cancelled={kind:'cancelled'};
const deferred=()=>{let resolve,reject;const promise=new Promise((yes,no)=>{resolve=yes;reject=no;});return {promise,resolve,reject};};
const setup=(opts={})=>{
 const events=[], jobs=[];
 const pool=createDocumentWorkerPool({create(scope){
   events.push(`create ${scope.key}`);
   return {compileSvg(req){const job=deferred();jobs.push({...job,key:scope.key,req});return job.promise;},dispose(){events.push(`dispose ${scope.key}`);}};
 },...opts});
 const run=(key,signal)=>pool.compileSvg(snapshot(key),request,signal);
 return {pool,run,events,jobs};
};

test('same source has isolated scope services; no active eviction and oldest idle worker retires',async()=>{
 const {pool,run,events,jobs}=setup();
 const a=run('A'),b=run('B'),c=run('C');
 assert.deepEqual(events,['create A','create B']);
 assert.equal(jobs.length,2);
 jobs[0].resolve(success('A'));
 assert.equal((await a).svg,'A');
 assert.deepEqual(events,['create A','create B','dispose A','create C']);
 assert.equal(jobs[2].key,'C');assert.equal(jobs[2].req,jobs[0].req);
 jobs[2].resolve(success('C'));jobs[1].resolve(success('B'));
 assert.equal((await b).svg,'B');assert.equal((await c).svg,'C');
 const reused=run('B');jobs[3].resolve(success('B reused'));
 assert.equal((await reused).svg,'B reused');
 assert.equal(events.filter(e=>e==='create B').length,1);
 pool.dispose();pool.dispose();
 assert.deepEqual(events.slice(-2),['dispose C','dispose B']);
});

test('contended pending jobs are bounded, cancellable and never routed under the wrong scope',async()=>{
 const {pool,run,events,jobs}=setup({capacity:1,maxQueued:1});
 const abort=new AbortController();
 const a=run('A'),b=run('B',abort.signal);
 await assert.rejects(run('C'),/queue is full/);
 abort.abort();assert.deepEqual(await b,cancelled);
 const c=run('C');
 jobs[0].resolve(success('A'));await a;
 assert.deepEqual(events,['create A','dispose A','create C']);
 jobs[1].resolve(success('C'));assert.equal((await c).svg,'C');
 pool.dispose();
});

test('admission counts waiting jobs for a scope already compiling',async()=>{
 const {pool,run,events,jobs}=setup({capacity:1,maxQueued:1});
 const first=run('A'),second=run('A');
 assert.equal(jobs.length,1);
 await assert.rejects(run('A'),/queue is full/);
 jobs[0].resolve(success('first'));await first;
 assert.deepEqual(events,['create A']);
 jobs[1].resolve(success('second'));assert.equal((await second).svg,'second');
 pool.dispose();
});

test('dispose settles active and waiting callers, even if a retired service replies late',async()=>{
 const {pool,run,events,jobs}=setup({capacity:1});
 const a=run('A'),b=run('B');
 pool.dispose();
 assert.deepEqual(await a,cancelled);assert.deepEqual(await b,cancelled);
 assert.deepEqual(await run('C'),cancelled);
 jobs[0].reject(new Error('late worker failure'));
 await Promise.resolve();
 assert.deepEqual(events,['create A','dispose A']);
});

test('an isolated service failure does not reset another scope or poison admission',async()=>{
 const {pool,run,events,jobs}=setup();
 const a=run('A'),b=run('B');
 jobs[0].reject(new Error('A failed'));jobs[1].resolve(success('B'));
 await assert.rejects(a,/A failed/);assert.equal((await b).svg,'B');
 const c=run('C');jobs[2].resolve(success('C'));assert.equal((await c).svg,'C');
 assert.ok(!events.includes('dispose B'));
 pool.dispose();
});

test('a busy scope at the queue head does not starve another document',async()=>{
 const {pool,run,events,jobs}=setup({capacity:2});
 const a1=run('A'),c1=run('C');
 const a2=run('A'),b1=run('B');
 assert.equal(jobs.length,2,'A and C own the two workers');
 jobs[1].resolve(success('C'));await c1;
 // A is still busy, so its second job cannot start; B must not wait behind it.
 assert.equal(jobs.length,3);assert.equal(jobs[2].key,'B');
 assert.deepEqual(events,['create A','create C','dispose C','create B']);
 jobs[0].resolve(success('A1'));await a1;
 assert.equal(jobs[3].key,'A','the same scope keeps FIFO order');
 jobs[3].resolve(success('A2'));jobs[2].resolve(success('B'));
 assert.equal((await a2).svg,'A2');assert.equal((await b1).svg,'B');
 pool.dispose();
});

test('an all-busy full pool still queues without routing to another scope',async()=>{
 const {pool,run,jobs}=setup({capacity:1});
 const a=run('A'),b=run('B');
 assert.equal(jobs.length,1);
 jobs[0].resolve(success('A'));await a;
 assert.equal(jobs.length,2);assert.equal(jobs[1].key,'B');
 jobs[1].resolve(success('B'));assert.equal((await b).svg,'B');
 pool.dispose();
});
