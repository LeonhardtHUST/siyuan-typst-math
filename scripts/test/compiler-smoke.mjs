import { createHash } from "node:crypto";
import { lstat, mkdir, readFile, realpath, writeFile } from "node:fs/promises";
import { dirname, isAbsolute, join, relative, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { loadManifest, verifyAssets } from "../verify-assets.mjs";

export const BUILT_IN_CASES = [
  { caseId: "a-plus-b", expect: "svg", source: "a + b" },
  { caseId: "matrix", expect: "svg", source: "mat(1, 2; 3, 4)" },
  { caseId: "cjk", expect: "svg", source: '"酉空间与阈值"' },
  { caseId: "riemann-lebesgue", expect: "svg", source: 'f " Riemann 可积" arrow.r.double f " Lebesgue 可积",' },
  { caseId: "tall-frac", expect: "svg", source: "frac(1, 2 + frac(3, 4 + frac(5, 6)))" },
  { caseId: "unclosed-mat", expect: "error", source: "mat(1, 2; 3, 4" },
];

export const LIMITS = {
  cases: 6,
  source: 256 * 1024,
  svg: 8 * 1024 * 1024,
  assets: 25,
  pkg: "0.6.1-rc3",
  packages: ["@myriaddreamin/typst.ts", "@myriaddreamin/typst-ts-web-compiler", "@myriaddreamin/typst-ts-renderer", "@myriaddreamin/typst-all-in-one.ts"],
};

const NOTES = [
  "local SDK/WASM/fonts only; the fetch bridge rejects every non-file URL",
  "SVG is produced without DOM: no getBBox, no browser layout, no SiYuan host integration",
  "compiled SVG is not acceptance of the plugin or the reported height bug",
  "the SDK exposes no compiler/renderer dispose; the OS reclaims the process after exit",
  "renderer sessions are freed by runWithSession and an unmapShadow failure fails its case",
  "a filtered run selects built-in case ids and adjusts only the expected case count",
];

const BUILT_IN_CASE_IDS = BUILT_IN_CASES.map((smokeCase) => smokeCase.caseId);
const REPOSITORY_ROOT = resolve(import.meta.dirname, "..", "..");
const KNOWN_DIAGNOSTIC_SHAPES = new Set(["none", "array", "map"]);
const USAGE = "usage: node scripts/test/compiler-smoke.mjs [--out-dir <new-dir-inside-tmp>] [--case <built-in-case-id>]";

class UsageError extends Error {
  constructor(message) {
    super(message);
    this.name = "UsageError";
  }
}

function describeError(error) {
  return error instanceof Error ? error.message : String(error);
}

function sha256Hex(value) {
  return createHash("sha256").update(value).digest("hex");
}

function renderTypstSource(mathSource) {
  return `#set page(height: auto, width: auto, margin: 0pt)
#set text(size: 13pt)
#set text(font: ("Libertinus Serif", "Noto Serif CJK SC"))
#show math.text: set text(font: ("Libertinus Serif", "Noto Serif CJK SC"))

$ ${mathSource} $
`;
}

function logPhase(stage, elapsedMs) {
  const timing = elapsedMs === undefined ? "" : ` ${elapsedMs.toFixed(1)}ms`;
  console.error(`[compiler-smoke] ${stage}${timing}`);
}

function recordPhase(timings, name, startedAt) {
  const elapsedMs = performance.now() - startedAt;
  timings[name] = elapsedMs;
  logPhase(`${name} ${elapsedMs.toFixed(1)}ms`);
  return elapsedMs;
}

async function timed(timings, name, work) {
  const startedAt = performance.now();
  try {
    return await work();
  } finally {
    recordPhase(timings, name, startedAt);
  }
}

function toDiagnosticEntries(container) {
  if (container === undefined || container === null) return [];
  if (Array.isArray(container)) return container;
  if (container instanceof Map) return [...container.values()];
  return typeof container !== "string" && typeof container[Symbol.iterator] === "function" ? [...container] : [container];
}

function normalizeSeverity(entry) {
  return entry !== null && typeof entry === "object" && typeof entry.severity === "string" ? entry.severity.toLowerCase() : "unknown";
}

function summarizeDiagnostics(compilation) {
  const container = compilation == null ? null : compilation.diagnostics;
  const entries = toDiagnosticEntries(container);
  const severities = {};
  for (const entry of entries) {
    const severity = normalizeSeverity(entry);
    severities[severity] = (severities[severity] ?? 0) + 1;
  }
  let shape = "none";
  if (container !== null && container !== undefined) {
    if (Array.isArray(container)) shape = "array";
    else if (container instanceof Map) shape = "map";
    else shape = typeof container;
  }
  const entrySummaries = entries.slice(0, 8).map((entry) => [normalizeSeverity(entry), typeof entry?.path === "string" ? entry.path : null, typeof entry?.range === "string" ? entry.range : null, typeof entry?.message === "string" ? entry.message.slice(0, 500) : null]);
  return { shape, count: entries.length, severities, entries: entrySummaries };
}

function parseSvgRoot(svgText) {
  const rootMatch = svgText.match(/<svg\b[^>]*>/);
  if (rootMatch === null) return null;
  const rootTag = rootMatch[0];
  const readAttribute = (name) => {
    const attributeMatch = rootTag.match(new RegExp(`\\b${name}="([^"]*)"`));
    return attributeMatch === null ? null : attributeMatch[1];
  };
  return { viewBox: readAttribute("viewBox"), dataWidth: readAttribute("data-width"), dataHeight: readAttribute("data-height"), width: readAttribute("width"), height: readAttribute("height") };
}

function isInsideDirectory(rootDirectory, targetPath) {
  const relativePath = relative(rootDirectory, targetPath);
  return relativePath.length > 0 && !relativePath.startsWith("..") && !isAbsolute(relativePath);
}

async function readJsonFile(filePath) {
  return JSON.parse(await readFile(filePath, "utf8"));
}

async function writeExclusive(directoryPath, fileName, contents) {
  await writeFile(join(directoryPath, fileName), contents, { flag: "wx" });
}

async function createOutputDirectory(requestedPath) {
  const repositoryRealPath = await realpath(REPOSITORY_ROOT);
  const tmpRealPath = await realpath(join(REPOSITORY_ROOT, "tmp"));
  const outputPath = resolve(REPOSITORY_ROOT, requestedPath);
  const parentRealPath = await realpath(dirname(outputPath));
  if (!isInsideDirectory(repositoryRealPath, tmpRealPath)) throw new Error("tmp is outside the repository");
  if (parentRealPath !== tmpRealPath && !isInsideDirectory(tmpRealPath, parentRealPath)) throw new Error("--out-dir parent must be inside tmp");
  const outputAlreadyExists = await lstat(outputPath).then(() => true, () => false);
  if (outputAlreadyExists) throw new Error("--out-dir already exists");
  await mkdir(outputPath);
  const createdEntry = await lstat(outputPath);
  const createdRealPath = await realpath(outputPath);
  if (!createdEntry.isDirectory() || createdEntry.isSymbolicLink()) throw new Error("--out-dir is not a plain directory");
  if (createdRealPath !== tmpRealPath && !isInsideDirectory(tmpRealPath, createdRealPath)) throw new Error("--out-dir escaped tmp");
  return outputPath;
}

function createFileFetchBridge(assetRoot, manifestIndex, fetchStats) {
  return async function fileFetchBridge(target) {
    const rawTarget = typeof target === "string" ? target : target instanceof URL ? target.href : target && typeof target.url === "string" ? target.url : String(target);
    let parsedTarget = null;
    try {
      parsedTarget = new URL(rawTarget);
    } catch {
      throw new Error(`blocked invalid fetch target: ${rawTarget}`);
    }
    if (parsedTarget.protocol !== "file:") {
      if (parsedTarget.protocol === "http:" || parsedTarget.protocol === "https:") fetchStats.http += 1;
      throw new Error(`blocked non-file fetch: ${parsedTarget.protocol}`);
    }
    const requestedPath = fileURLToPath(parsedTarget);
    const requestedEntry = await lstat(requestedPath);
    const resolvedPath = await realpath(requestedPath);
    if (requestedEntry.isSymbolicLink()) throw new Error(`blocked symlink fetch: ${requestedPath}`);
    if (!isInsideDirectory(assetRoot, resolvedPath)) throw new Error(`blocked fetch outside public root: ${resolvedPath}`);
    const declaredAsset = manifestIndex.get(resolvedPath);
    if (declaredAsset === undefined) throw new Error(`blocked fetch outside manifest: ${resolvedPath}`);
    if (requestedEntry.size !== declaredAsset.size) throw new Error(`fetch size changed: ${declaredAsset.path}`);
    const assetBytes = new Uint8Array(await readFile(resolvedPath));
    fetchStats.local += 1;
    fetchStats.files.add(declaredAsset.path);
    fetchStats.bytes += assetBytes.length;
    const contentType = declaredAsset.path.endsWith(".wasm") ? "application/wasm" : "application/octet-stream";
    return new Response(assetBytes, { headers: { "content-type": contentType } });
  };
}

function renderSvgWithSession(renderer, resultBytes) {
  return renderer.runWithSession(async (renderSession) => {
    renderer.manipulateData({ renderSession, action: "reset", data: resultBytes });
    let pages = null;
    try {
      pages = renderSession.retrievePagesInfo();
    } catch {
      pages = null;
    }
    return { svg: await renderer.renderSvg({ renderSession }), pages };
  });
}

async function runCase(compiler, renderer, smokeCase, caseContext) {
  const startedAt = performance.now();
  const templateSource = renderTypstSource(smokeCase.source);
  const virtualPath = `/compiler-smoke/${smokeCase.caseId}.typ`;
  const caseRecord = {
    caseId: smokeCase.caseId, expect: smokeCase.expect, source: smokeCase.source,
    sourceBytes: Buffer.byteLength(smokeCase.source), sourceSha256: sha256Hex(smokeCase.source),
    templateBytes: Buffer.byteLength(templateSource), templateSha256: sha256Hex(templateSource),
    virtualPath, inputs: {}, durationMs: null, diagnostics: null, result: null, pageInfo: null, svg: null, pass: false, failures: [],
  };
  let sourceAdded = false;
  try {
    if (caseRecord.templateBytes >= LIMITS.source || caseRecord.sourceBytes >= LIMITS.source) {
      throw new Error("source exceeds limit");
    }
    compiler.addSource(virtualPath, templateSource);
    sourceAdded = true;
    const compilation = await compiler.compile({ mainFilePath: virtualPath, inputs: {}, format: "vector", diagnostics: "full" });
    const resultBytes = compilation?.result instanceof Uint8Array ? compilation.result : null;
    caseRecord.diagnostics = summarizeDiagnostics(compilation);
    caseRecord.result = { present: resultBytes !== null, bytes: resultBytes?.length ?? 0 };
    const errorDiagnosticCount = caseRecord.diagnostics.severities.error ?? 0;
    if (!KNOWN_DIAGNOSTIC_SHAPES.has(caseRecord.diagnostics.shape)) {
      caseRecord.failures.push(`diagnostics: unrecognized shape ${caseRecord.diagnostics.shape}`);
    }
    const unknownSeverityCount = caseRecord.diagnostics.severities.unknown ?? 0;
    if (unknownSeverityCount > 0) {
      caseRecord.failures.push(`diagnostics: ${unknownSeverityCount} unrecognized severity`);
    }
    if (smokeCase.expect === "error") {
      if (errorDiagnosticCount === 0) caseRecord.failures.push("expected an error diagnostic");
      if (resultBytes !== null && resultBytes.length > 0) caseRecord.failures.push("expected no result bytes");
    } else if (resultBytes === null || resultBytes.length === 0) {
      caseRecord.failures.push("missing result bytes");
    } else if (errorDiagnosticCount > 0) {
      caseRecord.failures.push("unexpected error diagnostics");
    } else {
      const renderOutput = await renderSvgWithSession(renderer, resultBytes);
      const svgText = typeof renderOutput.svg === "string" ? renderOutput.svg : "";
      const svgBytes = Buffer.byteLength(svgText);
      const svgRoot = parseSvgRoot(svgText);
      caseRecord.pageInfo = Array.isArray(renderOutput.pages) ? renderOutput.pages.map((page) => ({ pageOffset: page.pageOffset, width: page.width, height: page.height })) : null;
      if (svgText.length === 0) caseRecord.failures.push("empty svg");
      if (svgBytes >= LIMITS.svg) caseRecord.failures.push("svg exceeds limit");
      if (svgRoot === null) caseRecord.failures.push("missing svg root");
      else if (svgRoot.viewBox === null) caseRecord.failures.push("missing viewBox");
      caseRecord.svg = svgRoot === null ? null : { bytes: svgBytes, sha256: sha256Hex(svgText), ...svgRoot };
      if (caseRecord.failures.length === 0 && caseContext.outputPath !== null) {
        await writeExclusive(caseContext.outputPath, `${smokeCase.caseId}.svg`, svgText);
        caseContext.outputFiles.push(`${smokeCase.caseId}.svg`);
      }
    }
  } catch (error) {
    caseRecord.failures.push(describeError(error));
  } finally {
    if (sourceAdded) {
      try {
        compiler.unmapShadow(virtualPath);
      } catch (error) {
        caseRecord.failures.push(`unmapShadow: ${describeError(error)}`);
      }
    }
    caseRecord.durationMs = performance.now() - startedAt;
    caseRecord.pass = caseRecord.failures.length === 0;
  }
  const renderedBytes = caseRecord.svg === null ? 0 : caseRecord.svg.bytes;
  logPhase(`case ${caseRecord.caseId} ${caseRecord.pass ? "pass" : "fail"} svg=${renderedBytes}B`, caseRecord.durationMs);
  return caseRecord;
}

function buildSummary(caseRecords) {
  const countWhere = (predicate) => caseRecords.filter(predicate).length;
  const diagnosticTotal = (severity) => caseRecords.reduce((total, caseRecord) => total + (caseRecord.diagnostics === null ? 0 : (caseRecord.diagnostics.severities[severity] ?? 0)), 0);
  return {
    cases: caseRecords.length, passed: countWhere((caseRecord) => caseRecord.pass), failed: countWhere((caseRecord) => !caseRecord.pass),
    svg: countWhere((caseRecord) => caseRecord.svg !== null), expectedErrors: countWhere((caseRecord) => caseRecord.expect === "error" && caseRecord.pass),
    errorDiagnostics: diagnosticTotal("error"), warningDiagnostics: diagnosticTotal("warning"),
  };
}

async function runProbe(options) {
  const startedAt = performance.now();
  const selectedCases = options.caseId === null ? BUILT_IN_CASES : BUILT_IN_CASES.filter((smokeCase) => smokeCase.caseId === options.caseId);
  const report = {
    schema: "compiler-smoke/v1", generatedAt: new Date().toISOString(), node: process.version,
    platform: process.platform, arch: process.arch, limits: LIMITS,
    selection: { filtered: options.caseId !== null, requested: options.caseId, selected: selectedCases.map((smokeCase) => smokeCase.caseId) },
    engine: null, assets: null, fetch: { http: 0, local: 0, bytes: 0, files: new Set() },
    memory: {}, timings: {}, output: null, cases: [], summary: null, failures: [], error: null, ok: false, notes: NOTES,
  };
  let previousFetch = null;
  try {
    const manifest = await timed(report.timings, "manifestMs", () => loadManifest());
    const assetVerification = await timed(report.timings, "assetsMs", () => verifyAssets({ manifest }));
    report.assets = { root: assetVerification.root, checked: assetVerification.checked, passed: assetVerification.passed, failed: assetVerification.failed, declaredTotal: assetVerification.declaredTotal, failures: assetVerification.failures.slice(0, 8) };
    if (!assetVerification.ok || assetVerification.checked !== LIMITS.assets || assetVerification.passed !== LIMITS.assets) {
      throw new Error(`asset verification failed: ${assetVerification.passed}/${assetVerification.checked}`);
    }
    logPhase(`assets verified ${assetVerification.passed}/${assetVerification.checked}`);

    const packageVersions = await timed(report.timings, "versionsMs", async () => {
      const versions = {};
      for (const packageName of LIMITS.packages) {
        const packageJson = await readJsonFile(join(REPOSITORY_ROOT, "node_modules", packageName, "package.json"));
        versions[packageName] = packageJson.version;
        if (packageJson.version !== LIMITS.pkg) throw new Error(`unexpected ${packageName} version ${packageJson.version}`);
      }
      return versions;
    });

    const wasmAssets = Object.fromEntries(assetVerification.results.filter((assetResult) => assetResult.path.endsWith(".wasm")).map((assetResult) => [assetResult.path, { size: assetResult.size, sha256: assetResult.sha256 }]));
    const fontCount = assetVerification.results.filter((assetResult) => assetResult.path.endsWith(".ttf") || assetResult.path.endsWith(".otf")).length;
    report.engine = { expected: LIMITS.pkg, packages: packageVersions, wasm: wasmAssets, fonts: fontCount, template: "page-auto/13pt/Libertinus-Serif/Noto-Serif-CJK-SC/math.text" };

    const manifestIndex = new Map();
    for (const asset of manifest.assets) manifestIndex.set(join(assetVerification.root, ...asset.path.split("/")), asset);
    if (manifestIndex.size !== LIMITS.assets) throw new Error("manifest asset map incomplete");

    const outputPath = options.out === null ? null : await timed(report.timings, "outputDirMs", () => createOutputDirectory(options.out));
    if (outputPath !== null) report.output = { path: outputPath, requested: options.out, files: [], report: null };
    report.memory.start = process.memoryUsage().rss;

    const fetchBridge = createFileFetchBridge(assetVerification.root, manifestIndex, report.fetch);
    const compilerModuleUrl = pathToFileURL(join(assetVerification.root, "wasm/typst_ts_web_compiler_bg.wasm")).href;
    const rendererModuleUrl = pathToFileURL(join(assetVerification.root, "wasm/typst_ts_renderer_bg.wasm")).href;
    const fontAssetPrefix = pathToFileURL(join(assetVerification.root, "fonts") + "/").href;
    previousFetch = globalThis.fetch;
    globalThis.fetch = fetchBridge;

    const modules = await timed(report.timings, "importMs", async () => {
      const compilerModule = await import("@myriaddreamin/typst.ts/dist/esm/compiler.mjs");
      const rendererModule = await import("@myriaddreamin/typst.ts/dist/esm/renderer.mjs");
      const optionsModule = await import("@myriaddreamin/typst.ts/dist/esm/options.init.mjs");
      return { compilerModule, rendererModule, optionsModule };
    });

    logPhase("initialising compiler and renderer");
    const compiler = modules.compilerModule.createTypstCompiler();
    const renderer = modules.rendererModule.createTypstRenderer();
    await timed(report.timings, "coldInitMs", () => Promise.all([
      compiler.init({ getModule: () => compilerModuleUrl, beforeBuild: [modules.optionsModule.preloadFontAssets({ assets: ["text", "cjk"], assetUrlPrefix: fontAssetPrefix, fetcher: fetchBridge })] }),
      renderer.init({ getModule: () => rendererModuleUrl }),
    ]));
    report.memory.afterInit = process.memoryUsage().rss;

    const caseContext = { outputPath, outputFiles: report.output === null ? [] : report.output.files };
    report.cases = await timed(report.timings, "casesMs", async () => {
      const records = [];
      for (const smokeCase of selectedCases) records.push(await runCase(compiler, renderer, smokeCase, caseContext));
      return records;
    });
  } catch (error) {
    report.error = describeError(error);
    logPhase(`aborted: ${report.error}`);
  } finally {
    if (previousFetch !== null) globalThis.fetch = previousFetch;
  }

  report.fetch.files = [...report.fetch.files].sort();
  report.fetch.unique = report.fetch.files.length;
  const expectedCaseCount = options.caseId === null ? LIMITS.cases : 1;
  const probeFailures = [];
  if (report.error !== null) probeFailures.push(report.error);
  if (report.fetch.http !== 0) probeFailures.push(`http fetch attempts: ${report.fetch.http}`);
  if (report.fetch.unique !== LIMITS.assets) probeFailures.push(`local fetch set: ${report.fetch.unique}/${LIMITS.assets}`);
  if (report.cases.length !== expectedCaseCount) probeFailures.push(`cases: ${report.cases.length}/${expectedCaseCount}`);
  report.summary = buildSummary(report.cases);
  report.failures = [
    ...probeFailures,
    ...report.cases.filter((caseRecord) => !caseRecord.pass).flatMap((caseRecord) => [`${caseRecord.caseId}: ${caseRecord.failures.join("; ")}`]),
  ];
  report.ok = report.failures.length === 0;
  report.memory.end = process.memoryUsage().rss;
  recordPhase(report.timings, "totalMs", startedAt);
  logPhase(`phases ${JSON.stringify(report.timings)}`);

  if (report.output !== null) {
    const reportStartedAt = performance.now();
    report.output.report = join(report.output.path, "report.json");
    try {
      await writeExclusive(report.output.path, "report.json", JSON.stringify(report, null, 2));
    } catch (error) {
      report.failures.push(`report: ${describeError(error)}`);
      report.ok = false;
    }
    recordPhase(report.timings, "reportMs", reportStartedAt);
  }
  logPhase(`finished ok=${report.ok} cases=${report.summary.passed}/${report.summary.cases}`);
  return report;
}

function parseCommandLine(argv) {
  const readValue = (index, name) => {
    const value = argv[index + 1];
    if (value === undefined || value.length === 0 || value.startsWith("--")) throw new UsageError(`${name} requires a value`);
    return value;
  };
  const options = { help: false, out: null, caseId: null };
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];
    if (argument === "--help" || argument === "-h") {
      return { help: true, out: null, caseId: null };
    } else if (argument === "--out-dir") {
      options.out = readValue(index, "--out-dir");
      index += 1;
    } else if (argument === "--case") {
      const value = readValue(index, "--case");
      if (!BUILT_IN_CASE_IDS.includes(value)) throw new UsageError(`--case must be one of ${BUILT_IN_CASE_IDS.join(", ")}`);
      options.caseId = value;
      index += 1;
    } else {
      throw new UsageError(`unknown argument: ${argument}`);
    }
  }
  return options;
}

const invokedPath = process.argv[1] === undefined ? "" : resolve(process.argv[1]);
if (invokedPath.length > 0 && invokedPath === resolve(fileURLToPath(import.meta.url))) {
  let options = null;
  try {
    options = parseCommandLine(process.argv.slice(2));
  } catch (error) {
    console.error(describeError(error));
    console.error(USAGE);
    process.exit(2);
  }
  if (options.help) {
    console.log(USAGE);
    process.exit(0);
  }
  runProbe(options).then(
    (report) => {
      console.log(JSON.stringify(report, null, 2));
      if (report.ok) {
        process.exitCode = 0;
        return;
      }
      for (const failure of report.failures) console.error(`FAIL ${failure}`);
      process.exitCode = 1;
    },
    (error) => {
      console.error(error instanceof Error ? error.stack : String(error));
      process.exitCode = 2;
    },
  );
}
