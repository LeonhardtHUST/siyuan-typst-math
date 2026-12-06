// 真实引擎诊断坐标端到端校验：编译 → 原始 range → mapDiagnosticRange → 用户相对行列。
//
// 目的：E1-05 的诊断定位此前只在纯模块层用合成 range 验过，没有和真实引擎接过头。
// 2026-11-24 实测发现引擎报的是 **0 基行 + 0 基 Unicode 代码点列**，而映射模块当时
// 按 1 基 + UTF-16 解析，导致单行公式被误判为模板位置、多行公式整体错一行两列。
// 本脚本把真实引擎输出直接喂给生产映射函数，作为可重复的回归入口。
//
// 用法：
//   node scripts/test/engine-diagnostic-range.mjs [--json] [--out <file>]
// 前提：public/wasm 与 public/fonts 已按 scripts/assets-lock.json 就位（离线可跑）。
// 边界：Node 内真实 WASM，无 DOM、无浏览器、无 SiYuan 宿主；不代表宿主端到端验收。
import { readFile, realpath, lstat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { loadManifest, verifyAssets } from "../verify-assets.mjs";
import { prepareMathSource } from "../../src/renderer/math-source-template.ts";
import { mapDiagnosticRange, locateCompileOutcome } from "../../src/renderer/diagnostic-source-map.ts";
import { classifyCompileOutcome } from "../../src/renderer/compile-outcome.ts";

const REPOSITORY_ROOT = fileURLToPath(new URL("../../", import.meta.url));
const VIRTUAL_PATH = "/project/.jobs/job-1.typ";

// 每个用例：内容里放一个未定义标识符；errors 里的 range 是期望被映射到该标识符的。
// 期望的用户行列完全由内容自身推出（代码点、1 基），与实现无关。
const CASES = [
  {
    caseId: "single-line-ascii",
    content: "a + zz",
    token: "zz",
    note: "最常见的单行公式：旧 1 基解析会把它判成模板位置，功能静默失效",
  },
  {
    caseId: "single-line-astral",
    content: "a + \u{1D54F} + nopeF",
    token: "nopeF",
    note: "星面字符在错误 token 之前：代码点列与 UTF-16 列相差 1",
  },
  {
    caseId: "single-line-two-astral",
    content: "\u{1D54F}\u{1D54F}nopeC",
    token: "\u{1D54F}\u{1D54F}nopeC",
    note: "两个星面字符连写并被当作同一个标识符：起点应在标识符首字符",
  },
  {
    caseId: "multi-line-second-line",
    content: "a + b\nc + \u{1D54F} + nope4",
    token: "nope4",
    note: "错误在第二行：旧解析会整体错一行并多算两列",
  },
  {
    caseId: "lone-cr-separator",
    content: "a\rb + nopeZ",
    token: "nopeZ",
    note: "孤立 \\r 被引擎当换行：行切分必须与引擎同口径，否则整体错一行",
  },
  {
    caseId: "crlf-separator",
    content: "a\r\nb + nopeY",
    token: "nopeY",
    note: "CRLF 算一个行分隔符，\\r 不得抵消行内列号",
  },
  {
    caseId: "cjk-identifier",
    content: "\u4E2DnopeD",
    token: "\u4E2DnopeD",
    note: "CJK 与拉丁连写会被当成一个标识符，起点在 CJK 字符",
  },
];

const toCodePoints = (text) => [...text];

// 期望值按引擎同口径推导：\r\n、\n 与单个 \r 都是行分隔符，列按代码点、1 基。
function userPositionOf(content, offset) {
  const before = content.slice(0, offset).split(/\r\n|\r|\n/);
  return `${before.length}:${toCodePoints(before.at(-1)).length + 1}`;
}

function createFileFetchBridge(assetRoot, manifestIndex, stats) {
  return async function fileFetchBridge(target) {
    const raw = typeof target === "string" ? target : target instanceof URL ? target.href : String(target?.url ?? target);
    const parsed = new URL(raw);
    if (parsed.protocol !== "file:") throw new Error(`blocked non-file fetch: ${parsed.protocol}`);
    const requested = fileURLToPath(parsed);
    const entry = await lstat(requested);
    const resolved = await realpath(requested);
    if (entry.isSymbolicLink()) throw new Error(`blocked symlink: ${requested}`);
    const declared = manifestIndex.get(resolved);
    if (declared === undefined) throw new Error(`fetch outside manifest: ${resolved}`);
    const bytes = new Uint8Array(await readFile(resolved));
    stats.local += 1;
    return new Response(bytes, {
      headers: { "content-type": declared.path.endsWith(".wasm") ? "application/wasm" : "application/octet-stream" },
    });
  };
}

function approxSince(startedAt) {
  return Number((performance.now() - startedAt).toFixed(1));
}

export async function runEngineDiagnosticRangeProbe() {
  const startedAt = performance.now();
  const fetchStats = { local: 0, http: 0 };
  const report = {
    schemaVersion: 1,
    recordedAt: new Date().toISOString(),
    engine: null,
    scope: "真实引擎诊断坐标 → 生产映射函数；Node 内 WASM，无 DOM/宿主",
    cases: [],
    failures: [],
  };

  const manifest = await loadManifest(join(REPOSITORY_ROOT, "scripts/assets-lock.json"));
  const assetVerification = await verifyAssets({ root: join(REPOSITORY_ROOT, "public"), manifest });
  if (!assetVerification.ok) {
    report.failures.push(`assets: ${JSON.stringify(assetVerification.failures ?? [])}`);
    return report;
  }
  const manifestIndex = new Map();
  for (const asset of manifest.assets) manifestIndex.set(join(assetVerification.root, ...asset.path.split("/")), asset);

  const compilerPackage = JSON.parse(await readFile(join(REPOSITORY_ROOT, "node_modules/@myriaddreamin/typst.ts/package.json"), "utf8"));
  const rendererPackage = JSON.parse(await readFile(join(REPOSITORY_ROOT, "node_modules/@myriaddreamin/typst-ts-web-compiler/package.json"), "utf8"));
  const wasmHashes = Object.fromEntries(
    assetVerification.results
      .filter((assetResult) => assetResult.path.endsWith(".wasm"))
      .map((assetResult) => [assetResult.path, { bytes: assetResult.size, sha256: assetResult.sha256 }]),
  );
  report.engine = {
    packages: { "typst.ts": compilerPackage.version, "typst-ts-web-compiler": rendererPackage.version },
    wasm: wasmHashes,
    template: "renderer/math-source-template.ts（block 变体，与生产同一函数）",
  };

  const fetchBridge = createFileFetchBridge(assetVerification.root, manifestIndex, fetchStats);
  const compilerModuleUrl = pathToFileURL(join(assetVerification.root, "wasm/typst_ts_web_compiler_bg.wasm")).href;
  const fontPrefix = pathToFileURL(join(assetVerification.root, "fonts") + "/").href;
  const previousFetch = globalThis.fetch;
  globalThis.fetch = fetchBridge;
  try {
    const compilerModule = await import("@myriaddreamin/typst.ts/dist/esm/compiler.mjs");
    const optionsModule = await import("@myriaddreamin/typst.ts/dist/esm/options.init.mjs");
    const compiler = compilerModule.createTypstCompiler();
    await compiler.init({
      getModule: () => compilerModuleUrl,
      beforeBuild: [optionsModule.preloadFontAssets({ assets: ["text", "cjk"], assetUrlPrefix: fontPrefix, fetcher: fetchBridge })],
    });

    for (const probe of CASES) {
      const prepared = prepareMathSource({ content: probe.content, raw: false, display: "block" });
      const context = { composedSource: prepared.source, userOffset: prepared.userOffset, userLength: probe.content.length };
      compiler.addSource(VIRTUAL_PATH, prepared.source);
      const compilation = await compiler.compile({ mainFilePath: VIRTUAL_PATH, inputs: {}, format: "vector", diagnostics: "full" });
      const entries = compilation?.diagnostics ?? [];
      const rawDiagnostics = [];
      for (let index = 0; index < entries.length; index += 1) {
        const entry = entries[index];
        if (entry == null) break;
        const severity = typeof entry.severity === "string" ? entry.severity : entry.severity?.severity ?? "unknown";
        rawDiagnostics.push({
          severity,
          path: entry.path ?? null,
          range: entry.range ?? null,
          message: String(entry.message ?? "").slice(0, 160),
        });
      }
      const errorDiagnostic = rawDiagnostics.find((diagnostic) => diagnostic.severity === "error" && typeof diagnostic.range === "string");
      const tokenOffset = probe.content.indexOf(probe.token);
      const expectedUserRange = `${userPositionOf(probe.content, tokenOffset)}-${userPositionOf(probe.content, tokenOffset + probe.token.length)}`;

      const caseRecord = {
        caseId: probe.caseId,
        note: probe.note,
        content: probe.content,
        token: probe.token,
        userOffset: prepared.userOffset,
        contentLineCount: probe.content.split(/\r\n|\r|\n/).length,
        engineRange: errorDiagnostic?.range ?? null,
        enginePath: errorDiagnostic?.path ?? null,
        engineMessage: errorDiagnostic?.message ?? null,
        expectedUserRange,
        mapped: null,
        wiring: null,
        pass: false,
      };

      if (errorDiagnostic == null) {
        report.failures.push(`${probe.caseId}: 引擎没有给出带 range 的 error 诊断`);
        report.cases.push(caseRecord);
        continue;
      }

      caseRecord.mapped = mapDiagnosticRange({ ...context, range: errorDiagnostic.range });

      // 走生产接线：classify → locateCompileOutcome → 字段。
      const outcome = classifyCompileOutcome({
        diagnostics: [{ severity: "error", message: errorDiagnostic.message, package: null, path: errorDiagnostic.path, range: errorDiagnostic.range }],
      });
      const located = locateCompileOutcome(outcome, context);
      caseRecord.wiring = {
        status: located.status,
        origin: located.diagnostics[0]?.origin ?? null,
        userRange: located.diagnostics[0]?.userRange ?? null,
        preservedRange: located.diagnostics[0]?.range ?? null,
      };

      const rangeMatches = caseRecord.mapped.origin === "user" && caseRecord.mapped.userRange === expectedUserRange;
      const wiringMatches = caseRecord.wiring.origin === "user" && caseRecord.wiring.userRange === expectedUserRange;
      const rangePreserved = caseRecord.wiring.preservedRange === errorDiagnostic.range;
      caseRecord.pass = rangeMatches && wiringMatches && rangePreserved;
      if (!rangeMatches) report.failures.push(`${probe.caseId}: mapDiagnosticRange ${JSON.stringify(caseRecord.mapped)} != ${expectedUserRange}`);
      if (!wiringMatches) report.failures.push(`${probe.caseId}: wiring ${JSON.stringify(caseRecord.wiring)} != ${expectedUserRange}`);
      if (!rangePreserved) report.failures.push(`${probe.caseId}: 原始 range 未保留`);
      report.cases.push(caseRecord);
    }
  } finally {
    globalThis.fetch = previousFetch;
  }

  report.fetch = { ...fetchStats };
  report.summary = {
    cases: report.cases.length,
    passed: report.cases.filter((caseRecord) => caseRecord.pass).length,
    durationMs: approxSince(startedAt),
    ok: report.failures.length === 0,
  };
  if (fetchStats.http !== 0) report.failures.push(`http fetch attempts: ${fetchStats.http}`);
  report.summary.ok = report.failures.length === 0;
  return report;
}

const invokedDirectly = process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href;
if (invokedDirectly) {
  const argv = process.argv.slice(2);
  const asJson = argv.includes("--json");
  const outIndex = argv.indexOf("--out");
  const outPath = outIndex === -1 ? null : argv[outIndex + 1];
  const report = await runEngineDiagnosticRangeProbe();
  const text = JSON.stringify(report, null, 2);
  if (outPath !== null) await writeFile(outPath, `${text}\n`, "utf8");
  if (asJson) console.log(text);
  else {
    for (const caseRecord of report.cases) {
      console.log(`${caseRecord.pass ? "ok  " : "FAIL"} ${caseRecord.caseId}: engine ${caseRecord.engineRange} → ${JSON.stringify(caseRecord.mapped)} (expect ${caseRecord.expectedUserRange})`);
    }
    console.log(`cases ${report.summary.passed}/${report.summary.cases} ok=${report.summary.ok}`);
    for (const failure of report.failures) console.log(`failure: ${failure}`);
  }
  process.exitCode = report.summary.ok ? 0 : 1;
}
