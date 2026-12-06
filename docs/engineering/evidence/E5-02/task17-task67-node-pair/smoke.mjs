import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { lstatSync, readFileSync, realpathSync } from 'node:fs';
import { isDeepStrictEqual } from 'node:util';
import { syncBuiltinESMExports } from 'node:module';
import { fileURLToPath } from 'node:url';
import net from 'node:net';
import tls from 'node:tls';
import dns from 'node:dns';
import dgram from 'node:dgram';
import http from 'node:http';
import https from 'node:https';
import http2 from 'node:http2';

// Same JS-level deny/count guards as the independent smoke. Not OS network isolation.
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
assert.equal(process.platform, 'linux');
assert.equal(process.version, 'v24.22.3');
assert(process.permission && !process.permission.has('fs.write') && !process.permission.has('child'));

const root = new URL('../../../../../', import.meta.url);
const intervals = [['1', 2, /must be a JS number/], [1.5, 2, /positive u32 integer/],
  [1, 2 ** 32, /positive u32 integer/], [3, 2, /first must not exceed last/], [1, 4, /last page exceeds/]];
const node = { version: process.version, path: process.execPath,
  sha256: 'a7ec1b37e6ff9d187e4198c5b6df9a4eb1c74dd31804fb3bac55cc4ceca1ac01' };
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const stamp = bytes => ({ size: bytes.length, sha256: sha(bytes) });
function verify(url, expected) {
  const path = fileURLToPath(url);
  assert(lstatSync(path).isFile() && realpathSync.native(path) === path, `Not the exact regular file: ${path}`);
  const bytes = readFileSync(path);
  assert.equal(sha(bytes), expected, `Wrong SHA-256: ${path}`);
  return bytes;
}
const fontPath = 'tmp/e502-wasm-range-resume/archives/source/typst.ts-6b489ea8-corresponding-source/vendor/typst-dev-assets-0.13.0/files/fonts/NotoSerifCJKsc-Regular.otf';
const font = verify(new URL(fontPath, root), '9ccb922287f4b4a941ace82321ee6e1ff6340eb53f1c13b0e6285a117d1b0057');
const glueSha = '76ce52d377ece9a2f0c4db6da558f9115ef6215353a70419a84934d562136ff0';
const wasmName = 'typst_ts_web_compiler_bg.wasm';
const pairs = [
  ['task-17', 'e502-wasm-range-resume', '050b787fae0ee1212b83298cea284bad008a99e4fb39f91dd9f0214da937159f'],
  ['task-67', 'e502-matching-source-rebuild', '2b8e938329fd30ba21273a34803b835928c67df65c783032b93c42b500db209a'],
].map(([id, dir, hash]) => {
  const base = `tmp/${dir}/artifact/pipeline/pkg/`;
  const mjsPath = `${base}typst_ts_web_compiler.mjs`, wasmPath = `${base}${wasmName}`;
  const url = new URL(mjsPath, root);
  const esm = verify(url, glueSha);
  const wasm = verify(new URL(wasmPath, root), hash);
  return { id, url, wasm, inputs: { esm: { path: mjsPath, ...stamp(esm) },
    wasm: { path: wasmPath, ...stamp(wasm) } } };
});
assert.notEqual(pairs[0].url.href, pairs[1].url.href);

const path = '/independent.typ';
const source = '#let p = path\n#set text(font: "Noto Serif CJK SC")\n#set document(title: "Independent E502", date: none)\n#page(width: 201pt, height: 301pt)[Omitted One]\n#page(width: 202pt, height: 302pt)[Retained Two]\n#page(width: 203pt, height: 303pt)[Retained Three]\n';
const brokenPath = '/broken.typ', broken = '#let broken = (\n';
const warning = 'the `path` function is deprecated, use `curve` instead';
const compact = [`${path}:1:10: warning: ${warning}`];
const structured = [{ package: '', path, range: '0:9-0:13', severity: 'warning', message: warning }];
const error = [{ package: '', path: brokenPath, range: '0:14-0:15', severity: 'error', message: 'unclosed delimiter' }];
const kind = v => v === null ? 'null' : typeof v === 'object' ? Object.getPrototypeOf(v)?.constructor?.name : typeof v;
function observe(fn) {
  let value;
  try { value = fn(); } catch (e) {
    assert.equal(networkAttempts, 0);
    return { meta: { outcome: 'throw', class: kind(e), trace: typeof e === 'string' ? e : String(e) } };
  }
  const raw = Object.getPrototypeOf(value ?? {}) === Uint8Array.prototype;
  const envelope = !raw && kind(value) === 'Object';
  const bytes = raw ? value : envelope ? value.result : undefined;
  // Copy the returned bytes before invoking the compiler again.
  const pdf = Object.getPrototypeOf(bytes ?? {}) === Uint8Array.prototype ? Buffer.from(bytes) : undefined;
  const meta = { outcome: 'return', class: kind(value), ...(envelope ? { keys: Object.keys(value),
    resultClass: kind(bytes), diagnostics: value.diagnostics } : !raw ? { value } : {}) };
  return { meta, pdf };
}
const magic = obs => obs.pdf?.subarray(0, 5).toString() === '%PDF-';
const samePdf = (a, b) => !!a.pdf && !!b.pdf && a.pdf.equals(b.pdf);

async function run({ url, wasm }) {
  const glue = await import(url.href); // Direct pinned ESM; no shim or companion import.
  await assert.rejects(glue.default(), { message: `Cannot import wasm module without importer: ${wasmName} ${url.href}` });
  let importerCalls = 0;
  glue.setImportWasmModule((name, from) => {
    importerCalls++;
    assert.equal(name, wasmName);
    assert.equal(from, url.href);
    return wasm;
  });
  const instance = await glue.default();
  assert.equal(await glue.default(), instance);
  assert.equal(importerCalls, 1);
  const arities = [glue.TypstCompiler.prototype.compile.length, glue.TypstCompiler.prototype.compile_pdf_range.length,
    instance.typstcompiler_compile_pdf_range.length];
  assert.deepEqual(arities, [4, 5, 9]);
  const builder = new glue.TypstCompilerBuilder();
  await builder.add_raw_font(new Uint8Array(font));
  const c = await builder.build();
  try {
    assert.equal(c.add_source(path, source), true);
    const full = mode => observe(() => c.compile(path, undefined, 'pdf', mode));
    const range = (first, last, mode, inputs) => observe(() => c.compile_pdf_range(path, inputs, first, last, mode));
    const observations = { full: full(0), subset: range(2, 3, 0), fullRange: range(1, 3, 0, null) };
    const checks = {
      rawPdfs: Object.values(observations).every(o => magic(o) && o.meta.class === 'Uint8Array'),
      fullMatchesFullRange: samePdf(observations.full, observations.fullRange),
      subsetDiffersFromFull: !!observations.subset.pdf && !samePdf(observations.full, observations.subset),
    };
    for (const [mode, diagnostics] of [[1, undefined], [2, compact], [3, structured], [4, compact]]) {
      for (const [name, o] of [['full', full(mode)], ['subset', range(2, 3, mode)]]) {
        const label = `${name}.mode${mode}`;
        checks[label] = samePdf(o, observations[name]) && o.meta.class === 'Object' &&
          isDeepStrictEqual(o.meta.keys, mode === 1 ? ['result'] : ['diagnostics', 'result']) &&
          isDeepStrictEqual(o.meta.diagnostics, diagnostics);
        observations[label] = o;
      }
    }
    for (const [i, [first, last, expected]] of intervals.entries()) {
      const label = `rejection.${i + 1}`;
      const o = observations[label] = range(first, last, 3);
      checks[label] = o.meta.outcome === 'throw' && o.meta.class === 'string' && expected.test(o.meta.trace);
    }
    assert.equal(c.add_source(brokenPath, broken), true);
    const o = observations.diagnostic = observe(() => c.compile_pdf_range(brokenPath, undefined, 1, 1, 3));
    checks.diagnostic = o.meta.outcome === 'return' && o.meta.class === 'Object' &&
      isDeepStrictEqual(o.meta.keys, ['diagnostics']) && isDeepStrictEqual(o.meta.diagnostics, error);
    assert.equal(networkAttempts, 0);
    return { instance, init: { importerCalls, arities, missingImporterRejected: true, cached: true }, observations, checks };
  } finally { c.free(); }
}

function compare(a, b, describe = stamp) {
  const equal = a === undefined || b === undefined ? a === b : a.equals(b);
  const view = v => v === undefined ? null : describe(v);
  return equal ? { equal, both: view(a) } : { equal, task17: view(a), task67: view(b) };
}
const [a, b] = [await run(pairs[0]), await run(pairs[1])];
assert.notEqual(a.instance, b.instance);
assert.notEqual(a.instance.memory, b.instance.memory);
assert.equal(networkAttempts, 0);
const results = Object.fromEntries(Object.entries(a.observations).map(([label, left]) => {
  const right = b.observations[label];
  const encode = o => Buffer.from(JSON.stringify(o.meta));
  return [label, {
    response: compare(encode(left), encode(right), bytes => ({ ...stamp(bytes), ...JSON.parse(bytes) })),
    ...(left.pdf || right.pdf ? { pdf: compare(left.pdf, right.pdf) } : {}),
  }];
}));
const pass = [...Object.values(a.checks), ...Object.values(b.checks)].every(Boolean) &&
  Object.values(results).every(o => o.response.equal && (!o.pdf || o.pdf.equal));
console.log(JSON.stringify({ taskId: 'E5-02/task-136', pass, node,
  scope: { platform: process.platform, noDocumentDate: true, jsGuardedNetworkAttempts: networkAttempts,
    osNetworkIsolationEstablishedByRunner: false, pdfFilesWritten: 0, importedCompanions: [] },
  fixture: { font: { path: fontPath, ...stamp(font) }, source: { path, ...stamp(Buffer.from(source)) },
    broken: { path: brokenPath, ...stamp(Buffer.from(broken)) }, rejectionInputs: intervals.map(i => i.slice(0, 2)) },
  pairs: pairs.map(({ id, url, inputs }, i) => ({ id, url: url.href, inputs, init: [a, b][i].init,
    checks: [a, b][i].checks })), separateInstancesAndMemory: true, results,
}, null, 2));
if (!pass) process.exitCode = 1;
