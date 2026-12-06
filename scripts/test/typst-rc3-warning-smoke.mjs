// Offline output/diagnostic test against each compiler WASM and its matching glue.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile, realpath, writeFile } from 'node:fs/promises';
import { registerHooks } from 'node:module';
import { isAbsolute, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { prepareMathSource } from '../../src/renderer/math-source-template.ts';

const [variant, compilerPackage, reportPath] = process.argv.slice(2);
assert.ok(['published', 'baseline', 'patched'].includes(variant));
assert.ok(isAbsolute(compilerPackage) && isAbsolute(reportPath));
assert.equal(process.argv.length, 5);
const root = fileURLToPath(new URL('../..', import.meta.url));
const pkg = await realpath(compilerPackage);
const compilerName = 'typst_ts_web_compiler';
const raw = (file) => readFile(join(root, file));
const hash = (bytes) => createHash('sha256').update(bytes).digest('hex');
const fingerprint = (bytes) => ({ bytes: typeof bytes === 'string' ? Buffer.byteLength(bytes) : bytes.byteLength, sha256: hash(bytes) });
const glue = await readFile(join(pkg, `${compilerName}.mjs`));
const shim = await readFile(join(pkg, 'wasm-pack-shim.mjs'));
const compilerBytes = await readFile(join(pkg, `${compilerName}_bg.wasm`));
const oldCompilerBytes = await raw(`public/wasm/${compilerName}_bg.wasm`);
const lock = JSON.parse(await raw('scripts/assets-lock.json')).assets;
const bundled = new Map();
for (const entry of lock) {
  const bytes = await raw(`public/${entry.path}`);
  assert.deepEqual(fingerprint(bytes), { bytes: entry.size, sha256: entry.sha256 }, entry.path);
  bundled.set(entry.path, bytes);
}
if (variant === 'published') assert.deepEqual(compilerBytes, oldCompilerBytes);
const rendererBytes = bundled.get('wasm/typst_ts_renderer_bg.wasm');
const matchingNames = (bytes) => {
  const module = new WebAssembly.Module(bytes);
  return { imports: WebAssembly.Module.imports(module).map(({module, name, kind}) => `${module}:${kind}:${name}`).sort(),
    exports: WebAssembly.Module.exports(module).map(({name, kind}) => `${kind}:${name}`).sort() };
};
const abi = matchingNames(compilerBytes), oldAbi = matchingNames(oldCompilerBytes);
const added = (a, b) => a.filter((name) => !b.includes(name));
const abiDelta = { importsAdded: added(abi.imports, oldAbi.imports), importsRemoved: added(oldAbi.imports, abi.imports),
  exportsAdded: added(abi.exports, oldAbi.exports), exportsRemoved: added(oldAbi.exports, abi.exports) };
// Use the original SDK driver with candidate-generated glue, not a simulated Compiler.
const compilerSpecifier = '@myriaddreamin/typst-ts-web-compiler';
const target = pathToFileURL(join(pkg, 'wasm-pack-shim.mjs')).href;
const resolutions = [];
registerHooks({ resolve(specifier, context, next) {
  if (specifier !== compilerSpecifier) return next(specifier, context);
  resolutions.push({ specifier, parent: context.parentURL, file: target });
  return { url: target, format: 'module', shortCircuit: true };
} });
const netCalls = [];
globalThis.fetch = async (url) => { netCalls.push(String(url)); throw new Error('network disabled in offline compiler smoke'); };
const [{createTypstCompiler}, {createTypstRenderer}, opts] = await Promise.all([
  import('@myriaddreamin/typst.ts/compiler'), import('@myriaddreamin/typst.ts/renderer'), import('@myriaddreamin/typst.ts/options.init'),
]);
const compiler = createTypstCompiler();
const renderer = createTypstRenderer();
const owned = (bytes) => Uint8Array.from(bytes).buffer;
const fonts = lock.filter(({ path }) => path.startsWith('fonts/')).map(({ path }) => Uint8Array.from(bundled.get(path)));
assert.equal(fonts.length, 23);
await compiler.init({ getModule: () => owned(compilerBytes), beforeBuild: [
  opts.preloadRemoteFonts(fonts, {assets: false}), opts.disableDefaultFontAssets(),
  opts.withAccessModel({getMTime: () => undefined, isFile: () => false, getRealPath: () => undefined, readAll: () => undefined}),
  opts.withPackageRegistry({resolve: () => undefined}),
] });
await renderer.init({ getModule: () => owned(rendererBytes) });
assert.ok(resolutions.length > 0, 'the real SDK compiler must resolve through the candidate glue');
const path = '/project/.jobs/job-0.typ';
const source = 'a + #text(font: "e1warningprobe-571fbc1e")[x]';
const literal = '<img src="e105-marker">';
const cases = [ ['warning', source, 'block'], ['deadBranch', 'a + #(if false { text(font: "e1warningprobe-571fbc1e")[x] } else { [x] })', 'block'],
  ['inlineQuery', source, 'inline'], ['error', 'a + e1NonexistentVariable', 'block', 'e1NonexistentVariable'],
  ['literalDiagnostic', `a + #panic(${JSON.stringify(literal)})`, 'block', '<img src='], ['clean', 'a+b', 'block'] ];
const results = {};
for (const [id, text, display, errorSubstring] of cases) {
  const prepared = prepareMathSource({content: text, raw: false, display});
  const args = { mainFilePath: path, inputs: {}, format: 'vector', diagnostics: 'full' };
  compiler.addSource(path, prepared.source);
  try {
    const out = await compiler.compile(args);
    const result = results[id] = { prepared: fingerprint(prepared.source), keys: Object.keys(out), diagnostics: out.diagnostics ?? null };
    if (errorSubstring !== undefined) {
      assert.equal(out.result, undefined);
      assert.ok(out.diagnostics.some(({ severity, message }) => severity === 'error' && message.includes(errorSubstring)));
      continue;
    }
    assert.ok(out.result instanceof Uint8Array && out.result.byteLength > 0);
    const { svg, pages } = await renderer.runWithSession(async (session) => {
      renderer.manipulateData({renderSession: session, action: 'reset', data: out.result});
      return {svg: await renderer.renderSvg({renderSession: session, data_selection: {body:true, defs:true, css:false, js:false}}),
        pages: renderer.retrievePagesInfoFromSession(session)};
    });
    assert.match(svg, /^<svg\b/);
    assert.equal(pages.length, 1);
    assert.ok(pages[0].width > 0 && pages[0].height > 0);
    // Small fixture SVGs are retained for semantic comparison of definitions,
    // whose serialization order can differ across equivalent engine builds.
    Object.assign(result, {vector: fingerprint(out.result), svg: fingerprint(svg), svgSource: svg, pages});
    const expectWarning = variant === 'patched' && ['warning', 'inlineQuery'].includes(id);
    if (expectWarning) {
      const diag = out.diagnostics.find(d => d.severity === 'warning' && d.message === 'unknown font family: e1warningprobe-571fbc1e');
      assert.ok(diag, JSON.stringify(out.diagnostics));
      assert.match(diag.range, /^\d+:\d+-\d+:\d+$/);
    } else {
      assert.deepEqual(Object.keys(out), ['result'], `${id} has no successful diagnostics with ${variant}`);
    }
    if (id === 'warning') {
      const pdf = await compiler.compile({ ...args, format: 'pdf' });
      assert.match(Buffer.from(pdf.result).subarray(0, 8).toString(), /^%PDF-1\./);
      assert.equal(Boolean(pdf.diagnostics?.some(d => d.severity === 'warning')), expectWarning);
      result.pdf = fingerprint(pdf.result);
      for (const mode of ['none', 'unix']) {
        const alternative = await compiler.compile({ ...args, diagnostics: mode });
        // Upstream vector serializes equivalent glyph definitions in varying order.
        // Report raw hashes without making byte equality of independent compiles a gate.
        assert.ok(alternative.result instanceof Uint8Array && alternative.result.byteLength > 0);
        assert.equal(Boolean(alternative.diagnostics), expectWarning && mode === 'unix');
        if (alternative.diagnostics) assert.ok(alternative.diagnostics.some(d => typeof d === 'string' && d.includes('unknown font family:')));
        result[mode] = { vector: fingerprint(alternative.result), diagnostics: alternative.diagnostics ?? null };
      }
      const incremental = await compiler.withIncrementalServer(incrementalServer => compiler.compile({ ...args, incrementalServer }));
      assert.ok(incremental.result instanceof Uint8Array && incremental.result.byteLength > 0);
      assert.equal(Boolean(incremental.diagnostics?.some(d => d.severity === 'warning')), expectWarning);
      result.incremental = { bytes: incremental.result.byteLength, diagnostics: incremental.diagnostics ?? null };
    }
    if (id === 'inlineQuery') {
      const query = await compiler.query({mainFilePath:path, selector:'<label>'});
      assert.match(JSON.stringify(query), /pt/);
      result.query = query;
    }
  } finally {
    compiler.unmapShadow(path);
  }
}
assert.deepEqual(netCalls, []);
const report = { variant, node: process.version, glue: fingerprint(glue), shim: fingerprint(shim), compiler: fingerprint(compilerBytes),
  renderer: fingerprint(rendererBytes), resolutions, abi, abiDelta, fontCount: fonts.length, netCalls, results };
await writeFile(reportPath, `${JSON.stringify(report, null, 2)}\n`, { flag: 'wx' });
process.stdout.write(`${variant} pinned driver smoke PASS: ${report.compiler.sha256}; ${reportPath}\n`);
