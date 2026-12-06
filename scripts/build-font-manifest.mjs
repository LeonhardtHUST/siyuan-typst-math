#!/usr/bin/env node
// E3-05：生成 font-manifest.json（家族 / 文件 / 体积 / 摘要 / 许可），供设置面板展示"许可与资源预算"。
// 许可来源只认随包许可清单 dist/licenses/SOURCES.json 的 fontFamilies[]，匹配不上就留 null（不猜）。
import { readdir, readFile, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { readFontCoverage, readFontFamilyName } from "../src/features/fonts/ttf.ts";

const REPO = fileURLToPath(new URL("../", import.meta.url));
const fontsDir = join(REPO, "public/fonts");
// The license index is authored under `public/` and copied into `dist` by the
// build, so read the authored file: a clean checkout has no `dist` yet and must
// still produce the same manifest as a rebuilt tree.
const sourcesPath = join(REPO, "public/licenses/SOURCES.json");
const outFile = join(REPO, "public/font-manifest.json");

let fontFamilies = [];
try {
  const sources = JSON.parse(await readFile(sourcesPath, "utf8"));
  fontFamilies = Array.isArray(sources.fontFamilies) ? sources.fontFamilies : [];
} catch (error) {
  console.log(`NOTE  许可清单不可读（${sourcesPath}）：所有字体将标记为许可未知`);
}

/** 从 upstreamNoticeGlob 里取"词干"：`files/fonts/LibertinusSerif-*.otf` → `libertinusserif-` */
const globStem = (glob) => {
  const base = String(glob).split("/").pop() ?? "";
  return base.replace(/\*.*$/, "").toLowerCase();
};

const licenseFor = (fileName) => {
  const lower = fileName.toLowerCase();
  const hit = fontFamilies.find((entry) => {
    const stem = globStem(entry.upstreamNoticeGlob ?? "");
    return stem.length > 0 && lower.startsWith(stem);
  });
  return hit === undefined ? null : { component: hit.component, license: hit.declaredLicense };
};

const files = (await readdir(fontsDir)).filter((name) => /\.(ttf|otf)$/i.test(name)).sort();
const entries = [];
const missingLicense = [];
for (const file of files) {
  const bytes = new Uint8Array(await readFile(join(fontsDir, file)));
  const coverage = readFontCoverage(bytes);
  const family = readFontFamilyName(bytes) ?? file.replace(/\.(ttf|otf)$/i, "");
  const sha256 = createHash("sha256").update(bytes).digest("hex");
  const license = licenseFor(file);
  if (license === null) missingLicense.push(file);
  entries.push({
    family,
    file,
    sizeBytes: bytes.byteLength,
    sha256,
    cmapFormat: coverage?.cmapFormat ?? null,
    codepoints: coverage?.codepoints.size ?? 0,
    license,
  });
}

const totalBytes = entries.reduce((sum, entry) => sum + entry.sizeBytes, 0);
const payload = {
  version: 1,
  generatedFrom: "public/fonts + public/licenses/SOURCES.json",
  totalBytes,
  count: entries.length,
  missingLicense,
  fonts: entries,
};
const json = JSON.stringify(payload);
if (process.argv.includes("--check")) {
  let current = null;
  try { current = await readFile(outFile, "utf8"); } catch { current = null; }
  if (current !== json) { console.log("\nfont-manifest.json 与实际字体/许可不一致：请重新生成"); process.exit(1); }
  console.log("\nfont-manifest.json 与字体/许可一致");
  process.exit(0);
}
await writeFile(outFile, json, "utf8");
console.log(`写出 ${outFile}（${json.length} 字节，${payload.count} 个字体，总 ${(totalBytes / 1048576).toFixed(1)} MiB）`);
if (missingLicense.length > 0) console.log(`NOTE  未匹配到许可的字体：${missingLicense.join("、")}`);
