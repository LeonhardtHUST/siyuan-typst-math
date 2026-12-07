// OPT-B01 shared benchmark engine loader.
//
// Read-only reuse of the pinned assets + typst.ts WASM. The init sequence is a
// byte-for-byte mirror of src/typst/worker-runtime.ts createSdkEngine() for the
// no-extra-packages case:
//   preloadRemoteFonts(fonts, {assets:false}) / disableDefaultFontAssets()
//   / withAccessModel(deny-all) / withPackageRegistry(no-op)
// so cold-start and per-formula numbers describe the production Worker path and
// not a friendlier harness-only path.
//
// This module never writes anywhere.
import { createHash } from "node:crypto";
import { readFile, realpath } from "node:fs/promises";
import { join, resolve } from "node:path";
import { loadManifest } from "../verify-assets.mjs";

export const REPOSITORY_ROOT = resolve(import.meta.dirname, "..", "..");
export const PUBLIC_ROOT = join(REPOSITORY_ROOT, "public");
export const EXPECTED_ASSET_COUNT = 25;
export const EXPECTED_TOTAL_ASSET_BYTES = 56_614_470;
export const TYPST_PACKAGE_VERSION = "0.6.1-rc3";
export const TYPST_PACKAGES = Object.freeze([
  "@myriaddreamin/typst.ts",
  "@myriaddreamin/typst-ts-web-compiler",
  "@myriaddreamin/typst-ts-renderer",
  "@myriaddreamin/typst-all-in-one.ts",
]);
export const COMPILER_WASM_PATH = "wasm/typst_ts_web_compiler_bg.wasm";
export const RENDERER_WASM_PATH = "wasm/typst_ts_renderer_bg.wasm";

export function sha256Hex(value) {
  return createHash("sha256").update(value).digest("hex");
}

export function toArrayBuffer(bytes) {
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
}

export function summarizeSamples(samples) {
  const ordered = samples
    .map((value) => {
      if (typeof value !== "number" || !Number.isFinite(value) || value < 0) {
        throw new TypeError("latency sample must be a finite non-negative number");
      }
      return value;
    })
    .sort((left, right) => left - right);
  const count = ordered.length;
  const nearestRank = (fraction) =>
    count === 0 ? null : ordered[Math.min(count - 1, Math.max(0, Math.ceil(fraction * count) - 1))];
  const totalMs = ordered.reduce((total, value) => total + value, 0);
  return {
    count,
    samples,
    totalMs,
    minMs: count === 0 ? null : ordered[0],
    maxMs: count === 0 ? null : ordered[count - 1],
    meanMs: count === 0 ? null : totalMs / count,
    p50Ms: nearestRank(0.5),
    p95Ms: nearestRank(0.95),
    p99Ms: nearestRank(0.99),
    percentileMethod: "nearest-rank",
  };
}

/**
 * Loads the exact bytes the production worker receives over postMessage:
 * ArrayBuffer for both wasm modules, Uint8Array for all 23 pinned fonts.
 */
export async function loadPinnedAssetBytes({ verify = true } = {}) {
  const manifest = await loadManifest();
  const startedAt = performance.now();
  const rootRealPath = await realpath(PUBLIC_ROOT);
  const records = new Map();
  let fontBytes = 0;
  let wasmBytes = 0;
  let totalBytes = 0;
  for (const asset of manifest.assets) {
    const filePath = join(rootRealPath, ...asset.path.split("/"));
    const buffer = await readFile(filePath);
    if (buffer.byteLength !== asset.size) {
      throw new Error(`asset size changed: ${asset.path} ${buffer.byteLength} != ${asset.size}`);
    }
    records.set(asset.path, buffer);
    totalBytes += buffer.byteLength;
    if (asset.path.startsWith("fonts/")) fontBytes += buffer.byteLength;
    else wasmBytes += buffer.byteLength;
  }
  const readMs = performance.now() - startedAt;
  let verifyMs = null;
  if (verify) {
    const verifyStartedAt = performance.now();
    for (const asset of manifest.assets) {
      const digest = sha256Hex(records.get(asset.path));
      if (digest !== asset.sha256) throw new Error(`asset digest mismatch: ${asset.path}`);
    }
    verifyMs = performance.now() - verifyStartedAt;
  }
  if (records.size !== EXPECTED_ASSET_COUNT) {
    throw new Error(`expected ${EXPECTED_ASSET_COUNT} pinned assets, loaded ${records.size}`);
  }
  const compilerBuffer = records.get(COMPILER_WASM_PATH);
  const rendererBuffer = records.get(RENDERER_WASM_PATH);
  if (compilerBuffer === undefined || rendererBuffer === undefined) {
    throw new Error("pinned compiler and renderer wasm are required");
  }
  const fonts = [];
  const fontManifest = [];
  for (const asset of manifest.assets) {
    if (!asset.path.startsWith("fonts/")) continue;
    fonts.push(new Uint8Array(records.get(asset.path)));
    fontManifest.push({ path: asset.path, size: asset.size, sha256: asset.sha256 });
  }
  return {
    manifest,
    rootRealPath,
    compilerWasm: toArrayBuffer(compilerBuffer),
    rendererWasm: toArrayBuffer(rendererBuffer),
    compilerWasmBytes: compilerBuffer.byteLength,
    rendererWasmBytes: rendererBuffer.byteLength,
    fonts,
    fontCount: fonts.length,
    fontBytes,
    wasmBytes,
    totalBytes,
    readMs,
    verifyMs,
    compilerWasmSha256: sha256Hex(compilerBuffer),
    rendererWasmSha256: sha256Hex(rendererBuffer),
    fontManifest,
    generatedAt: new Date().toISOString(),
  };
}

export async function assertTypstPackages() {
  const versions = {};
  for (const packageName of TYPST_PACKAGES) {
    const packagePath = join(REPOSITORY_ROOT, "node_modules", packageName, "package.json");
    const packageJson = JSON.parse(await readFile(packagePath, "utf8"));
    if (packageJson.version !== TYPST_PACKAGE_VERSION) {
      throw new Error(`unexpected ${packageName} version ${packageJson.version}`);
    }
    versions[packageName] = packageJson.version;
  }
  return versions;
}

/**
 * Production-parity engine creation. The four timing components are reported
 * separately because only the middle two are "engine cold start":
 *   moduleImportMs  dynamic import of typst.ts ESM entries
 *   compilerInitMs  WebAssembly compile/instantiate + 23-font registration
 *   rendererInitMs  second WASM module (renderer) compile/instantiate
 *   engineInitMs    moduleImportMs + compilerInitMs + rendererInitMs
 */
export async function createEngine(assets) {
  const engineStartedAt = performance.now();
  const importsStartedAt = performance.now();
  const compilerModule = await import("@myriaddreamin/typst.ts/dist/esm/compiler.mjs");
  const rendererModule = await import("@myriaddreamin/typst.ts/dist/esm/renderer.mjs");
  const initOptions = await import("@myriaddreamin/typst.ts/dist/esm/options.init.mjs");
  const moduleImportMs = performance.now() - importsStartedAt;

  const compiler = compilerModule.createTypstCompiler();
  const compilerStartedAt = performance.now();
  await compiler.init({
    getModule: () => assets.compilerWasm,
    beforeBuild: [
      initOptions.preloadRemoteFonts([...assets.fonts], { assets: false }),
      initOptions.disableDefaultFontAssets(),
      initOptions.withAccessModel({
        getMTime: () => undefined,
        isFile: () => false,
        getRealPath: () => undefined,
        readAll: () => undefined,
      }),
      initOptions.withPackageRegistry({ resolve: () => undefined }),
    ],
  });
  const compilerInitMs = performance.now() - compilerStartedAt;

  const renderer = rendererModule.createTypstRenderer();
  const rendererStartedAt = performance.now();
  await renderer.init({ getModule: () => assets.rendererWasm });
  const rendererInitMs = performance.now() - rendererStartedAt;

  return {
    compiler,
    renderer,
    moduleImportMs,
    compilerInitMs,
    rendererInitMs,
    engineInitMs: performance.now() - engineStartedAt,
  };
}

export function summarizeDiagnostics(compilation) {
  const container = compilation == null ? null : compilation.diagnostics;
  const entries =
    container === undefined || container === null
      ? []
      : Array.isArray(container)
        ? container
        : container instanceof Map
          ? [...container.values()]
          : typeof container !== "string" && typeof container[Symbol.iterator] === "function"
            ? [...container]
            : [container];
  const severities = {};
  const messages = [];
  for (const entry of entries) {
    const severity =
      entry !== null && typeof entry === "object" && typeof entry.severity === "string"
        ? entry.severity.toLowerCase()
        : "unknown";
    severities[severity] = (severities[severity] ?? 0) + 1;
    if (messages.length < 3 && entry !== null && typeof entry === "object") {
      const message = typeof entry.message === "string" ? entry.message : null;
      if (message !== null) messages.push({ severity, message: message.slice(0, 240) });
    }
  }
  return {
    shape:
      container === null || container === undefined
        ? "none"
        : Array.isArray(container)
          ? "array"
          : container instanceof Map
            ? "map"
            : typeof container,
    count: entries.length,
    severities,
    sampleMessages: messages,
  };
}

/**
 * One production-shaped compile + SVG render, timed in three parts.
 * Returns outcomes instead of throwing so a broken fixture cannot abort a run.
 */
export async function compileOne(engine, sourceText, virtualPath, options = {}) {
  const captureSvg = options.captureSvg === true;
  const record = {
    status: "error",
    sourceBytes: Buffer.byteLength(sourceText),
    compileMs: null,
    renderMs: null,
    totalMs: null,
    svgBytes: 0,
    svgSha256: null,
    svgText: null,
    diagnostics: null,
    failure: null,
  };
  const startedAt = performance.now();
  let sourceAdded = false;
  try {
    engine.compiler.addSource(virtualPath, sourceText);
    sourceAdded = true;
    const compileStartedAt = performance.now();
    const compilation = await engine.compiler.compile({
      mainFilePath: virtualPath,
      inputs: {},
      format: "vector",
      diagnostics: "full",
    });
    record.compileMs = performance.now() - compileStartedAt;
    record.diagnostics = summarizeDiagnostics(compilation);
    if ((record.diagnostics.severities.error ?? 0) > 0) throw new Error("error diagnostics");
    const resultBytes = compilation?.result instanceof Uint8Array ? compilation.result : null;
    if (resultBytes === null || resultBytes.length === 0) throw new Error("missing result bytes");
    const renderStartedAt = performance.now();
    const svg = await engine.renderer.runWithSession(async (renderSession) => {
      engine.renderer.manipulateData({ renderSession, action: "reset", data: resultBytes });
      return engine.renderer.renderSvg({
        renderSession,
        data_selection: { body: true, defs: true, css: false, js: false },
      });
    });
    record.renderMs = performance.now() - renderStartedAt;
    if (typeof svg !== "string" || svg.length === 0) throw new Error("empty svg");
    record.svgBytes = Buffer.byteLength(svg);
    record.svgSha256 = sha256Hex(svg);
    if (captureSvg) record.svgText = svg;
    record.status = "success";
  } catch (error) {
    record.failure = error instanceof Error ? error.message : String(error);
  } finally {
    if (sourceAdded) {
      try {
        engine.compiler.unmapShadow(virtualPath);
      } catch (error) {
        record.status = "error";
        record.failure = `unmapShadow: ${error instanceof Error ? error.message : String(error)}`;
      }
    }
    record.totalMs = performance.now() - startedAt;
  }
  return record;
}

export function summarizeOutcomes(records) {
  const compileSamples = records.filter((record) => record.status === "success").map((record) => record.compileMs);
  const renderSamples = records.filter((record) => record.status === "success").map((record) => record.renderMs);
  const totalSamples = records.map((record) => record.totalMs);
  return {
    cases: records.length,
    success: records.filter((record) => record.status === "success").length,
    error: records.filter((record) => record.status !== "success").length,
    compile: summarizeSamples(compileSamples),
    render: summarizeSamples(renderSamples),
    total: summarizeSamples(totalSamples),
    failures: records.filter((record) => record.status !== "success").slice(0, 5),
  };
}
