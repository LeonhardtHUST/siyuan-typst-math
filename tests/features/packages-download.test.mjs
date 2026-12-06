import assert from "node:assert/strict";
import test from "node:test";
import { createHash } from "node:crypto";
import { downloadPackage } from "../../src/features/packages/download.ts";

const sha256 = async (bytes) => createHash("sha256").update(bytes).digest("hex");
const payload = new Uint8Array([1, 2, 3, 4, 5]);

const respond = (bytes, extra = {}) => async () => ({
  ok: true,
  status: 200,
  redirected: false,
  url: "https://packages.example/x.tar.gz",
  headers: { get: (name) => (name.toLowerCase() === "content-length" ? String(bytes.byteLength) : null) },
  body: new ReadableStream({start(controller){controller.enqueue(bytes);controller.close();}}),
  ...extra,
});

test("正常下载：https + 摘要匹配则返回字节", async () => {
  const digest = await sha256(payload);
  const result = await downloadPackage(
    { url: "https://packages.example/x.tar.gz", expectedSha256: digest, maxBytes: 1024 },
    { fetch: respond(payload), sha256 },
  );
  assert.equal(result.ok, true);
  assert.deepEqual([...result.bytes], [...payload]);
});

test("拒绝非 https（除非显式 allowInsecure）", async () => {
  const digest = await sha256(payload);
  const insecure = await downloadPackage(
    { url: "http://packages.example/x.tar.gz", expectedSha256: digest, maxBytes: 1024 },
    { fetch: respond(payload), sha256 },
  );
  assert.equal(insecure.ok, false);
  assert.equal(insecure.reason, "insecure-url");

  const allowed = await downloadPackage(
    { url: "http://127.0.0.1:8080/x.tar.gz", expectedSha256: digest, maxBytes: 1024, allowInsecure: true },
    { fetch: respond(payload), sha256 },
  );
  assert.equal(allowed.ok, true);
});

test("超限：声明大小或实际大小超限都拒绝", async () => {
  const digest = await sha256(payload);
  const declared = await downloadPackage(
    { url: "https://packages.example/x.tar.gz", expectedSha256: digest, maxBytes: 2 },
    { fetch: respond(payload), sha256 },
  );
  assert.equal(declared.ok, false);
  assert.equal(declared.reason, "too-large");

  // 声明为 0（无 content-length）但实际超限
  const hidden = await downloadPackage(
    { url: "https://packages.example/x.tar.gz", expectedSha256: digest, maxBytes: 2 },
    { fetch: respond(payload, { headers: { get: () => null } }), sha256 },
  );
  assert.equal(hidden.ok, false);
  assert.equal(hidden.reason, "too-large");
});

test('size overflow cancels the live body before hashing an unknown-length response',async()=>{
  let cancelled=0, hashed=0;
  const body=new ReadableStream({pull(ctrl){ctrl.enqueue(new Uint8Array([1,2]));},cancel(){cancelled++;}});
  const result=await downloadPackage({url:'https://packages.example/x.tar.gz',expectedSha256:'a'.repeat(64),maxBytes:3},
    {fetch:async()=>({ok:true,status:200,body}),sha256:async()=>{hashed++;return 'a'.repeat(64);}});
  assert.equal(result.reason,'too-large');assert.equal(hashed,0);assert.equal(cancelled,1);assert.equal(body.locked,false);
});

test('timeout cancels a stalled body; malformed pins never start a request',async()=>{
  let cancelled=0, requests=0;
  const body=new ReadableStream({cancel(){cancelled++;}});
  const deps={fetch:async()=>{requests++;return {ok:true,status:200,body};},sha256:async()=>{throw Error('must not hash');}};
  const options={url:'https://packages.example/x.tar.gz',expectedSha256:'a'.repeat(64),maxBytes:20,timeoutMs:10};
  assert.equal((await downloadPackage({...options,expectedSha256:'unverified'},deps)).reason,'invalid-digest');
  assert.equal((await downloadPackage({...options,url:'https://user:pw@packages.example/x.tar.gz'},deps)).reason,'insecure-url');
  assert.equal(requests,0);
  assert.equal((await downloadPackage(options,deps)).reason,'timeout');
  assert.equal(cancelled,1);assert.equal(body.locked,false);
});

test("摘要不符与重定向都拒绝", async () => {
  const mismatch = await downloadPackage(
    { url: "https://packages.example/x.tar.gz", expectedSha256: "0".repeat(64), maxBytes: 1024 },
    { fetch: respond(payload), sha256 },
  );
  assert.equal(mismatch.ok, false);
  assert.equal(mismatch.reason, "digest-mismatch");

  const redirected = await downloadPackage(
    { url: "https://packages.example/x.tar.gz", expectedSha256: await sha256(payload), maxBytes: 1024 },
    { fetch: respond(payload, { redirected: true, url: "https://evil.example/x.tar.gz" }), sha256 },
  );
  assert.equal(redirected.ok, false);
  assert.equal(redirected.reason, "redirected");
});

test("HTTP 错误、超时与网络异常都映射成明确原因", async () => {
  const httpError = await downloadPackage(
    { url: "https://packages.example/x.tar.gz", expectedSha256: "a".repeat(64), maxBytes: 1024 },
    { fetch: respond(payload, { ok: false, status: 404 }), sha256 },
  );
  assert.equal(httpError.reason, "http-error");
  assert.match(httpError.detail, /404/);

  const abortController = new AbortController();
  const timeout = await downloadPackage(
    { url: "https://packages.example/x.tar.gz", expectedSha256: "a".repeat(64), maxBytes: 1024, timeoutMs: 5 },
    {
      fetch: async () => { const error = new Error("aborted"); error.name = "AbortError"; throw error; },
      sha256,
      createAbort: () => ({ signal: abortController.signal, abort: () => {} }),
    },
  );
  assert.equal(timeout.ok, false);
  assert.equal(timeout.reason, "timeout");

  const network = await downloadPackage(
    { url: "https://packages.example/x.tar.gz", expectedSha256: "a".repeat(64), maxBytes: 1024 },
    { fetch: async () => { throw new Error("ECONNRESET"); }, sha256 },
  );
  assert.equal(network.reason, "network");
  assert.match(network.detail, /ECONNRESET/);
});
