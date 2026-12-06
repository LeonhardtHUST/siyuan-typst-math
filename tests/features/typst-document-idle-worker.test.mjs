import test from 'node:test';
import assert from 'node:assert/strict';
import {createIdleDocumentWorker,documentWorkerIdleMs} from '../../src/features/typst-document/idle-worker.ts';

function fixture(){
  const disposed=[],timers=[];let count=0,idle=0;
  const owner=createIdleDocumentWorker(()=>{const id=++count;return {id,dispose(){disposed.push(id);}};},()=>idle++,{
    schedule(task,delay){assert.equal(delay,documentWorkerIdleMs);const timer={task,cancelled:false};timers.push(timer);return ()=>{timer.cancelled=true;};},
  });
  return {owner,disposed,timers,get idle(){return idle;}};
}

test('reuse cancels idle eviction and a stale callback cannot dispose an in-use compiler',()=>{
  const f=fixture(),w=f.owner;
  assert.equal(w.active,false);const first=w.begin();w.settle();
  assert.equal(w.begin(),first);assert.equal(f.timers[0].cancelled,true);f.timers[0].task();assert.equal(w.active,true);
  w.settle();f.timers[1].task();assert.equal(w.active,false);assert.deepEqual(f.disposed,[1]);assert.equal(f.idle,1);
  assert.equal(w.begin().id,2);
});
test('explicit release is idempotent and cannot evict a replacement after cancellation',()=>{
  const f=fixture(),w=f.owner;
  w.begin();w.settle();w.release();w.release();w.settle();
  assert.equal(f.timers.length,1);assert.equal(f.timers[0].cancelled,true);assert.equal(w.begin().id,2);
  f.timers[0].task();assert.equal(w.active,true);assert.equal(f.idle,0);
  w.release();assert.deepEqual(f.disposed,[1,2]);
});
