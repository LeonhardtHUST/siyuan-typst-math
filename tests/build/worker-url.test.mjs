import assert from "node:assert/strict";
import fs from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import test from "node:test";

const source = fs.readFileSync(new URL("../../src/typst/worker-url.ts", import.meta.url), "utf8");
const moduleSource = stripTypeScriptTypes(source, { mode: "strip" }).replace(
  'import workerArtifactUrl from "./worker-entry.ts?worker&url";',
  'const workerArtifactUrl = "/assets/typst-worker.mjs";',
);
assert.doesNotMatch(moduleSource, /\?worker&url/);
const { getTypstWorkerUrl } = await import(`data:text/javascript;base64,${Buffer.from(moduleSource).toString("base64")}`);

test("preserves canonical absolute and site-relative deployment prefixes", () => {
  for (const base of [
    "http://127.0.0.1:6806/plugins/siyuan-typst-math/",
    "https://example.test/prefix/plugins/siyuan-typst-math/",
    "/plugins/siyuan-typst-math/",
    "/prefix/plugins/siyuan-typst-math/",
  ]) {
    assert.equal(getTypstWorkerUrl(base), `${base}typst-worker.mjs`);
  }
});

test("rejects dot segments before URL normalization can hide them", () => {
  for (const base of [
    "/plugins/../x/plugins/name/",
    "/prefix/./plugins/name/",
    "/prefix/%2e%2e/plugins/name/",
    "https://example.test/prefix/../plugins/name/",
    "https://example.test/prefix/./plugins/name/",
  ]) {
    assert.throws(() => getTypstWorkerUrl(base));
  }
});

test("rejects encoded separators and repeated path separators", () => {
  for (const base of [
    "/prefix%2Fhidden/plugins/name/",
    "/prefix//plugins/name/",
    "https://example.test/prefix%2fhidden/plugins/name/",
    "https://example.test/prefix//plugins/name/",
  ]) {
    assert.throws(() => getTypstWorkerUrl(base));
  }
});

test("rejects forbidden schemes, credentials, query and fragment", () => {
  for (const base of [
    "//example.test/plugins/name/",
    "blob:https://example.test/plugins/name/",
    "data:text/javascript,plugins/name/",
    "https://user:password@example.test/plugins/name/",
    "https://example.test/plugins/name/?token=value",
    "/plugins/name/#fragment",
    "/plugins/name/\n",
  ]) {
    assert.throws(() => getTypstWorkerUrl(base));
  }
});

test("rejects empty query and fragment markers that URL parsing hides", () => {
  // T114R 反例：WHATWG URL 对 "…/?" 与 "…/#" 给出空 search/hash，但 href 仍保留标记，
  // 旧实现会把 worker 文件名拼进 query/fragment。
  for (const base of [
    "https://example.test/plugins/name/?",
    "https://example.test/plugins/name/#",
    "http://127.0.0.1:6806/plugins/name/?",
    "/plugins/name/?",
    "/plugins/name/#",
  ]) {
    assert.throws(() => getTypstWorkerUrl(base), /query or fragment/);
  }
});
