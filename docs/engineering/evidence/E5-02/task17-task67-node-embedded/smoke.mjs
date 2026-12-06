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

// Same JS-level deny/count guards as task-136; not OS network isolation.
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
assert.equal(process.execPath, '/root/.local/share/vite-plus/js_runtime/node/24.22.3/bin/node');
assert(process.permission && !process.permission.has('fs.write') && !process.permission.has('child'));

const root = new URL('../../../../../', import.meta.url);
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

const path = '/embedded-probe.typ';
const filename = 'e502-task137-fixture.txt';
const payload = Buffer.from('task-137 synthetic ASCII attachment\n', 'ascii');
const header = '#set text(font: "Noto Serif CJK SC")\n#set document(title: "Task 137 attachment probe", date: none)\n';
const page1 = '#page(width: 201pt, height: 301pt)[Page One]\n';
const page2 = '#page(width: 202pt, height: 302pt)[Page Two';
const source = `${header}${page1}${page2}\n#pdf.embed("${filename}")\n]\n`;
const plain = `${header}${page1}${page2}\n]\n`;
const guard = 'PDF range export does not support embedded files';
// The ABI throws a stringified SourceDiagnostic, not just its message. Pin the
// entire shape and exact message; retain the fixture-specific numeric span verbatim.
const guardTrace = /^\[SourceDiagnostic \{ severity: Error, span: Span\(\d+\), message: "([^"]+)", trace: \[\], hints: \[\] \}\]$/;
const intervals = [[1, 1], [2, 2], [1, 2]];
const modes = [0, 3];
const kind = v => v === null ? 'null' : typeof v === 'object' ? Object.getPrototypeOf(v)?.constructor?.name : typeof v;

// Byte-marker readback only: no PDF object/stream traversal or payload extraction.
function markers(pdf) {
  const text = pdf.toString('latin1');
  return {
    embeddedFilesName: [...text.matchAll(/\/EmbeddedFiles\b/g)].length,
    embeddedFileType: [...text.matchAll(/\/Type\s+\/EmbeddedFile\b/g)].length,
    filespecType: [...text.matchAll(/\/Type\s+\/Filespec\b/g)].length,
    literalFixtureFilename: text.split(filename).length - 1,
    pageType: [...text.matchAll(/\/Type\s+\/Page\b/g)].length,
  };
}
function observe(fn) {
  let value;
  try { value = fn(); } catch (e) {
    if (networkAttempts || e?.code === 'ERR_ACCESS_DENIED') throw e;
    return { meta: { outcome: 'throw', class: kind(e), trace: typeof e === 'string' ? e : String(e), pdf: null } };
  }
  assert.equal(networkAttempts, 0);
  const envelope = kind(value) === 'Object';
  const bytes = envelope ? value.result : value;
  // Copy only the in-memory bytes before any further compiler call.
  const pdf = Object.getPrototypeOf(bytes ?? {}) === Uint8Array.prototype ? Buffer.from(bytes) : undefined;
  return { pdf, meta: { outcome: 'return', class: kind(value), ...(envelope ? { keys: Object.keys(value),
    resultClass: kind(bytes), diagnostics: value.diagnostics } : {}),
    pdf: pdf ? { ...stamp(pdf), magic: pdf.subarray(0, 5).toString() === '%PDF-', markers: markers(pdf) } : null } };
}
const samePdf = (a, b) => !!a.pdf && !!b.pdf && a.pdf.equals(b.pdf);
const validPdf = (o, mode, pages, embedded) => {
  const pdf = o.meta.pdf;
  if (!pdf?.magic || pdf.markers.pageType !== pages) return false;
  const { pageType, ...attachmentMarkers } = pdf.markers;
  return Object.values(attachmentMarkers).every(count => embedded ? count > 0 : count === 0) &&
    (mode === 0 ? o.meta.class === 'Uint8Array' : o.meta.class === 'Object' && o.meta.resultClass === 'Uint8Array' &&
      (o.meta.diagnostics === undefined || (Array.isArray(o.meta.diagnostics) && o.meta.diagnostics.length === 0)));
};

async function run({ url, wasm }) {
  const glue = await import(url.href);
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
    c.map_shadow(`/${filename}`, new Uint8Array(payload));
    assert.equal(c.add_source(path, source), true);
    const full = () => observe(() => c.compile(path, undefined, 'pdf', 0));
    const range = (first, last, mode) => observe(() => c.compile_pdf_range(path, undefined, first, last, mode));
    const attached = full();
    const ranges = () => intervals.map(([first, last]) => modes.map(mode => range(first, last, mode)));
    const refusal = ranges();
    // Replace the exact same current source in the same compiler; leave the in-memory payload mapped.
    assert.equal(c.add_source(path, plain), true);
    const plainFull = full();
    const plainRanges = ranges();
    const checks = {
      attachedFull: validPdf(attached, 0, 2, true),
      allRangesThrowExactGuardWithoutPdf: refusal.flat().every(({ meta }) =>
        meta.outcome === 'throw' && meta.class === 'string' && guardTrace.exec(meta.trace)?.[1] === guard &&
        meta.trace === refusal[0][0].meta.trace && meta.pdf === null),
      plainFull: validPdf(plainFull, 0, 2, false),
      plainRanges: plainRanges.every((row, i) => row.every((o, j) =>
        validPdf(o, modes[j], intervals[i][1] - intervals[i][0] + 1, false))),
      plainModeByteParity: plainRanges.every(([raw, structured]) => samePdf(raw, structured)),
      plainFullEqualsAllPages: samePdf(plainFull, plainRanges[2][0]),
      plainSingletonsDiffer: !!plainRanges[0][0].pdf && !!plainRanges[1][0].pdf && !samePdf(plainRanges[0][0], plainRanges[1][0]),
    };
    return { instance, init: { importerCalls, arities, missingImporterRejected: true, cached: true },
      checks, attached, plainFull, refusal, plainRanges };
  } finally { c.free(); }
}

const [a, b] = [await run(pairs[0]), await run(pairs[1])];
assert.notEqual(a.instance, b.instance);
assert.notEqual(a.instance.memory, b.instance.memory);
assert.equal(networkAttempts, 0);
const compare = (document, interval, mode, left, right) => {
  const equal = JSON.stringify(left.meta) === JSON.stringify(right.meta) &&
    (left.pdf || right.pdf ? samePdf(left, right) : true);
  return { document, interval, mode, equal, ...(equal ? { both: left.meta } : { task17: left.meta, task67: right.meta }) };
};
const compareRanges = (document, left, right) => intervals.flatMap((interval, i) =>
  modes.map((mode, j) => compare(document, interval, mode, left[i][j], right[i][j])));
const cases = [compare('attached', null, 0, a.attached, b.attached),
  ...compareRanges('attached', a.refusal, b.refusal), compare('plain', null, 0, a.plainFull, b.plainFull),
  ...compareRanges('plain', a.plainRanges, b.plainRanges)];
const crossPairExact = cases.every(o => o.equal);
const pass = crossPairExact && [a, b].every(r => Object.values(r.checks).every(Boolean));
const record = { taskId: 'E5-02/task-137', pass,
  node: { version: process.version, path: process.execPath,
    sha256: 'a7ec1b37e6ff9d187e4198c5b6df9a4eb1c74dd31804fb3bac55cc4ceca1ac01' },
  scope: { platform: process.platform, noDocumentDate: true, jsGuardedNetworkAttempts: networkAttempts,
    osNetworkIsolationEstablishedByRunner: false, pdfFilesWritten: 0, importedCompanions: [] },
  fixture: { font: { path: fontPath, ...stamp(font) }, source: { path, attached: stamp(Buffer.from(source)),
    plain: stamp(Buffer.from(plain)) }, attachment: { path: `/${filename}`, ...stamp(payload) }, guard, intervals, modes },
  separateInstancesAndMemory: true, crossPairExact,
  pairs: pairs.map(({ id, inputs }, i) => ({ id, inputs, init: [a, b][i].init, checks: [a, b][i].checks })),
  cases,
};
// JSON with one line per observation, retaining the full trace and PDF stamps.
console.log(`{\n${Object.entries(record).map(([key, value]) => `  ${JSON.stringify(key)}: ${Array.isArray(value)
  ? `[\n${value.map(row => `    ${JSON.stringify(row)}`).join(',\n')}\n  ]` : JSON.stringify(value)}`).join(',\n')}\n}`);
if (!pass) process.exitCode = 1;
