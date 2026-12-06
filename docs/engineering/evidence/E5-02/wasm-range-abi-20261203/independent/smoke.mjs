import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync as read, writeFileSync as write} from 'node:fs';
import net from 'node:net';
import tls from 'node:tls';
import dns from 'node:dns';
import dgram from 'node:dgram';
import http from 'node:http';
import https from 'node:https';
import http2 from 'node:http2';

let attempts = 0;
const deny = () => { attempts++; throw new Error('Network denied in local fixture'); };
globalThis.fetch = globalThis.WebSocket = deny;
net.connect = net.createConnection = net.Socket.prototype.connect = net.Server.prototype.listen = deny;
tls.connect = dgram.createSocket = http.request = http.get = https.request = https.get = http2.connect = deny;
for (const obj of [dns, dns.promises, dns.Resolver.prototype, dns.promises.Resolver.prototype]) {
  for (const key of Object.getOwnPropertyNames(obj)) if (/^(lookup|resolve|reverse)/.test(key) && typeof obj[key] === 'function') obj[key] = deny;
}
assert.equal(process.version, 'v24.22.3');
const root = new URL('../e502-wasm-range-resume/', import.meta.url);
const pkg = new URL('artifact/pipeline/pkg/', root);
const name = 'typst_ts_web_compiler';
const mjs = new URL(`${name}.mjs`, pkg);
const wasmName = `${name}_bg.wasm`;
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const wasm = read(new URL(wasmName, pkg));
assert.equal(sha(wasm), '050b787fae0ee1212b83298cea284bad008a99e4fb39f91dd9f0214da937159f');
assert.equal(sha(read(mjs)), '76ce52d377ece9a2f0c4db6da558f9115ef6215353a70419a84934d562136ff0');
const modules = [new WebAssembly.Module(read(new URL(`artifact/${name}.wasm`, root))), new WebAssembly.Module(read(new URL(`artifact/bindgen-web/${wasmName}`,root))), new WebAssembly.Module(wasm)];
const surface = mods => mods.map(m => [WebAssembly.Module.exports(m), WebAssembly.Module.imports(m)]);
const normalize = a => a.map(x=>JSON.stringify(x)).sort();
const diff = (a,b) => a.filter(x=>!normalize(b).includes(JSON.stringify(x)));
const [raw, web, opt] = surface(modules);
assert.deepEqual(normalize(web[0]), normalize(opt[0]));
assert.deepEqual(diff(opt[1], web[1]), []);
const abi = 'typstcompiler_compile_pdf_range';
for (const [ex] of [raw,web,opt]) assert.deepEqual(ex.find(x=>x.name===abi), {name:abi,kind:'function'});
const glue = await import(mjs.href);
assert.deepEqual(Object.keys(glue), ['IncrServer','ProxyContext','TypstCompiler','TypstCompilerBuilder','default','get_font_info','initSync','setImportWasmModule']);
const dts = read(new URL(`${name}.d.ts`,pkg), 'utf8');
const lowDts = read(new URL(`${wasmName}.d.ts`,pkg), 'utf8');
const declaration = dts.split('\n').find(l=>l.includes('compile_pdf_range(')).trim();
assert.equal(declaration,'compile_pdf_range(main_file_path: string, inputs: (Array<any>)[] | null | undefined, first: any, last: any, diagnostics_format: number): any;');
const lowDeclaration = lowDts.split('\n').find(l=>l.includes(abi)).trim();
assert.equal(glue.TypstCompiler.prototype.compile_pdf_range.length, 5);
assert.equal(glue.TypstCompiler.prototype.compile.length, 4);
let imports = 0;
await assert.rejects(glue.default(), /^Error: Cannot import wasm module without importer:/);
glue.setImportWasmModule((n,url)=>{imports++; assert.equal(n,wasmName); assert.equal(url,mjs.href); return wasm;});
const instance = await glue.default();
assert.equal(await glue.default(),instance);
assert.equal(imports,1);
assert.equal(instance[abi].length,9);
console.log(JSON.stringify({node:process.version, jsExports:Object.keys(glue), counts:[raw,web,opt].map(a=>a.map(b=>b.length)), removedImports:diff(web[1],opt[1]), declaration, lowDeclaration, wasmArity:instance[abi].length}));
const builder = new glue.TypstCompilerBuilder();
const font = read(new URL('archives/source/typst.ts-6b489ea8-corresponding-source/vendor/typst-dev-assets-0.13.0/files/fonts/NotoSerifCJKsc-Regular.otf', root));
assert.equal(sha(font),'9ccb922287f4b4a941ace82321ee6e1ff6340eb53f1c13b0e6285a117d1b0057');
await builder.add_raw_font(font);
const c = await builder.build();
const path = '/independent.typ';
assert.equal(c.add_source(path, '#let p = path\n#set text(font: "Noto Serif CJK SC")\n#set document(title: "Independent E502", date: none)\n#page(width: 201pt, height: 301pt)[Omitted One]\n#page(width: 202pt, height: 302pt)[Retained Two]\n#page(width: 203pt, height: 303pt)[Retained Three]\n'),true);
const warning = 'the `path` function is deprecated, use `curve` instead';
try {
  const full = c.compile(path, undefined, 'pdf', 0);
  assert.deepEqual(c.compile_pdf_range(path, null, 1, 3, 0), full);
  const subset = c.compile_pdf_range(path, undefined, 2, 3, 0);
  assert.notDeepEqual(full, subset);
  for (const [n,b] of [['full',full],['range',subset]]) {
    assert.equal(Object.getPrototypeOf(b), Uint8Array.prototype);
    assert.equal(Buffer.from(b.subarray(0,5)).toString(), '%PDF-');
    write(new URL(`${n}.pdf`,import.meta.url),b,{flag:'wx'});
  }
  for(const mode of [1,2,3,4]) {
    const got = c.compile_pdf_range(path, undefined, 2, 3, mode);
    const ctrl = c.compile(path, undefined, 'pdf', mode);
    const diagnostics = mode===3 ? [{package:'',path,range:'0:9-0:13',severity:'warning',message:warning}] : [`${path}:1:10: warning: ${warning}`];
    assert.deepEqual(got, mode===1 ? {result:subset} : {result:subset,diagnostics});
    assert.deepEqual(ctrl, mode===1 ? {result:full} : {result:full,diagnostics});
    console.log(JSON.stringify({mode,keys:Object.keys(got),diagnostics:got.diagnostics}));
  }
  for (const [first,last,msg] of [['1',2,/must be a JS number/],[1.5,2,/positive u32 integer/],[1,2**32,/positive u32 integer/],[3,2,/first must not exceed last/],[1,4,/last page exceeds/]]) {
    assert.throws(()=>c.compile_pdf_range(path, undefined, first,last,3), x=>typeof x==='string' && msg.test(x));
  }
  assert.equal(c.add_source('/broken.typ','#let broken = (\n'),true);
  const err = c.compile_pdf_range('/broken.typ',undefined,1,1,3);
  assert.deepEqual(err,{diagnostics:[{package:'',path:'/broken.typ',range:'0:14-0:15',severity:'error',message:'unclosed delimiter'}]});
  const vec = c.compile(path,undefined,'vector',0);
  assert(vec instanceof Uint8Array && vec.length > 100 && Buffer.from(vec.subarray(0,5)).toString()!=='%PDF-');
  assert.equal(attempts,0);
  console.log(JSON.stringify({pass:true,imports,networkAttempts:attempts,sha256:{full:sha(full),range:sha(subset)},invalidRanges:5,error:err,vectorSize:vec.length}));
} finally {c.free();}
