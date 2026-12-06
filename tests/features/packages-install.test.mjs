import assert from "node:assert/strict";
import test from "node:test";
import { createHash } from "node:crypto";
import { gzipSync } from "node:zlib";
import { installLocalPackage, installPackage } from "../../src/features/packages/install.ts";

const sha256 = async (bytes) => createHash("sha256").update(bytes).digest("hex");

const tarEntry = (path, content) => {
  const data = Buffer.from(content, "utf8");
  const header = Buffer.alloc(512, 0);
  header.write(path.slice(0, 100), 0, "utf8");
  header.write("0000644", 100);
  header.write("0000000", 108);
  header.write("0000000", 116);
  header.write(data.length.toString(8).padStart(11, "0"), 124);
  header.write("00000000000", 136);
  header.write("        ", 148);
  header.write("0", 156);
  header.write("ustar\0", 257);
  header.write("00", 263);
  let sum = 0;
  for (const byte of header) sum += byte;
  header.write(sum.toString(8).padStart(6, "0") + "\0 ", 148);
  const padding = Buffer.alloc((512 - (data.length % 512)) % 512, 0);
  return Buffer.concat([header, data, padding]);
};
const makeGz = (entries) => new Uint8Array(gzipSync(Buffer.concat([...entries.map((e) => tarEntry(e.path, e.content)), Buffer.alloc(1024, 0)])));

const fetchOf = (bytes) => async () => ({
  ok: true, status: 200, redirected: false, url: "https://x/y.tar.gz",
  headers: { get: () => String(bytes.byteLength) },
  body: new ReadableStream({start(controller){controller.enqueue(bytes);controller.close();}}),
});

test("安装成功：产出可直接写 packages.json 的记录（含 base64 与 entrypoint）", async () => {
  const gz = makeGz([
    { path: "typst.toml", content: '[package]\nname = "demo"\nversion = "0.1.0"\nentrypoint = "src/main.typ"\n' },
    { path: "src/main.typ", content: "#let f(x) = x + 1\n" },
  ]);
  const result = await installPackage(
    { namespace: "preview", name: "demo", version: "0.1.0", url: "https://packages.example/demo.tar.gz", expectedSha256: await sha256(gz), maxBytes: 1024 * 1024 },
    { fetch: fetchOf(gz), sha256 },
  );
  assert.equal(result.ok, true);
  assert.equal(result.package.entrypoint, "src/main.typ");
  assert.deepEqual(result.package.files.map((file) => file.path), ["typst.toml", "src/main.typ"]);
  // base64 可还原出原文
  const main = Buffer.from(result.package.files[1].base64, "base64").toString("utf8");
  assert.equal(main, "#let f(x) = x + 1\n");
});

test('local archive bytes bind to an exact manifest identity without a fetch dependency',async()=>{
  const gz=makeGz([{path:'typst.toml',content:'[package]\nname = "demo"\nversion = "0.1.0"\nentrypoint = "lib.typ"'},
    {path:'lib.typ',content:'#let a = 1'}]);
  const file=new File([gz],'arbitrary-filename.tgz');
  const base={namespace:'preview',name:'demo',version:'0.1.0',expectedSha256:await sha256(gz),maxBytes:1024*1024};
  const good=await installLocalPackage(base,file,sha256);
  assert.equal(good.ok,true);
  assert.equal(good.package.entrypoint,'lib.typ');
  assert.equal((await installLocalPackage({...base,version:'0.1.1'},file,sha256)).reason,'manifest-identity');
  assert.equal((await installLocalPackage({...base,name:'other'},file,sha256)).reason,'manifest-identity');
  assert.equal((await installLocalPackage({...base,expectedSha256:'0'.repeat(64)},file,sha256)).reason,'digest-mismatch');
  let read=false;
  const large={size:base.maxBytes+1,stream(){read=true;throw Error('must not read');}};
  assert.equal((await installLocalPackage(base,large,sha256)).reason,'too-large');assert.equal(read,false);
});

test('a validly pinned archive above the Worker file limit is refused before registration',async()=>{
  const argv={namespace:'preview',name:'demo',version:'0.1.0',url:'https://example.test/pkg.tar.gz',maxBytes:1024*1024};
  const manifest={path:'typst.toml',content:'[package]\nname = "demo"\nversion = "0.1.0"\nentrypoint = "main.typ"'};
  const source={path:'main.typ',content:'#let mark = 7'};
  const files=Array.from({length:510},(_,i)=>({path:`assets/${i}.txt`,content:'x'}));
  const valid=makeGz([manifest,source,...files]);
  const excess=makeGz([manifest,source,...files,{path:'one-more.txt',content:'x'}]);
  assert.equal((await installPackage({...argv,expectedSha256:await sha256(valid)},{fetch:fetchOf(valid),sha256})).ok,true);
  const result=await installPackage({...argv,expectedSha256:await sha256(excess)},{fetch:fetchOf(excess),sha256});
  assert.equal(result.stage,'extract');assert.equal(result.reason,'too-many-files');
});

test("摘要不符在下载阶段就失败，不会进入解包", async () => {
  const gz = makeGz([{ path: "lib.typ", content: "x" }]);
  const result = await installPackage(
    { namespace: "preview", name: "demo", version: "0.1.0", url: "https://packages.example/demo.tar.gz", expectedSha256: "0".repeat(64), maxBytes: 1024 * 1024 },
    { fetch: fetchOf(gz), sha256 },
  );
  assert.equal(result.ok, false);
  assert.equal(result.stage, "download");
  assert.equal(result.reason, "digest-mismatch");
});

test("entrypoint 指向不存在的文件时在持久化前失败", async () => {
  const gz = makeGz([
    { path: "typst.toml", content: '[package]\nentrypoint = "src/missing.typ"\n' },
    { path: "src/main.typ", content: "x" },
  ]);
  const result = await installPackage(
    { namespace: "preview", name: "demo", version: "0.1.0", url: "https://packages.example/demo.tar.gz", expectedSha256: await sha256(gz), maxBytes: 1024 * 1024 },
    { fetch: fetchOf(gz), sha256 },
  );
  assert.equal(result.ok, false);
  assert.equal(result.stage, "entrypoint");
  assert.equal(result.reason, "missing-entrypoint");
  assert.match(result.detail, /src\/missing\.typ/);
});

test("恶意包（穿越路径）在解包阶段被拒", async () => {
  const gz = makeGz([{ path: "../../evil.typ", content: "x" }]);
  const result = await installPackage(
    { namespace: "preview", name: "demo", version: "0.1.0", url: "https://packages.example/demo.tar.gz", expectedSha256: await sha256(gz), maxBytes: 1024 * 1024 },
    { fetch: fetchOf(gz), sha256 },
  );
  assert.equal(result.ok, false);
  assert.equal(result.stage, "extract");
  assert.equal(result.reason, "traversal");
});
