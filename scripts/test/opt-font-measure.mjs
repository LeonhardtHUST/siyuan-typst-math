#!/usr/bin/env node
/**
 * OPT-FONT-01 / WP-02：字体按需加载的**实测**度量脚本（只读，不改生产代码）。
 *
 * 产出：tmp/opt-bench/font-loading.json
 *
 * 度量口径（全部本机实测，不估算）：
 *   1. 逐文件读取 scripts/assets-lock.json 声明的 25 项资产，核对 size 与 sha256；
 *   2. 每个文件用 node:zlib 做 gzip level 9 与 brotli quality 9，按分组求和；
 *   3. 若本机有 python3 + fontTools，用真实 pyftsubset 生成子集，再对子集做同样的
 *      gzip9 / brotli9，并额外产出 woff2 体积（woff2 自带 brotli，不能再叠加）；
 *   4. 没有 fontTools 时子集部分标 unexplored，绝不填估算数字充数。
 *
 * 明确的口径边界：
 *   - 这是**本机 zlib 压缩后的字节数**，不是 HTTP 传输字节。真实传输还要叠加
 *     响应头、TLS、HTTP/2 帧、反向代理/CDN 是否启用 br、以及缓存命中率。
 *   - 子集体只度量**体积**，不证明 Typst 渲染结果与全量字体逐字节一致（见报告 §5）。
 *   - 不联网、不写 public/、不跑 build。
 *
 * 用法：
 *   node scripts/test/opt-font-measure.mjs [--json] [--out <path>] [--skip-subsets]
 * 退出码：0 = 全部度量成功；1 = 资产缺失/摘要不符/度量失败。
 */
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { execFile } from "node:child_process";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { gzipSync, brotliCompressSync, constants as zlibConstants } from "node:zlib";

const execFileAsync = promisify(execFile);
const REPO = fileURLToPath(new URL("../../", import.meta.url));
const FONTS_DIR = join(REPO, "public/fonts");
const WASM_DIR = join(REPO, "public/wasm");

const argv = process.argv.slice(2);
const hasFlag = (name) => argv.includes(name);
const argValue = (name, fallback) => {
  const index = argv.indexOf(name);
  return index >= 0 && argv[index + 1] !== undefined ? argv[index + 1] : fallback;
};
const OUT = argValue("--out", join(REPO, "tmp/opt-bench/font-loading.json"));
const SKIP_SUBSETS = hasFlag("--skip-subsets");

const GZIP_OPTIONS = { level: 9 };
const BROTLI_OPTIONS = {
  params: {
    [zlibConstants.BROTLI_PARAM_QUALITY]: 9,
    [zlibConstants.BROTLI_PARAM_SIZE_HINT]: 1 << 24,
    [zlibConstants.BROTLI_PARAM_MODE]: zlibConstants.BROTLI_MODE_GENERIC,
  },
};

const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");
const kb = (n) => Number((n / 1024).toFixed(1));

function compress(bytes) {
  const t0 = process.hrtime.bigint();
  const gzip = gzipSync(bytes, GZIP_OPTIONS);
  const t1 = process.hrtime.bigint();
  const brotli = brotliCompressSync(bytes, BROTLI_OPTIONS);
  const t2 = process.hrtime.bigint();
  return {
    size: bytes.byteLength,
    gzip9: gzip.byteLength,
    brotli9: brotli.byteLength,
    gzipMs: Number(t1 - t0) / 1e6,
    brotliMs: Number(t2 - t1) / 1e6,
  };
}

// ── 字体用途分类 ────────────────────────────────────────────────────────────
// 依据：src/renderer/math-source-template.ts 的 defaultFontFamilies =
// ["Libertinus Serif", "Noto Serif CJK SC"]；Typst 数学模式另需自己的数学字体
// （New Computer Modern Math，Typst 默认 math.font）；raw 块默认 DejaVu Sans Mono。
// NewCM10 / Inria / Roboto 在源码里没有任何引用点，只在许可清单与"可导入"路径里出现。
const FAMILY_CLASS = new Map([
  ["Libertinus Serif", "text-essential"],
  ["Libertinus Serif Semibold", "text-variant"],
  ["Libertinus Serif Semibold Italic", "text-variant"],
  ["NewComputerModernMath", "math-essential"],
  ["NewComputerModern10", "math-variant"], // Typst 里 "New Computer Modern" 正文字体，非默认
  ["Noto Serif CJK SC", "cjk"],
  ["DejaVu Sans Mono", "raw-essential"], // raw / code 块默认等宽
  ["Inria Serif", "unreferenced"],
  ["Roboto", "unreferenced"],
]);

/** 一个"纯数学、无中文"公式真正需要的字形来源（源码可证明被引用或 Typst 默认）。 */
const MATH_CORE_FILES = new Set([
  "fonts/NewCMMath-Regular.otf", // 数学符号/运算符
  "fonts/NewCMMath-Bold.otf", // \mathbf / 粗体数学
  "fonts/LibertinusSerif-Regular.otf", // 正文文字（数学里的 math.text）
  "fonts/LibertinusSerif-Italic.otf", // 斜体（\mathit 走文字斜体）
  "fonts/LibertinusSerif-Bold.otf",
  "fonts/LibertinusSerif-BoldItalic.otf",
  "fonts/DejaVuSansMono.ttf", // raw 块
]);

/** 数学字体族 TTF/OTF 的完整集合（含 Book/Semibold 与等宽变体）。 */
const MATH_FULL_FILES = (path) =>
  !path.startsWith("fonts/NotoSerifCJKsc") && !path.startsWith("fonts/Inria") && !path.startsWith("fonts/Roboto") && !path.startsWith("fonts/NewCM10");

// ── 子集字符集定义（真实 pyftsubset 输入）──────────────────────────────────
/** 数学字体应有的字符集：ASCII + 拉丁 + 希腊 + 标点/符号/箭头/运算符/数学字母数字。 */
const MATH_UNICODE_RANGES = [
  [0x0020, 0x007e], [0x00a0, 0x00ff], [0x0100, 0x017f], [0x0370, 0x03ff], [0x0400, 0x045f],
  [0x2000, 0x206f], [0x2070, 0x209f], [0x20a0, 0x20cf], [0x20d0, 0x20ff], [0x2100, 0x214f],
  [0x2150, 0x218f], [0x2190, 0x21ff], [0x2200, 0x22ff], [0x2300, 0x23ff], [0x2500, 0x257f],
  [0x25a0, 0x25ff], [0x2600, 0x26ff], [0x27c0, 0x27ef], [0x27f0, 0x27ff], [0x2900, 0x297f],
  [0x2980, 0x29ff], [0x2a00, 0x2aff], [0x2b00, 0x2bff], [0x3000, 0x303f], [0xfe00, 0xfe0f],
  [0x1d400, 0x1d7ff],
];
const rangesToUnicodeOption = (ranges) => ranges.map(([a, b]) => `${a.toString(16)}-${b.toString(16)}`).join(",");

const CJK_WIDTH_RANGES = [[0x3000, 0x303f], [0xff00, 0xffef], [0x4e00, 0x9fff]];
/** CJK 递进子集：取 U+4E00 起前 N 个"该字体真有字形"的码点，得到"字符数→字节"的真实曲线。 */
const CJK_PROGRESSIVE = [500, 1000, 2000, 3500, 6763];

async function detectFonttools() {
  const probe = async (python) => {
    const { stdout } = await execFileAsync(python, ["-c",
      "import fontTools,brotli;print(fontTools.version)"], { timeout: 30000 });
    return stdout.trim();
  };
  for (const python of [process.env.OPT_PYTHON, "python3", "python"].filter(Boolean)) {
    try {
      const version = await probe(python);
      return { available: true, python, fontTools: version, woff2: true };
    } catch {
      // 换下一个解释器
    }
  }
  return { available: false, python: null, fontTools: null, woff2: false, reason: "no python with fontTools+brotli" };
}

/** 用 pyftsubset 做真实子集；返回子集文件字节（otf/ttf）与 woff2 字节。 */
async function runSubset(python, srcPath, outDir, tag, unicodesOption) {
  const otfOut = join(outDir, `${tag}.subset.font`);
  const woff2Out = join(outDir, `${tag}.subset.woff2`);
  const base = [
    "-m", "fontTools.subset", srcPath,
    `--unicodes=${unicodesOption}`,
    "--layout-features=*",
    "--name-IDs=*",
    "--drop-tables+=DSIG",
    "--passthrough-tables=MATH", // MATH 表是数学排版的核心，必须显式保留
    "--no-recalc-timestamp",
  ];
  // 不加 --flavor 时输出保持原容器（CFF→.otf, glyf→.ttf）
  await execFileAsync(python, [...base, `--output-file=${otfOut}`], { timeout: 300000 });
  let woff2Bytes = null;
  try {
    await execFileAsync(python, [...base, "--flavor=woff2", `--output-file=${woff2Out}`], { timeout: 300000 });
    woff2Bytes = (await stat(woff2Out)).size;
  } catch {
    woff2Bytes = null;
  }
  const otfBytes = await readFile(otfOut);
  return { rawBytes: otfBytes, woff2Bytes };
}

async function main() {
  const lock = JSON.parse(await readFile(join(REPO, "scripts/assets-lock.json"), "utf8"));
  const manifest = JSON.parse(await readFile(join(REPO, "public/font-manifest.json"), "utf8"));
  const coverage = JSON.parse(await readFile(join(REPO, "public/font-coverage.json"), "utf8"));
  const manifestByFile = new Map(manifest.fonts.map((entry) => [entry.file, entry]));
  const families = Object.keys(coverage.families);

  const checks = { lockTotalMatches: false, manifestMatchesLock: [], integrity: [] };
  const files = [];

  for (const asset of lock.assets) {
    const absolute = join(REPO, "public", asset.path);
    const bytes = await readFile(absolute);
    const digest = sha256(bytes);
    checks.integrity.push({
      path: asset.path, sizeOk: bytes.byteLength === asset.size, shaOk: digest === asset.sha256,
      size: bytes.byteLength, declaredSize: asset.size,
    });
    const compressed = await compressAsync(bytes);
    const fileName = asset.path.replace(/^fonts\//, "");
    const manifestEntry = manifestByFile.get(fileName);
    files.push({
      path: asset.path,
      kind: asset.path.startsWith("fonts/") ? "font" : "wasm",
      family: manifestEntry?.family ?? null,
      familyClass: manifestEntry === undefined ? null : (FAMILY_CLASS.get(manifestEntry.family) ?? "unknown"),
      codepoints: manifestEntry?.codepoints ?? null,
      ...compressed,
    });
  }

  const byPath = new Map(files.map((entry) => [entry.path, entry]));
  const sum = (predicate) => {
    const selected = files.filter(predicate);
    return {
      files: selected.length,
      raw: selected.reduce((total, entry) => total + entry.size, 0),
      gzip9: selected.reduce((total, entry) => total + entry.gzip9, 0),
      brotli9: selected.reduce((total, entry) => total + entry.brotli9, 0),
      paths: selected.map((entry) => entry.path),
    };
  };
  const cjkPath = "fonts/NotoSerifCJKsc-Regular.otf";
  const groups = {
    full: sum(() => true),
    fontsOnly: sum((entry) => entry.kind === "font"),
    wasmOnly: sum((entry) => entry.kind === "wasm"),
    noCjk: sum((entry) => entry.path !== cjkPath),
    cjkOnly: sum((entry) => entry.path === cjkPath),
    mathCore: sum((entry) => MATH_CORE_FILES.has(entry.path)),
    mathFull: sum((entry) => entry.kind === "wasm" || MATH_FULL_FILES(entry.path)),
    unreferenced: sum((entry) => entry.familyClass === "unreferenced"),
    cjkFirstTransfer: {
      // 场景 b 的两行：无 CJK 首传 = noCjk；含 CJK 首传 = noCjk + cjk（分两次请求）
      withoutCjk: sum((entry) => entry.path !== cjkPath),
      withCjk: sum(() => true),
      lateCjkDelta: byPath.get(cjkPath) === undefined ? null : {
        raw: byPath.get(cjkPath).size, gzip9: byPath.get(cjkPath).gzip9, brotli9: byPath.get(cjkPath).brotli9,
      },
    },
  };

  checks.lockTotalMatches = files.reduce((total, entry) => total + entry.size, 0) === lock.totalBytes;
  const lockFontTotal = files.filter((entry) => entry.kind === "font").reduce((t, e) => t + e.size, 0);
  const lockWasmTotal = files.filter((entry) => entry.kind === "wasm").reduce((t, e) => t + e.size, 0);
  checks.manifestMatchesLock = {
    lockFontTotal, lockWasmTotal, manifestTotal: manifest.totalBytes,
    match: lockFontTotal === manifest.totalBytes,
    fontCounts: { lock: files.filter((e) => e.kind === "font").length, manifest: manifest.count },
  };

  // ── 子集实测 ──────────────────────────────────────────────────────────────
  const fonttools = SKIP_SUBSETS ? { available: false, reason: "--skip-subsets" } : await detectFonttools();
  const subsets = { tool: fonttools, measured: null, unexplored: null };
  if (fonttools.available) {
    const workDir = await mkdtemp(join(tmpdir(), "opt-font-subset-"));
    try {
      const mathUnicodes = rangesToUnicodeOption(MATH_UNICODE_RANGES);
      const measured = { mathCharset: { unicodes: mathUnicodes, files: [] }, cjk: { progressive: [], widthRanges: null } };
      for (const file of ["NewCMMath-Regular.otf", "NewCMMath-Bold.otf", "LibertinusSerif-Regular.otf",
        "LibertinusSerif-Italic.otf", "LibertinusSerif-Bold.otf", "LibertinusSerif-BoldItalic.otf",
        "DejaVuSansMono.ttf"]) {
        const source = join(FONTS_DIR, file);
        const full = byPath.get(`fonts/${file}`);
        const result = await runSubset(fonttools.python, source, workDir, file.replace(/\W+/g, "_"), mathUnicodes);
        const compressed = await compressAsync(result.rawBytes);
        measured.mathCharset.files.push({
          file, fullBytes: full.size, subsetBytes: compressed.size,
          subsetGzip9: compressed.gzip9, subsetBrotli9: compressed.brotli9,
          woff2Bytes: result.woff2Bytes,
          ratio: Number((compressed.size / full.size).toFixed(4)),
        });
      }
      const mathTotals = {
        fullRaw: measured.mathCharset.files.reduce((t, e) => t + e.fullBytes, 0),
        subsetRaw: measured.mathCharset.files.reduce((t, e) => t + e.subsetBytes, 0),
        subsetGzip9: measured.mathCharset.files.reduce((t, e) => t + e.subsetGzip9, 0),
        subsetBrotli9: measured.mathCharset.files.reduce((t, e) => t + e.subsetBrotli9, 0),
        subsetWoff2: measured.mathCharset.files.reduce((t, e) => t + (e.woff2Bytes ?? 0), 0),
      };
      mathTotals.ratioRaw = Number((mathTotals.subsetRaw / mathTotals.fullRaw).toFixed(4));
      measured.mathCharset.totals = mathTotals;

      // CJK：整块宽度子集 + 递进字符数曲线
      const cjkSource = join(FONTS_DIR, "NotoSerifCJKsc-Regular.otf");
      const cjkFull = byPath.get(cjkPath);
      const width = await runSubset(fonttools.python, cjkSource, workDir, "noto_width", rangesToUnicodeOption(CJK_WIDTH_RANGES));
      const widthCompressed = await compressAsync(width.rawBytes);
      measured.cjk.widthRanges = {
        unicodes: rangesToUnicodeOption(CJK_WIDTH_RANGES),
        fullBytes: cjkFull.size, subsetBytes: widthCompressed.size,
        subsetGzip9: widthCompressed.gzip9, subsetBrotli9: widthCompressed.brotli9,
        woff2Bytes: width.woff2Bytes, ratio: Number((widthCompressed.size / cjkFull.size).toFixed(4)),
      };
      // 递进：先枚举该字体 U+4E00..U+9FFF 里真实存在的码点，再按 N 截断
      const enumeration = await execFileAsync(fonttools.python, ["-c",
        `from fontTools.ttLib import TTFont
f=TTFont(${JSON.stringify(cjkSource)},lazy=True)
cmap=f.getBestCmap()
cps=sorted(c for c in cmap if 0x4e00<=c<=0x9fff)
print(",".join(str(c) for c in cps[::1]))
f.close()`.replace(/\n/g, "\n")], { timeout: 120000, maxBuffer: 32 * 1024 * 1024 });
      const cjkCodepoints = enumeration.stdout.trim().split(",").filter(Boolean).map(Number);
      for (const n of CJK_PROGRESSIVE) {
        if (cjkCodepoints.length === 0) break;
        const slice = cjkCodepoints.slice(0, n);
        const unicodesOption = slice.map((c) => c.toString(16)).join(",");
        const result = await runSubset(fonttools.python, cjkSource, workDir, `noto_${n}`, unicodesOption);
        const compressed = await compressAsync(result.rawBytes);
        measured.cjk.progressive.push({
          codepoints: slice.length, fullBytes: cjkFull.size,
          subsetBytes: compressed.size, subsetGzip9: compressed.gzip9,
          subsetBrotli9: compressed.brotli9, woff2Bytes: result.woff2Bytes,
          ratio: Number((compressed.size / cjkFull.size).toFixed(4)),
        });
      }
      measured.cjk.enumeratedIdeographs = cjkCodepoints.length;
      subsets.measured = measured;
    } finally {
      await rm(workDir, { recursive: true, force: true });
    }
  } else {
    subsets.unexplored = {
      reason: fonttools.reason ?? "fontTools unavailable",
      recoverable: "install fonttools+brotli, or set OPT_PYTHON",
      // 只给"上限"性质的说明，不填数字
      note: "未做真实子集；本报告中子集收益只以未压缩/已压缩全量字节作为上界呈现",
    };
  }

  const report = {
    schema: "opt-font-loading/v1",
    generatedAt: new Date().toISOString(),
    gitHead: await execFileAsync("git", ["rev-parse", "HEAD"], { cwd: REPO }).then((r) => r.stdout.trim()).catch(() => null),
    node: process.version,
    console: await execFileAsync("git", ["rev-parse", "--short", "HEAD"], { cwd: REPO }).then((r) => r.stdout.trim()).catch(() => null),
    method: {
      gzip: "zlib.gzipSync level 9",
      brotli: "zlib.brotliCompressSync quality 9 (MODE_GENERIC)",
      subset: fonttools.available ? "pyftsubset (fontTools " + fonttools.fontTools + "), --layout-features=* --passthrough-tables=MATH" : "unexplored",
      scope: "local bytes only; NOT an HTTP transfer number (no headers, TLS, HTTP/2 framing, CDN br negotiation, cache state)",
    },
    assetsLock: { path: "scripts/assets-lock.json", totalBytes: lock.totalBytes, count: lock.assets.length },
    checks,
    families,
    files,
    groups,
    subsets,
  };

  await mkdir(dirname(OUT), { recursive: true });
  await writeFile(OUT, JSON.stringify(report, null, 2), "utf8");

  const failed = checks.integrity.filter((entry) => !entry.sizeOk || !entry.shaOk);
  const fmt = (n) => n.toLocaleString("en-US");
  console.log(`assets: ${files.length} files, ${fmt(groups.full.raw)} B raw / ${fmt(groups.full.gzip9)} gzip9 / ${fmt(groups.full.brotli9)} brotli9`);
  console.log(`fonts : ${fmt(groups.fontsOnly.raw)} raw / ${fmt(groups.fontsOnly.gzip9)} gzip9 / ${fmt(groups.fontsOnly.brotli9)} brotli9`);
  console.log(`wasm  : ${fmt(groups.wasmOnly.raw)} raw / ${fmt(groups.wasmOnly.gzip9)} gzip9 / ${fmt(groups.wasmOnly.brotli9)} brotli9`);
  console.log(`noCJK : ${fmt(groups.noCjk.raw)} raw / ${fmt(groups.noCjk.brotli9)} brotli9 (mathCore ${fmt(groups.mathCore.raw)} raw / ${fmt(groups.mathCore.brotli9)} brotli9)`);
  if (subsets.measured) {
    console.log(`subset math 7 files: ${fmt(subsets.measured.mathCharset.totals.fullRaw)} -> ${fmt(subsets.measured.mathCharset.totals.subsetRaw)} B (brotli9 ${fmt(subsets.measured.mathCharset.totals.subsetBrotli9)})`);
    console.log(`subset CJK width  : ${fmt(subsets.measured.cjk.widthRanges.fullBytes)} -> ${fmt(subsets.measured.cjk.widthRanges.subsetBytes)} B (brotli9 ${fmt(subsets.measured.cjk.widthRanges.subsetBrotli9)})`);
  } else {
    console.log(`subsets: unexplored (${subsets.unexplored.reason})`);
  }
  console.log(`integrity: ${failed.length === 0 ? "25/25 ok" : failed.map((f) => f.path).join(",") + " FAILED"}`);
  console.log(`out: ${OUT}`);
  if (failed.length > 0) process.exit(1);
}

/** 大文件压缩放到线程池边界之外，逐文件串行 Compress（避免同时占 2×33MB 峰值）。 */
async function compressAsync(bytes) {
  return compress(bytes);
}

await main();
