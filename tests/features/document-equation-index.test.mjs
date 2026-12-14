import test from 'node:test';
import assert from 'node:assert/strict';
import { setImmediate as flush } from 'node:timers/promises';
import { createDocumentEquationCache, loadDocumentEquationOutline } from '../../src/features/equation-reference/document-index.ts';
import { buildEquationOutline, equationLabelAttribute, equationRefAttribute, equationStyleAttribute } from '../../src/features/equation-reference/outline.ts';

const id = n => '20261213000000-' + String(n).padStart(7, '0');
const doc = id(1);
const snapshot = buildEquationOutline([{ blockId:id(2), kind:'equation', label:'eq:first' }], doc);

function element(tag, attrs, ...children) {
  children.forEach((child,i) => { child.nextElementSibling = children[i+1] ?? null; });
  return {
    namespaceURI:'http://www.w3.org/1999/xhtml', localName:tag,
    classList:{ contains:token => attrs.class === token },
    getAttribute(key) {
      if (key === 'data-content') assert.ok(tag === 'div' && attrs['data-subtype'] === 'math');
      return attrs[key] ?? null;
    },
    firstElementChild:children[0] ?? null,
  };
}

function preview(t, ...elements) {
  const previous = globalThis.window;
  globalThis.window = { location:{ origin:'http://localhost:6806' } };
  t.after(() => { if (previous === undefined) delete globalThis.window; else globalThis.window = previous; });
  const fetch = t.mock.method(globalThis, 'fetch', async (url, init) => {
    assert.equal(url.pathname,'/api/export/preview');
    assert.deepEqual(JSON.parse(init.body),{ id:doc });
    return Response.json({ code:0, data:{ html:'<div></div>' } });
  });
  const document = {
    createElement(tag) {
      assert.equal(tag,'template');
      return { set innerHTML(value) { assert.equal(value,'<div></div>'); }, content:element('template',{},...elements) };
    },
  };
  return { document, fetch };
}

test('saved index visits only owned native metadata in tree order and resolves unloaded references', async t => {
  const math = n => element('div',{ id:id(n), 'data-subtype':'math', [equationLabelAttribute]:'eq:f'+n,
    [equationStyleAttribute]:'decimal' }, element('h1',{ id:id(11) }));
  const { document, fetch } = preview(t,
    element('h1',{ id:doc }),
    element('h1',{ id:id(2) }),
    element('div',{ 'data-type':'NodeBlockQueryEmbed' },math(3)),
    element('div',{ class:'protyle-wysiwyg__embed' },math(3)),
    element('pre',{}, math(3)), element('code',{}, math(3)),
    element('ol',{},element('li',{},math(3)),element('li',{},math(4))),
    element('p',{ id:id(5), [equationRefAttribute]:'eq:f4' }));
  const outline = await loadDocumentEquationOutline(document,doc,new AbortController().signal);
  assert.equal(fetch.mock.callCount(),1);
  assert.deepEqual(outline.events.map(e=>e.blockId),[2,3,4,5].map(id));
  assert.deepEqual(outline.targets.map(row=>row.number),['N1','N2']);
  assert.equal(outline.references[0].target.blockId,id(4));
  assert.equal(outline.references[0].target.number,'N2');
});

test('heading-only saved metadata remains available for a first unsaved label', async t => {
  const { document, fetch } = preview(t,element('h2',{ id:id(2) }));
  const controller = new AbortController();
  const result = await loadDocumentEquationOutline(document,doc,controller.signal);
  assert.deepEqual(result.events,[{kind:'heading',blockId:id(2),level:2}]);
  controller.abort();
  await assert.rejects(loadDocumentEquationOutline(document,doc,controller.signal),{name:'AbortError'});
  assert.equal(fetch.mock.callCount(),1);
});

test('oversized saved metadata fails closed without publishing a partial outline', async t => {
  const { document } = preview(t,element('h1',{id:id(2)}),element('p',{id:id(3), [equationRefAttribute]:'x'.repeat(129)}));
  assert.deepEqual(await loadDocumentEquationOutline(document,doc,new AbortController().signal),{ok:false,reason:'over-budget'});
});

function fixture(t) {
  t.mock.timers.enable({ apis:['setTimeout','Date'] });
  const reads = [], changes = [];
  const cache = createDocumentEquationCache({}, id => changes.push(id), {
    maxEntries:2, debounceMs:100,
    load(_,documentId,signal) {
      const { promise, resolve, reject } = Promise.withResolvers();
      reads.push({ documentId, signal, resolve, reject });
      return promise;
    },
  });
  t.after(()=>cache.dispose());
  return { reads, changes, cache };
}

test('split panes share a read and scroll passes reuse it; invalidations debounce and retire stale work',async t=>{
  const { reads, changes, cache } = fixture(t);
  cache.invalidate(doc);
  await cache.ensure('invalid');
  assert.equal(reads.length,0);
  const ready = cache.ensure(doc);
  assert.equal(cache.ensure(doc),ready);
  assert.equal(cache.get(doc),null);
  await flush();
  assert.equal(reads.length,1);
  cache.invalidate(doc);
  assert.equal(reads[0].signal.aborted,true);
  await ready;
  t.mock.timers.tick(50);
  cache.invalidate(doc);
  t.mock.timers.tick(99);
  assert.equal(reads.length,1);
  t.mock.timers.tick(1);
  assert.equal(reads.length,2);
  reads[1].resolve(snapshot);
  await cache.ensure(doc);
  reads[0].resolve(buildEquationOutline([]));
  await flush();
  for(let i=0;i<10;i++) await cache.ensure(doc);
  assert.equal(reads.length,2);
  assert.equal(cache.get(doc),snapshot);
  assert.deepEqual(changes,[doc]);
  cache.invalidate(doc);
  assert.equal(cache.get(doc),null);
  cache.release(doc);
  t.mock.timers.tick(200);
  assert.equal(reads.length,2);
  assert.equal(cache.has(doc),false);
});

test('capacity, closing a view and disposing abort requests and ignore late results',async t=>{
  const { reads, changes, cache } = fixture(t);
  const first = cache.ensure(doc);
  const second = cache.ensure(id(2));
  await flush();
  cache.ensure(doc);
  const third = cache.ensure(id(3));
  assert.equal(cache.has(id(2)),false);
  assert.equal(reads[1].signal.aborted,true);
  await flush();
  cache.release(doc);
  cache.dispose();
  assert.ok(reads.every(r=>r.signal.aborted));
  for(const r of reads) r.resolve(snapshot);
  await Promise.all([first,second,third,cache.ensure(doc)]);
  assert.deepEqual(changes,[]);
  assert.equal(cache.has(doc),false);
});

test('deadline settles a stalled load, failures cool down and subsequent reads recover',async t=>{
  const { reads, changes, cache } = fixture(t);
  const ready = cache.ensure(doc);
  await flush();
  t.mock.timers.tick(15_000);
  await ready;
  assert.equal(reads[0].signal.aborted,true);
  assert.equal(cache.get(doc),null);
  await cache.ensure(doc);
  assert.equal(reads.length,1);
  t.mock.timers.tick(15_000);
  const retry = cache.ensure(doc);
  await flush();
  reads[1].reject(new Error('offline'));
  await retry;
  await cache.ensure(doc);
  assert.equal(reads.length,2);
  t.mock.timers.tick(15_000);
  const fresh = cache.ensure(doc);
  await flush();
  reads[2].resolve(snapshot);
  await fresh;
  assert.equal(cache.get(doc),snapshot);
  assert.deepEqual(changes,[doc,doc,doc]);
});

test('saved row annotations work without block metadata and conflict with unloaded labels', async t => {
  const math = (n,source) => element('div',{id:id(n),'data-subtype':'math','data-content':source});
  const { document } = preview(t,
    math(2,'x /* <eq:x> */ \\ y /* <eq:y> */'),
    math(3,'&quot;/* <eq:y> */&quot; /* &lt;eq:x&gt; */'),
    element('p',{id:id(4),[equationRefAttribute]:'eq:y'}));
  const result = await loadDocumentEquationOutline(document,doc,new AbortController().signal);
  assert.deepEqual(result.targets.map(t=>[t.line,t.number,t.state]),[[0,'N1','conflict'],[1,'N2','unique'],[0,'N3','conflict']]);
  assert.equal(result.references[0].target.line,1);
});

test('one oversized row group cannot publish a truncated index', async t => {
  const source = Array(4100).fill('a /* <eq:a> */').join(' \\ ');
  const { document } = preview(t,element('div',{id:id(2),'data-subtype':'math','data-content':source}));
  assert.deepEqual(await loadDocumentEquationOutline(document,doc,new AbortController().signal),{ok:false,reason:'over-budget'});
});
