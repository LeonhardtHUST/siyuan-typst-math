import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { syncBuiltinESMExports } from 'node:module';
import net from 'node:net';
import tls from 'node:tls';
import dns from 'node:dns';
import dnsPromises from 'node:dns/promises';
import dgram from 'node:dgram';
import http from 'node:http';
import https from 'node:https';
import http2 from 'node:http2';

const [block, side] = process.argv.slice(2);
const report = { block: Number(block), side, node: process.version, pid: process.pid, networkAttempts: {}, files: {}, phasesMs: {}, memory: [], cases: [] };
function blockNetwork(obj, label, keys) {
  for (const key of keys) if (typeof obj[key] === 'function') {
    obj[key] = function denied() {
      const endpoint = `${label}.${key}`;
      report.networkAttempts[endpoint] = (report.networkAttempts[endpoint] ?? 0) + 1;
      throw new Error(`Network denied at ${endpoint}`);
    };
  }
}
blockNetwork(globalThis, 'globalThis', ['fetch', 'WebSocket', 'EventSource']);
blockNetwork(net, 'net', ['connect', 'createConnection', 'createServer']);
blockNetwork(net.Socket.prototype, 'net.Socket', ['connect']);
blockNetwork(net.Server.prototype, 'net.Server', ['listen']);
blockNetwork(tls, 'tls', ['connect', 'createServer', 'TLSSocket']);
blockNetwork(dgram, 'dgram', ['createSocket', 'Socket']);
blockNetwork(http, 'http', ['request', 'get', 'createServer', 'ClientRequest']);
blockNetwork(https, 'https', ['request', 'get', 'createServer']);
blockNetwork(http2, 'http2', ['connect', 'createServer', 'createSecureServer']);
for (const [obj, label] of [[dns, 'dns'], [dnsPromises, 'dns.promises'], [dns.Resolver.prototype, 'dns.Resolver'], [dnsPromises.Resolver.prototype, 'dns.promises.Resolver']]) {
  blockNetwork(obj, label, Object.getOwnPropertyNames(obj).filter(k => /^(lookup|resolve|reverse)/.test(k)));
}
syncBuiltinESMExports();

const NativeDate = Date;
const clock = NativeDate.parse('2025-01-02T03:04:05.000Z');
const fixedNow = () => clock;
globalThis.Date = new Proxy(NativeDate, {
  apply: () => new NativeDate(clock).toString(),
  construct: (target, args, newTarget) => Reflect.construct(target, args.length ? args : [clock], newTarget),
  get: (target, key, receiver) => key === 'now' ? fixedNow : Reflect.get(target, key, receiver),
});

const repo = new URL('../../', import.meta.url);
const url = path => new URL(path, repo);
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const scope = 'node_modules/@myriaddreamin';
const cName = 'typst_ts_web_compiler';
const rName = 'typst_ts_renderer';
const candidate = 'tmp/e502-wasm-range-resume/artifact/pipeline/pkg';
const pins = {
  old: { glue: [`${scope}/typst-ts-web-compiler/pkg/${cName}.mjs`, '13873a6012252c5363ad2dacf1790d0b542eec3d2752917cc9e4ff8b4859fb25'], wasm: [`public/wasm/${cName}_bg.wasm`, '4c99d98b4dbee8b924811c0ee6acc8dc9e1199881d412c2890eb7fa2ab8b2295'] },
  new: { glue: [`${candidate}/${cName}.mjs`, '76ce52d377ece9a2f0c4db6da558f9115ef6215353a70419a84934d562136ff0'], wasm: [`${candidate}/${cName}_bg.wasm`, '050b787fae0ee1212b83298cea284bad008a99e4fb39f91dd9f0214da937159f'] },
  renderer: { glue: [`${scope}/typst-ts-renderer/pkg/${rName}.mjs`, 'd63f94417c70a038b12202c099aa6be40b755c260b7ed1a11b7ec60cfaa2ec29'], wasm: [`public/wasm/${rName}_bg.wasm`, '7b0ec2183bb6a68d830b169d71febf8c501c320d5a4d90944211b309ec224aa2'] },
};
const priorPath = 'docs/engineering/evidence/E3-08/compiler-parity-20261203/audit2-matrix.json';
const assetPath = 'scripts/assets-lock.json';
const receiptPath = 'docs/engineering/evidence/E5-02/wasm-range-abi-20261203/build/outputs.sha256';
const sources = {
  math: '\n#set page(height: auto, width: auto, margin: 0pt)\n#set text(size: 13pt)\n#set text(font: ("Libertinus Serif", "Noto Serif CJK SC"))\n#show math.text: set text(font: ("Libertinus Serif", "Noto Serif CJK SC"))\n\n$ integral_0^1 x^2 dif x + frac(1, 2) $\n',
  'whole-pdf': '#set document(date: datetime(year: 2025, month: 1, day: 2, hour: 3, minute: 4, second: 5))\n#set page(width: 144pt, height: 96pt, margin: 8pt)\n#set text(font: "Libertinus Serif")\nFirst page\n#pagebreak()\nSecond page\n',
};

let stage = 'configuration';
let compilerMemory, rendererMemory;
function checkpoint(phase) {
  report.memory.push({ phase, rssBytes: process.memoryUsage.rss(), compilerWasmBytes: compilerMemory?.buffer.byteLength ?? null, rendererWasmBytes: rendererMemory?.buffer.byteLength ?? null });
}
function readHash(path, sha256, size) {
  const u = url(path);
  assert.equal(realpathSync(u), fileURLToPath(u), `noncanonical path: ${path}`);
  const start = performance.now();
  const bytes = readFileSync(u);
  const readMs = performance.now() - start;
  const hashStart = performance.now();
  const digest = sha(bytes);
  const hashMs = performance.now() - hashStart;
  report.files[path] = { bytes: bytes.length, sha256: digest, readMs, hashMs };
  if (sha256 !== undefined) assert.equal(digest, sha256, `hash: ${path}`);
  if (size !== undefined) assert.equal(bytes.length, size, `size: ${path}`);
  return bytes;
}
async function init(pin, bytes, label) {
  let start = performance.now();
  const g = await import(url(pin.glue[0]).href);
  report.phasesMs[`${label}Import`] = performance.now() - start;
  start = performance.now();
  const exports = await g.default({ module_or_path: bytes });
  report.phasesMs[`${label}WasmInit`] = performance.now() - start;
  assert(exports.memory instanceof WebAssembly.Memory);
  return [g, exports.memory];
}
const matches = (data, expected, message) => {
  const actual = { bytes: Buffer.byteLength(data), sha256: sha(data) };
  assert.deepEqual(actual, expected, message);
  return actual;
};

function runCase(c, r, prior, pass) {
  const row = { id: prior.id, pass };
  report.cases.push(row);
  const math = prior.id === 'math';
  const expected = prior.byPair[side];
  assert(c.add_source(prior.path, sources[prior.id]));
  try {
    let start = performance.now();
    const result = c.compile(prior.path, undefined, math ? 'vector' : 'pdf', 3);
    row.compileMs = performance.now() - start;
    assert.deepEqual(Object.keys(result).sort(), expected.envelope);
    assert.deepEqual(result.diagnostics ?? [], []);
    const artifact = result.result;
    assert(artifact instanceof Uint8Array);
    if (math) {
      start = performance.now();
      const s = r.create_session();
      let svg;
      try {
        r.manipulate_data(s, 'reset', artifact);
        svg = r.svg_data(s, undefined);
      } finally { s.free(); }
      row.renderMs = performance.now() - start;
      row.compileRenderMs = row.compileMs + row.renderMs;
      row.svg = matches(svg, expected.svg, 'SVG bytes');
    }
    // Task-56's raw vector is a first-call pin, not a warm-cache invariant.
    // The task-56 rendered SVG remains a hard pin on every call.
    row.result = { bytes: artifact.length, sha256: sha(artifact) };
    row.matchesTask56FirstResult = row.result.bytes === expected.result.bytes && row.result.sha256 === expected.result.sha256;
    if (!math || pass === 0) assert.deepEqual(row.result, expected.result, math ? 'side-specific first vector bytes' : 'fixed PDF bytes');
  } finally { c.unmap_shadow(prior.path); }
}

let c, r;
try {
  assert.equal(process.version, 'v24.22.3');
  assert.match(block, /^0[1-6]$/);
  assert(['old', 'new'].includes(side));
  assert(process.permission && !process.permission.has('fs.write') && !process.permission.has('fs.write', import.meta.dirname));
  assert.equal(process.env.TZ, 'UTC');
  assert.equal(new Date().toISOString(), '2025-01-02T03:04:05.000Z');
  assert.equal(new Date().getTimezoneOffset(), 0);
  assert.equal(Date.now(), clock);
  report.fixedClock = new Date().toISOString();
  checkpoint('start');

  stage = 'input verification';
  const manifest = JSON.parse(readHash(assetPath, '7bd00476e0c7cba49e179546391a433f4ef5b11186bb4005bbbb04da7386a232'));
  assert.equal(manifest.assets.length, 25);
  for (const key of ['old', 'renderer']) {
    const [path, digest] = pins[key].wasm;
    assert.equal(manifest.assets.find(a => 'public/' + a.path === path).sha256, digest);
  }
  const receipt = readHash(receiptPath).toString('utf8');
  for (const [path, digest] of Object.values(pins.new)) {
    assert(receipt.split('\n').some(line => line === `${digest}  ${fileURLToPath(url(path))}`), `receipt ${path}`);
  }
  const prior = JSON.parse(readHash(priorPath, 'd5907eea65c1624e99c652be5af7aa5e5db2890fb4ff3df7ebca158c6b9b7964'));
  const fixtures = Object.entries(sources).map(([id, src]) => {
    const expected = prior.cases.find(c => c.id === id);
    assert(expected.equal.svg || (id === 'whole-pdf' && expected.equal.result));
    assert(matches(src, expected.source, 'source bytes'));
    return expected;
  });
  report.corpus = fixtures.map(({ id, path, source }) => ({ id, path, source }));

  const compPin = pins[side], rendPin = pins.renderer;
  readHash(...compPin.glue);
  let compilerBytes = readHash(...compPin.wasm);
  readHash(...rendPin.glue);
  let rendererBytes = readHash(...rendPin.wasm);
  const fontList = manifest.assets.filter(a => a.path.startsWith('fonts/')).map(({ path, size, sha256 }) => ({ path, size, sha256 }));
  assert.equal(fontList.length, 23);
  assert.equal(sha(JSON.stringify(fontList)), '3904ca202be78e6cfa9aa76a84a1a6a378de9f13ac49ca77ad70917a3564a2c9');
  report.fonts = fontList;
  report.fontOrderSha256 = sha(JSON.stringify(fontList));
  let fonts = fontList.map(a => readHash('public/' + a.path, a.sha256, a.size));
  for (const [group, selected] of Object.entries({ inputs: [...Object.values(compPin), ...Object.values(rendPin)].map(p => p[0]).concat(fontList.map(f => 'public/' + f.path)), evidence: [assetPath, priorPath, receiptPath] })) {
    for (const metric of ['bytes', 'readMs', 'hashMs']) report[`${group}_${metric}`] = selected.reduce((acc, f) => acc + report.files[f][metric], 0);
  }
  checkpoint('inputs-verified');

  stage = 'process-cold engine init';
  const initStart = performance.now();
  let cg, rg;
  [cg, compilerMemory] = await init(compPin, compilerBytes, 'compiler');
  compilerBytes = null;
  checkpoint('compiler-wasm-initialized');
  let start = performance.now();
  const cb = new cg.TypstCompilerBuilder();
  for (const bytes of fonts) await cb.add_raw_font(new Uint8Array(bytes));
  report.phasesMs.fontRegistration = performance.now() - start;
  fonts = null;
  start = performance.now();
  c = await cb.build();
  report.phasesMs.compilerBuild = performance.now() - start;
  // build consumes the builder in the pinned glue.
  report.phasesMs.compilerInitTotal = performance.now() - initStart;
  checkpoint('compiler-built');
  start = performance.now();
  const rendererStart = start;
  [rg, rendererMemory] = await init(rendPin, rendererBytes, 'renderer');
  rendererBytes = null;
  start = performance.now();
  r = await new rg.TypstRendererBuilder().build();
  report.phasesMs.rendererBuild = performance.now() - start;
  report.phasesMs.rendererInitTotal = performance.now() - rendererStart;
  report.phasesMs.engineInitTotal = performance.now() - initStart;
  checkpoint('renderer-built');

  stage = 'corpus work and correctness';
  for (let pass = 0; pass < 16; pass++) {
    for (const fixture of fixtures) {
      runCase(c, r, fixture, pass);
      checkpoint(`${pass}:${fixture.id}`);
    }
  }
  assert.equal(Object.keys(report.networkAttempts).length, 0);
} catch (e) {
  report.failure = { stage, error: String(e?.stack ?? e) };
  process.exitCode = 1;
} finally {
  r?.free();
  c?.free();
  checkpoint('end');
  report.maxRssKiB = process.resourceUsage().maxRSS;
  report.elapsedSinceNodeStartMs = performance.now();
  console.log(JSON.stringify(report));
}
