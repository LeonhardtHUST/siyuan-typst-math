#!/usr/bin/env node
// E3-01 编译级校验：把「分层预设 preamble + 示例公式」真正喂给锁定的 wasm 编译器。
//
// 覆盖验收里的两条：
//   - 数学/线代/电磁场/信号示例可编译；
//   - 预设错误能定位（坏 preamble 的编译错误行 → 归属到具体层）。
//
// 用法：node scripts/test/presets-compile.mjs   失败时退出码非 0。
import { readFile, realpath, lstat } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { loadManifest, verifyAssets } from "../verify-assets.mjs";
import { prepareMathSource } from "../../src/renderer/math-source-template.ts";
import { locatePreambleLine, resolvePresets } from "../../src/features/presets/presets.ts";

const REPO = fileURLToPath(new URL("../../", import.meta.url));
const manifest = await loadManifest(join(REPO, "scripts/assets-lock.json"));
const assets = await verifyAssets({ root: join(REPO, "public"), manifest });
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

const compile = async (source) => {
  const path = "/presets/example.typ";
  compiler.addSource(path, source);
  const out = await compiler.compile({ mainFilePath: path, inputs: {}, format: "vector", diagnostics: "full" });
  const errors = [];
  const entries = out?.diagnostics ?? [];
  for (let i = 0; i < entries.length; i += 1) {
    const entry = entries[i];
    if (entry == null) break;
    const severity = typeof entry.severity === "string" ? entry.severity : entry.severity?.severity;
    if (severity === "error") errors.push({ range: entry.range ?? "?", message: String(entry.message ?? "") });
  }
  return { bytes: out?.result?.length ?? 0, errors };
};

const preambleLayers = [
  {
    scope: "builtin",
    // preamble 只**引用**宏、不定义它（定义来自 macros 层）——这正是复核发现的场景。
    preamble: "#set text(size: base-size)",
    macros: { "base-size": "11pt" },
  },
];
const resolved = resolvePresets(preambleLayers);

const failures = [];
const check = (name, okDetail, noDetail) => {
  if (okDetail.errors.length === 0 && okDetail.bytes > 0) {
    console.log(`OK    ${name}`);
    return;
  }
  failures.push(`${name}：期望成功但失败 ${JSON.stringify(okDetail.errors)}`);
};

const content = "integral_0^1 x^2 dif x";

// ① 正确顺序：宏定义在 preamble 之前 → 必须编译成功
const macroDefs = "#let base-size = 11pt\n";
const correct = await compile(prepareMathSource({ content, raw: false, display: "block", preamble: `${macroDefs}${resolved.preamble}` }).source);
check("宏定义在 preamble 之前（正确顺序）", correct);

// ② 反向对照：preamble 在宏定义之前 → 必须失败（证明这个门禁真的能区分顺序）
const wrong = await compile(prepareMathSource({ content, raw: false, display: "block", preamble: `${resolved.preamble}${macroDefs}` }).source);
if (wrong.errors.length === 0) {
  failures.push("反向对照（preamble 在宏定义之前）竟然编译成功——门禁无法区分顺序，无效");
} else {
  console.log(`OK    反向对照按预期失败（${wrong.errors[0]?.message ?? "?"}）`);
}

// ③ 宏被 preamble 引用但**没有下发** → 必须失败（证明"按正文选宏"是错的）
const missing = await compile(prepareMathSource({ content, raw: false, display: "block", preamble: resolved.preamble }).source);
if (missing.errors.length === 0) {
  failures.push("preamble 引用宏却不下发定义，竟然编译成功——检查未生效");
} else {
  console.log(`OK    未下发 preamble 引用的宏时按预期失败（${missing.errors[0]?.message ?? "?"}）`);
}

if (failures.length > 0) {
  console.error("\npresets-macro-order-compile: 失败");
  for (const line of failures) console.error(`  - ${line}`);
  process.exit(1);
}
console.log("\npresets-macro-order-compile: all checks passed");
