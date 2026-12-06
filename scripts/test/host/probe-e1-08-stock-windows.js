// Only use through the frozen Linux Electron Bubblewrap gate. No synthetic editor or window.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';

export const stockResources = {
  'app/electron-dist/main.js': '2006f174fe1f221841461af451e4f409a1427929bf89391c8dca596ee2a464d9',
  'stage/build/app/common.c2856ba4833674661c09.js': '598e94c8e5ead5f6498b30956ba2d2b1e5d30792183d3e6e7e76116ff8aae017',
  'stage/build/app/window.fcb48e3c300228550a8d.js': 'aa3fb7bda9d36283591a4974309c9ba07c4672f92d9282c4b746a38419703860',
  'stage/build/app/window.html': 'da200dbe52d0b0117885308fd72048100f94eb26cad7f397898275f36b3c3ddc',
};
const baseSource = 'e+f';
export const seed = [
  ...['A', 'B'].map(label => ({ label, title: `E1-08 synthetic ${label}`, hasMath: true,
    markdown: `E1-08 synthetic content ${label}.\n\n$$\n${baseSource}\n$$\n` })),
  { label: 'cold', title: 'E1-08 formula-free cold control', hasMath: false,
    markdown: 'E1-08 no formula in this persisted paragraph.\n' },
];
const ruleNames = {
  typst: '数学渲染：本文件强制 Typst · Force Typst · Math engine: 本文件强制 Typst · Force Typst',
  katex: '数学渲染：本文件强制 KaTeX · Force KaTeX · Math engine: 本文件强制 KaTeX · Force KaTeX',
  follow: '数学渲染：跟随全局档位 · Follow global · Math engine: 跟随全局档位 · Follow global',
};

function installObserver(label, origin) {
  if (location.origin !== origin || !/^https?:\/\/127\.0\.0\.1:\d+$/.test(origin) || window.__e108) throw Error('Verified fixture only');
  const plugin = 'siyuan-typst-plugin-next';
  const base = `/plugins/${plugin}/`;
  const workerPath = `${base}typst-worker.mjs`;
  const NativeWorker = Worker;
  const nativeAdd = EventTarget.prototype.addEventListener;
  const nativeRemove = EventTarget.prototype.removeEventListener;
  const events = [];
  const record = (kind, extra = {}) => {
    const row = { seq: events.length + 1, time: performance.now(), kind, ...extra };
    if (events.length >= 256) throw Error('E1-08 event limit exceeded');
    events.push(row);
    globalThis.__e108Binding(JSON.stringify(row));
    return row;
  };
  const tuple = (m, id = m.jobId ?? '-') => `${m.workerInstanceId}/${m.generation}/${id}`;
  let actor = 0, arm = null, held = null;
  function instrumentedWorker(url, options) {
    const worker = new NativeWorker(url, options);
    const parsed = new URL(url, location.href);
    if (parsed.origin !== location.origin || parsed.pathname !== workerPath) return worker;
    const number = ++actor, listeners = new Map(), submissions = new Map();
    const { postMessage, terminate } = worker;
    record('worker-construct', { actor: number, url: parsed.href, type: options?.type });
    worker.addEventListener = function (type, listener, opts) {
      if (type !== 'message') return Reflect.apply(nativeAdd, this, [type, listener, opts]);
      if (typeof listener !== 'function' || listeners.has(listener)) throw Error('Unexpected Worker listener form');
      const wrapped = function (event) {
        const m = event.data;
        if (event.isTrusted && m?.protocolVersion === 1) {
          if (m.kind === 'ready') record('worker-ready', { actor: number, tuple: tuple(m) });
          if (m.kind === 'result') {
            const source = submissions.get(tuple(m));
            if (typeof source !== 'string') throw Error('Missing compile dispatch for native Worker result');
            submissions.delete(tuple(m));
            const shape = m.outcome?.artifact?.pages?.[0]?.viewBox;
            const detail = { actor: number, tuple: tuple(m), source, outcome: m.outcome?.type, width: shape?.width, height: shape?.height, trusted: true };
            const resultEvent = record('worker-result', detail);
            if (arm && source.includes(arm.token)) {
              if (held || m.outcome?.type !== 'success' || !(shape?.width > 0 && shape?.height > 0)) throw Error('Not a real successful held result');
              held = { listener, event, worker: this, detail: { ...detail, resultSeq: resultEvent.seq }, ...arm };
              arm = null;
              record('worker-held', held.detail);
              return;
            }
          }
        }
        return listener.call(this, event);
      };
      listeners.set(listener, wrapped);
      Reflect.apply(nativeAdd, this, [type, wrapped, opts]);
    };
    worker.removeEventListener = function (type, listener, opts) {
      const wrapped = type === 'message' && listeners.get(listener);
      Reflect.apply(nativeRemove, this, [type, wrapped || listener, opts]);
      if (wrapped) listeners.delete(listener);
    };
    worker.postMessage = function (...args) {
      const m = args[0];
      const result = Reflect.apply(postMessage, this, args);
      if (m?.protocolVersion === 1 && m.kind === 'initialize') record('worker-init', { actor: number, assetCount: m.assets.length, assetBaseUrl: m.assetBaseUrl });
      if (m?.protocolVersion === 1 && m.kind === 'compile') {
        const key = tuple(m, m.job.jobId), source = m.job.context.source;
        submissions.set(key, source);
        record('worker-compile', { actor: number, tuple: key, source });
      }
      return result;
    };
    worker.terminate = function (...args) {
      const result = Reflect.apply(terminate, this, args);
      record('worker-terminate', { actor: number, messageListeners: listeners.size });
      return result;
    };
    return worker;
  }
  Object.setPrototypeOf(instrumentedWorker, NativeWorker);
  instrumentedWorker.prototype = NativeWorker.prototype;
  window.Worker = instrumentedWorker;
  function replay() {
    if (!held?.event.isTrusted) throw Error('Only the original trusted native Worker message may be replayed');
    const { listener, event, worker, detail } = held;
    held = null;
    listener.call(worker, event);
    return record('worker-replayed', detail);
  }
  const visible = e => {
    const b = e?.getBoundingClientRect();
    return Boolean(b && b.width > 0 && b.height > 0 && getComputedStyle(e).visibility === 'visible');
  };
  const pointing = e => {
    if (!visible(e)) return null;
    const b = e.getBoundingClientRect(), x = Math.floor(b.x + b.width / 2), y = Math.floor(b.y + b.height / 2);
    return { x, y, hit: e.contains(document.elementFromPoint(x, y)) };
  };
  const editors = () => [...document.querySelectorAll('.protyle[data-node-id]')].filter(visible);
  const editor = docId => editors().find(e => e.dataset.nodeId === docId);
  const body = docId => [...editor(docId)?.querySelectorAll('.protyle-wysiwyg') ?? []]
    .find(e => visible(e) && !e.closest('.protyle-title'));
  const formula = docId => body(docId)?.querySelector('div.render-node[data-type="NodeMathBlock"]');
  const attrs = e => ['custom-typstmath', 'custom-katexmath'].map(name => e?.getAttribute(name) ?? null);
  const describe = e => {
    if (!e) return null;
    const p = [...e.querySelectorAll('[data-typst-preview]')];
    const svg = p[0]?.shadowRoot?.querySelector('svg');
    return { id: e.dataset.nodeId, source: e.dataset.content, connected: e.isConnected, previews: p.length,
      svg: visible(svg), viewBox: svg?.getAttribute('viewBox') ?? null, katex: visible(e.querySelector('.katex:not(.katex-error)')),
      diagnostic: svg?.getAttribute('data-typst-diagnostic') ?? null, claim: e.hasAttribute('data-render-typst') };
  };
  function read(docId) {
    const w = body(docId);
    return { label, href: location.href, frontend: document.documentElement.dataset.frontend, opener: Boolean(window.opener),
      focused: document.hasFocus(), mode: window.__typstNextRenderMode?.get() ?? null, style: Boolean(document.getElementById(`${plugin}-style`)), editorIds: editors().map(e => e.dataset.nodeId),
      title: editor(docId)?.querySelector('.protyle-title__input')?.textContent ?? null, body: Boolean(w),
      editable: w?.getAttribute('contenteditable') ?? w?.querySelector('[contenteditable]')?.getAttribute('contenteditable') ?? null,
      text: w?.textContent?.slice(0, 120) ?? null, attrs: attrs(w), formula: describe(formula(docId)),
      mathCount: w?.querySelectorAll('[data-type="NodeMathBlock"],span[data-type~="inline-math"]').length ?? null,
      notices: [...document.querySelectorAll('.b3-snackbar__content')].map(e=>e.textContent.trim()).slice(-3),
      titleButton: pointing(editor(docId)?.querySelector('.protyle-title__icon')) };
  }
  const onStorage = event => {
    if (event.key !== `${plugin}:document-mode`) return;
    record('policy-signal', { trusted: event.isTrusted, value: JSON.parse(event.newValue), url: event.url });
  };
  const onPointer = event => {
    const e = event.target instanceof Element && event.target.closest('.protyle-title__icon,#commonMenu button,#closeWindow');
    if (e) record('native-pointer', { trusted: event.isTrusted, id: e.id || e.dataset.id || null, text: e.textContent.trim() });
  };
  window.addEventListener('storage', onStorage);
  document.addEventListener('click', onPointer, true);
  window.addEventListener('pagehide', e => record('pagehide', { trusted: e.isTrusted }), { once: true });
  window.__e108 = {
    read, menu: () => [...document.querySelectorAll('#commonMenu button')].map(e => ({ id: e.dataset.id,
      text: e.querySelector('.b3-menu__label')?.textContent.trim() ?? e.textContent.trim(), pos: pointing(e) })),
    closeButton: () => pointing(document.querySelector('#closeWindow')),
    cold: () => ({ timing: performance.getEntriesByType('resource').map(e => new URL(e.name)).filter(u => u.origin === location.origin &&
      (u.pathname === workerPath || u.pathname.startsWith(`${base}fonts/`) || u.pathname.startsWith(`${base}wasm/`))).map(u => u.pathname),
      actors: actor }),
    mutate(docId, source, hold = null) {
      const node = formula(docId);
      if (!node || (hold && (arm || held))) throw Error('Missing native input or concurrent hold');
      if (hold) arm = { token: hold, node };
      node.setAttribute('data-content', source);
      return describe(node);
    },
    replay, held: () => held?.detail ?? null,
    replayChecked() {
      if (!held) throw Error('Missing original held response');
      const { node } = held;
      const before = describe(node);
      const observer = new MutationObserver(() => {});
      observer.observe(node, { attributes:true, childList:true, subtree:true, characterData:true });
      const replayed = replay();
      const after = describe(node), synchronousMutations = observer.takeRecords().length;
      observer.disconnect();
      return { before, after, synchronousMutations, replayed };
    },
  };
  return { origin: location.origin, path: location.pathname, frontend: document.documentElement.dataset.frontend };
}

export async function run({ page, browser, origin, fixtures, entry, evalPage, waitUntil, connectCdp, list, mainId, verifyLoadedPlugin, hash, api }) {
  assert.match(origin, /^https?:\/\/127\.0\.0\.1:\d+$/);
  const [A, B, cold] = fixtures.map(x => x.docId);
  assert.ok([A, B, cold].every(x => /^\d{14}-[a-z0-9]{7}$/.test(x)) && new Set([A, B, cold]).size === 3);
  const workerUrl = `${origin}/plugins/siyuan-typst-plugin-next/typst-worker.mjs`;
  const steps = entry.steps = [];
  const read = (p, expr) => evalPage(p, expr, 10000);
  const obs = (p, operation, ...args) => read(p, `window.__e108.${operation}(${args.map(x => JSON.stringify(x)).join(',')})`);
  const state = (p, id) => obs(p, 'read', id);
  const until = (fn, label, timeout = 18000) => waitUntil(fn, timeout, label);
  const liveWorkerTargets = async () => (await browser.call('Target.getTargets')).targetInfos.filter(t => t.type === 'worker' && t.url === workerUrl);
  const targets = entry.targetEvents = [];
  const off = [];
  let detached;
  const collected = entry.realms = {};
  const corePath = /\/plugins\/siyuan-typst-plugin-next\/(?:typst-worker\.mjs$|wasm\/|fonts\/)/;
  const watch = async (p, label, id, url) => {
    const result = collected[label] = { id, url, events: [], assets: [], workerTargets: [] };
    const sessions = new Map();
    const requests = new Map();
    off.push(p.onEvent(({method, params}) => {
      if (method === 'Runtime.bindingCalled' && params.name === '__e108Binding') result.events.push(JSON.parse(params.payload));
      if (method === 'Target.attachedToTarget' && params.targetInfo.type === 'worker' && params.targetInfo.url === workerUrl) {
        sessions.set(params.sessionId, params.targetInfo.targetId);
        result.workerTargets.push({ event: 'attached', id: params.targetInfo.targetId });
      }
      if (method === 'Target.detachedFromTarget' && sessions.has(params.sessionId)) result.workerTargets.push({ event: 'detached', id: sessions.get(params.sessionId) });
      if (method === 'Network.requestWillBeSent' && corePath.test(params.request.url)) {
        const row = { url: params.request.url, method: params.request.method };
        requests.set(params.requestId,row); result.assets.push(row);
      } else if (method === 'Network.responseReceived' && requests.has(params.requestId)) {
        Object.assign(requests.get(params.requestId), { status:params.response.status, mime:params.response.mimeType, cached:params.response.fromDiskCache });
      } else if (method === 'Network.loadingFinished' && requests.has(params.requestId)) {
        Object.assign(requests.get(params.requestId), { completed:true, encodedBytes:params.encodedDataLength });
      }
    }));
    await p.call('Runtime.enable');
    await p.call('Runtime.addBinding', { name:'__e108Binding' });
    await p.call('Network.enable');
    await p.call('Target.setAutoAttach', { autoAttach:true, waitForDebuggerOnStart:false, flatten:true, filter:[{type:'worker'},{exclude:true}] });
    result.install = await read(p, `(${installObserver})(${JSON.stringify(label)}, ${JSON.stringify(origin)})`);
    return result;
  };
  const point = async (p, pos, moveOnly = false) => {
    assert.ok(pos?.hit, `native pointer coordinate not on target: ${JSON.stringify(pos)}`);
    const {x,y} = pos;
    await p.call('Input.dispatchMouseEvent', {type:'mouseMoved',x,y});
    if (!moveOnly) {
      await p.call('Input.dispatchMouseEvent',{type:'mousePressed',x,y,button:'left',clickCount:1});
      await p.call('Input.dispatchMouseEvent',{type:'mouseReleased',x,y,button:'left',clickCount:1});
    }
  };
  const mainOpen = async id => read(page, `window.openFileByURL('siyuan://blocks/${id}')`);
  const x11 = () => existsSync('/usr/bin/xwininfo') ? execFileSync('/usr/bin/xwininfo', ['-root','-tree'], {encoding:'utf8', timeout:3000}).trim() : null;
  const nativeIds = tree => [...(tree ?? '').matchAll(/^\s+(0x[\da-f]+).*\("org\.b3log\.siyuan" "org\.b3log\.siyuan"\)/gim)].map(m=>m[1]).sort();
  const hasKatex = x => x.formula?.katex && !x.formula.claim && !x.formula.svg && x.formula.previews === 0;
  const hasTypst = x => x.formula?.svg && x.formula.claim && x.formula.previews === 1 && x.formula.diagnostic === null;
  const verifyView = (p, id, condition, name) => until(async () => {
    const x = await state(p, id);
    entry.lastState = { name, ...x };
    return x.body && x.frontend === (p === page ? 'desktop' : 'desktop-window') && x.editorIds.includes(id) && condition(x) ? x : false;
  }, name);
  const select = async (p, id, pred, name, plugin = false) => {
    await p.call('Page.bringToFront');
    await point(p, await until(async () => { const x = await state(p,id); return x.titleButton?.hit && x.titleButton; }, `${name} native title icon`));
    let hovered = false;
    const item = await until(async () => {
      const items = entry.lastMenu = await obs(p, 'menu');
      const wanted = items.find(x => x.pos?.hit && pred(x));
      if (wanted) return wanted;
      const sub = items.find(x => x.pos?.hit && x.text === 'Plugin');
      if (plugin && sub && !hovered) { hovered = true; await point(p, sub.pos, true); }
      return false;
    }, name, 6000);
    steps.push({ name, target: p === page ? 'main' : 'detached', item: { id: item.id, text: item.text }, hovered });
    await point(p, item.pos);
  };
  const policy = (p, id, mode) => select(p, id, row => row.text === ruleNames[mode], `native document policy ${mode} (${id})`, true);
  const checkAttrs = (id, wanted) => until(async () => {
    const attrs = await api('/api/attr/getBlockAttrs', { id });
    const pairs = [attrs['custom-typstmath'] || null, attrs['custom-katexmath'] || null];
    entry.lastPolicyReadback = { id, pairs, wanted };
    return pairs.every((pair,index)=>pair===wanted[index]) ? pairs : false;
  }, `authoritative native kernel policy ${wanted} for ${id}`, 7000);
  const main = await watch(page, 'main', mainId, await read(page,'location.href'));
  off.push(browser.onEvent(({method,params}) => {
    if (method === 'Target.targetCreated' || method === 'Target.targetInfoChanged') {
      const t = params.targetInfo;
      if ((t.type === 'page' && (!t.url || t.url.startsWith(origin))) || t.url === workerUrl) targets.push({method, ...t});
    } else if (method === 'Target.targetDestroyed' && targets.some(x => x.targetId === params.targetId)) targets.push({method,...params});
  }));
  await browser.call('Target.setDiscoverTargets',{discover:true});
  try {
    await mainOpen(cold);
    const coldBefore = await verifyView(page, cold, x => x.mathCount === 0 && x.text?.includes('no formula in this persisted paragraph'), 'native formula-free document');
    assert.equal(coldBefore.editable,'true');
    entry.cold = { editor:coldBefore, before:await obs(page,'cold') };
    await delay(650);
    Object.assign(entry.cold, { after: await obs(page,'cold'), assets: main.assets.slice(), targets: await liveWorkerTargets() });
    assert.deepEqual(entry.cold.before, { timing:[], actors:0 });
    assert.deepEqual(entry.cold.after, entry.cold.before);
    assert.deepEqual(entry.cold.assets, []);
    assert.deepEqual(entry.cold.targets, []);

    await mainOpen(A);
    steps.push({ name:'main native A', state:await verifyView(page,A,hasKatex,'A main KaTeX baseline') });
    const nativeWindows = entry.x11 = { before: x11() };
    const pagesBefore = (await list()).filter(t => t.type === 'page').map(t => t.id);
    await select(page, A, x => x.id === 'openByNewWindow', 'stock Open in New Window');
    const opened = await until(async () => (await list()).find(t => t.type === 'page' && !pagesBefore.includes(t.id) &&
      new URL(t.url).origin === origin && new URL(t.url).pathname === '/stage/build/app/window.html'), 'native /stage/build/app/window.html target');
    entry.detachedTarget = { id: opened.id, type:opened.type, url:opened.url, title:opened.title };
    assert.notEqual(opened.id, mainId);
    const params = new URL(opened.url).searchParams;
    assert.ok(params.get('json')?.includes(A), 'stock layout payload does not contain synthetic document');
    detached = await connectCdp(opened.webSocketDebuggerUrl);
    const second = await watch(detached, 'detached', opened.id, opened.url);
    await until(() => read(detached, "window.siyuan?.isReady === true && window.__typstNextRenderMode?.get() === 'katex-first'"), 'detached native readiness and plugin startup');
    const verified = await verifyLoadedPlugin(detached);
    second.loaded = { url:verified.url, wrapperSha256:hash(verified.scriptSource) };
    await detached.call('Debugger.disable');
    const secondBaseline = await verifyView(detached,A,hasKatex,'A detached KaTeX baseline');
    assert.equal(secondBaseline.editable,'true');
    steps.push({ name:'detached native A', state:secondBaseline });
    nativeWindows.both = x11();
    if (nativeWindows.both) {
      const [mainX] = nativeIds(nativeWindows.before);
      const bothX = nativeIds(nativeWindows.both);
      assert.equal(nativeIds(nativeWindows.before).length,1);
      assert.equal(bothX.length,2);
      assert.ok(bothX.includes(mainX));
      nativeWindows.ids = { main:mainX, detached:bothX.find(x=>x!==mainX) };
    }

    await policy(page,A,'typst');
    const both = await Promise.all([verifyView(page,A,hasTypst,'A main Typst'),verifyView(detached,A,hasTypst,'A detached Typst')]);
    assert.equal(both[0].formula.id,both[1].formula.id);
    assert.equal(both[0].formula.source,baseSource);
    assert.equal(both[0].formula.viewBox,both[1].formula.viewBox);
    const workers = await until(async () => {
      const live = await liveWorkerTargets();
      return live.length === 2 ? live : false;
    }, 'two simultaneous native dedicated Worker targets');
    assert.equal(new Set(workers.map(w=>w.targetId)).size, 2);
    for (const r of [main,second]) {
      assert.equal(r.workerTargets.filter(x=>x.event==='attached').length,1);
      assert.ok(r.events.some(x=>x.kind==='worker-result' && x.source.includes(baseSource) && x.outcome==='success' && x.trusted));
    }
    assert.deepEqual(workers.map(w=>w.targetId).sort(), [main.workerTargets[0].id,second.workerTargets[0].id].sort());
    assert.ok(second.events.some(x=>x.kind==='policy-signal' && x.trusted && x.value.docId===A && x.value.mode==='typst'));
    steps.push({name:'same-doc main → detached policy Typst', both, workers, attrs:await checkAttrs(A,['1',null])});

    // Reverse direction on the same persisted document using the real plugin title menu.
    await policy(detached,A,'katex');
    steps.push({name:'same-doc detached → main policy KaTeX', both:await Promise.all([
      verifyView(page,A,hasKatex,'A main KaTeX after remote change'),verifyView(detached,A,hasKatex,'A detached KaTeX after local change')]),
      attrs:await checkAttrs(A,[null,'1'])});
    assert.ok(main.events.some(x=>x.kind==='policy-signal' && x.trusted && x.value.docId===A && x.value.mode==='katex'));

    await mainOpen(B);
    await verifyView(page,B,hasKatex,'B main KaTeX baseline');
    const isolateBefore = await state(detached,A);
    const isolateIndex = second.events.length;
    await policy(page,B,'typst');
    const mainB = await verifyView(page,B,hasTypst,'B main Typst with same formula string');
    await until(() => second.events.find(x=>x.kind==='policy-signal' && x.trusted && x.value.docId===B && x.value.mode==='typst'), 'detached receives different-doc signal');
    await delay(350);
    const isolateAfter = await state(detached,A);
    assert.deepEqual(isolateAfter.formula,isolateBefore.formula,'different-doc signal rewrote A formula');
    assert.deepEqual(isolateAfter.attrs,isolateBefore.attrs,'different-doc signal rewrote A policy');
    assert.ok(!second.events.slice(isolateIndex).some(x=>x.kind==='worker-compile'),'different-doc signal compiled unexpectedly');
    assert.notEqual(mainB.formula.id,isolateAfter.formula.id);
    steps.push({name:'different-doc policy isolation', mainB, isolateBefore, isolateAfter,
      attrsB:await checkAttrs(B,['1',null]), attrsA:await checkAttrs(A,[null,'1'])});

    // Transient DOM input inside a real native math block; no document-body save transaction.
    const stale = `${baseSource}+8123456`, latest = `${baseSource}+9`;
    await obs(page,'mutate',B,stale,'8123456');
    const pending = await until(() => obs(page,'held'), 'successful older Worker result held before delivery');
    await obs(page,'mutate',B,`${baseSource}+123`);
    await obs(page,'mutate',B,latest);
    const fresh = await verifyView(page,B,x=>hasTypst(x) && x.formula.source===latest && x.formula.viewBox !== mainB.formula.viewBox,'latest rapid input visible');
    assert.ok(main.events.some(x=>x.kind==='worker-result' && x.source.includes('+9') && x.seq>pending.resultSeq && x.outcome==='success'));
    const replayed = await obs(page,'replay');
    await delay(200);
    assert.deepEqual((await state(page,B)).formula,fresh.formula);
    assert.equal(replayed.tuple,pending.tuple);
    steps.push({name:'older genuine result does not overwrite rapid latest input', pending, fresh, replayed});
    await obs(page,'mutate',B,baseSource);
    await verifyView(page,B,x=>hasTypst(x) && x.formula.viewBox===mainB.formula.viewBox,'original B SVG restored');
    await policy(detached,A,'follow');
    await verifyView(detached,A,hasKatex,'A restored to Follow');
    await checkAttrs(A,[null,null]);

    // Native petal disable actually runs plugin unload. This is a separate path from stock detached-window Close.
    const pluginName = 'siyuan-typst-plugin-next';
    const disableSource = '\\traw{#rect(width: 827pt, height: 9pt, fill: red, stroke: none)}';
    await obs(detached,'mutate',A,disableSource,'827pt');
    const unload = entry.nativeDisable = { held:await until(() => obs(detached,'held'), 'real detached result held before native petal disable') };
    unload.reply = await api('/api/petal/setPetalEnabled',{ packageName:pluginName, enabled:false });
    assert.equal(unload.reply.enabled,false);
    const disabled = x => x.mode===null && !x.style && !x.formula?.svg && !x.formula?.claim;
    unload.disabled = await Promise.all([verifyView(page,B,disabled,'main plugin natively disabled'),
      verifyView(detached,A,disabled,'detached plugin natively disabled')]);
    const retired = await until(async () => second.events.find(x=>x.kind==='worker-terminate' && x.actor===unload.held.actor), 'detached Worker termination during native plugin unload');
    assert.equal(retired.messageListeners,0);
    unload.terminate = retired;
    unload.replay = await obs(detached,'replayChecked');
    assert.ok(unload.replay.replayed.trusted && unload.replay.replayed.tuple===unload.held.tuple);
    assert.equal(unload.replay.synchronousMutations,0);
    assert.deepEqual(unload.replay.before,unload.replay.after);
    await delay(200);
    assert.deepEqual((await state(detached,A)).formula,unload.replay.after,'old result changed detached DOM after plugin unload');
    assert.deepEqual(await liveWorkerTargets(),[]);
    await obs(detached,'mutate',A,baseSource);
    unload.enabled = await api('/api/petal/setPetalEnabled',{ packageName:pluginName, enabled:true });
    assert.equal(unload.enabled.enabled,true);
    unload.reenabled = await Promise.all([verifyView(page,B,x=>x.style && hasTypst(x),'main Typst after native plugin re-enable'),
      verifyView(detached,A,x=>x.style && x.mode==='katex-first','detached plugin after native re-enable')]);

    // Stock Close is separately measured with a different true reply held. Its native route destroys the BrowserWindow
    // and Worker even if the stock close implementation does not call the renderer's JS plugin unload hook.
    const lateSource = '\\traw{#rect(width: 831pt, height: 9pt, fill: red, stroke: none)}';
    await obs(detached,'mutate',A,lateSource,'831pt');
    // The fresh instance may not observe a test-only attribute edit in a previously mounted editor.
    // Re-select Follow through the native menu: policy is already Follow, but that path rescans the body.
    await policy(detached,A,'follow');
    await checkAttrs(A,[null,null]);
    entry.close = { held:await until(() => obs(detached,'held'), 'real detached late-render result held'), beforeWorkers:await liveWorkerTargets() };
    const ownedDetachedIds = second.workerTargets.filter(t=>t.event==='attached').map(t=>t.id);
    const survivingWorkerIds = entry.close.beforeWorkers.map(t=>t.targetId).filter(id=>!ownedDetachedIds.includes(id));
    assert.equal(entry.close.beforeWorkers.length, 2);
    assert.equal(survivingWorkerIds.length, 1);
    assert.ok(main.workerTargets.some(t=>t.event==='attached' && t.id===survivingWorkerIds[0]));
    await detached.call('Page.bringToFront');
    const close = await until(async () => { const box = await obs(detached,'closeButton'); return box?.hit && box; }, 'native detached Close button', 6000);
    entry.close.via = '#closeWindow';
    await point(detached,close);
    await until(async () => !(await list()).some(t=>t.id===opened.id), 'detached native target destroyed');
    nativeWindows.after = x11();
    if (nativeWindows.ids) assert.deepEqual(nativeIds(nativeWindows.after),[nativeWindows.ids.main]);
    const afterClose = entry.close.remainingWorkers = await liveWorkerTargets();
    assert.deepEqual(afterClose.map(x=>x.targetId),survivingWorkerIds);
    entry.close.javascriptTerminateObserved = second.events.some(x=>x.kind==='worker-terminate' && x.actor===entry.close.held.actor);
    entry.close.heldResultDelivered = second.events.some(x=>x.kind==='worker-replayed' && x.tuple===entry.close.held.tuple);
    assert.equal(entry.close.heldResultDelivered,false);
    const gone = entry.close.beforeWorkers.find(t=>ownedDetachedIds.includes(t.targetId));
    assert.ok(gone && gone.parentId===opened.id);
    entry.close.destroyed = await until(() => {
      const destroyed = targets.filter(t=>t.method==='Target.targetDestroyed').map(t=>t.targetId);
      return destroyed.includes(opened.id) && destroyed.includes(gone.targetId) ? [opened.id,gone.targetId] : false;
    }, 'stock destroyed detached page and its dedicated Worker');
    assert.ok(second.events.some(x=>x.kind==='native-pointer' && x.id==='closeWindow' && x.trusted));
    assert.ok(main.events.filter(x=>x.kind==='native-pointer').every(x=>x.trusted) && second.events.filter(x=>x.kind==='native-pointer').every(x=>x.trusted));
    entry.close.mainSurvives = await verifyView(page,B,hasTypst,'main native Typst editor survives detached native close');
    await policy(page,B,'follow');
    await verifyView(page,B,hasKatex,'B restored to Follow');
    assert.deepEqual(await checkAttrs(A,[null,null]),[null,null]);
    assert.deepEqual(await checkAttrs(B,[null,null]),[null,null]);
    entry.passed = true;
  } finally {
    for (const stop of off) stop();
    detached?.close();
  }
}
