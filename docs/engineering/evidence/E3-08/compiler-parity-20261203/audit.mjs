import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync, writeFileSync, realpathSync} from 'node:fs';
import {syncBuiltinESMExports} from 'node:module';
import net from 'node:net';
import tls from 'node:tls';
import dns from 'node:dns';
import dgram from 'node:dgram';
import http from 'node:http';
import https from 'node:https';
import http2 from 'node:http2';
let attempts = 0;
const deny = () => { attempts++; throw new Error('Network denied'); };
globalThis.fetch = globalThis.WebSocket = globalThis.EventSource = deny;
net.connect = net.createConnection = net.Socket.prototype.connect = net.Server.prototype.listen = deny;
tls.connect = dgram.createSocket = http.request = http.get = https.request = https.get = http2.connect = deny;
for (const obj of [dns, dns.promises, dns.Resolver.prototype, dns.promises.Resolver.prototype]) {
  for (const key of Object.getOwnPropertyNames(obj)) if (/^(lookup|resolve|reverse)/.test(key) && typeof obj[key] === 'function') obj[key] = deny;
}
syncBuiltinESMExports();
assert.equal(process.version, 'v24.22.3');
assert(process.permission && !process.permission.has('fs.write'));
const run = process.argv[2];
assert.match(run, /^[a-z][a-z0-9-]*$/);
const repo = new URL('../../', import.meta.url);
const url = path => new URL(path, repo);
const sha = data => createHash('sha256').update(data).digest('hex');
const summary = data => ({sha256:sha(data), bytes:Buffer.byteLength(data)});
const read = path => {
  const u = url(path);
  assert.equal(realpathSync(u), decodeURIComponent(u.pathname), `noncanonical path: ${path}`);
  return readFileSync(u);
};
const json = path => JSON.parse(read(path));
const save = (name, data) => writeFileSync(new URL(`${run}-${name}`, import.meta.url), data, {flag:'wx'});
const record = {task:'E3-08/task-56', node:process.version, initialized:[], cases:[], failures:[]};
let stage = 'pin checks';
const scope = 'node_modules/@myriaddreamin/';
const compilerName = 'typst_ts_web_compiler';
const candidate = 'tmp/e502-wasm-range-resume/artifact/pipeline/pkg/';
const pins = {
  old:[`${scope}typst-ts-web-compiler/pkg/${compilerName}.mjs`, '13873a6012252c5363ad2dacf1790d0b542eec3d2752917cc9e4ff8b4859fb25', `public/wasm/${compilerName}_bg.wasm`, '4c99d98b4dbee8b924811c0ee6acc8dc9e1199881d412c2890eb7fa2ab8b2295'],
  new:[`${candidate}${compilerName}.mjs`, '76ce52d377ece9a2f0c4db6da558f9115ef6215353a70419a84934d562136ff0', `${candidate}${compilerName}_bg.wasm`, '050b787fae0ee1212b83298cea284bad008a99e4fb39f91dd9f0214da937159f'],
  renderer:[`${scope}typst-ts-renderer/pkg/typst_ts_renderer.mjs`, 'd63f94417c70a038b12202c099aa6be40b755c260b7ed1a11b7ec60cfaa2ec29', 'public/wasm/typst_ts_renderer_bg.wasm', '7b0ec2183bb6a68d830b169d71febf8c501c320d5a4d90944211b309ec224aa2']
};
const pairBytes = {};
async function init(key) {
  const glue = await import(url(pins[key][0]).href);
  await glue.default({module_or_path: pairBytes[key]});
  record.initialized.push(key);
  return glue;
}
const pre = '\n#set page(height: auto, width: auto, margin: 0pt)\n#set text(size: 13pt)\n';
const font = '#set text(font: ("Libertinus Serif", "Noto Serif CJK SC"))\n#show math.text: set text(font: ("Libertinus Serif", "Noto Serif CJK SC"))';
const block = (src, preset='') => `${pre}${preset}${font}\n\n$ ${src} $\n`;
const inline = `${pre}#let half(n) = math.frac(n, [2])\n${font}

#let s = state("t", (:))

#let pin(t) = context {
let width = measure(line(length: here().position().y)).width
s.update(it => it.insert(t, width) + it)
}

#show math.equation: it => {
box(it, inset: (top: 0.5em, bottom: 0.5em))
}

$pin("l1")half(4)$

#context [
#metadata(s.final().at("l1")) <label>
]
        `;
const corpus = [
  ['math', block('integral_0^1 x^2 dif x + frac(1, 2)'), 'vector'],
  ['inline-preset', inline, 'vector'],
  ['mixed-fonts', block('"Aé酉阈" + x + 1'), 'vector'],
  ['warning', block('a + b', '#let p = path\n'), 'vector'],
  ['error', block('mat(1, 2; 3, 4'), 'error'],
  ['whole-pdf', '#set document(date: datetime(year: 2025, month: 1, day: 2, hour: 3, minute: 4, second: 5))\n#set page(width: 144pt, height: 96pt, margin: 8pt)\n#set text(font: "Libertinus Serif")\nFirst page\n#pagebreak()\nSecond page\n', 'pdf'],
];
function draw(renderer, bytes, stacked = false) {
  const session = renderer.create_session();
  try {
    renderer.manipulate_data(session, 'reset', bytes);
    const info = session.pages_info;
    let pages;
    try {
      assert.equal(info.page_count, stacked ? 2 : 1);
      pages = Array.from({length:info.page_count}, (_, j) => {
        const p = info.page(j);
        try { return {offset:p.page_off, width:p.width_pt, height:p.height_pt}; } finally { p.free(); }
      });
    } finally { info.free(); }
    const svg = renderer.svg_data(session, undefined);
    const root = svg.match(/<svg\b[^>]*>/)?.[0];
    const viewBox = root?.match(/\bviewBox="([^"]+)"/)?.[1].trim().split(/[ ,]+/).map(Number);
    assert(viewBox?.length === 4 && viewBox.every(Number.isFinite) && viewBox[2] > 0 && viewBox[3] > 0);
    const paths = [...svg.matchAll(/<path\b[^>]*\bd="([^"]+)"/g)].map(m=>m[1]);
    assert(paths.length > 0);
    // Rename only declared IDs and their local href/url references, retaining all coordinates and drawing order.
    const ids = new Map();
    for (const [,id] of svg.matchAll(/\sid="([^"]+)"/g)) if (!ids.has(id)) ids.set(id, `id${ids.size}`);
    const canonical = svg.replace(/(\sid="|\s(?:xlink:)?href="#|url\(#)([^"\s)]+)/g, (m, p, id) => ids.has(id) ? p+ids.get(id) : m);
    return {svg, layout:{pages,viewBox, paths:paths.length, orderedOutlinesSha256:sha(JSON.stringify(paths)), idNormalizedSvgSha256:sha(canonical)}};
  } finally { session.free(); }
}
function diagnostics(result) {
  assert(result && typeof result === 'object' && !(result instanceof Uint8Array));
  assert(result.diagnostics === undefined || Array.isArray(result.diagnostics));
  return (result.diagnostics ?? []).map(row=>{
    for (const key of ['package','path','range','severity','message']) assert.equal(typeof row[key],'string',key);
    return {package:row.package,path:row.path,range:row.range,severity:row.severity.toLowerCase(),message:row.message};
  });
}
function comparison(a,b) { return JSON.stringify(a) === JSON.stringify(b); }
try {
  const lock = json('package-lock.json');
  const packageJson = json('package.json');
  record.packages = {};
  for (const name of ['typst.ts','typst-all-in-one.ts','typst-ts-web-compiler','typst-ts-renderer']) {
    const dir = scope + name;
    const bytes = read(`${dir}/package.json`);
    const live = JSON.parse(bytes);
    const pin = lock.packages[dir];
    assert.equal(live.name, '@myriaddreamin/'+name);
    assert.equal(live.version, '0.6.1-rc3');
    assert.equal(live.version, pin.version);
    const direct = packageJson.dependencies?.[live.name] ?? packageJson.devDependencies?.[live.name];
    if (direct !== undefined) assert.equal(direct, pin.version);
    record.packages[name] = {version:live.version, direct:direct ?? null, lockIntegrity:pin.integrity, manifest:summary(bytes)};
  }
  record.pairs = {};
  for (const [key,[glue,glueHash,wasm,wasmHash]] of Object.entries(pins)) {
    const g = read(glue), w = read(wasm);
    record.pairs[key] = {glue:{file:glue,...summary(g)},wasm:{file:wasm,...summary(w)}};
    assert.equal(sha(g),glueHash); assert.equal(sha(w),wasmHash);
    pairBytes[key] = w;
  }
  const manifest = read('scripts/assets-lock.json');
  assert.equal(sha(manifest),'7bd00476e0c7cba49e179546391a433f4ef5b11186bb4005bbbb04da7386a232');
  record.assetLock = summary(manifest);
  const fonts = [];
  record.assets = [];
  for (const {path,size,sha256} of JSON.parse(manifest).assets) {
    const bytes = read(`public/${path}`);
    assert.equal(bytes.length,size,path); assert.equal(sha(bytes),sha256,path);
    record.assets.push({path,size,sha256});
    if (path.startsWith('fonts/')) fonts.push(bytes);
  }
  assert.equal(record.assets.length,25); assert.equal(fonts.length,23);
  record.fontOrderSha256 = sha(JSON.stringify(record.assets.filter(a=>a.path.startsWith('fonts/'))));
  const contexts = {};
  const build = async key => {
    const glue = await init(key);
    const b = new glue.TypstCompilerBuilder();
    for (const bytes of fonts) await b.add_raw_font(new Uint8Array(bytes));
    contexts[key] = await b.build();
  };
  stage = 'old compiler init'; await build('old');
  stage = 'new compiler init'; await build('new');
  stage = 'renderer init';
  const r = await init('renderer');
  const renderer = await new r.TypstRendererBuilder().build();
  try {
    for (const [id,source,kind] of corpus) {
      const path = `/synthetic/${id}.typ`;
      const row = {id,kind,path,source:summary(source),byPair:{}};
      record.cases.push(row);
      const outputs = {};
      for (const [key,c] of Object.entries(contexts)) {
        const output = outputs[key] = {};
        const evidence = row.byPair[key] = {};
        let mapped = false;
        try {
          const staticBytes = Buffer.from(source,'utf8');
          assert(c.add_source(path, new TextDecoder('utf-8',{fatal:true}).decode(staticBytes))); mapped = true;
          const result = c.compile(path, undefined, kind==='pdf' ? 'pdf' : 'vector', 3);
          evidence.envelope = Object.keys(result).sort();
          evidence.diagnostics = diagnostics(result);
          assert.deepEqual(evidence.diagnostics.map(d=>d.severity), id==='warning' ? ['warning'] : kind==='error' ? ['error'] : []);
          if (id==='warning') assert.match(evidence.diagnostics[0].message, /`path` function is deprecated/);
          if (kind==='error') { assert.equal(result.result,undefined); assert.match(evidence.diagnostics[0].message,/unclosed delimiter/); continue; }
          assert(result.result instanceof Uint8Array && result.result.length > 100);
          output.result = Buffer.from(result.result);
          evidence.result = summary(output.result);
          if (kind==='pdf') {
            const raw = Buffer.from(result.result).toString('latin1');
            assert.match(raw,/^%PDF-/); assert.match(raw,/%%EOF\s*$/);
            evidence.pdfPageObjects = [...raw.matchAll(/\/Type\s*\/Page\b/g)].length;
            evidence.pdfMediaBoxes = [...raw.matchAll(/\/MediaBox\s*\[([^\]]+)\]/g)].map(m=>m[1].trim().split(/\s+/).map(Number));
            evidence.pdfDates = [...raw.matchAll(/\/(CreationDate|ModDate)\s*\(([^)]*)\)/g)].map(m=>[m[1],m[2]]);
            assert.equal(evidence.pdfPageObjects,2);
            assert.deepEqual(evidence.pdfMediaBoxes, [[0,0,144,96],[0,0,144,96]]);
            assert(evidence.pdfDates.some(([,d])=>d.startsWith('D:20250102030405')));
            save(`${key}-${id}.pdf`,result.result);
            // Secondary, distinct observation: same source compiled to vector, not PDF readback.
            const companion = c.compile(path,undefined,'vector',3);
            assert.deepEqual(diagnostics(companion),[]);
            output.companionVector = Buffer.from(companion.result);
            evidence.companionVector = summary(output.companionVector);
            const {svg,layout} = draw(renderer,companion.result,true);
            output.companionSvg = Buffer.from(svg);
            evidence.companionSvg = summary(output.companionSvg); evidence.companionLayout = layout;
            save(`${key}-${id}-companion.svg`,svg);
          } else {
            const {svg,layout} = draw(renderer,result.result);
            if (id==='mixed-fonts') assert(layout.paths>=7);
            output.svg = Buffer.from(svg);
            evidence.svg = summary(output.svg); evidence.layout = layout;
            save(`${key}-${id}.svg`,svg);
          }
          if (id==='inline-preset') {
            const raw = c.query(path,undefined,'<label>',undefined);
            const parsed = JSON.parse(raw);
            assert.equal(parsed.length,1);
            const value = parsed[0].value;
            assert.match(value,/^[\d.]+pt$/);
            const pt = Number(value.slice(0,-2)); assert(pt > 0 && Number.isFinite(pt));
            evidence.baseline = {pt,em:pt/11,raw:summary(raw),parsed};
          }
        } catch (e) { evidence.failure = String(e?.stack ?? e); record.failures.push(`${id}/${key}: ${e}`); }
        finally { if (mapped) c.unmap_shadow(path); }
      }
      const {old:a,new:b} = row.byPair;
      if (!a.failure && !b.failure) {
        row.equal = {};
        for (const field of ['result','svg','layout','envelope','diagnostics','pdfPageObjects','pdfMediaBoxes','pdfDates','companionVector','companionSvg','companionLayout']) {
          if (a[field]!==undefined || b[field]!==undefined) row.equal[field] = comparison(a[field],b[field]);
        }
        row.exactBytes = {};
        for (const [field,old] of Object.entries(outputs.old)) {
          const next = outputs.new[field];
          assert(next);
          const equal = old.equals(next);
          assert.equal(equal,row.equal[field]);
          const out = row.exactBytes[field] = {equal};
          if (!equal && old.length === next.length) {
            out.changedByteCount = 0;
            out.firstChangedOffsets = [];
            for (let i = 0; i < old.length; ++i) if (old[i] !== next[i]) {
              out.changedByteCount++;
              if (out.firstChangedOffsets.length < 16) out.firstChangedOffsets.push(i);
            }
          }
        }
        if (id==='inline-preset') {
          row.equal.baselineRaw = comparison(a.baseline.raw,b.baseline.raw);
          row.equal.baselinePt = a.baseline.pt === b.baseline.pt;
        }
      }
    }
  } finally { renderer.free(); for (const c of Object.values(contexts)) c.free(); }
} catch (e) { record.failures.push(`${stage}: ${e?.stack ?? e}`); }
record.networkAttempts = attempts;
record.status = record.failures.length || attempts || record.cases.length!==corpus.length ? 'partial' : 'measured';
save('matrix.json',JSON.stringify(record,null,2)+'\n');
console.log(JSON.stringify({status:record.status,initialized:record.initialized,networkAttempts:attempts,failures:record.failures,cases:record.cases.map(({id,equal})=>({id,equal}))},null,2));
if (record.status!=='measured') process.exitCode=1;
