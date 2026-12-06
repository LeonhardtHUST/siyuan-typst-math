import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {lstatSync,mkdirSync,readFileSync,realpathSync,writeFileSync} from 'node:fs';
import {syncBuiltinESMExports} from 'node:module';
import {fileURLToPath} from 'node:url';
import net from 'node:net';
import tls from 'node:tls';
import dns from 'node:dns';
import dgram from 'node:dgram';
import http from 'node:http';
import https from 'node:https';
import http2 from 'node:http2';

// Local-only deny stubs adapted from task-56; Node's permission check below is separate.
let networkAttempts = 0;
const deny = () => { networkAttempts++; throw Error('Network denied'); };
globalThis.fetch = globalThis.WebSocket = globalThis.EventSource = deny;
net.connect = net.createConnection = net.Socket.prototype.connect = net.Server.prototype.listen = deny;
tls.connect = dgram.createSocket = http.request = http.get = https.request = https.get = http2.connect = deny;
for (const obj of [dns,dns.promises,dns.Resolver.prototype,dns.promises.Resolver.prototype]) {
  for (const key of Object.getOwnPropertyNames(obj)) {
    if (/^(lookup|resolve|reverse)/.test(key) && typeof obj[key] === 'function') obj[key] = deny;
  }
}
syncBuiltinESMExports();
assert.match(process.version,/^v24\./);
assert(process.permission,'Node permission model is required');
const deniedScopes = ['fs.read','fs.write','net','child','worker','addons','wasi','ffi','inspector'];
for (const scope of deniedScopes) assert.equal(process.permission.has(scope),false,scope);
const [, ,run] = process.argv;
assert.match(run,/^[a-z][a-z0-9-]*$/);
const repo = new URL('../../',import.meta.url);
const url = path => new URL(path,repo);
assert.equal(process.cwd(),fileURLToPath(repo).replace(/\/$/,''));
assert.equal(process.permission.has('fs.write',fileURLToPath(repo)),false);
assert.equal(process.permission.has('fs.write',fileURLToPath(new URL('../',import.meta.url))),false);
const out = new URL(`${run}/`,import.meta.url);
mkdirSync(out,{mode:0o700}); // Exclusive: no output reuse, even after a failed run.
const sha = data => createHash('sha256').update(data).digest('hex');
const summary = data => ({bytes:Buffer.byteLength(data),sha256:sha(data)});
function read(path) {
  const u = url(path);
  assert.equal(realpathSync(u),fileURLToPath(u),`noncanonical input ${path}`);
  assert(lstatSync(u).isFile(),`expected regular file ${path}`);
  return readFileSync(u);
}
function pinned(path,hash) {
  const bytes = read(path);
  assert.equal(sha(bytes),hash,`${path} SHA-256`);
  return bytes;
}
const decode = bytes => {
  const text = new TextDecoder('utf-8',{fatal:true}).decode(bytes);
  assert(Buffer.from(text).equals(bytes),'UTF-8 source must round trip without rewriting');
  return text;
};
const save = (name,data) => writeFileSync(new URL(name,out),data,{flag:'wx',mode:0o600});
const record = {task:'E3-08/task-62',node:process.version,deniedScopes,initialized:[],worlds:{},cases:[],csvByPair:{},failures:[]};
const equal = (a,b) => JSON.stringify(a) === JSON.stringify(b);
const compiler = 'typst_ts_web_compiler';
const modules = 'node_modules/@myriaddreamin/';
const candidate = 'tmp/e502-wasm-range-resume/artifact/pipeline/pkg/';
const pins = {
  old:[`${modules}typst-ts-web-compiler/pkg/${compiler}.mjs`,'13873a6012252c5363ad2dacf1790d0b542eec3d2752917cc9e4ff8b4859fb25',`public/wasm/${compiler}_bg.wasm`,'4c99d98b4dbee8b924811c0ee6acc8dc9e1199881d412c2890eb7fa2ab8b2295'],
  candidate:[`${candidate}${compiler}.mjs`,'76ce52d377ece9a2f0c4db6da558f9115ef6215353a70419a84934d562136ff0',`${candidate}${compiler}_bg.wasm`,'050b787fae0ee1212b83298cea284bad008a99e4fb39f91dd9f0214da937159f'],
  renderer:[`${modules}typst-ts-renderer/pkg/typst_ts_renderer.mjs`,'d63f94417c70a038b12202c099aa6be40b755c260b7ed1a11b7ec60cfaa2ec29','public/wasm/typst_ts_renderer_bg.wasm','7b0ec2183bb6a68d830b169d71febf8c501c320d5a4d90944211b309ec224aa2'],
};
const exact = 'preview/fletcher:0.5.8';
const archiveDir = 'tmp/e307-universe-r222/';
const exampleDir = 'examples/universe/';
const pathFor = name => `/project/${name}.typ`;
const contexts = [];
let renderer, stage = 'input provenance';

function draw(bytes) {
  const session = renderer.create_session();
  try {
    renderer.manipulate_data(session,'reset',bytes);
    const info = session.pages_info;
    let page;
    try {
      assert.equal(info.page_count,1,'single renderer page');
      const p = info.page(0);
      try { page = {offset:p.page_off,width:p.width_pt,height:p.height_pt}; } finally { p.free(); }
    } finally { info.free(); }
    assert(Object.values(page).every(Number.isFinite) && page.width>0 && page.height>0,'positive finite renderer dimensions');
    const svg = renderer.svg_data(session,undefined);
    const viewBox = svg.match(/<svg\b[^>]*\sviewBox="([^"]+)"/)?.[1].trim().split(/[ ,]+/).map(Number);
    assert(viewBox?.length===4 && viewBox.every(Number.isFinite) && viewBox[2]>0 && viewBox[3]>0,'positive finite SVG viewBox');
    assert.doesNotMatch(svg,/<image\b/,'expected vector, not image');
    const tags = [...svg.matchAll(/<path\b[^>]*>/g)].map(m=>m[0]);
    const paths = tags.map(tag=>tag.match(/\sd="([^"]*)"/)?.[1]);
    assert(paths.length>0 && paths.every(d=>typeof d==='string' && d.length>0),'nonempty ordered SVG path data');
    // A supplementary comparison only: canonicalize declared IDs and local references, not drawing data.
    const ids = new Map();
    for (const [,id] of svg.matchAll(/\sid="([^"]+)"/g)) if (!ids.has(id)) ids.set(id,`id${ids.size}`);
    const canonical = svg.replace(/(\sid="|\s(?:xlink:)?href="#|url\(#)([^"\s)]+)/g,(m,p,id)=>ids.has(id)?p+ids.get(id):m);
    return {svg:Buffer.from(svg),canonical,paths,tags,page,viewBox};
  } finally { session.free(); }
}
function diagnostics(r) {
  assert(r && typeof r==='object' && !(r instanceof Uint8Array),'raw compile envelope');
  assert(r.diagnostics===undefined || Array.isArray(r.diagnostics),'raw diagnostics array');
  return (r.diagnostics??[]).map(d=>{
    for (const k of ['package','path','range','severity','message']) assert.equal(typeof d[k],'string',`diagnostic ${k}`);
    return {package:d.package,path:d.path,range:d.range,severity:d.severity,message:d.message};
  });
}
function countLookups(entries) {
  const counts = new Map();
  for (const entry of entries) {
    const key = JSON.stringify(entry);
    if (!counts.has(key)) counts.set(key,{...entry,calls:0});
    counts.get(key).calls++;
  }
  return [...counts.values()].sort((a,b)=>a.spec<b.spec?-1:a.spec>b.spec?1:Number(a.root===null)-Number(b.root===null));
}
function runCase(world,row) {
  const {key,c,lookups} = world;
  const at = lookups.length;
  const resultRow = row.byPair[key] = {};
  try {
    const r = c.compile(row.path,undefined,'vector',3);
    resultRow.envelope = Object.keys(r).sort();
    resultRow.diagnosticsPresent = r.diagnostics!==undefined;
    resultRow.diagnostics = diagnostics(r);
    if (row.id==='missing-fletcher') {
      assert.equal(r.result,undefined,'missing package must not emit vector');
      assert(resultRow.diagnostics.some(d=>d.severity.toLowerCase()==='error' && /package not found.*fletcher:0\.5\.8/i.test(d.message)),
        `expected exact missing package diagnostic: ${JSON.stringify(resultRow.diagnostics)}`);
      assert(lookups.slice(at).some(x=>x.spec===exact && x.root===null),'must reach exact-spec registry miss');
      resultRow.status = 'expected-error';
      return {resultRow};
    }
    assert(!resultRow.diagnostics.some(d=>d.severity.toLowerCase()==='error'),'unexpected error diagnostic');
    assert(r.result instanceof Uint8Array && r.result.byteLength>0,'actual vector payload required');
    const vector = Buffer.from(r.result);
    resultRow.vector = summary(vector);
    const artifact = draw(vector);
    resultRow.svg = summary(artifact.svg);
    resultRow.layout = {page:artifact.page,viewBox:artifact.viewBox,paths:artifact.paths.length,
      orderedOutlinesSha256:sha(JSON.stringify(artifact.paths)),idNormalizedSvgSha256:sha(artifact.canonical)};
    save(`${key}-${row.id}.svg`,artifact.svg);
    if (row.expectedSpec) assert(lookups.some(x=>x.spec===row.expectedSpec && x.root!==null),`no registry hit for ${row.expectedSpec}`);
    if (row.id.startsWith('ordinary-')) assert.equal(lookups.length,at,'ordinary formula should not resolve any package');
    resultRow.status = 'rendered';
    return {resultRow,vector,...artifact};
  } catch (e) {
    resultRow.status = 'failed';
    resultRow.failure = String(e?.stack??e);
    record.failures.push(`${row.id}/${key}: ${e}`);
    return {resultRow};
  } finally { resultRow.lookups = countLookups(lookups.slice(at)); }
}
function compare(a,b) {
  if (!a || !b || a.resultRow.status==='failed' || b.resultRow.status==='failed') return {paired:false};
  const row = {paired:true,status:a.resultRow.status===b.resultRow.status,envelope:equal(a.resultRow.envelope,b.resultRow.envelope),
    diagnosticsPresent:a.resultRow.diagnosticsPresent===b.resultRow.diagnosticsPresent,
    diagnosticsExact:equal(a.resultRow.diagnostics,b.resultRow.diagnostics),
    registryLookupCountsExact:equal(a.resultRow.lookups,b.resultRow.lookups)};
  if (a.svg && b.svg) Object.assign(row,{
    vectorExact:a.vector.equals(b.vector),svgExact:a.svg.equals(b.svg),idNormalizedSvgExact:a.canonical===b.canonical,
    rendererPageExact:equal(a.page,b.page),viewBoxExact:equal(a.viewBox,b.viewBox),orderedPathDataExact:equal(a.paths,b.paths),
  });
  return row;
}

try {
  const receiptFile = 'docs/engineering/evidence/E3-07/locked-universe-examples-r222.json';
  const receipt = JSON.parse(pinned(receiptFile,'d15a4ff3a58b05956796545a13ca170bb215a14029e5597839a3e59aa7b150eb'));
  const gate = pinned('scripts/test/universe-examples-gate.mjs',receipt.script.sha256);
  const parityFile = 'docs/engineering/evidence/E3-08/compiler-parity-20261203/REPORT.md';
  const parity = read(parityFile);
  record.references = {[receiptFile]:summary(read(receiptFile)),[receipt.script.file]:summary(gate),[parityFile]:summary(parity)};
  const lockBytes = pinned(`${exampleDir}packages.lock.json`,receipt.lock.sha256);
  record.lock = summary(lockBytes);
  const lock = JSON.parse(lockBytes);
  assert.equal(lock.schemaVersion,1);
  assert.equal(lock.registry,'https://packages.typst.org/preview/'); // identity metadata only
  assert.deepEqual(lock.packages.map(({name,version})=>`${name}:${version}`),['oxifmt:0.2.1','cetz:0.3.4','fletcher:0.5.8','tiptoe:0.3.0','zero:0.3.3','lilaq:0.3.0']);
  const sources = Object.fromEntries(Object.entries({
    geometry:'0a55aafeaa5f201d6089639cfb746de8db34b38c0820f6670e38a3c7b248c263',
    flow:'761c8d8381ab3a566ebeb06ce68f8225a49dd16702cb16abaacf9d298ea302a3',
    curve:'659d32361da83c8f476bafe58da9e26d60ae71dca6af05902ea4c4c34467f90c',
  }).map(([name,hash])=>[name,pinned(`${exampleDir}${name}.typ`,hash)]));
  sources.ordinary = Buffer.from('#set page(width: auto, height: auto, margin: 0pt)\n$x + 1$');
  const csv = pinned(`${exampleDir}measurements.csv`,'427d39c018c0b96eb9651f37e33f3e434ecbe4d4a7bc4975b3940cb004be49ee');
  const delta = Buffer.from(decode(csv).replace('1,3','1,2').replace('2,2','2,3'));
  assert.equal(csv.length,16);
  assert.equal(csv.length,delta.length);
  assert.deepEqual([...csv.keys()].filter(i=>csv[i]!==delta[i]),[6,10]);
  record.csv = {path:'/project/measurements.csv',original:summary(csv),edited:summary(delta),changedOffsets:[6,10]};

  stage = 'in-memory exact archive validation';
  const parserInputs = ['install','validate','dependencies','memory-vfs','bounded-stream','manager','manifest','download','extract','archive','limits']
    .map(name=>`src/features/packages/${name}.ts`).concat('src/features/resources/paths.ts');
  record.parserInputs = Object.fromEntries(parserInputs.map(path=>[path,summary(read(path))]));
  const {installLocalPackage} = await import(url('src/features/packages/install.ts'));
  const {validate_installed_package} = await import(url('src/features/packages/validate.ts'));
  const {verifyInstallDependencies} = await import(url('src/features/packages/dependencies.ts'));
  const {MemoryAccessModel,MemoryPackageRegistry} = await import(url('src/features/packages/memory-vfs.ts'));
  record.archives = [];
  const packages = [];
  for (const p of lock.packages) {
    const file = `${p.name}-${p.version}.tar.gz`;
    const bytes = pinned(archiveDir+file,p.sha256);
    assert.equal(bytes.length,p.bytes,file);
    const verified = await installLocalPackage({namespace:'preview',name:p.name,version:p.version,expectedSha256:p.sha256,maxBytes:1024*1024},
      new File([bytes],file),async data=>sha(data));
    assert.equal(verified.ok,true,`${file}: ${JSON.stringify(verified.ok ? null : verified)}`);
    const pkg = verified.package;
    assert.equal(validate_installed_package(pkg.spec,pkg.files),null,file);
    const locked = {spec:pkg.spec,archiveSha256:p.sha256,dependencies:pkg.dependencies};
    assert.equal(verifyInstallDependencies(locked,packages.map(x=>x.locked)),null,file);
    const files = pkg.files.map(({path,base64})=>({path,bytes:Uint8Array.from(Buffer.from(base64,'base64'))}));
    packages.push({locked,entry:{spec:pkg.spec,files}});
    record.archives.push({file:archiveDir+file,...summary(bytes),spec:pkg.spec,entrypoint:pkg.entrypoint,dependencies:pkg.dependencies,files:files.length});
  }

  stage = 'frozen asset pins';
  record.pairs = {};
  const wasmBytes = {};
  for (const [key,[glue,gh,wasm,wh]] of Object.entries(pins)) {
    for (const hash of [gh,wh]) assert(parity.includes(hash),'pair hash absent from task-56 reference');
    record.pairs[key] = {glue:{file:glue,...summary(pinned(glue,gh))},wasm:{file:wasm,...summary(wasmBytes[key]=pinned(wasm,wh))}};
  }
  const assetsLock = pinned('scripts/assets-lock.json','7bd00476e0c7cba49e179546391a433f4ef5b11186bb4005bbbb04da7386a232');
  record.assetLock = summary(assetsLock);
  record.fonts = [];
  const fonts = [];
  const assets = JSON.parse(assetsLock).assets;
  assert.equal(assets.length,25);
  for (const {path,size,sha256} of assets) {
    const bytes = pinned(`public/${path}`,sha256);
    assert.equal(bytes.length,size,path);
    if (path.startsWith('fonts/')) { fonts.push(bytes); record.fonts.push({path,size,sha256}); }
  }
  assert.equal(fonts.length,23);
  record.fontOrderSha256 = sha(JSON.stringify(record.fonts));
  assert.equal(record.fontOrderSha256,'3904ca202be78e6cfa9aa76a84a1a6a378de9f13ac49ca77ad70917a3564a2c9');
  async function init(key) {
    stage = `${key} raw glue/WASM initialization`;
    const g = await import(url(pins[key][0]));
    await g.default({module_or_path:wasmBytes[key]});
    record.initialized.push(key);
    return g;
  }
  const engine = {};
  for (const key of ['old','candidate']) {
    try { engine[key] = await init(key); } catch (e) { record.failures.push(`${stage}: ${e}`); }
  }
  const r = await init('renderer');
  renderer = await new r.TypstRendererBuilder().build();
  const specName = ({namespace,name,version}) => `${namespace}/${name}:${version}`;
  async function build(key,g,omit) {
    const mode = omit ? 'missing-fletcher' : 'full';
    const world = record.worlds[`${key}/${mode}`] = {registered:[]};
    const lookups = [];
    const model = new MemoryAccessModel();
    const registry = new MemoryPackageRegistry(model);
    for (const {entry} of packages) {
      const name = specName(entry.spec);
      if (omit && name===exact) continue;
      registry.register(entry);
      world.registered.push(name);
    }
    assert.equal(world.registered.length,omit?5:6);
    const b = new g.TypstCompilerBuilder();
    try {
      for (const bytes of fonts) await b.add_raw_font(Uint8Array.from(bytes));
      // Same callback shape as the SDK options, wired directly to each matched raw glue instance.
      b.set_access_model(model,path=>model.getMTime(path)?.getTime()??0,path=>model.isFile(path),
        path=>model.getRealPath(path)??path,path=>model.readAll(path));
      b.set_package_registry(registry,spec=>{
        const root = registry.resolve(spec);
        lookups.push({spec:specName(spec),root:root??null});
        return root;
      });
      const c = await b.build();
      contexts.push(c);
      world.status = 'built';
      return {c,key,lookups};
    } catch (e) {
      world.status = 'failed';
      world.failure = String(e?.stack??e);
      throw e;
    }
  }

  stage = 'paired builds and compiles';
  const cases = [
    ['geometry','geometry','preview/cetz:0.3.4'], ['flow','flow',exact],
    ['curve','curve','preview/lilaq:0.3.0',csv], ['curve-updated','curve','preview/lilaq:0.3.0',delta],
    ['curve-restored','curve','preview/lilaq:0.3.0',csv],
    ['ordinary-before-package-failure','ordinary'], ['missing-fletcher','flow'], ['ordinary-after-package-failure','ordinary'],
  ];
  const artifacts = {};
  const worlds = {};
  for (const [i,[id,name,expectedSpec,csvBytes]] of cases.entries()) {
    const path = pathFor(name);
    const row = {id,path,source:summary(sources[name]),world:i<5?'full':'missing-fletcher',...(csvBytes?{csv:summary(csvBytes)}:{}),expectedSpec,byPair:{}};
    record.cases.push(row);
    const all = artifacts[id] = {};
    for (const key of ['old','candidate']) {
      try {
        // One positive and one negative compiler world per pair. Keep the same source and CSV virtual paths.
        if (i===0 || i===5) {
          worlds[key] = undefined;
          if (!engine[key]) throw Error('compiler module initialization failed');
          worlds[key] = {...await build(key,engine[key],i===5),mapped:new Set()};
        }
        const world = worlds[key];
        if (!world) throw Error(`no ${row.world} compiler world`);
        if (!world.mapped.has(path)) {
          assert(world.c.add_source(path,decode(sources[name])),`map source ${path}`);
          world.mapped.add(path);
        }
        if (csvBytes) assert(world.c.map_shadow(record.csv.path,Uint8Array.from(csvBytes)),`map same-path CSV for ${id}`);
        all[key] = runCase(world,row);
      } catch (e) {
        row.byPair[key] = {status:'failed',failure:String(e?.stack??e)};
        record.failures.push(`${id}/${key}: ${e}`);
      }
    }
    row.comparison = compare(all.old,all.candidate);
  }

  stage = 'same-world CSV and recovery invariants';
  for (const key of ['old','candidate']) {
    try {
      const [a,b,c] = ['curve','curve-updated','curve-restored'].map(id=>artifacts[id][key]);
      assert(a?.svg && b?.svg && c?.svg,'missing CSV step render');
      const changedPathIndices = Array.from({length:Math.max(a.paths.length,b.paths.length)},(_,i)=>i).filter(i=>a.paths[i]!==b.paths[i]);
      const checks = record.csvByPair[key] = {changedPathIndices,changedPaths:changedPathIndices.map(i=>({index:i,before:a.tags[i],edited:b.tags[i]})),
        editChangesSvg:!a.svg.equals(b.svg),restore:compare(a,c)};
      assert.equal(a.paths.length,b.paths.length,'CSV edit should not add or remove paths');
      assert(changedPathIndices.length===1 && checks.editChangesSvg,'CSV edit must change exactly the plot path and the SVG bytes');
      const [j] = changedPathIndices;
      const tracePoints = (tag,d) => {
        assert.match(tag,/\bclass="typst-shape".*\bfill="none"\s+stroke="#[0-9a-f]{6}"/i,'changed path is an unfilled stroked plot trace');
        const pattern = /^M 0 0 M ([\d.]+) ([\d.]+) L ([\d.]+) ([\d.]+) L ([\d.]+) ([\d.]+) L ([\d.]+) ([\d.]+) $/;
        const points = d.match(pattern)?.slice(1).map(Number);
        assert(points?.length===8 && points.every(Number.isFinite),'expected four finite trace points');
        return {x:points.filter((_,i)=>i%2===0),y:points.filter((_,i)=>i%2===1)};
      };
      const before = tracePoints(a.tags[j],a.paths[j]);
      const edited = tracePoints(b.tags[j],b.paths[j]);
      checks.tracePoints = {before,edited};
      assert.deepEqual(edited.x,before.x,'same time coordinates');
      assert.notEqual(before.y[1],before.y[2],'middle points must have differing signal coordinates');
      assert.deepEqual(edited.y,[before.y[0],before.y[2],before.y[1],before.y[3]],'swap only the two middle signal coordinates');
      for (const f of ['svgExact','orderedPathDataExact','rendererPageExact','viewBoxExact','envelope','diagnosticsPresent','diagnosticsExact']) assert(checks.restore[f],`CSV restore ${f}`);
    } catch (e) { record.failures.push(`CSV/${key}: ${e}`); }
    try {
      const recovery = compare(artifacts['ordinary-before-package-failure'][key],artifacts['ordinary-after-package-failure'][key]);
      record.worlds[`${key}/missing-fletcher`].formulaRecovery = recovery;
      for (const f of ['svgExact','orderedPathDataExact','rendererPageExact','viewBoxExact','diagnosticsExact']) assert(recovery[f],`plain formula recovery ${f}`);
    } catch (e) { record.failures.push(`formula recovery/${key}: ${e}`); }
  }
} catch (e) { record.failures.push(`${stage}: ${e?.stack??e}`); }
finally {
  for (const engine of [...contexts,renderer].filter(Boolean)) {
    try { engine.free(); } catch (e) { record.failures.push(`dispose: ${e}`); }
  }
}
record.networkAttempts = networkAttempts;
record.renderedOrDiagnosticDifferences = record.cases.flatMap(({id,comparison})=>comparison?.paired
  ? Object.entries(comparison).filter(([name,v])=>v===false && !['vectorExact','registryLookupCountsExact'].includes(name)).map(([name])=>({id,check:name}))
  : []);
record.status = record.failures.length||networkAttempts||record.cases.length!==8||record.cases.some(row=>!row.comparison?.paired)
  ? 'partial' : record.renderedOrDiagnosticDifferences.length ? 'paired-difference' : 'measured';
save('matrix.json',JSON.stringify(record,null,2)+'\n');
console.log(JSON.stringify({status:record.status,initialized:record.initialized,networkAttempts,failures:record.failures,
  cases:record.cases.map(({id,comparison,byPair})=>({id,comparison,status:Object.fromEntries(Object.entries(byPair).map(([key,row])=>[key,row.status]))}))},null,2));
if (record.status!=='measured') process.exitCode=1;
