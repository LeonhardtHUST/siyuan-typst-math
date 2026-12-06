import assert from "node:assert/strict";
import test from "node:test";
import { createHash } from "node:crypto";
import { computePackageDigest, verifyPackageIntegrity, computeBoundPackageDigest, verifyStoredPackageIntegrity } from "../../src/features/packages/integrity.ts";

const digest = async (bytes) => createHash("sha256").update(Buffer.from(bytes)).digest("hex");
const spec = { name: "demo", version: "0.1.0" };
const files = [
  { path: "lib.typ", base64: "AAAA" },
  { path: "typst.toml", base64: "BBBB" },
];

test("摘要与文件顺序无关，但与内容/版本/文件名相关", async () => {
  const a = await computePackageDigest(spec, files, digest);
  const b = await computePackageDigest(spec, [...files].reverse(), digest);
  assert.equal(a, b, "文件顺序不应影响摘要");
  assert.match(a, /^[0-9a-f]{64}$/);

  assert.notEqual(a, await computePackageDigest({ ...spec, version: "0.2.0" }, files, digest), "版本变化必须改变摘要");
  assert.notEqual(a, await computePackageDigest(spec, [{ ...files[0], base64: "CCCC" }, files[1]], digest), "内容变化必须改变摘要");
  assert.notEqual(a, await computePackageDigest(spec, [files[0]], digest), "删文件必须改变摘要");
  assert.notEqual(a, await computePackageDigest(spec, [...files, { path: "extra.typ", base64: "DDDD" }], digest), "加文件必须改变摘要");
});

test("复核：无摘要/摘要不符/一致 三种结果", async () => {
  const sha256 = await computePackageDigest(spec, files, digest);
  assert.deepEqual(await verifyPackageIntegrity({ ...spec, files, sha256 }, digest), { ok: true });

  const missing = await verifyPackageIntegrity({ ...spec, files }, digest);
  assert.equal(missing.ok, false);
  assert.equal(missing.reason, "missing-digest");

  const tampered = await verifyPackageIntegrity({ ...spec, files: [{ ...files[0], base64: "ZZZZ" }, files[1]], sha256 }, digest);
  assert.equal(tampered.ok, false);
  assert.equal(tampered.reason, "digest-mismatch");
  assert.match(tampered.detail, /不一致/);
});

test('v2 binds exact document ownership, archive pin, namespace and file payloads',async()=>{
 const documentId='20261129182053-file001';
 const binding={...spec,namespace:'preview',archiveSha256:'A'.repeat(64),documentId};
 const sha256=await computeBoundPackageDigest(binding,files,digest);
 const stored={...binding,digestVersion:2,sha256,files};
 assert.deepEqual(await verifyStoredPackageIntegrity(stored,digest),{ok:true});
 assert.equal(sha256,await computeBoundPackageDigest({...binding,archiveSha256:binding.archiveSha256.toLowerCase()},[...files].reverse(),digest));
 const {documentId:_owner,...global}=stored;
 const {digestVersion:_version,archiveSha256:_archive,...stripped}=global;
 for(const item of [global,{...stored,documentId:'20261129182053-file002'}, {...stored,archiveSha256:'0'.repeat(64)},
   {...stored,version:'0.1.1'},{...stored,files:[{...files[0],base64:'CCCC'},files[1]]},stripped]){
   assert.equal((await verifyStoredPackageIntegrity(item,digest)).reason,'digest-mismatch');
 }
 assert.equal((await verifyStoredPackageIntegrity({...stored,namespace:'local'},digest)).reason,'invalid-binding');
 assert.equal((await verifyStoredPackageIntegrity({...stored,documentId:''},digest)).reason,'invalid-binding');
 assert.equal((await verifyStoredPackageIntegrity({...stored,digestVersion:1},digest)).reason,'invalid-binding');
});

test('verifiable legacy globals still work; owner or archive metadata requires v2',async()=>{
 const sha256=await computePackageDigest(spec,files,digest);
 const old={...spec,sha256,files};
 assert.deepEqual(await verifyStoredPackageIntegrity(old,digest),{ok:true});
 assert.equal((await verifyStoredPackageIntegrity({...old,documentId:'20261129182053-file001'},digest)).reason,'unbound-lock');
 assert.equal((await verifyStoredPackageIntegrity({...old,archiveSha256:'0'.repeat(64)},digest)).reason,'unbound-lock');
});
