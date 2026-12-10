import assert from 'node:assert/strict';
import test from 'node:test';
import { setImmediate as nextTurn } from 'node:timers/promises';
import { prepareBrowserPrintFrame } from '../../../src/features/formula-export/browser-print-frame.ts';
import { packageDocumentExport } from '../../../src/features/formula-export/document-export-files.ts';
import { captureExportSnapshot } from '../../../src/features/formula-export/document-export-job.ts';

const fixtureArtifact = async (format = 'portable') => {
  const snapshot = captureExportSnapshot({ docId: 'fixture', title: '科研 Example', formulas: [] });
  const capture = { snapshot, parts: ['<p>Fixture</p>'], assets: [], issues: [] };
  return packageDocumentExport(capture, { snapshot, rows: [], images: [], failures: [],
    stats: { total: 0, failed: 0, rendered: 0, reused: 0 } }, { signal: new AbortController().signal, format });
};

function fixture({images = [], fonts, blocked = false, autoLoad = true, allowedStyle = true} = {}) {
  const attrs = new Map();
  const trace = [];
  const sheet = { sheet: allowedStyle ? {} : null };
  const printDoc = {
    title: '科研 Example', URL: 'about:srcdoc', images, fonts,
    head: { append(style) { assert.equal(style, sheet); trace.push('style'); } },
    createElement(tag) { assert.equal(tag, 'style'); return sheet; },
    querySelector(selector) { assert.equal(selector, 'body > main'); return {}; },
  };
  const view = new EventTarget();
  const document = {
    title: 'Workspace',
    createElement(tag) { assert.equal(tag, 'iframe'); trace.push('create'); return frame; },
    body: { append(node) { assert.equal(node, frame); trace.push('append'); frame.isConnected=true;
      if (autoLoad) queueMicrotask(() => frame.dispatchEvent(new Event('load')));
    } },
  };
  view.print = () => trace.push(`print:${document.title}`);
  const frame = Object.assign(new EventTarget(), {
    style: {}, contentDocument: printDoc, contentWindow: view, isConnected: false,
    setAttribute: (name, value) => attrs.set(name, value),
    remove() { trace.push('remove'); this.isConnected=false; },
  });
  Object.defineProperty(frame, 'srcdoc', { set(html) {
    if (blocked) throw new TypeError('TrustedHTML required');
    assert.equal(attrs.get('sandbox'), 'allow-same-origin allow-modals');
    assert.equal(attrs.get('referrerpolicy'), 'no-referrer');
    assert.match(html, /default-src 'none'; img-src data:/);
    assert.match(html, /<p>Fixture<\/p>/);
    trace.push('srcdoc');
  } });
  return {attrs, trace, frame, printDoc, view, document, sheet};
}

const start = async (fixture, control, options={}) => prepareBrowserPrintFrame({
  document: fixture.document, artifact: await fixtureArtifact(), signal: control.signal, ...options,
});

test('rejects caller-created HTML and non-portable archive before touching the document', async () => {
  const artifact = await fixtureArtifact();
  const signal = new AbortController().signal;
  for (const input of [{...artifact, blob:new Blob(['<script>bad()</script>'])}, await fixtureArtifact('compact')]) {
    const f = fixture();
    await assert.rejects(prepareBrowserPrintFrame({ document:f.document, artifact:input, signal }), { code:'context' });
    assert.deepEqual(f.trace, []);
  }
});

test('ready requires decoded images and fonts; only explicit request calls print, with single-flight and cleanup', async () => {
  const imageDecoded = Promise.withResolvers(), fonts = Promise.withResolvers();
  const f = fixture({images:[{decode:()=>imageDecoded.promise,naturalWidth:10,complete:true}], fonts:{ready:fonts.promise}});
  const c = new AbortController();
  let ready=false, completed=0;
  const pending=start(f,c,{onAfterPrint:()=>completed++}).then(x=>{ready=true;return x;});
  await nextTurn();
  assert.deepEqual(f.trace, ['create','srcdoc','append','style']);
  assert.equal(ready,false);
  imageDecoded.resolve(); await nextTurn();
  assert.equal(ready,false);
  fonts.resolve();
  const handle=await pending;
  assert.match(f.sheet.textContent, /size: a4 portrait/);
  assert.equal(f.trace.some(x=>x.startsWith('print:')),false);
  assert.equal(handle.requestPrint(),true);
  assert.equal(f.trace.at(-1),'print:科研 Example');
  assert.equal(handle.requestPrint(),false);
  f.view.dispatchEvent(new Event('afterprint'));
  assert.equal(f.document.title,'Workspace');
  assert.equal(completed,1);
  assert.equal(handle.requestPrint(),true);
  f.document.title='An unrelated document';
  c.abort(); // host teardown while the print UI is still open
  handle.dispose();
  assert.equal(f.document.title,'An unrelated document');
  assert.equal(f.trace.filter(x=>x==='remove').length,1);
  assert.equal(handle.requestPrint(),false);
  f.view.dispatchEvent(new Event('afterprint'));
  assert.equal(completed,1);
});

test('aborting a load or a noncooperative decoder removes the temporary frame', async () => {
  for (const f of [fixture({autoLoad:false}), fixture({images:[{decode:()=>new Promise(()=>{})}]})]) {
    const c=new AbortController();
    const pending=start(f,c);
    await nextTurn();
    assert.equal(f.frame.isConnected,true);
    c.abort();
    await assert.rejects(pending,{name:'AbortError'});
    assert.equal(f.frame.isConnected,false);
    assert.equal(f.trace.filter(x=>x==='remove').length,1);
  }
});

test('Trusted Types, blocked styling and failed image decoding are refusals, not host mutations or auto-print', async () => {
  for (const f of [fixture({blocked:true}), fixture({allowedStyle:false}), fixture({images:[{decode:async()=>{},naturalWidth:0,complete:true}]})]) {
    await assert.rejects(start(f,new AbortController()));
    assert.equal(f.frame.isConnected,false);
    assert.equal(f.document.title,'Workspace');
    assert.equal(f.trace.some(x=>x.startsWith('print:')),false);
  }
});

test('a cleared or navigated frame cannot print an unrelated document', async () => {
  const f=fixture();
  const handle=await start(f,new AbortController());
  f.frame.contentDocument={URL:'about:blank'};
  assert.equal(handle.requestPrint(),false);
  assert.equal(f.document.title,'Workspace');
  handle.dispose();
});
