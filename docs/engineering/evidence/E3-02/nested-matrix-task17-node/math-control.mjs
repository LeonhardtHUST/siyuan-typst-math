import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { lstatSync, readFileSync, realpathSync } from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { fileURLToPath } from 'node:url';
import net from 'node:net';
import tls from 'node:tls';
import dns from 'node:dns';
import dgram from 'node:dgram';
import http from 'node:http';
import https from 'node:https';
import http2 from 'node:http2';

// Task-136 JS deny/count guards, installed before converter or compiler import.
let networkAttempts = 0;
const deny = () => { networkAttempts++; throw new Error('Network denied in local fixture'); };
globalThis.fetch = globalThis.WebSocket = deny;
net.connect = net.createConnection = net.Socket.prototype.connect = net.Server.prototype.listen = deny;
tls.connect = dgram.createSocket = http.request = http.get = https.request = https.get = http2.connect = deny;
for (const obj of [dns, dns.promises, dns.Resolver.prototype, dns.promises.Resolver.prototype]) {
  for (const key of Object.getOwnPropertyNames(obj)) {
    if (/^(lookup|resolve|reverse)/.test(key) && typeof obj[key] === 'function') obj[key] = deny;
  }
}
syncBuiltinESMExports();

const root = new URL('../../../../../', import.meta.url);
const compiler = 'tmp/e502-wasm-range-resume/artifact/pipeline/pkg/typst_ts_web_compiler';
const wasmName = 'typst_ts_web_compiler_bg.wasm';
const conv = 'src/features/conversion';
const pins = {
  esm: [`${compiler}.mjs`, '76ce52d377ece9a2f0c4db6da558f9115ef6215353a70419a84934d562136ff0'],
  wasm: [`${compiler}_bg.wasm`, '050b787fae0ee1212b83298cea284bad008a99e4fb39f91dd9f0214da937159f'],
  font: ['public/fonts/NewCMMath-Regular.otf', 'bfd2f9b22caacd41b8b29cfe3f6d72f976f221a65362e07eda35cbae863721b7'],
  forward: [`${conv}/typst-to-latex.ts`, 'f7bc73232f81c407bb4139bd50d1e63aca48f0cc37bae97183a02fea362c5924'],
  reverse: [`${conv}/latex-to-typst.ts`, '686c5b13134e40729553c3bdc6abba1e929dd2b2c758f67a995e862bb783d5f6'],
  subset: [`${conv}/subset.ts`, '9185031a7e992963d67077f0fd5ffd6cb4bb3f7515a34ae611fe93b227d23984'],
};
const url = key => new URL(pins[key][0], root);
const node = {
  version: 'v24.22.3', path: '/root/.local/share/vite-plus/js_runtime/node/24.22.3/bin/node',
  sha256: 'a7ec1b37e6ff9d187e4198c5b6df9a4eb1c74dd31804fb3bac55cc4ceca1ac01',
};
assert.equal(process.platform, 'linux');
assert.equal(process.version, node.version);
assert.equal(process.execPath, node.path); // Executable bytes checked before launch.
assert.deepEqual({ ...process.env }, { TZ: 'UTC', LC_ALL: 'C' });
const allowed = [fileURLToPath(import.meta.url), ...Object.keys(pins).map(key => fileURLToPath(url(key)))];
assert.deepEqual([...process.execArgv].sort(), ['--permission', ...allowed.map(path => `--allow-fs-read=${path}`)].sort());
assert(process.permission && !process.permission.has('fs.write') && !process.permission.has('child'));
assert(allowed.every(path => process.permission.has('fs.read', path) && !process.permission.has('fs.write', path)));
assert(!process.permission.has('fs.read', '/etc/passwd'));

const stamp = bytes => ({ bytes: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex') });
const inputs = {};
function verify(key) {
  const path = fileURLToPath(url(key));
  assert(lstatSync(path).isFile() && realpathSync.native(path) === path, `Not the exact regular file: ${path}`);
  const data = readFileSync(path);
  inputs[key] = { path: pins[key][0], ...stamp(data) };
  assert.equal(inputs[key].sha256, pins[key][1], `Wrong SHA-256: ${path}`);
  return data;
}
verify('esm');
const wasm = verify('wasm');
const font = verify('font');
assert.equal(font.length, 1150844);
for (const key of ['forward', 'reverse', 'subset']) verify(key);
const glue = await import(url('esm').href);
await assert.rejects(glue.default(), { message: `Cannot import wasm module without importer: ${wasmName} ${url('esm').href}` });
let importerCalls = 0;
glue.setImportWasmModule((name, from) => {
  importerCalls++;
  assert.equal(name, wasmName);
  assert.equal(from, url('esm').href);
  return wasm;
});
const instance = await glue.default();
assert.equal(await glue.default(), instance);
assert.equal(importerCalls, 1);
assert.equal(glue.TypstCompiler.prototype.compile.length, 4);

const fixtures = [
  {
    id: 'outer-square', original: 'mat(delim: "[", mat(1,2;3,4),5;6,7)',
    latex: String.raw`\begin{bmatrix} \begin{pmatrix} 1 & 2 \\ 3 & 4 \end{pmatrix} & 5 \\ 6 & 7 \end{bmatrix}`,
    roundtrip: 'mat(delim: "[", mat(1, 2; 3, 4), 5; 6, 7)',
  },
  {
    id: 'inner-square', original: 'mat(mat(delim: "[", a, b; c, d), e; f, g)',
    latex: String.raw`\begin{pmatrix} \begin{bmatrix} a & b \\ c & d \end{bmatrix} & e \\ f & g \end{pmatrix}`,
    roundtrip: 'mat(mat(delim: "[", a, b; c, d), e; f, g)',
  },
];
const wrap = body => `#set document(date: none)\n#show math.equation: set text(font: "New Computer Modern Math", fallback: false)\n\n$ ${body} $\n`;
const format = 'vector', diagnosticsFormat = 3;
async function compile(path, body) {
  assert.equal(networkAttempts, 0);
  const document = wrap(body);
  const source = stamp(Buffer.from(document));
  const builder = new glue.TypstCompilerBuilder();
  await builder.add_raw_font(new Uint8Array(font));
  const c = await builder.build(); // Fresh compiler world for each exact endpoint, including the gate.
  try {
    assert.equal(c.add_source(path, document), true);
    let response;
    try { response = c.compile(path, undefined, format, diagnosticsFormat); }
    catch (error) { return { path, source, accepted: false, thrown: String(error) }; }
    const diagnostics = response?.diagnostics ?? null;
    const bytes = response?.result;
    const vector = Object.getPrototypeOf(bytes ?? {}) === Uint8Array.prototype ? stamp(bytes) : null;
    const accepted = vector?.bytes > 0 && (diagnostics === null ||
      (Array.isArray(diagnostics) && !diagnostics.some(d => d.severity === 'error')));
    return { path, source, accepted, keys: Object.keys(response ?? {}), diagnostics, vector };
  } finally { c.free(); }
}
const observation = outcome => outcome.status === 'converted'
  ? { status: outcome.status, source: outcome.source, notes: outcome.notes.map(n => n.id) }
  : { status: outcome.status, reason: outcome.reason, position: outcome.position };

const body = 'x^2 + 1';
const positive = { body, ...await compile('/positive-control.typ', body) };
const positiveGatePassed = positive.accepted && networkAttempts === 0;
const results = [];
if (positiveGatePassed) {
  const { convertTypstToLatex } = await import(url('forward').href);
  const { convertLatexToTypst } = await import(url('reverse').href);
  for (const f of fixtures) {
    const forward = observation(convertTypstToLatex(f.original));
    const reverse = forward.status === 'converted' ? observation(convertLatexToTypst(forward.source)) : null;
    const compileOriginal = await compile(`/${f.id}-original.typ`, f.original);
    const compileRoundtrip = reverse?.status === 'converted' ? await compile(`/${f.id}-roundtrip.typ`, reverse.source) : null;
    results.push({
      id: f.id, original: f.original, expectedLatex: f.latex, expectedRoundtrip: f.roundtrip,
      forward, reverse,
      exactLatex: forward.status === 'converted' && forward.source === f.latex,
      exactRoundtrip: reverse?.status === 'converted' && reverse.source === f.roundtrip,
      noConversionNotes: forward.notes?.length === 0 && reverse?.notes?.length === 0,
      compileOriginal, compileRoundtrip,
    });
  }
}
const pass = positiveGatePassed && networkAttempts === 0 && results.length === fixtures.length &&
  results.every(r => r.exactLatex && r.exactRoundtrip && r.noConversionNotes &&
    r.compileOriginal.accepted && r.compileRoundtrip?.accepted);
console.log(JSON.stringify({
  taskId: 'E3-02/task-147', candidate: 'task-17', pass, node, inputs, importerCalls,
  scope: { jsGuardedNetworkAttempts: networkAttempts, osNetworkIsolationEstablished: false,
    freshCompilerPerEndpoint: true, format, diagnosticsFormat, documentTemplate: wrap('<body>'),
    artifactFilesWrittenByRunner: 0, vectorParityRequired: false, renderEquivalenceTested: false },
  positiveGatePassed, positive, results,
}, null, 2));
assert.equal(positiveGatePassed, true, 'Positive math control did not produce a vector with the pinned font');
assert.equal(pass, true, 'See conversion/compile evidence on stdout');
