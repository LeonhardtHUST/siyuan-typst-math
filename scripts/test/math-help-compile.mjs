#!/usr/bin/env node
// Compile every built-in mathematical help example with the locked production
// Typst compiler. This standalone process never fetches undeclared assets.
import assert from "node:assert/strict";
import { readFile, realpath } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { loadManifest, verifyAssets } from "../verify-assets.mjs";
import { prepareMathSource } from "../../src/renderer/math-source-template.ts";
import { getMathCompletions, lookupMathHelp } from "../../src/editor/math-language.ts";
import { extraHelp, mathUsage } from "../../src/editor/typst-terms.ts";

const root = fileURLToPath(new URL("../../", import.meta.url));
const manifest = await loadManifest(join(root, "scripts/assets-lock.json"));
const assets = await verifyAssets({ root: join(root, "public"), manifest });
const inventory = new Map(manifest.assets.map(item => [join(assets.root, ...item.path.split("/")), item]));
const localFetch = async target => {
  const url = new URL(typeof target === "string" ? target : target instanceof URL ? target.href : target.url);
  if (url.protocol !== "file:") throw Error("non-local help asset refused");
  const file = await realpath(fileURLToPath(url));
  const entry = inventory.get(file);
  if (!entry) throw Error("unlocked help asset refused");
  return new Response(await readFile(file), {
    headers: { "content-type": entry.path.endsWith(".wasm") ? "application/wasm" : "application/octet-stream" },
  });
};
globalThis.fetch = localFetch;
const [{ createTypstCompiler }, { preloadFontAssets }] = await Promise.all([
  import("@myriaddreamin/typst.ts/dist/esm/compiler.mjs"),
  import("@myriaddreamin/typst.ts/dist/esm/options.init.mjs"),
]);
const compiler = createTypstCompiler();
await compiler.init({
  getModule: () => pathToFileURL(join(assets.root, "wasm/typst_ts_web_compiler_bg.wasm")).href,
  beforeBuild: [preloadFontAssets({
    assets: ["text", "cjk"],
    assetUrlPrefix: pathToFileURL(join(assets.root, "fonts") + "/").href,
    fetcher: localFetch,
  })],
});

const names = new Set([...Object.keys(extraHelp), ...Object.keys(mathUsage)]);
for (const character of "abcdefghijklmnopqrstuvwxyz") {
  for (const entry of getMathCompletions({
    source: character, position: 1, dialect: "typst", explicit: true, maxResults: 40,
  })) names.add(entry.label);
}
let total = 0;
let codeExamples = 0;
const failures = [];
for (const name of names) {
  const help = lookupMathHelp(name, "en", "typst");
  assert.ok(help?.examples.length, `${name}: help must contain an example`);
  for (const example of help.examples) {
    // Scripting snippets can require variables, files or statement context;
    // the help card deliberately displays those as code, never as equations.
    if (!example.math) { codeExamples++; continue; }
    const mainFilePath = "/probe/math-help.typ";
    const prepared = prepareMathSource({ content: example.source, raw: false, display: "block" });
    compiler.addSource(mainFilePath, prepared.source);
    const result = await compiler.compile({ mainFilePath, inputs: {}, format: "vector", diagnostics: "full" });
    const errors = Array.from(result?.diagnostics ?? [])
      .filter(item => (typeof item.severity === "string" ? item.severity : item.severity?.severity) === "error")
      .map(item => item.message);
    total++;
    if (errors.length || !result?.result?.length) failures.push({ name, source: example.source, errors });
  }
}
console.log(JSON.stringify({ mathematicalExamples: total, codeExamples, failures }, null, 2));
assert.ok(total > 0, "the mathematical help corpus must not be empty");
assert.deepEqual(failures, [], "every rendered help example must compile with the production engine");
