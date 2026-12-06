import assert from "node:assert/strict";
import test from "node:test";
import { gzipSync } from "node:zlib";
import { ArchiveError, extractPackage, extractPackageWithContents, gunzip, parseTar } from "../../src/features/packages/extract.ts";

/** 手工构造 ustar 条目，避免依赖第三方打包库。 */
const tarEntry = (path, content, options = {}) => {
  const data = Buffer.from(content, "utf8");
  const header = Buffer.alloc(512, 0);
  header.write(path.slice(0, 100), 0, "utf8");
  header.write("0000644", 100); // mode
  header.write("0000000", 108);
  header.write("0000000", 116);
  header.write(data.length.toString(8).padStart(11, "0"), 124);
  header.write("00000000000", 136); // mtime
  header.write("        ", 148); // checksum 占位（空格）
  header.write(options.type ?? "0", 156);
  if (options.linkName) header.write(options.linkName.slice(0, 100), 157);
  header.write("ustar\0", 257);
  header.write("00", 263);
  let sum = 0;
  for (const byte of header) sum += byte;
  header.write(sum.toString(8).padStart(6, "0") + "\0 ", 148);
  const padding = Buffer.alloc((512 - (data.length % 512)) % 512, 0);
  return Buffer.concat([header, data, padding]);
};

const makeTar = (entries) => Buffer.concat([...entries.map((entry) => tarEntry(entry.path, entry.content ?? "", entry)), Buffer.alloc(1024, 0)]);

test("解析真实 tar：读到路径与大小，目录项被跳过", () => {
  const tar = makeTar([
    { path: "pkg/typst.toml", content: "name = 'x'" },
    { path: "pkg/src/lib.typ", content: "#let a = 1" },
    { path: "pkg/assets/", content: "", type: "5" },
  ]);
  const entries = parseTar(new Uint8Array(tar));
  assert.deepEqual(entries.map((entry) => entry.path), ["pkg/typst.toml", "pkg/src/lib.typ"]);
  assert.equal(entries[0].uncompressedBytes, Buffer.byteLength("name = 'x'"));
});

test("符号链接条目被标记为 isSymlink（交给安全层拒绝）", () => {
  const tar = makeTar([{ path: "pkg/link.typ", content: "", type: "2", linkName: "/etc/passwd" }]);
  const entries = parseTar(new Uint8Array(tar));
  assert.equal(entries[0].isSymlink, true);
});

test("校验和错误与截断都抛 ArchiveError（不返回半个包）", () => {
  const tar = Buffer.from(makeTar([{ path: "pkg/a.typ", content: "abc" }]));
  const corrupted = Buffer.from(tar);
  corrupted[0] = corrupted[0] ^ 0xff; // 破坏文件名，校验和随之不符
  assert.throws(() => parseTar(new Uint8Array(corrupted)), (error) => error instanceof ArchiveError && error.code === "bad-checksum");

  const truncated = tar.subarray(0, 512 + 2); // 头完整但内容被截断
  assert.throws(() => parseTar(new Uint8Array(truncated)), (error) => error instanceof ArchiveError && error.code === "truncated");
});

test("真实 gzip 解压 + 解包：合法包通过，穿越包整体拒绝", async () => {
  const goodTar = makeTar([
    { path: "pkg/typst.toml", content: "name = 'demo'" },
    { path: "pkg/lib.typ", content: "#let x = 1" },
  ]);
  const goodGz = new Uint8Array(gzipSync(goodTar));
  const roundTrip = await gunzip(goodGz);
  assert.deepEqual(Buffer.from(roundTrip), goodTar, "gunzip 必须还原字节");

  const plan = await extractPackage(goodGz);
  assert.equal(plan.ok, true);
  assert.deepEqual(plan.files.map((file) => file.path), ["pkg/typst.toml", "pkg/lib.typ"]);

  const evilTar = makeTar([{ path: "../../etc/passwd", content: "root:x:0:0" }]);
  const evilPlan = await extractPackage(new Uint8Array(gzipSync(evilTar)));
  assert.equal(evilPlan.ok, false);
  assert.equal(evilPlan.reason, "traversal");
});

test('gzip stream stops at output budget and keeps only normalized validated payload slices', async () => {
  const tar=makeTar([{path:'lib/',type:'5'},{path:'./lib/hello.typ',content:'#let hello = 25'}]);
  const gz=new Uint8Array(gzipSync(tar));
  await assert.rejects(gunzip(gz,700),error=>error instanceof ArchiveError&&error.code==='gzip-too-large');
  const result=await extractPackageWithContents(gz);
  assert.equal(result.plan.ok,true);
  assert.deepEqual([...result.contents.keys()],['lib/hello.typ']);
  assert.equal(new TextDecoder().decode(result.contents.get('lib/hello.typ')),'#let hello = 25');
});

test("解压炸弹上限在解包阶段生效", async () => {
  const bigTar = makeTar([{ path: "pkg/big.typ", content: "x".repeat(2048) }]);
  const plan = await extractPackage(new Uint8Array(gzipSync(bigTar)), { maxFiles: 10, maxFileBytes: 1024, maxTotalBytes: 4096 });
  assert.equal(plan.ok, false);
  assert.equal(plan.reason, "too-large-file");
});
