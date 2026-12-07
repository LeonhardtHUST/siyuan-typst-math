#!/usr/bin/env node
/**
 * OPT-FONT-01 / WP-02：真实子集实测（只读；产物在 tmp/，不碰 public/）。
 *
 * 用本机 fontTools 的 pyftsubset 生成真实子集字体，再对子集做 gzip9 / brotli9 与
 * woff2 体积测量。每一步单独设超时并**逐步落盘**：Noto CJK 这类 6 万字形 CFF 字体
 * 的子集化可能跑很久，某一步失败/超时只会被记成该步 status=timeout，不会让整份
 * 产物消失，也不会用估算数字冒充实测。
 *
 * 产物：tmp/opt-bench/font-subsets.json
 * 用法：node scripts/test/opt-font-subsets.mjs [--out <path>] [--cjk-timeout-ms 480000]
 * 退出码：0 = 至少有一步成功；1 = 全部失败（此时产物里每步都有失败原因）。
 */
import { createHash } from "node:crypto";
import { execFile } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { brotliCompressSync, constants as zlibConstants, gzipSync } from "node:zlib";

const execFileAsync = promisify(execFile);
const REPO = fileURLToPath(new URL("../../", import.meta.url));
const FONTS_DIR = join(REPO, "public/fonts");
const argv = process.argv.slice(2);
const argValue = (name, fallback) => {
  const index = argv.indexOf(name);
  return index >= 0 && argv[index + 1] !== undefined ? argv[index + 1] : fallback;
};
const OUT = argValue("--out", join(REPO, "tmp/opt-bench/font-subsets.json"));
const CJK_TIMEOUT = Number(argValue("--cjk-timeout-ms", "480000"));

const compress = (bytes) => ({
  size: bytes.byteLength,
  gzip9: gzipSync(bytes, { level: 9 }).byteLength,
  brotli9: brotliCompressSync(bytes, { params: {
    [zlibConstants.BROTLI_PARAM_QUALITY]: 9,
    [zlibConstants.BROTLI_PARAM_MODE]: zlibConstants.BROTLI_MODE_GENERIC,
  } }).byteLength,
});

const MATH_UNICODE_RANGES = [
  [0x0020, 0x007e], [0x00a0, 0x00ff], [0x0100, 0x017f], [0x0370, 0x03ff], [0x0400, 0x045f],
  [0x2000, 0x206f], [0x2070, 0x209f], [0x20a0, 0x20cf], [0x20d0, 0x20ff], [0x2100, 0x214f],
  [0x2150, 0x218f], [0x2190, 0x21ff], [0x2200, 0x22ff], [0x2300, 0x23ff], [0x2500, 0x257f],
  [0x25a0, 0x25ff], [0x2600, 0x26ff], [0x27c0, 0x27ef], [0x27f0, 0x27ff], [0x2900, 0x297f],
  [0x2980, 0x29ff], [0x2a00, 0x2aff], [0x2b00, 0x2bff], [0x3000, 0x303f], [0xfe00, 0xfe0f],
  [0x1d400, 0x1d7ff],
];
const toUnicodes = (ranges) => ranges.map(([a, b]) => `${a.toString(16)}-${b.toString(16)}`).join(",");

const MATH_FILES = [
  "NewCMMath-Regular.otf", "NewCMMath-Bold.otf",
  "LibertinusSerif-Regular.otf", "LibertinusSerif-Italic.otf",
  "LibertinusSerif-Bold.otf", "LibertinusSerif-BoldItalic.otf",
  "DejaVuSansMono.ttf",
];
const CJK_FILE = "NotoSerifCJKsc-Regular.otf";
const CJK_WIDTH_RANGES = [[0x3000, 0x303f], [0xff00, 0xffef], [0x4e00, 0x9fff]];

async function pyftsubset(python, src, out, unicodes, { flavor, timeoutMs, layoutFeatures } = {}) {
  const args = ["-m", "fontTools.subset", src, `--unicodes=${unicodes}`,
    "--name-IDs=*", "--no-recalc-timestamp", `--output-file=${out}`];
  if (layoutFeatures === "*") args.push("--layout-features=*");
  if (flavor !== undefined) args.push(`--flavor=${flavor}`);
  const started = Date.now();
  await execFileAsync(python, args, { timeout: timeoutMs ?? 180000, maxBuffer: 8 * 1024 * 1024 });
  return Date.now() - started;
}

async function main() {
  const report = {
    schema: "opt-font-subsets/v1",
    generatedAt: new Date().toISOString(),
    method: {
      tool: "pyftsubset (fontTools) via python3 -m fontTools.subset",
      note: "subset bytes are measured on locally produced files; woff2 is a separate container that Typst/preloadRemoteFonts cannot read directly",
      scope: "size only — subset rendering fidelity was NOT verified by this script (see FONT-LOADING-ANALYSIS.md §5)",
    },
    steps: [],
  };
  await mkdir(dirname(OUT), { recursive: true });
  const flush = async () => writeFile(OUT, JSON.stringify(report, null, 2), "utf8");

  let python = null;
  for (const candidate of [process.env.OPT_PYTHON, "python3", "python"].filter(Boolean)) {
    try {
      const { stdout } = await execFileAsync(candidate, ["-c", "import fontTools,brotli;print(fontTools.version)"], { timeout: 30000 });
      python = candidate;
      report.tool = { python: candidate, fontTools: stdout.trim() };
      break;
    } catch { /* 下一个 */ }
  }
  if (python === null) {
    report.steps.push({ id: "tool", status: "unavailable", reason: "no python with fontTools+brotli" });
    await flush();
    console.log("fontTools unavailable — nothing measured");
    process.exit(1);
  }

  const lock = JSON.parse(await readFile(join(REPO, "scripts/assets-lock.json"), "utf8"));
  const lockSize = new Map(lock.assets.map((asset) => [asset.path.replace(/^fonts\//, ""), asset.size]));
  const workDir = await mkdtemp(join(tmpdir(), "opt-font-subsets-"));
  const mathFiles = [];
  try {
    const unicodes = toUnicodes(MATH_UNICODE_RANGES);
    for (const file of MATH_FILES) {
      const tag = file.replace(/\W+/g, "_");
      const src = join(FONTS_DIR, file);
      const outFont = join(workDir, `${tag}.otf`);
      const outWoff2 = join(workDir, `${tag}.woff2`);
      const step = { id: `math:${file}`, status: "ok" };
      try {
        step.ms = await pyftsubset(python, src, outFont, unicodes, { layoutFeatures: "*", timeoutMs: 240000 });
        const bytes = await readFile(outFont);
        Object.assign(step, compress(bytes));
        step.fullBytes = lockSize.get(file) ?? null;
        step.ratio = step.fullBytes === null ? null : Number((step.size / step.fullBytes).toFixed(4));
        try {
          await pyftsubset(python, src, outWoff2, unicodes, { layoutFeatures: "*", flavor: "woff2", timeoutMs: 240000 });
          step.woff2Bytes = (await stat(outWoff2)).size;
        } catch (error) {
          step.woff2 = `failed: ${String(error).slice(0, 160)}`;
        }
        mathFiles.push(step);
      } catch (error) {
        step.status = error?.killed ? "timeout" : "failed";
        step.reason = String(error).slice(0, 200);
      }
      report.steps.push(step);
      await flush();
      console.log(`${step.status === "ok" ? "OK  " : "FAIL"} ${file}: ${step.size ?? "?"} / ${step.fullBytes ?? "?"} bytes`);
    }
    report.mathTotals = {
      files: mathFiles.length,
      fullRaw: mathFiles.reduce((t, e) => t + (e.fullBytes ?? 0), 0),
      subsetRaw: mathFiles.reduce((t, e) => t + (e.size ?? 0), 0),
      subsetGzip9: mathFiles.reduce((t, e) => t + (e.gzip9 ?? 0), 0),
      subsetBrotli9: mathFiles.reduce((t, e) => t + (e.brotli9 ?? 0), 0),
      subsetWoff2: mathFiles.reduce((t, e) => t + (e.woff2Bytes ?? 0), 0),
    };
    report.mathTotals.ratioRaw = Number((report.mathTotals.subsetRaw / report.mathTotals.fullRaw).toFixed(4));
    await flush();

    // ── CJK：单独计时；整块宽度子集 + 递进字符数 ──────────────────────────────
    const cjkSrc = join(FONTS_DIR, CJK_FILE);
    const cjkFull = lockSize.get(CJK_FILE);
    const cjkSteps = [
      { id: "cjk:width", label: "U+3000-303F + U+FF00-FFEF + U+4E00-9FFF", unicodes: toUnicodes(CJK_WIDTH_RANGES) },
    ];
    for (const step of cjkSteps) {
      const outFont = join(workDir, `${step.id.replace(/\W+/g, "_")}.otf`);
      const started = Date.now();
      try {
        step.ms = await pyftsubset(python, cjkSrc, outFont, step.unicodes, { timeoutMs: CJK_TIMEOUT });
        const bytes = await readFile(outFont);
        Object.assign(step, compress(bytes));
        step.fullBytes = cjkFull;
        step.ratio = Number((step.size / cjkFull).toFixed(4));
        step.status = "ok";
        try {
          const woff2Out = join(workDir, "cjk_width.woff2");
          await pyftsubset(python, cjkSrc, woff2Out, step.unicodes, { flavor: "woff2", timeoutMs: CJK_TIMEOUT });
          step.woff2Bytes = (await stat(woff2Out)).size;
        } catch (error) {
          step.woff2 = `failed: ${String(error).slice(0, 160)}`;
        }
      } catch (error) {
        step.status = error?.killed ? "timeout" : "failed";
        step.reason = String(error).slice(0, 200);
        step.elapsedMs = Date.now() - started;
      }
      report.steps.push(step);
      await flush();
      console.log(`${step.status === "ok" ? "OK  " : "FAIL"} ${step.id}: ${step.size ?? "?"} bytes (${step.ms ?? step.elapsedMs} ms)`);
    }
  } finally {
    await rm(workDir, { recursive: true, force: true });
  }
  report.finishedAt = new Date().toISOString();
  await flush();
  const ok = report.steps.filter((step) => step.status === "ok").length;
  console.log(`steps ok ${ok}/${report.steps.length} → ${OUT}`);
  process.exit(ok === 0 ? 1 : 0);
}

await main();
