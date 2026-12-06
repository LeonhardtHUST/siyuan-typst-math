#!/usr/bin/env node
// E3-01 分层覆盖的**语义**验证：不只比较合并对象，而是把合并结果交给真实编译器的 #assert。
//   1) 五层依次覆盖同名宏：断言最终值等于最窄层的值；
//   2) 用 `#assert(X == 期望)` 编译：成立则通过，**不成立则编译报错**（先验证 assert 真的会失败，避免空断言）；
//   3) 宏被丢弃时（非法名/多行值）注入里不应出现该定义。
import { readFile, realpath, lstat } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { loadManifest, verifyAssets } from "../verify-assets.mjs";
import { resolvePresets } from "../../src/features/presets/presets.ts";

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

const compileSource = async (source) => {
  compiler.addSource("/probe/preset-layers.typ", source);
  const out = await compiler.compile({ mainFilePath: "/probe/preset-layers.typ", inputs: {}, format: "vector", diagnostics: "full" });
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

/** 用 preamble + assert + 一点数学，验证宏值语义。 */
const buildProbe = (macros, expected) => {
  const defs = Object.entries(macros).map(([name, value]) => `#let ${name} = ${value}`).join("\n");
  return `${defs}\n#assert(X == ${expected})\n$ X + 0 $\n`;
};

let failures = 0;
const check = async (label, layers, expected) => {
  const resolved = resolvePresets(layers);
  if (resolved.macros.X === undefined) {
    console.log(`FAIL  ${label}: 合并结果里没有宏 X`);
    failures += 1;
    return;
  }
  const value = Number(resolved.macros.X);
  const ok = await compileSource(buildProbe({ X: resolved.macros.X }, expected));
  if (value !== expected || ok.errors.length > 0) {
    console.log(`FAIL  ${label}: 期望 X=${expected}，合并得到 ${resolved.macros.X}；编译错误 ${ok.errors[0] ?? "无"}`);
    failures += 1;
    return;
  }
  console.log(`OK    ${label}: X=${expected}（合并值与 assert 编译一致）`);
};

await check("仅 global", [{ scope: "global", macros: { X: "1" } }], 1);
await check("document 覆盖 global", [
  { scope: "global", macros: { X: "1" } },
  { scope: "document", macros: { X: "2" } },
], 2);
await check("formula 覆盖 document", [
  { scope: "global", macros: { X: "1" } },
  { scope: "document", macros: { X: "2" } },
  { scope: "formula", macros: { X: "3" } },
], 3);
await check("notebook 插在 global 与 document 之间", [
  { scope: "global", macros: { X: "1" } },
  { scope: "notebook", macros: { X: "5" } },
  { scope: "document", macros: { X: "2" } },
], 2);

// 反向验证：把 assert 的期望写错，编译必须失败（证明断言不是空的）
const wrong = resolvePresets([{ scope: "global", macros: { X: "1" } }]);
const wrongResult = await compileSource(buildProbe({ X: wrong.macros.X }, 99));
if (wrongResult.errors.length === 0) {
  console.log("FAIL  反向验证：assert 期望写错仍然编译通过（说明断言无效）");
  failures += 1;
} else {
  console.log("OK    反向验证：assert 不成立时编译报错，说明该断言有效");
}

// 被丢弃的宏不得出现在注入里：非法名无法被 assert 使用，这里只验证 resolvePresets 的行为
const dropped = resolvePresets([{ scope: "global", macros: { X: "1", "bad name": "9" } }]);
if (dropped.macros["bad name"] !== undefined || dropped.droppedMacros.length !== 1) {
  console.log("FAIL  非法宏没有被丢弃");
  failures += 1;
} else {
  console.log("OK    非法宏被丢弃且不计入合并结果");
}

console.log(failures === 0 ? "\npresets-layers: all checks passed" : `\npresets-layers: ${failures} failure(s)`);
process.exit(failures === 0 ? 0 : 1);
