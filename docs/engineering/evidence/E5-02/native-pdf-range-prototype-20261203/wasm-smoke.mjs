// Low-level ABI fixture for a matching generated JS/WASM pair. No SDK changes.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';

const [mode, glue, wasm] = process.argv.slice(2);
assert.ok(['stock', 'backport', 'candidate'].includes(mode));
assert.equal(process.argv.length, 5);
const sh = b => createHash('sha256').update(b).digest('hex');
const net = [];
globalThis.fetch = async url => { net.push(String(url)); throw Error('network disabled'); };
const wasmBytes = await readFile(wasm);
const glueBytes = await readFile(glue);
const expected = {
  stock: '5343822b1753af265f2311fef3cc088f65b40ac708f0b4d1c8492f50d4f8017a',
  backport: '4c99d98b4dbee8b924811c0ee6acc8dc9e1199881d412c2890eb7fa2ab8b2295',
};
if (expected[mode]) assert.equal(sh(wasmBytes), expected[mode]);
const module = new WebAssembly.Module(wasmBytes);
const rawNames = WebAssembly.Module.exports(module).map(x => x.name);
const api = await import(pathToFileURL(resolve(glue)).href);
await api.default({module_or_path: module});
const c = new api.TypstCompilerBuilder();
await c.add_raw_font(await readFile('/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc'));
const compiler = await c.build();
const fixture = name => readFile(new URL(`fixtures/${name}`, import.meta.url));
const main = '/synthetic.typ';
assert.equal(compiler.add_source(main, (await fixture('synthetic.typ')).toString('utf8')), true);
for (const name of ['tile.png', 'synthetic-payload.txt']) {
  assert.equal(compiler.map_shadow(`/${name}`, await fixture(name)), true);
}
const ranged = mode === 'candidate';
assert.equal(typeof compiler.compile_pdf_range === 'function', ranged);
assert.equal(rawNames.includes('typstcompiler_compile_pdf_range'), ranged);
const outputs = {};
async function pdf(name, bytes) {
  assert.ok(bytes instanceof Uint8Array);
  assert.match(Buffer.from(bytes.subarray(0, 8)).toString(), /^%PDF-1\./);
  outputs[name] = {bytes: bytes.length, sha256: sh(bytes)};
  await writeFile(new URL(`outputs/${mode}-${name}.pdf`, import.meta.url), bytes, {flag: 'wx'});
}
await pdf('full', compiler.compile(main, [['embed', 'no']], 'pdf', 0));
await pdf('full-embedded', compiler.compile(main, [['embed', 'yes']], 'pdf', 0));
const invalid = [];
if (ranged) {
  const range = (first,last,embed='no') => compiler.compile_pdf_range(main, [['embed', embed]], first, last);
  await pdf('range-2-3', range(2,3));
  await pdf('range-3-3', range(3,3));
  await pdf('range-1-3', range(1,3));
  for (const [first,last,embed,error] of [
    [0,3,'no','first must be'], [3,2,'no','first must not exceed'], [2,4,'no','page count'],
    [1.5,3,'no','first must be'], [-1,3,'no','first must be'], [Infinity,3,'no','first must be'],
    [NaN,3,'no','first must be'], [4294967296,3,'no','first must be'],
    ['2',3,'no','first must be a JS number'], [true,3,'no','first must be a JS number'],
    [2,null,'no','last must be a JS number'], [2,undefined,'no','last must be a JS number'],
    [2,3,'yes','does not support embedded files'], [1,3,'yes','does not support embedded files'],
  ]) {
    assert.throws(() => range(first,last,embed), e => String(e).includes(error));
    invalid.push([String(first),String(last),embed,error]);
  }
}
compiler.free();
assert.deepEqual(net, []);
console.log(JSON.stringify({mode, node: process.version, rawRangeExport: ranged, wasm: sh(wasmBytes), glue: sh(glueBytes), outputs, invalid, net, exit: 0}, null, 2));
