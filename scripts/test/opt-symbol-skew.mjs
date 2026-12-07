// OPT-SKEW-01 / WP-06：版本偏斜自动审计。
//
// 目的：Typlet 自述 "reproduces Typst 0.15.1"，而生产完整编译器是 0.13.x。
// 手写 classify 规则会漏，所以这里用**生产编译器逐条实测** Typlet 官方支持表里的用例，
// 产出机器可读的偏斜清单：哪些构造 Typlet 支持、生产编译器却拒绝。
//
// 用法：
//   node scripts/test/opt-symbol-skew.mjs                 # 读本地缓存的支持表；没有就联网取
//   node scripts/test/opt-symbol-skew.mjs --offline       # 只读缓存
//   node scripts/test/opt-symbol-skew.mjs --json          # 只输出 JSON
//
// 约束：只读（不改 src/**、assets-lock、package.json）；不下载字体；不写仓库产物除本任务文档。
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";

import {
  REPOSITORY_ROOT,
  compileOne,
  createEngine,
  loadPinnedAssetBytes,
} from "./opt-bench-engine.mjs";
import { renderMathSource } from "./opt-bench-fixtures.mjs";

const SUPPORTED_URL = "https://raw.githubusercontent.com/dbccccccc/Typlet/main/docs/supported.md";
const CACHE_DIR = join(REPOSITORY_ROOT, "tmp", "opt-skew");
const CACHE_FILE = join(CACHE_DIR, "typlet-supported.md");
const OUT_JSON = join(CACHE_DIR, "symbol-skew.json");
const argv = process.argv.slice(2);
const offline = argv.includes("--offline");
const jsonOnly = argv.includes("--json");

function log(...args) {
  if (!jsonOnly) console.error(...args);
}

async function loadSupportedDoc() {
  try {
    return await readFile(CACHE_FILE, "utf8");
  } catch {
    if (offline) throw new Error(`no cached supported.md at ${CACHE_FILE} (--offline)`);
  }
  log(`fetching ${SUPPORTED_URL}`);
  const response = await fetch(SUPPORTED_URL, { redirect: "error" });
  if (!response.ok) throw new Error(`supported.md fetch failed: HTTP ${response.status}`);
  const text = await response.text();
  await mkdir(CACHE_DIR, { recursive: true });
  await writeFile(CACHE_FILE, text, "utf8");
  return text;
}

/** 解析 `| \`name\` | \`example\` | params |` 行，并记下它属于哪个章节。 */
function parseRows(markdown) {
  const rows = [];
  let section = "unknown";
  for (const line of markdown.split("\n")) {
    const heading = /^##\s+(.+?)\s*$/.exec(line);
    if (heading !== null) {
      section = heading[1].trim();
      continue;
    }
    if (!line.startsWith("| `")) continue;
    const cells = line.split("|").map((cell) => cell.trim());
    // ['', '`name`', '`example`', 'params', '']
    const name = /^`([^`]+)`$/.exec(cells[1] ?? "");
    const example = /^`([^`]+)`$/.exec(cells[2] ?? "");
    if (name === null || example === null) continue;
    rows.push({ section, name: name[1], example: example[1] });
  }
  return rows;
}

/** 数学函数 → 用生产数学模板编译；嵌入式代码 → 作为独立文档编译。 */
function wrapSource(row) {
  if (row.section === "Math") return renderMathSource(row.example);
  return [
    "#set page(height: auto, width: auto, margin: 0pt)",
    "#set text(size: 13pt)",
    row.example,
  ].join("\n");
}

const doc = await loadSupportedDoc();
const rows = parseRows(doc);
log(`parsed ${rows.length} documented constructs from ${rows.length > 0 ? "supported.md" : "?"}`);

const assets = await loadPinnedAssetBytes({ verify: false });
log(`assets: wasm=${assets.wasmBytes} fonts=${assets.fontBytes} readMs=${assets.readMs.toFixed(1)}`);
const engine = await createEngine(assets);
log(`engine ready module=${engine.moduleImportMs.toFixed(1)} compiler=${engine.compilerInitMs.toFixed(1)}`);

function sanitize(name) {
  return name.replace(/[^a-zA-Z0-9._-]/g, "_");
}

async function compileWith(engineRef, source, row) {
  const record = await compileOne(engineRef, source, `/skew/${sanitize(row.name)}.typ`);
  const ok = record.status === "success" || record.status === "ok";
  const failure = record.failure;
  const failureText =
    failure === null || failure === undefined ? ""
      : typeof failure === "string" ? failure
        : JSON.stringify(failure).slice(0, 300);
  const diagnosticText = JSON.stringify(record.diagnostics ?? {}).slice(0, 300);
  return {
    status: ok ? "ok" : "error",
    svgBytes: ok ? record.svgBytes ?? null : null,
    error: ok ? null : `${failureText} ${diagnosticText}`.trim().slice(0, 300),
  };
}

const results = [];
for (const row of rows) {
  const source = wrapSource(row);
  const compiled = await compileWith(engine, source, row);
  results.push({
    section: row.section,
    name: row.name,
    example: row.example,
    compiler013: compiled.status,
    svgBytes: compiled.svgBytes,
    error: compiled.error,
    /** Typlet 支持（来自官方支持表）而生产编译器拒绝 → 必须由 classify 判 uncertain。 */
    skew: compiled.status === "ok" ? "both" : "typlet-only",
  });
}

const ok = results.filter((row) => row.compiler013 === "ok");
const typletOnly = results.filter((row) => row.skew === "typlet-only");
const summary = {
  schema: "opt-symbol-skew/v1",
  generatedAt: new Date().toISOString(),
  supportedDoc: SUPPORTED_URL,
  engine: {
    typstPackage: "0.6.1-rc3",
    compilerWasmPath: "public/wasm/typst_ts_web_compiler_bg.wasm",
    compilerWasmBytes: assets.compilerWasmBytes ?? assets.wasmBytes,
  },
  totals: { constructs: results.length, compilerOk: ok.length, typletOnly: typletOnly.length },
  /** 生产编译器拒绝、但 Typlet 官方声明支持的构造：classifySource 必须判 uncertain。 */
  typletOnly: typletOnly.map((row) => ({ section: row.section, name: row.name, example: row.example, error: row.error })),
  results,
};

await mkdir(CACHE_DIR, { recursive: true });
await writeFile(OUT_JSON, `${JSON.stringify(summary, null, 2)}\n`, "utf8");
log(`wrote ${OUT_JSON}`);
if (jsonOnly) {
  process.stdout.write(`${JSON.stringify(summary, null, 2)}\n`);
} else {
  log(`\ntotals: ${results.length} constructs, compiler ok ${ok.length}, typlet-only ${typletOnly.length}`);
  for (const row of typletOnly.slice(0, 20)) log(`  typlet-only: ${row.name} — ${String(row.error).split("\n")[0].slice(0, 120)}`);
}
