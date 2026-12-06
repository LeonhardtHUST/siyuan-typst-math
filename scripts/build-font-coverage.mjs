#!/usr/bin/env node
// E3-05：为随插件发布的字体生成**紧凑覆盖索引**（family → 码点区间）。
// 目的：缺字提示不必在运行时拉取 24MB 的 CJK 字体，只需读这份小 JSON。
// 用法：node scripts/build-font-coverage.mjs [--check]
import { readdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { readFontCoverage, readFontFamilyName } from "../src/features/fonts/ttf.ts";

const REPO = fileURLToPath(new URL("../", import.meta.url));
const fontsDir = join(REPO, "public/fonts");
const outFile = join(REPO, "public/font-coverage.json");

const toRanges = (codepoints) => {
  const sorted = [...codepoints].sort((a, b) => a - b);
  const ranges = [];
  for (const code of sorted) {
    const last = ranges[ranges.length - 1];
    if (last !== undefined && code === last[1] + 1) last[1] = code;
    else ranges.push([code, code]);
  }
  return ranges;
};

const entries = {};
const files = (await readdir(fontsDir)).filter((name) => /\.(ttf|otf)$/i.test(name)).sort();
for (const file of files) {
  const bytes = new Uint8Array(await readFile(join(fontsDir, file)));
  const coverage = readFontCoverage(bytes);
  if (coverage === null) {
    console.log(`SKIP  ${file}（无法解析 cmap）`);
    continue;
  }
  const family = readFontFamilyName(bytes) ?? file.replace(/\.(ttf|otf)$/i, "");
  const ranges = toRanges(coverage.codepoints);
  // 同名家族只保留首个（如 Regular 与 Bold 覆盖可能略有差异，先取首个并标注）
  if (entries[family] !== undefined) {
    console.log(`NOTE  ${file} 与已收录家族同名（${family}），保留先出现的那份`);
    continue;
  }
  entries[family] = { file, cmapFormat: coverage.cmapFormat, rangeCount: ranges.length, ranges };
  console.log(`OK    ${file} → ${family}（${coverage.codepoints.size} 码点 / ${ranges.length} 区间）`);
}

const payload = { version: 1, generatedFrom: "public/fonts", families: entries };
const json = JSON.stringify(payload);
if (process.argv.includes("--check")) {
  let current = null;
  try { current = await readFile(outFile, "utf8"); } catch { current = null; }
  if (current !== json) {
    console.log("\nfont-coverage.json 与字体不一致：请重新生成（去掉 --check）");
    process.exit(1);
  }
  console.log("\nfont-coverage.json 与字体一致");
  process.exit(0);
}
await writeFile(outFile, json, "utf8");
console.log(`\n写出 ${outFile}（${json.length} 字节，${Object.keys(entries).length} 个家族）`);
