// E1-07: synthetic stock Electron menu, passive observations, native CDP downloads.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { setTimeout as delay } from "node:timers/promises";

const title = "E1-07 synthetic export";
const marker = "E107 native export controls";
const inlineSources = Array.from({ length: 24 }, (_, i) => String.raw`\t{frac(x, ${101 + i})}`);
const displaySources = Array.from({ length: 12 }, (_, i) => String.raw`\t{frac(y + ${201 + i}, z)}`);
const invalid = String.raw`\t{thissymboldefinitelydoesnotexist}`;
const latex = String.raw`\frac{a+b}{c+d}`;
const total = inlineSources.length + displaySources.length + 3; // repeat, native KaTeX, invalid Typst
const extension = { portable: "html", compact: "zip" };
const labels = { portable: "便携 HTML · Portable HTML", compact: "紧凑 ZIP · Compact ZIP" };
export const seed = {
  title, marker, displaySources,
  markdown: `${marker}: $${latex}$.\n\n${inlineSources.map((source, i) => `Inline ${i + 1}: $${source}$.`).join("\n\n")}\n\nRepeat: $${inlineSources[0]}$.\n\n${displaySources.map(source => `$$\n${source}\n$$`).join("\n\n")}\n\nInvalid: $${invalid}$.\n\n[Inert external link control](https://export-fixture.invalid/synthetic-link).\n`,
};

const sha256 = bytes => createHash("sha256").update(bytes).digest("hex");
const base = "/plugins/siyuan-typst-plugin-next/";
const downloadPath = "/fixture/downloads";
const panel = "[data-typst-document-export]";
const expectedStages = ["read", "compile", "assemble", "verify", "ready"];
const unique = values => [...new Set(values)];
async function until(test, label, timeout = 10000) {
  const deadline = performance.now() + timeout;
  do {
    const value = await test();
    if (value) return value;
    await delay(25);
  } while (performance.now() < deadline);
  throw new Error(`timeout: ${label}`);
}

// Observes stock DOM mutations. No replacement of events, Worker, fetch, or export handlers.
function observe(docId) {
  const selector = "[data-typst-document-export]";
  const statusSelector = "[data-export-status]";
  const trace = [];
  const pointer = [];
  const formulaFailures = [];
  const sanitizerRejections = [];
  const norm = s => (s ?? "").replace(/\s+/g, " ").trim();
  const visible = node => !!node && !node.closest(".fn__none,[hidden]") && node.getClientRects().length > 0 && getComputedStyle(node).visibility === "visible";
  const info = node => {
    if (!node) return null;
    const rect = node.getBoundingClientRect();
    const x = rect.left + rect.width / 2, y = rect.top + rect.height / 2;
    const hit = document.elementFromPoint(x,y);
    return { x, y, width: rect.width, height: rect.height, visible: visible(node), hit: node.contains(hit), text: norm(node.innerText || node.textContent), target: hit?.classList.value ?? null };
  };
  const editor = () => [...document.querySelectorAll('.protyle[data-node-id]')].find(n => n.dataset.nodeId === docId && visible(n));
  const state = () => {
    const el = document.querySelector(selector), s = el?.querySelector(statusSelector);
    if (!el) return null;
    return { stage: s?.dataset.stage ?? null, text: norm(s?.textContent), heading: norm(el.querySelector('h2')?.textContent), modal: el.matches(':modal'), open: el.open,
      downloadDisabled: el.querySelector('[data-export-download]')?.disabled ?? null,
      issues: [...el.querySelectorAll('details li')].map(n => norm(n.textContent)) };
  };
  let last = "";
  const add = value => {
    const encoded = JSON.stringify(value);
    if (encoded !== last && trace.length < 512) trace.push({ time: performance.now(), ...value });
    last = encoded;
  };
  const watcher = new MutationObserver(records => {
    const touched = records.some(r => r.target instanceof Element && r.target.closest(selector) ||
      r.type === "childList" && [...r.addedNodes, ...r.removedNodes].some(n => n instanceof Element && n.matches(selector)));
    if (!touched) return;
    // Between observer deliveries, data-stage mutations can be coalesced. Old values
    // preserve real intermediate states; include text only for the current snapshot.
    for (const r of records) if (r.type === "attributes" && r.target.matches(statusSelector) && r.oldValue) add({ kind: "old-stage", stage: r.oldValue });
    add({ kind: "snapshot", state: state() });
  });
  watcher.observe(document.body, { subtree:true, childList:true, characterData:true, attributes:true, attributeFilter:["data-stage","open","disabled"], attributeOldValue:true });
  const watchClick = event => {
    const target = event.target instanceof Element && event.target.closest('.protyle-title__icon,#commonMenu button,[data-export-download],[data-export-cancel]');
    if (target && pointer.length < 128) pointer.push({ trusted: event.isTrusted, time: performance.now(), text: norm(target.textContent), classes: target.classList.value,
      exportDownload: target.hasAttribute('data-export-download'), exportCancel: target.hasAttribute('data-export-cancel') });
  };
  document.addEventListener('click', watchClick, true);
  globalThis.__e107StockObserver = {
    state,
    failed: (formula,error) => { if (formulaFailures.length<256) formulaFailures.push({ time:performance.now(), id:formula.id,
      source:formula.source, code:error?.code, name:error?.name, message:error?.message, stack:error?.stack }); },
    sanitized: (result,source,phase) => {
      if (sanitizerRejections.length>=256) return;
      const count = node => {
        const names = new Map();
        if (node?.localName) names.set(node.localName,1);
        node?.querySelectorAll('*').forEach(n=>names.set(n.localName,(names.get(n.localName) ?? 0)+1));
        return Object.fromEntries(names);
      };
      const raw = new DOMParser().parseFromString(source,'image/svg+xml');
      sanitizerRejections.push({ time:performance.now(), phase, ok:result.ok, element:!!result.element, removedElements:result.removedElements,
        removedAttributes:result.removedAttributes, reason:result.reason, rawElementNames:count(raw.documentElement), cleanElementNames:count(result.element) });
    },
    read: () => ({ trace, pointer, formulaFailures, sanitizerRejections, current: state() }),
    editor: () => ({ id: editor()?.dataset.nodeId ?? null, title: norm(editor()?.querySelector('.protyle-title__input')?.textContent),
      icon: info(editor()?.querySelector('.protyle-title__icon')), frontend: document.documentElement.dataset.frontend,
      control: !!editor()?.querySelector('span[data-type~="inline-math"] .katex .mfrac'),
      typstSvg: [...editor()?.querySelectorAll('[data-render-typst]') ?? []].flatMap(node => {
        const preview = node.querySelector('[data-typst-preview]');
        const svg = preview?.querySelector('svg') ?? preview?.shadowRoot?.querySelector('svg');
        return svg ? [{source:node.dataset.content, viewBox:svg.getAttribute('viewBox')}] : [];
      }) }),
    menu: () => [...document.querySelectorAll('#commonMenu button.b3-menu__item')].map(node => ({ ...info(node),
      text: norm(node.querySelector(':scope > .b3-menu__label')?.textContent ?? node.textContent) })),
    button: name => info(document.querySelector(`${selector} [data-export-${name}]`)),
    stop: () => { watcher.disconnect(); document.removeEventListener('click', watchClick, true); delete globalThis.__e107StockObserver; },
  };
  return true;
}

// Diagnostic only: compare host preview serializations modulo attribute order;
// this data never goes back to the plugin or replaces its production response.
function normalizePreview(html) {
  const template = document.createElement('template');
  template.innerHTML = html;
  for (const node of template.content.querySelectorAll('*')) {
    const attrs = [...node.attributes];
    for (const attr of attrs) node.removeAttributeNode(attr);
    for (const attr of attrs.sort((a,b)=>a.name.localeCompare(b.name))) node.setAttributeNode(attr);
  }
  return template.innerHTML;
}

function inspectArtifact(html) {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const rows = [...doc.querySelectorAll('[data-formula-id]')].map(n => {
    const img = n.querySelector('img');
    const math = n.querySelector('math');
    return { id:n.dataset.formulaId, display:n.classList.contains('formula--block')?'block':'inline', src:img?.getAttribute('src') ?? null,
      alt:img?.alt ?? null, width:img?.getAttribute('width') ?? null, height:img?.getAttribute('height') ?? null,
      fraction:math?.querySelector('mfrac')?.textContent ?? null, mathNs:math?.namespaceURI ?? null,
      failure:n.classList.contains('export-failure') ? n.querySelector('code')?.textContent ?? '' : null };
  });
  return { doctype:doc.doctype?.name, title:doc.title, csp:doc.querySelector('meta[http-equiv="Content-Security-Policy"]')?.content,
    marker:doc.querySelector('main')?.textContent.includes('E107 native export controls'),
    unsafe:doc.querySelectorAll('script,iframe,object,embed,link,base,form,[onload],[onclick],a[href]').length,
    issues:[...doc.querySelectorAll('.export-report li')].map(n=>n.textContent), rows };
}

function verifySvg(bytes) {
  const text = bytes.toString('utf8');
  assert.match(text, /^<svg\b[^>]*\bviewBox="[^"<>]+"/i);
  assert.match(text, /<path\b|<use\b|<text\b/);
  assert.doesNotMatch(text, /<(?:script|foreignObject)\b|\son\w+=|(?:href|src)="(?:https?:|file:|\/\/)/i);
  return sha256(bytes);
}

async function verifyArtifact(guid, format, read) {
  const file = `${downloadPath}/${guid}`;
  const bytes = readFileSync(file);
  assert.ok(bytes.length > 1000 && bytes.length < 8_000_000, 'expected a bounded nontrivial artifact');
  let html = bytes;
  let contents, report;
  const zip = (args) => execFileSync('/usr/bin/unzip', args, { timeout: 6000, maxBuffer: 8_000_000 });
  if (format === 'compact') {
    assert.equal(bytes.readUInt32LE(0), 0x04034b50);
    zip(['-tqq', file]);
    contents = zip(['-Z1', file]).toString().trim().split('\n');
    assert.equal(contents.length, new Set(contents).size);
    assert.deepEqual(contents.slice(0,2), ['index.html', 'report.json']);
    assert.ok(contents.slice(2).every(name => /^formula\/f[1-9]\d*\.svg$/.test(name)), 'unexpected compact entry');
    assert.equal(contents.length, inlineSources.length + displaySources.length + 2);
    html = zip(['-p', file, 'index.html']);
    report = JSON.parse(zip(['-p', file, 'report.json']));
    assert.equal(report.formulas, total);
    assert.equal(report.exportedFormulas, total - 1);
    assert.equal(report.failedFormulas, 1);
    assert.equal(report.uniqueSvgFiles, inlineSources.length + displaySources.length);
    assert.ok(report.cachedOrRepeated >= 1);
    assert.ok(report.failures.some(({ code }) => code === 'compile'));
  }
  assert.match(html.toString(), /^<!doctype html>/);
  const dom = await read(`(${inspectArtifact})(${JSON.stringify(html.toString())})`);
  assert.equal(dom.doctype, 'html');
  assert.equal(dom.title, title);
  assert.equal(dom.marker, true);
  assert.equal(dom.unsafe, 0);
  assert.match(dom.csp, /^default-src 'none'; img-src data:(?: 'self' file:)?; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'$/);
  assert.equal(dom.rows.length, total);
  assert.equal(new Set(dom.rows.map(r => r.id)).size, total);
  const fail = dom.rows.filter(r => r.failure !== null);
  assert.deepEqual(fail.map(r=>r.failure), [invalid]);
  assert.ok(dom.issues.includes(`${fail[0].id}: compile`));
  const math = dom.rows.filter(r => r.mathNs !== null);
  assert.deepEqual(math.map(({display,fraction,mathNs})=>({display,fraction,mathNs})), [{display:'inline', fraction:'a+bc+d', mathNs:'http://www.w3.org/1998/Math/MathML'}]);
  const svg = dom.rows.filter(r => r.src !== null);
  assert.deepEqual(svg.filter(r=>r.display==='inline').map(r=>r.alt), [...inlineSources,inlineSources[0]]);
  assert.deepEqual(svg.filter(r=>r.display==='block').map(r=>r.alt), displaySources);
  for (const row of svg) assert.ok(Number(row.width)>0 && Number(row.height)>0);
  const hashes = new Map();
  for (const src of unique(svg.map(row=>row.src))) {
    if (format === 'compact') assert.ok(contents.slice(2).includes(src));
    else assert.match(src, /^data:image\/svg\+xml;base64,[\w+/]+=*$/);
    const image = format === 'compact' ? zip(['-p', file, src]) : Buffer.from(src.split(',')[1], 'base64');
    hashes.set(src, verifySvg(image));
  }
  assert.equal(hashes.size, inlineSources.length + displaySources.length);
  return { relativePath: `downloads/${guid}`, sha256:sha256(bytes), bytes:bytes.length, htmlSha256:sha256(html), contents, report,
    csp:dom.csp, issues:dom.issues, failed:fail, math, typstSvg:svg.map(({id,display,alt,width,height,src})=>({id,display,alt,width,height,sha256:hashes.get(src), ...(format==='compact'?{src}:{})})) };
}

async function exportLogpoints(page, {scriptId,scriptSource}, observer) {
  const specs = [
    { name:'job-catch', pattern:/catch\(([\w$]+)\)\{([\w$]+\(\);const [\w$]+=[\w$]+ instanceof [\w$]+[\s\S]{1,250}?)\.push\(\{formula:([\w$]+),imageKey:null\}\)/g,
      callback: m => `failed(${m[3]},${m[1]})` },
    { name:'sanitizer-reject', pattern:/\b(?:const|let) ([\w$]+)=[\w$]+\([\w$]+\.svg\);if\(!\1\.ok\|\|!\1\.element\|\|\1\.removedElements>0\)(throw new [\w$]+\("presentation"\))/g,
      callback: m => `sanitized(${m[1]},${m[0].match(/\(([\w$]+)\.svg\)/)[1]}.svg,'render')` },
    { name:'packaging-sanitizer-reject', pattern:/\bconst ([\w$]+)=[\w$]+\([\w$]+\.svg,\{scopeFactory:[^\n]{1,120}?\}\);if\(!\1\.ok\|\|\1\.removedElements>0\|\|\1\.removedAttributes>0\)(continue);/g,
      callback: m => `sanitized(${m[1]},${m[0].match(/\(([\w$]+)\.svg,/)[1]}.svg,'packaging')` },
  ];
  const report = [];
  for (const {name,pattern,callback} of specs) {
    const candidates = [...scriptSource.matchAll(pattern)];
    if (candidates.length !== 1) { report.push({name,unavailable: `unexpected bundle logpoint signature count: ${candidates.length}`}); continue; }
    const match = candidates[0];
    const offset = match.index + match[0].indexOf(match[2]);
    const lines = scriptSource.slice(0,offset).split('\n');
    const location = { scriptId, lineNumber:lines.length-1, columnNumber:lines.at(-1).length };
    const condition = `(globalThis.${observer}?.${callback(match)}, false)`;
    const {breakpointId,actualLocation} = await page.call('Debugger.setBreakpoint',{location,condition});
    if (actualLocation?.scriptId!==scriptId || actualLocation.lineNumber!==location.lineNumber || actualLocation.columnNumber<location.columnNumber || actualLocation.columnNumber>=location.columnNumber+match[2].length) {
      await page.call('Debugger.removeBreakpoint',{breakpointId});
      report.push({name,unavailable:'breakpoint did not resolve in the intended branch',location,actualLocation});
    } else report.push({name,breakpointId,location,actualLocation,condition});
  }
  return report;
}

export async function run({ page, browser, origin, docId, loaded, entry, assetLock, evalPage }) {
  assert.ok(/^https?:\/\/127\.0\.0\.1:\d+$/.test(origin) && /^\d{14}-[a-z0-9]{7}$/.test(docId));
  const read = expression => evalPage(page,expression,15000);
  const observer = '__e107StockObserver';
  const state = () => read(`${observer}.state()`);
  const point = async pos => {
    assert.ok(pos?.visible && pos.hit && pos.width > 0 && pos.height > 0, `native pointer target unavailable: ${JSON.stringify(pos)}`);
    const {x,y} = pos;
    await page.call('Input.dispatchMouseEvent',{type:'mouseMoved',x,y});
    await page.call('Input.dispatchMouseEvent',{type:'mousePressed',x,y,button:'left',clickCount:1});
    await page.call('Input.dispatchMouseEvent',{type:'mouseReleased',x,y,button:'left',clickCount:1});
  };
  const downloads = entry.downloads = [];
  const targets = entry.workerTargets = [];
  const net = entry.network = [];
  const requests = new Map();
  const stopPage = page.onEvent(({method,params:p}) => {
    if (method === 'Target.attachedToTarget' && p.targetInfo.type === 'worker') targets.push(p.targetInfo);
    if (method === 'Network.requestWillBeSent') {
      const u = new URL(p.request.url);
      if (u.origin !== origin || !(u.pathname.startsWith(base) || u.pathname.startsWith('/api/export/') || u.pathname==='/api/filetree/getPathByID' || u.pathname.startsWith('/stage/protyle/js/katex/'))) return;
      if (net.length >= 512) return;
      const event = {requestId:p.requestId,url:u.href,path:u.pathname,method:p.request.method,timestamp:p.timestamp, ...(u.pathname==='/api/export/preview'?{postData:p.request.postData}:{})};
      net.push(event); requests.set(p.requestId,event);
    } else if (method === 'Network.responseReceived' && requests.has(p.requestId)) {
      Object.assign(requests.get(p.requestId),{status:p.response.status,mime:p.response.mimeType,cached:p.response.fromDiskCache,serviceWorker:p.response.fromServiceWorker});
    } else if (method === 'Network.dataReceived' && requests.has(p.requestId)) {
      const event = requests.get(p.requestId);
      event.dataLength = (event.dataLength ?? 0) + p.dataLength;
    } else if (method === 'Network.loadingFailed' && requests.has(p.requestId)) {
      Object.assign(requests.get(p.requestId),{error:p.errorText,blocked:p.blockedReason,canceled:p.canceled});
    } else if (method === 'Network.loadingFinished' && requests.has(p.requestId)) {
      Object.assign(requests.get(p.requestId),{encodedDataLength:p.encodedDataLength,completed:true});
    }
  });
  const stopBrowser = browser.onEvent(({method,params}) => { if (method.startsWith('Browser.download')) downloads.push({method,...params}); });
  mkdirSync(downloadPath,{mode:0o700});
  let installed = false;
  try {
    await browser.call('Browser.setDownloadBehavior',{behavior:'allowAndName',downloadPath,eventsEnabled:true});
    await page.call('Network.enable');
    await page.call('Target.setAutoAttach',{autoAttach:true,waitForDebuggerOnStart:false,flatten:true,filter:[{type:'worker'},{exclude:true}]});
    installed = await read(`(${observe})(${JSON.stringify(docId)})`);
    assert.equal(installed,true);
    entry.logpoints = await exportLogpoints(page,loaded,observer);
    entry.open = await read(`window.openFileByURL('siyuan://blocks/${docId}?focus=1')`);
    entry.editor = await until(async()=>{
      const current = entry.lastEditor = await read(`${observer}.editor()`);
      return current.id === docId && current.icon?.visible && current.control ? current : null;
    },'native document title and rendered LaTeX control');
    assert.equal(entry.editor.frontend,'desktop');
    assert.equal(entry.editor.title,title);
    const openMenu = async (format, lane) => {
      await point(await read(`${observer}.editor().icon`));
      const wantedName = `Typst 公式文档导出：${labels[format]}`;
      let hovered = false;
      const wanted = await until(async()=>{
        entry.lastMenu = await read(`${observer}.menu()`);
        const item = entry.lastMenu.find(({text,visible,hit})=>visible && hit && text===wantedName);
        if (item) return item;
        const pluginMenu = entry.lastMenu.find(({text,visible,hit})=>visible && hit && text==='Plugin');
        if (pluginMenu && !hovered) {
          hovered = true;
          await page.call('Input.dispatchMouseEvent',{type:'mouseMoved',x:pluginMenu.x,y:pluginMenu.y});
        }
        return null;
      },`stock title menu ${format}`,5000);
      const names = entry.lastMenu.map(({text})=>text);
      for (const label of Object.values(labels)) assert.equal(names.filter(t=>t===`Typst 公式文档导出：${label}`).length,1);
      entry.menus ??= [];
      entry.menus.push({lane,names,hoveredPlugin: hovered,selected:wanted.text});
      await point(wanted);
    };
    const cancelButton = async () => point(await read(`${observer}.button('cancel')`));
    const terminal = async (lane, timeout) => until(async()=>{
      const s = entry.lastStatus = await state();
      return ['ready','error'].includes(s?.stage) ? s : null;
    },`${lane}: terminal export state`,timeout);
    const assertNoDownload = () => { assert.equal(downloads.length,0); assert.deepEqual(readdirSync(downloadPath),[]); };

    await openMenu('portable','cancel');
    entry.cancelBefore = await until(async()=>{
      const s = entry.lastStatus = await state();
      if (['error','ready'].includes(s?.stage)) throw new Error(`expected to cancel while exporting, got ${JSON.stringify(s)}`);
      return s?.stage==='compile' && s.downloadDisabled && s.modal ? s : null;
    },'compile stage before user presses Cancel',15000);
    await cancelButton();
    await until(async()=>await state()===null,'Cancel dismissed the export dialog');
    assertNoDownload();
    entry.cancelled = true;

    const artifacts = entry.artifacts = {};
    const rawArtifacts = entry.rawArtifacts = {};
    const laneErrors = entry.laneErrors = {};
    let confirmed = 0;
    for (const format of ['portable','compact']) {
      await openMenu(format,format);
      const ready = await terminal(format,60000);
      entry[`${format}Status`] = ready;
      try {
        assert.equal(ready.stage,'ready',`${format} failed: ${JSON.stringify(ready)}`);
        assert.ok(ready.modal && ready.open && !ready.downloadDisabled);
        assert.equal(ready.heading,labels[format]);
        const pre = downloads.length;
        assert.equal(downloads.filter(x=>x.method==='Browser.downloadWillBegin').length,confirmed,'must not download without confirmation');
        await point(await read(`${observer}.button('download')`));
        const began = await until(()=>downloads.slice(pre).find(x=>x.method==='Browser.downloadWillBegin'),`${format} native browser download`);
        confirmed++;
        assert.match(began.guid,/^[a-f\d-]{36}$/i);
        assert.equal(began.suggestedFilename,`E1-07-synthetic-export-math.${extension[format]}`);
        assert.ok(began.url.startsWith(`blob:${origin}/`));
        const completed = await until(()=>downloads.slice(pre).find(x=>x.method==='Browser.downloadProgress' && x.guid===began.guid && ['completed','canceled'].includes(x.state)),`${format} native completion`);
        assert.equal(completed.state,'completed');
        if (completed.filePath !== undefined) assert.equal(completed.filePath,`${downloadPath}/${began.guid}`);
        const blob = readFileSync(`${downloadPath}/${began.guid}`);
        rawArtifacts[format] = { relativePath:`downloads/${began.guid}`, filename:began.suggestedFilename, bytes:blob.length, sha256:sha256(blob) };
        assert.equal(completed.receivedBytes,blob.length);
        assert.equal(completed.totalBytes,blob.length);
        artifacts[format] = await verifyArtifact(began.guid,format,read);
        assert.match(ready.text,new RegExp(`^(?:快照已就绪 · )?成功 ${total-1}/${total} · 失败 1 · 问题 [1-9]\\d*$`));
      } catch (error) { laneErrors[format] = error.stack ?? String(error); }
      if (await state() !== null) await cancelButton();
      await until(async()=>await state()===null,`${format} dialog dismissed`);
    }

    // Explicit fault control, after both untouched positive runs. Block only the
    // preview request inside this synthetic target to exercise the terminal error UI.
    const pre = downloads.length;
    await page.call('Network.setBlockedURLs',{urls:[`${origin}/api/export/preview`]});
    try {
      await openMenu('compact','blocked-preview-control');
      entry.blockedPreviewStatus = await terminal('blocked-preview',15000);
      assert.equal(entry.blockedPreviewStatus.stage,'error');
      assert.equal(entry.blockedPreviewStatus.downloadDisabled,true);
      await cancelButton();
      await until(async()=>await state()===null,'blocked preview error dialog closed');
    } finally { await page.call('Network.setBlockedURLs',{urls:[]}); }
    assert.equal(downloads.length,pre);
    assert.deepEqual(readdirSync(downloadPath).sort(),Object.values(rawArtifacts).map(x=>x.relativePath.split('/')[1]).sort());

    assert.ok(targets.some(({url})=>url===`${origin}${base}typst-worker.mjs`),'missing native dedicated Worker target');
    entry.assets = assetLock.map(({path,size,sha256:hash})=> {
      const actual = net.find(e=>e.path===`${base}${path}` && e.status===200 && e.completed && !e.serviceWorker);
      assert.ok(actual,`missing genuine host HTTP response for Worker asset ${path}`);
      if (path.endsWith('.wasm')) assert.equal(actual.mime,'application/wasm');
      assert.equal(actual.dataLength,size,`host decoded byte count for ${path}`);
      return {path,size,sha256:hash,response:actual};
    });
    entry.preview = net.filter(n=>n.path==='/api/export/preview' && n.postData && JSON.parse(n.postData).id===docId);
    assert.ok(entry.preview.filter(n=>n.status===200 && n.completed).length>=4,'expected initial + verify native preview reads for both successful exports');
    assert.ok(entry.preview.some(n=>n.blocked==='inspector'),'missing intentional blocked preview evidence');
    const trace = (await read(`${observer}.read()`)).trace;
    const lanes = [];
    for (const item of trace) {
      if (item.kind==='snapshot' && item.state===null) { if (lanes.at(-1)?.length) lanes.push([]); continue; }
      const s = item.stage ?? item.state?.stage;
      if (!s) continue;
      if (!lanes.length) lanes.push([]);
      lanes.at(-1).push(s);
    }
    entry.stages = lanes.filter(l=>l.length).map(unique);
    assert.deepEqual(Object.keys(laneErrors),[],`native export artifact failures: ${JSON.stringify(laneErrors)}`);
    assert.deepEqual(artifacts.portable.typstSvg.map(r=>r.sha256),artifacts.compact.typstSvg.map(r=>r.sha256),'portable and compact formula bytes differ');
    assert.deepEqual(entry.stages,[['read','compile'],expectedStages,expectedStages,['read','error']]);
    const pointer = (await read(`${observer}.read()`)).pointer;
    assert.ok(pointer.every(({trusted})=>trusted),'expected native trusted pointer input');
    assert.equal(pointer.filter(x=>x.classes.split(' ').includes('protyle-title__icon')).length,4);
    assert.equal(pointer.filter(x=>x.exportDownload).length,2);
    assert.equal(pointer.filter(x=>x.exportCancel).length,2);
    entry.passed = true;
  } finally {
    const snapshots = entry.previewSnapshots = [];
    for (const event of net.filter(e=>e.path==='/api/export/preview' && e.status===200 && e.completed)) {
      const item = {requestId:event.requestId};
      snapshots.push(item);
      try {
        const {body,base64Encoded} = await page.call('Network.getResponseBody',{requestId:event.requestId});
        const response = JSON.parse(base64Encoded?Buffer.from(body,'base64').toString('utf8'):body);
        assert.equal(response.code,0);
        const html = response.data.html;
        assert.equal(typeof html,'string');
        item.file = `production-preview-${snapshots.length}.html`;
        writeFileSync(`/fixture/${item.file}`,html,{flag:'wx'});
        item.sha256 = sha256(html);
        item.normalizedSha256 = sha256(await read(`(${normalizePreview})(${JSON.stringify(html)})`));
      } catch (error) { item.error = error.message; }
    }
    for (const {breakpointId} of entry.logpoints ?? []) if (breakpointId) await page.call('Debugger.removeBreakpoint',{breakpointId});
    await page.call('Debugger.disable');
    if (installed) {
      entry.editorAfter = await read(`${observer}.editor()`);
      entry.trace = await read(`${observer}.read()`);
      await read(`${observer}.stop()`);
    }
    stopBrowser();
    stopPage();
    await page.call('Target.setAutoAttach',{autoAttach:false,waitForDebuggerOnStart:false,flatten:true});
    await page.call('Network.disable');
  }
}
