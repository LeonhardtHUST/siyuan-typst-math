import test from 'node:test';
import assert from 'node:assert/strict';
import { nativeDocumentExportInput } from '../../../src/features/formula-export/document-export-input.ts';

const id='20261129123456-abcdefg';
const signal = new AbortController().signal;
const reply = (data,code=0) => Response.json({code,data});

test('only reads the selected document using exact same-origin native routes and body', async () => {
  const calls=[];
  const adapter = nativeDocumentExportInput(async (path, init) => {
    calls.push([path, init]);
    return path === '/api/export/preview' ? reply({html:'<p>native</p>'}) : reply({'custom-katexmath':'1','custom-typstmath':'0',ignored:'secret'});
  });
  assert.equal(await adapter.preview(id,signal),'<p>native</p>');
  const attrs=await adapter.attrs(id,signal);
  assert.deepEqual(attrs,{typstOverride:'0',katexOverride:'1'});
  assert.ok(Object.isFrozen(attrs));
  assert.deepEqual(calls.map(([path])=>path),['/api/export/preview','/api/attr/getBlockAttrs']);
  for (const [, init] of calls) {
    assert.equal(init.method,'POST');assert.equal(init.credentials,'same-origin');assert.equal(init.redirect,'error');
    assert.equal(init.cache,'no-store');assert.equal(init.signal,signal);assert.deepEqual(JSON.parse(init.body),{id});
  }
  await assert.rejects(adapter.preview('../somewhere',signal),{code:'context'});
  assert.equal(calls.length,2);
});

test('attachment fetch rejects paths, content types and redirected responses; encoded own path only', async () => {
  const calls=[];
  let type='application/octet-stream';
  const adapter = nativeDocumentExportInput(async (path,init) => {
    calls.push([path,init]);
    return new Response(Uint8Array.from([137,80,78,71]),{headers:{'content-type':type}});
  });
  for(const bad of ['https://example.invalid/assets/no.png','assets/../x.png','assets/%2e%2e/x.png','assets/logo.svg','assets/foo.png?x=1','/assets/foo.png']) {
    assert.equal(await adapter.asset(bad,signal),null,bad);
  }
  assert.equal(calls.length,0);
  assert.deepEqual(await adapter.asset('assets/研究 1/a.png',signal),{mime:'image/png',bytes:Uint8Array.from([137,80,78,71])});
  assert.equal(calls[0][0],'/assets/%E7%A0%94%E7%A9%B6%201/a.png');
  assert.equal(calls[0][1].redirect,'error');
  type='text/html';
  assert.equal(await adapter.asset('assets/photo.png',signal),null);
  const redirected = nativeDocumentExportInput(async () => {
    const response = new Response('body'); Object.defineProperty(response,'redirected',{value:true}); return response;
  });
  assert.equal(await redirected.asset('assets/photo.png',signal),null);
  await assert.rejects(redirected.preview(id,signal),{code:'resource'});
});

test('fails closed on kernel errors, a response above the budget and a pre-cancelled session', async () => {
  await assert.rejects(nativeDocumentExportInput(async ()=>reply({html:'other'},-1)).preview(id,signal),{code:'resource'});
  await assert.rejects(nativeDocumentExportInput(async ()=>reply({markdown:'wrong'})).preview(id,signal),{code:'resource'});
  const control=new AbortController();control.abort();
  await assert.rejects(nativeDocumentExportInput(async ()=>{throw new Error('must not dispatch')}).preview(id,control.signal), {name:'AbortError'});
  const oversize = nativeDocumentExportInput(async ()=>new Response('body',{headers:{'content-type':'image/png','content-length':String(9*1024*1024)}}));
  await assert.rejects(oversize.asset('assets/large.png',signal),{code:'budget'});
});

test('native readback rejects a stale source or mode snapshot', async () => {
  let html='<p>Initial</p>', engine='1';
  const adapter=nativeDocumentExportInput(async (path)=>path==='/api/export/preview'?reply({html}):reply({'custom-typstmath':engine}));
  const frozen=await adapter.snapshot(id,signal);
  assert.equal(frozen.html,'<p>Initial</p>');
  await frozen.assertCurrent(signal);
  html='<p>Changed</p>';
  await assert.rejects(frozen.assertCurrent(signal),{code:'stale'});
  html=frozen.html; engine='0';
  await assert.rejects(frozen.assertCurrent(signal),{code:'stale'});
  assert.equal(frozen.attrs.typstOverride,'1');
});

test('abort releases a stalled native attachment body even with a non-cooperative response', async () => {
  let dispatched;
  const started = new Promise(resolve=>{dispatched=resolve;});
  const control = new AbortController();
  let cancelled = false;
  const adapter = nativeDocumentExportInput(async () => new Response(new ReadableStream({
    pull(){dispatched();return new Promise(()=>{});},
    cancel(){cancelled=true;},
  }),{headers:{'content-type':'image/png'}}));
  const asset = adapter.asset('assets/photo.png',control.signal);
  const rejected=assert.rejects(asset,{name:'AbortError'});
  await started;
  control.abort();
  await rejected;
  assert.equal(cancelled,true);
});

const previewPath = '/api/export/preview';
const attrsPath = '/api/attr/getBlockAttrs';
const healthyReply = path => path === previewPath ? reply({html:'<p>native</p>'}) : reply({'custom-typstmath':'1'});

function stalledBody() {
  let start, release;
  const started = new Promise(resolve => { start = resolve; });
  const pending = new Promise(resolve => { release = resolve; });
  let pulls = 0;
  const cancelReasons = [];
  const response = new Response(new ReadableStream({
    pull() { pulls++; start(); return pending; },
    cancel(reason) { cancelReasons.push(reason); release(); },
  }, {highWaterMark:0})); // Only signal start once a reader actually pulls.
  return {response, started, cancelReasons, get pulls() { return pulls; }};
}

for (const readback of [false, true]) {
  const phase = readback ? 'readback' : 'snapshot';
  const stalledPath = readback ? previewPath : attrsPath;
  test(`${phase} cancels and releases a stalled sibling without changing the primary failure`, async () => {
    const parent = new AbortController();
    const stalled = stalledBody();
    const primary = new Error(`${phase} primary failure`);
    const calls = [];
    let failing = false;
    const adapter = nativeDocumentExportInput(async (path, {signal}) => {
      calls.push({path, signal});
      if (!failing) return healthyReply(path);
      if (path === stalledPath) return stalled.response; // This fake request does not cancel the body.
      await stalled.started;
      assert.equal(stalled.response.body.locked,true);
      throw primary;
    });
    try {
      const original = readback ? await adapter.snapshot(id,parent.signal) : undefined;
      const batchStart = calls.length;
      failing = true;
      const result = original ? original.assertCurrent(parent.signal) : adapter.snapshot(id,parent.signal);
      await assert.rejects(result, error => error === primary);
      assert.equal(stalled.response.body.locked,false,'the failed pair must release the sibling reader');
      assert.equal(stalled.cancelReasons.length,1);
      assert.equal(stalled.cancelReasons[0],primary);
      const failedCalls = calls.slice(batchStart);
      assert.deepEqual(failedCalls.map(({path}) => path),[previewPath,attrsPath]);
      for (const {signal} of failedCalls) assert.equal(signal.reason,primary);
      assert.equal(parent.signal.aborted,false);

      failing = false;
      if (original) await original.assertCurrent(parent.signal);
      else {
        const snapshot = await adapter.snapshot(id,parent.signal);
        assert.equal(snapshot.html,'<p>native</p>');
        assert.deepEqual(snapshot.attrs,{typstOverride:'1'});
      }
      const recoveredCalls = calls.slice(batchStart + 2);
      assert.deepEqual(recoveredCalls.map(({path}) => path),[previewPath,attrsPath]);
      for (const {signal} of recoveredCalls) assert.equal(signal.aborted,false);
      assert.equal(stalled.pulls,1);
      assert.equal(stalled.cancelReasons.length,1);
    } finally {
      parent.abort(); // Keep the fixture contained even if the regression reappears.
    }
  });
}

test('a pre-aborted parent dispatches no pair and a live parent abort releases both readers', async () => {
  const parent = new AbortController();
  const reason = new Error('caller aborted');
  const preAborted = AbortSignal.abort(reason);
  const bodies = new Map([[previewPath,stalledBody()],[attrsPath,stalledBody()]]);
  const calls = [];
  let stall = false;
  const adapter = nativeDocumentExportInput(async (path, {signal}) => {
    calls.push({path, signal});
    return stall ? bodies.get(path).response : healthyReply(path);
  });
  await assert.rejects(adapter.snapshot(id,preAborted), error => error === reason);
  assert.equal(calls.length,0);
  const snapshot = await adapter.snapshot(id,parent.signal);
  await assert.rejects(snapshot.assertCurrent(preAborted), error => error === reason);
  assert.equal(calls.length,2);

  stall = true;
  const rejected = assert.rejects(snapshot.assertCurrent(parent.signal), error => error === reason);
  await Promise.all([...bodies.values()].map(body => body.started));
  parent.abort(reason);
  await rejected;
  assert.equal(parent.signal.aborted,true);
  assert.equal(parent.signal.reason,reason);
  assert.deepEqual(calls.slice(2).map(({path}) => path),[previewPath,attrsPath]);
  for (const {signal} of calls.slice(2)) assert.equal(signal.reason,reason);
  for (const body of bodies.values()) {
    assert.equal(body.response.body.locked,false);
    assert.equal(body.pulls,1);
    assert.equal(body.cancelReasons.length,1);
    assert.equal(body.cancelReasons[0],reason);
  }
});
