import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { parseAst } from "rollup/parseAst";
import { typstWorkerCspPlugin } from "../../scripts/typst-worker-csp-plugin.ts";
import { typstWasmStaticFunction } from "../../src/typst/wasm-bindgen-static-functions.ts";

test("pinned static descriptors keep values, arity and fresh callable identity", () => {
  for (const [descriptor, expected] of [["return 0", 0], ["return true", true]]) {
    const callable = typstWasmStaticFunction(descriptor);
    assert.equal(callable.length, 0);
    assert.equal(callable.name, "anonymous");
    assert.equal(callable(), expected);
    assert.notEqual(callable, typstWasmStaticFunction(descriptor));
    assert.ok(Reflect.construct(callable, []) instanceof callable);
  }
  const parameter = typstWasmStaticFunction("path", "return path");
  assert.equal(parameter.length, 1);
  const argument = { path: "synthetic.typ" };
  assert.equal(parameter(argument), argument);
  assert.equal(parameter(), undefined);
});

test("known compiler builder guards throw only when the returned sentinel is called", () => {
  for (const [name, method] of [["AccessModel", "withAccessModel"], ["Registry", "withPackageRegistry"]]) {
    const message = `Dummy ${name}, please initialize compiler with ${method}()`;
    const sentinel = typstWasmStaticFunction(`throw new Error('${message}')`);
    assert.equal(sentinel.length, 0);
    assert.throws(() => sentinel(), { name: "Error", message });
  }
});

test("the Worker build targets only pinned source shapes and rejects vendor drift", async () => {
  const policy = fileURLToPath(new URL("../../src/typst/wasm-bindgen-static-functions.ts", import.meta.url));
  const plugin = typstWorkerCspPlugin(policy);
  const context = { parse: parseAst, error(message) { throw new Error(message); } };
  const transform = (code, id) => plugin.transform.call(context, code, id);
  const finalize = (code) => plugin.generateBundle.call(context, {}, { "typst-worker.mjs": { type: "chunk", fileName: "typst-worker.mjs", code } });
  assert.throws(() => finalize(""), /Missing pinned Typst browser Worker modules/);
  const load = async (relative) => {
    const file = fileURLToPath(new URL(`../../node_modules/@myriaddreamin/${relative}`, import.meta.url));
    return [await readFile(file, "utf8"), file];
  };
  for (const [module, expected] of [["typst-ts-web-compiler/pkg/typst_ts_web_compiler.mjs", 2],
    ["typst-ts-renderer/pkg/typst_ts_renderer.mjs", 1]]) {
    const [source, id] = await load(module);
    const output = transform(source, id).code;
    assert.equal([...output.matchAll(/const ret = __typstAuditedWasmFunction\(/g)].length, expected);
    assert.doesNotMatch(output, /new Function\(/);
    assert.throws(() => transform(source.replace("const ret = new Function", "const ret = Function"), id), /Pinned Typst wasm-bindgen code changed/);
    assert.equal(transform(source, id.replace("node_modules", "other")), null);
  }
  const [init, initId] = await load("typst.ts/dist/esm/init.mjs");
  const fontCode = transform(init, initId).code;
  assert.match(fontCode, /const fetcher = this\.fetcher/);
  assert.match(fontCode, /builder\.add_raw_font/);
  assert.doesNotMatch(fontCode, /new Function\(|node-fetch-cache/);
  assert.throws(() => transform(init.replace("'node-fetch-cache'", "'other'"), initId), /Pinned Typst Node fallback changed/);
  for (const pkg of ["typst-ts-web-compiler", "typst-ts-renderer"]) {
    const [shim, shimId] = await load(`${pkg}/pkg/wasm-pack-shim.mjs`);
    const shimCode = transform(shim, shimId).code;
    assert.match(shimCode, /export default _default;/);
    assert.doesNotMatch(shimCode, /new Function\(|readFileSync/);
  }
  const marker = JSON.stringify("Unsupported pinned Typst WASM Function descriptor");
  assert.throws(() => finalize("export {};"), /lacks the exact static Function policy/);
  assert.throws(() => finalize(`${marker}; new Function('return 0');`), /Dynamic JavaScript construction remains/);
  assert.throws(() => finalize(`${marker}; globalThis['eval']('0');`), /Dynamic JavaScript construction remains/);
  assert.doesNotThrow(() => finalize(`${marker}; const label = \`Function(\${'x'})\`;`));
});

test("the compatibility path accepts exact audited descriptors only", () => {
  for (const descriptor of [[], ["return 1"], ["return 0;"], ["other", "return path"], ["path", "return path", "extra"]]) {
    assert.throws(() => typstWasmStaticFunction(...descriptor), { name: "TypeError", message: "Unsupported pinned Typst WASM Function descriptor" });
  }
});
