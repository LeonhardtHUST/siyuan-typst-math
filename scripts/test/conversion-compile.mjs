#!/usr/bin/env node
// 转换结果的**编译级**校验：把转换器输出的 Typst 真正喂给锁定的 wasm 编译器。
//
// 为什么需要它：语法层测试只能证明"我们生成了我们期望的字符串"，不能证明"Typst 接受它"。
// 2026-11-25 的复核就用真实引擎发现了两处此前全绿的缺陷：
//   1) cases 输出 `cases(a, cond; b, cond)` → 报 "expected content, found array"；
//   2) 多字母 `ab` 被当成一个标识符 → 报 unknown variable。
// 用法：node scripts/test/conversion-compile.mjs   失败时退出码非 0。
import assert from "node:assert/strict";
import { readFile, realpath, lstat } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { loadManifest, verifyAssets } from "../verify-assets.mjs";
import { prepareMathSource } from "../../src/renderer/math-source-template.ts";
import { structuralSubset } from "../../src/features/conversion/subset.ts";
import { convertLatexToTypst } from "../../src/features/conversion/latex-to-typst.ts";
import { convertTypstToLatex } from "../../src/features/conversion/typst-to-latex.ts";
import { previewFormulaConversion } from "../../src/features/conversion/preview.ts";

const REPO = fileURLToPath(new URL("../../", import.meta.url));
const manifest = await loadManifest(join(REPO, "scripts/assets-lock.json"));
const assets = await verifyAssets({ root: join(REPO, "public"), manifest });
assert.ok(assets.ok, `locked asset verification failed: ${JSON.stringify(assets.failures)}`);
const index = new Map();
for (const asset of manifest.assets) index.set(join(assets.root, ...asset.path.split("/")), asset);

const fetchBridge = async (target) => {
  const raw = typeof target === "string" ? target : target instanceof URL ? target.href : String(target?.url ?? target);
  const parsed = new URL(raw);
  if (parsed.protocol !== "file:") throw new Error("blocked");
  const requested = fileURLToPath(parsed);
  await lstat(requested);
  const resolved = await realpath(requested);
  const declared = index.get(resolved);
  if (declared === undefined) throw new Error("not in manifest");
  const bytes = new Uint8Array(await readFile(resolved));
  return new Response(bytes, {
    headers: { "content-type": declared.path.endsWith(".wasm") ? "application/wasm" : "application/octet-stream" },
  });
};
globalThis.fetch = fetchBridge;

const compilerModule = await import("@myriaddreamin/typst.ts/dist/esm/compiler.mjs");
const optionsModule = await import("@myriaddreamin/typst.ts/dist/esm/options.init.mjs");
const compiler = compilerModule.createTypstCompiler();
await compiler.init({
  getModule: () => pathToFileURL(join(assets.root, "wasm/typst_ts_web_compiler_bg.wasm")).href,
  beforeBuild: [
    optionsModule.preloadFontAssets({
      assets: ["text", "cjk"],
      assetUrlPrefix: pathToFileURL(join(assets.root, "fonts") + "/").href,
      fetcher: fetchBridge,
    }),
  ],
});

/**
 * 语料分两类：
 *   - 正向必须能编译（覆盖转换器接受的写法，含多字母并置）；
 *   - 往返只对**声明子集里的可逆构造**要求（`f(x)` 这种函数调用式并置不在子集内，
 *     反向按设计拒绝，属"不承诺任意可逆"）。
 */
const forwardOnly = [
  "\\int_0^1 f(x) dx",
];
const corpus = [
  "x + 1",
  "ab",
  "\\frac{ab}{cd}",
  "\\frac{1}{2}",
  "\\sqrt{x}",
  "\\sqrt[3]{x}",
  "\\text{if } x > 0",
  "\\alpha + \\beta",
  "x^2",
  "x_i",
  "x_i^2",
  "x^{a+b}",
  "\\left( x + 1 \\right)",
  "\\left[ y \\right]",
  "\\left\\{ z \\right\\}",
  "|w|",
  "\\overset{a}{b}",
  "\\underset{a}{b}",
  "\\begin{pmatrix} a & b \\\\ c & d \\end{pmatrix}",
  "\\begin{bmatrix} 1 & 2 \\\\ 3 & 4 \\end{bmatrix}",
  "\\begin{cases} a & x > 0 \\\\ b & x \\le 0 \\end{cases}",
  "\\sum_{i=1}^{n} a_i",
];

// 固定字符串来自 tests/features/conversion-preview.test.mjs:15–44；只验字符串与 Typst 编译，不验数学等价。
const fixedCases = [
  {
    id: "cases-single-column",
    latex: String.raw`\begin{cases} a \\ b \end{cases}`,
    typst: "cases(a, b)",
    noteIds: [],
  },
  {
    id: "cases-quoted-bar",
    latex: String.raw`\begin{cases} \left| \text{|} \right| \\ b \end{cases}`,
    typst: 'cases(|"|"|, b)',
    noteIds: ["left-right-bar"],
  },
  {
    id: "cases-quoted-paren",
    latex: String.raw`\begin{cases} \left( \text{)} \right) \\ b \end{cases}`,
    typst: 'cases((")"), b)',
    noteIds: ["left-right-paren"],
  },
];

const compileTypst = async (source, path = "/probe/conversion.typ") => {
  const prepared = prepareMathSource({ content: source, raw: false, display: "block" });
  compiler.addSource(path, prepared.source);
  const out = await compiler.compile({ mainFilePath: path, inputs: {}, format: "vector", diagnostics: "full" });
  const diagnostics = [];
  const entries = out?.diagnostics ?? [];
  for (let i = 0; i < entries.length; i += 1) {
    const entry = entries[i];
    if (entry == null) break;
    const severity = typeof entry.severity === "string" ? entry.severity : entry.severity?.severity;
    if (severity === "error") diagnostics.push(`${entry.range ?? "?"}: ${entry.message}`);
  }
  return { bytes: out?.result?.length ?? 0, errors: diagnostics };
};

const assertCompiled = (stages) => {
  assert.ok(
    Object.values(stages).every(({ bytes, errors }) => bytes > 0 && errors.length === 0),
    `expected non-empty vectors and no compile errors: ${JSON.stringify(stages)}`,
  );
};

const runCase = async (group, label, check) => {
  try {
    const evidence = await check();
    console.log(`PASS ${group} ${label} ${JSON.stringify(evidence)}`);
    return 1;
  } catch (error) {
    console.error(`FAIL ${group} ${label}: ${error}`);
    return 0;
  }
};

const checkConversion = async (latex, roundtrip) => {
  const forward = convertLatexToTypst(latex);
  assert.equal(forward.status, "converted", `forward: ${forward.reason}`);
  const compiled = { forward: await compileTypst(forward.source) };
  assertCompiled(compiled);
  if (!roundtrip) return { forwardTypst: forward.source, compiled };

  const back = convertTypstToLatex(forward.source);
  assert.equal(back.status, "converted", `reverse: ${back.reason}`);
  const again = convertLatexToTypst(back.source);
  assert.equal(again.status, "converted", `second forward: ${again.reason}`);
  compiled.roundtrip = await compileTypst(again.source);
  assertCompiled(compiled);
  return { forwardTypst: forward.source, roundtripTypst: again.source, compiled };
};

const checkFixedCase = async ({ id, latex, typst, noteIds }) => {
  const wrapped = `\\t{${typst}}`;
  const checkPreview = (stage, source, direction, target) => {
    const result = previewFormulaConversion(id, source, direction);
    assert.equal(result.status, "converted", `${stage} preview: ${result.reason}`);
    assert.equal(result.source, source, `${stage} preview must preserve its source`);
    assert.equal(result.target, target, `${stage} preview target`);
    assert.deepEqual(result.notes.map((note) => note.id), noteIds, `${stage} preview loss IDs`);
    return result;
  };
  const forward = checkPreview("forward", latex, "latex-to-typst", wrapped);
  const back = checkPreview("reverse", forward.target, "typst-to-latex", latex);
  const again = checkPreview("second forward", back.target, "latex-to-typst", wrapped);
  assert.deepEqual(back.notes, forward.notes, "reverse preview must preserve loss notes");

  // Only compile Typst. The wrapper is preview intent, not part of the Typst source.
  const compiled = {
    forward: await compileTypst(forward.target.slice(3, -1), `/probe/${id}-forward.typ`),
    roundtrip: await compileTypst(again.target.slice(3, -1), `/probe/${id}-roundtrip.typ`),
  };
  assertCompiled(compiled);
  return { latex, forwardTypst: forward.target, reverseLatex: back.target, roundtripTypst: again.target, noteIds, compiled };
};

let corpusPassed = 0;
for (const latex of corpus) {
  corpusPassed += await runCase("roundtrip", JSON.stringify(latex), () => checkConversion(latex, true));
}
let forwardOnlyPassed = 0;
for (const latex of forwardOnly) {
  forwardOnlyPassed += await runCase("forward-only", JSON.stringify(latex), () => checkConversion(latex, false));
}

let fixedPassed = 0;
const fixedHits = [];
for (const fixture of fixedCases) {
  fixedHits.push(fixture.id);
  fixedPassed += await runCase("fixed-roundtrip", fixture.id, () => checkFixedCase(fixture));
}
assert.deepEqual(fixedHits, ["cases-single-column", "cases-quoted-bar", "cases-quoted-paren"], "all three fixed cases must run");

// 清单里的每个 Typst 示例都必须能编译；不受其它类别的失败影响。
let subsetPassed = 0;
for (const { id, typst } of structuralSubset) {
  subsetPassed += await runCase("subset-example", id, async () => {
    const compiled = { example: await compileTypst(typst) };
    assertCompiled(compiled);
    return { typst, compiled };
  });
}
const roundtripTotal = corpus.length + fixedCases.length;
const roundtripPassed = corpusPassed + fixedPassed;
console.log(`subset examples compiled: ${subsetPassed}/${structuralSubset.length}`);
console.log(`forward-only compiled: ${forwardOnlyPassed}/${forwardOnly.length}`);
console.log(`symmetric roundtrip compiled: ${roundtripPassed}/${roundtripTotal} (existing corpus ${corpusPassed}/${corpus.length}; fixed cases ${fixedPassed}/${fixedCases.length})`);
const failures = (structuralSubset.length - subsetPassed) + (forwardOnly.length - forwardOnlyPassed) + (roundtripTotal - roundtripPassed);
console.log(`conversion-compile: ${failures} failure(s)`);
process.exitCode = failures === 0 ? 0 : 1;
