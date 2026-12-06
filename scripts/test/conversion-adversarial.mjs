#!/usr/bin/env node
// E3-02 对抗性边界探测：验证「子集声明」与「实现行为」是否一致。
//   1) 清单里每个 latex 示例 → 正向转换 → 用锁定 wasm 编译；可逆项再做反向转换；
//   2) 一组对抗输入（嵌套/深括号/空参数/环境里面放环境…）：要么转换成功且**能编译**，要么明确拒绝。
// 任何一条不满足都退出 1。
import { readFile, realpath, lstat } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { loadManifest, verifyAssets } from "../verify-assets.mjs";
import { prepareMathSource } from "../../src/renderer/math-source-template.ts";
import { convertLatexToTypst } from "../../src/features/conversion/latex-to-typst.ts";
import { convertTypstToLatex } from "../../src/features/conversion/typst-to-latex.ts";
import { structuralSubset } from "../../src/features/conversion/subset.ts";

const REPO = fileURLToPath(new URL("../../", import.meta.url));
const manifest = await loadManifest(join(REPO, "scripts/assets-lock.json"));
const assets = await verifyAssets({ root: join(REPO, "public"), manifest });
const index = new Map();
for (const a of manifest.assets) index.set(join(assets.root, ...a.path.split("/")), a);
const fetchBridge = async (t) => {
  const raw = typeof t === "string" ? t : t instanceof URL ? t.href : String(t?.url ?? t);
  const resolved = await realpath(fileURLToPath(new URL(raw)));
  await lstat(resolved);
  if (!index.has(resolved)) throw new Error("not in manifest");
  return new Response(new Uint8Array(await readFile(resolved)), {
    headers: { "content-type": resolved.endsWith(".wasm") ? "application/wasm" : "application/octet-stream" },
  });
};
globalThis.fetch = fetchBridge;
const cm = await import("@myriaddreamin/typst.ts/dist/esm/compiler.mjs");
const om = await import("@myriaddreamin/typst.ts/dist/esm/options.init.mjs");
const compiler = cm.createTypstCompiler();
await compiler.init({
  getModule: () => pathToFileURL(join(assets.root, "wasm/typst_ts_web_compiler_bg.wasm")).href,
  beforeBuild: [om.preloadFontAssets({
    assets: ["text", "cjk"],
    assetUrlPrefix: pathToFileURL(join(assets.root, "fonts") + "/").href,
    fetcher: fetchBridge,
  })],
});

const compileTypst = async (content) => {
  const prepared = prepareMathSource({ content, raw: false, display: "block" });
  compiler.addSource("/probe/adv.typ", prepared.source);
  const out = await compiler.compile({ mainFilePath: "/probe/adv.typ", inputs: {}, format: "vector", diagnostics: "full" });
  const errors = [];
  const entries = out?.diagnostics ?? [];
  for (let i = 0; i < entries.length; i += 1) {
    const e = entries[i];
    if (e == null) break;
    const sev = typeof e.severity === "string" ? e.severity : e.severity?.severity;
    if (sev === "error") errors.push(`${e.range ?? "?"}: ${e.message}`);
  }
  return { bytes: out?.result?.length ?? 0, errors };
};

let failures = 0;
const fail = (msg) => { console.log(`FAIL  ${msg}`); failures += 1; };

// 1) 清单声明 vs 实现
for (const entry of structuralSubset) {
  const forward = convertLatexToTypst(entry.latex);
  if (forward.status !== "converted") { fail(`${entry.id}: 清单示例被拒绝（${forward.reason}）`); continue; }
  const compiled = await compileTypst(forward.source);
  if (compiled.errors.length > 0 || compiled.bytes === 0) {
    fail(`${entry.id}: 清单示例转换后不能编译：${compiled.errors[0] ?? "空输出"}`);
  }
  // 清单**声明的 typst 形态**也必须能编译——上一版只编译"转换结果"，漏掉了声明本身（对抗探测的漏检点）。
  const declared = await compileTypst(entry.typst);
  if (declared.errors.length > 0 || declared.bytes === 0) {
    fail(`${entry.id}: 清单声明的 typst 不能编译：${declared.errors[0] ?? "空输出"}（${entry.typst}）`);
  }
  // 声明形态若标注可逆，反向转换器必须接受它
  if (entry.reversible) {
    const declaredBack = convertTypstToLatex(entry.typst);
    if (declaredBack.status !== "converted") {
      fail(`${entry.id}: 声明可逆，但反向不接受清单声明的 typst（${declaredBack.reason}）`);
    }
  }
  if (entry.reversible) {
    const back = convertTypstToLatex(forward.source);
    if (back.status !== "converted") {
      fail(`${entry.id}: 标注可逆但反向被拒绝（${back.reason}）`);
    }
  } else if (typeof entry.loss !== "string" || entry.loss.length === 0) {
    fail(`${entry.id}: 标注不可逆但没有写损失说明`);
  }
}
console.log(`subset declared/implemented checks: ${structuralSubset.length} entries`);

// 2) 对抗输入
const adversarial = [
  "\\frac{\\frac{1}{2}}{\\frac{3}{4}}",
  "\\sqrt{\\sqrt{x}}",
  "\\left(\\frac{a}{b}\\right)",
  "\\begin{pmatrix} \\frac{1}{2} & x \\\\ \\sqrt{y} & 3 \\end{pmatrix}",
  "\\begin{cases} \\frac{1}{2} & x > 0 \\\\ 0 & x \\le 0 \\end{cases}",
  "x^{a^{b}}",
  "x_{i_{j}}",
  "\\sum_{i=1}^{n} \\sum_{j=1}^{m} a_{ij}",
  "\\text{如果 } x > 0",
  "\\alpha\\beta\\gamma",
  "\\frac{a}{b} + \\frac{c}{d} = \\frac{ad+bc}{bd}",
  "\\begin{bmatrix} 1 & 0 \\\\ 0 & 1 \\end{bmatrix}",
  "\\int_0^1 \\int_0^1 f(x,y) \\, dx \\, dy",
  "\\overset{a}{\\underset{b}{c}}",
  "\\left\\{ \\frac{a}{b} \\right\\}",
];
for (const latex of adversarial) {
  const forward = convertLatexToTypst(latex);
  if (forward.status !== "converted") {
    // 拒绝也允许，但必须给出原因
    if (typeof forward.reason !== "string" || forward.reason.length === 0) fail(`对抗输入被拒绝但没原因：${latex}`);
    else console.log(`REFUSED ok  ${JSON.stringify(latex)} → ${forward.reason}`);
    continue;
  }
  const compiled = await compileTypst(forward.source);
  if (compiled.errors.length > 0 || compiled.bytes === 0) {
    fail(`对抗输入转换后不能编译：${JSON.stringify(latex)} → ${JSON.stringify(forward.source)}（${compiled.errors[0] ?? "空输出"}）`);
  }
}
console.log(`adversarial inputs: ${adversarial.length}`);

// 3) 已知边界：反向产出必须在正向子集内，否则"往返"不可承诺
const roundTripTargets = adversarial.slice(0, 8);
for (const latex of roundTripTargets) {
  const forward = convertLatexToTypst(latex);
  if (forward.status !== "converted") continue;
  const back = convertTypstToLatex(forward.source);
  if (back.status !== "converted") continue;
  const again = convertLatexToTypst(back.source);
  if (again.status !== "converted") {
    console.log(`NOTE 往返断点（已记录，不判失败）：${JSON.stringify(latex)} → ${JSON.stringify(back.source)} 反向不在正向子集内`);
  }
}

console.log(failures === 0 ? "\nadversarial: all checks passed" : `\nadversarial: ${failures} failure(s)`);
process.exit(failures === 0 ? 0 : 1);
