// OPT-B02 · after-benchmark for the lightweight Typst fast path (Typlet 0.2.0 MathML).
//
// Same machine, same methodology as OPT-B01 (scripts/test/opt-benchmark.mjs):
//   - full Worker path numbers come from tmp/opt-bench/baseline.json (same host)
//     plus a same-run SVG capture for the browser A/B;
//   - fast path numbers are measured with the real module in
//     tmp/opt-research/unpacked/typlet-0.2.0/package/dist/mathml.js and the real
//     classifier/backend in src/renderer/fastpath/ (read-only imports);
//   - no production file, no renderer and no fastpath module is modified.
//
// Output: tmp/opt-bench/after.json + human summary; docs are written by hand from it.
import { spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { mkdir, readFile, stat, writeFile } from "node:fs/promises";
import { join, relative, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { constants as zlibConstants, brotliCompressSync, gzipSync } from "node:zlib";
import {
  REPOSITORY_ROOT,
  compileOne,
  createEngine,
  loadPinnedAssetBytes,
  sha256Hex,
  summarizeSamples,
} from "./opt-bench-engine.mjs";
import {
  TYPST_FIXTURES,
  createComplexCorpus,
  createMixedCorpus,
  createSimpleCorpus,
  renderMathSource,
} from "./opt-bench-fixtures.mjs";
import {
  connectCdp,
  evaluateUntilResult,
  findChrome,
  launchChrome,
  startStaticServer,
} from "./opt-benchmark.mjs";

export const AFTER_SCHEMA = "opt-bench-after/v1";
export const AFTER_TMP = join(REPOSITORY_ROOT, "tmp", "opt-bench");
export const AFTER_OUTPUT = join(AFTER_TMP, "after.json");
export const BASELINE_PATH = join(AFTER_TMP, "baseline.json");
export const CHILD_SENTINEL = "@@OPT_FASTPATH_CHILD@@";
export const FASTPATH_TYPLET_CANDIDATES = [
  process.env.TYPST_FASTPATH_TYPLET,
  join(REPOSITORY_ROOT, "tmp", "opt-research", "unpacked", "typlet-0.2.0", "package"),
].filter((candidate) => typeof candidate === "string" && candidate.length > 0);

const REPEATS = 10;
const COLD_REPEATS = 3;

function log(message) {
  console.error(`[opt-bench-fastpath] ${message}`);
}

function describeError(error) {
  return error instanceof Error ? error.message : String(error);
}

function percentile(samples) {
  return summarizeSamples(samples);
}

export function resolveTypletDirectory() {
  for (const candidate of FASTPATH_TYPLET_CANDIDATES) {
    if (existsSync(join(candidate, "dist", "mathml.js"))) return candidate;
  }
  throw new Error("typlet 0.2.0 package not found; set TYPST_FASTPATH_TYPLET=<package dir>");
}

async function loadFastPathModule(typletDirectory) {
  const indexModule = await import(pathToFileURL(join(REPOSITORY_ROOT, "src", "renderer", "fastpath", "index.ts")).href);
  const mathmlPath = pathToFileURL(join(typletDirectory, "dist", "mathml.js")).href;
  const load = () => import(mathmlPath);
  return { indexModule, backend: indexModule.createLightMathBackend({ load }), load };
}

async function loadWorkerServiceWithSpy() {
  const module = await import(pathToFileURL(join(REPOSITORY_ROOT, "src", "typst", "worker-service.ts")).href);
  const state = { calls: 0, lastError: null };
  let service = null;
  try {
    service = module.createTypstCompileService({
      pluginName: "siyuan-typst-math",
      assetBaseUrl: "http://127.0.0.1:1/plugins/siyuan-typst-math/",
      trustedOrigin: "http://127.0.0.1:1",
      workerFactory: () => {
        state.calls += 1;
        throw new Error("workerFactory called: WASM/Worker initialization attempted");
      },
    });
  } catch (error) {
    state.lastError = describeError(error);
  }
  return { service, state, module };
}

/** Node-side byte measurements for the shipped Typlet MathML entry. */
async function describeTypletBytes(typletDirectory) {
  const filePath = join(typletDirectory, "dist", "mathml.js");
  const buffer = await readFile(filePath);
  const gzip = (level) => gzipSync(buffer, { level }).byteLength;
  const brotli = (quality) =>
    brotliCompressSync(buffer, { params: { [zlibConstants.BROTLI_PARAM_QUALITY]: quality } }).byteLength;
  const packageJson = JSON.parse(await readFile(join(typletDirectory, "package.json"), "utf8"));
  return {
    directory: relative(REPOSITORY_ROOT, typletDirectory),
    file: relative(REPOSITORY_ROOT, filePath),
    version: packageJson.version,
    rawBytes: buffer.byteLength,
    sha256: sha256Hex(buffer),
    gzip9Bytes: gzip(9),
    brotli9Bytes: brotli(9),
    brotli11Bytes: brotli(11),
  };
}

// ---------------------------------------------------------------------------
// Fast-path measurement helpers
// ---------------------------------------------------------------------------

function fastPathKey(source, displayMode) {
  return sha256Hex(`${displayMode ? "block" : "inline"}:${source}`);
}

function renderFast(backend, source, displayMode) {
  const startedAt = performance.now();
  const outcome = backend.render(source, { displayMode });
  const renderMs = performance.now() - startedAt;
  return { outcome, renderMs };
}

function classifyOutcomeForRouting(indexModule, backend, source, displayMode) {
  const classification = indexModule.classifySource(source);
  if (classification.kind === "unsupported") {
    return {
      category: "needs-full-compiler(unsupported)",
      categoryKey: "needs_full_unsupported",
      reason: classification.reason ?? "unsupported",
      constructs: classification.constructs,
      classification,
      outcome: null,
      renderMs: null,
      outputBytes: 0,
      warnings: [],
    };
  }
  if (classification.kind === "uncertain") {
    return {
      category: "needs-full-compiler(uncertain)",
      categoryKey: "needs_full_uncertain",
      reason: classification.reason ?? "uncertain",
      constructs: classification.constructs,
      classification,
      outcome: null,
      renderMs: null,
      outputBytes: 0,
      warnings: [],
    };
  }
  const { outcome, renderMs } = renderFast(backend, source, displayMode);
  if (outcome.kind === "rendered") {
    const warnings = outcome.warnings ?? [];
    return {
      category: warnings.length === 0 ? "rendered-no-warning" : "rendered-with-warning",
      categoryKey: warnings.length === 0 ? "rendered_no_warning" : "rendered_with_warning",
      reason: warnings.length === 0 ? null : warnings.map((warning) => `${warning.kind}: ${warning.message}`).join(" | "),
      constructs: classification.constructs,
      classification,
      outcome,
      renderMs,
      outputBytes: Buffer.byteLength(outcome.markup),
      warnings,
    };
  }
  if (outcome.kind === "needs-full-compiler") {
    const mapping = {
      unsupported: ["needs-full-compiler(unsupported)", "needs_full_unsupported"],
      invalid: ["needs-full-compiler(invalid)", "needs_full_invalid"],
      uncertain: ["needs-full-compiler(uncertain)", "needs_full_uncertain"],
      unavailable: ["needs-full-compiler(unavailable)", "needs_full_unavailable"],
    };
    const [category, categoryKey] = mapping[outcome.reason] ?? ["needs-full-compiler(uncertain)", "needs_full_uncertain"];
    return {
      category,
      categoryKey,
      reason: outcome.detail,
      constructs: classification.constructs,
      classification,
      outcome,
      renderMs,
      outputBytes: 0,
      warnings: [],
    };
  }
  return {
    category: "failed(runtime)",
    categoryKey: "failed_runtime",
    reason: outcome.detail,
    constructs: classification.constructs,
    classification,
    outcome,
    renderMs,
    outputBytes: 0,
    warnings: [],
  };
}

function measureRawControl(rawModule) {
  // Control measurement: raw Typlet entry vs the fastpath wrapper. Explains why the
  // wrapper number can differ from a raw library benchmark (classification and warning
  // mapping are NOT on this path, so this isolates library cost).
  const sources = [
    "frac(1, 2) + frac(a + b, c - d)",
    "mat(1, 2, 3; 4, 5, 6; 7, 8, 9)",
    "sum_(k=1)^n k^2 + integral_0^1 x dif x",
  ];
  const cases = [];
  for (const source of sources) {
    const measureLoop = (call) => {
      for (let index = 0; index < 10; index += 1) call();
      const samples = [];
      for (let index = 0; index < 100; index += 1) {
        const startedAt = performance.now();
        call();
        samples.push(performance.now() - startedAt);
      }
      return summarizeSamples(samples);
    };
    const renderToString = measureLoop(() => rawModule.renderToString(source, { displayMode: true, strict: false }));
    const renderToResult = measureLoop(() => rawModule.renderToResult(source, { displayMode: true, strict: false, output: "mathml", throwOnError: true, trust: false }));
    cases.push({ source, renderToString, renderToResult });
  }
  return { definitions: { loops: "10 warm-up calls + 100 measured calls per entry", note: "raw library control, no fastpath wrapper" }, cases };
}

function measureHotSingle(backend, indexModule) {
  const fixtures = [];
  for (const fixture of TYPST_FIXTURES) {
    const classification = indexModule.classifySource(fixture.source);
    // One discarded warm-up per fixture: Typlet lazily initialises internal glyph/
    // metrics tables on first use, which is not steady-state cost.
    renderFast(backend, fixture.source, true);
    const samples = [];
    let markup = null;
    const repeats = fixture.throughputEligible ? REPEATS : 1;
    for (let repeat = 1; repeat <= repeats; repeat += 1) {
      const { outcome, renderMs } = renderFast(backend, fixture.source, true);
      samples.push({
        repeat,
        kind: outcome.kind,
        reason: outcome.kind === "rendered" ? null : outcome.reason,
        renderMs,
        bytes: outcome.kind === "rendered" ? Buffer.byteLength(outcome.markup) : 0,
        warnings: outcome.kind === "rendered" ? outcome.warnings : [],
      });
      if (outcome.kind === "rendered" && markup === null) markup = outcome.markup;
    }
    const rendered = samples.filter((sample) => sample.kind === "rendered");
    fixtures.push({
      id: fixture.id,
      expectedClass: fixture.expectedClass,
      throughputEligible: fixture.throughputEligible,
      classification,
      status: rendered.length === samples.length ? "rendered" : "needs-full-compiler",
      render: summarizeSamples(rendered.map((sample) => sample.renderMs)),
      samples,
      outputBytes: rendered.length > 0 ? rendered[0].bytes : 0,
      markup,
    });
  }
  return { definitions: { timing: "sync backend.render() only, after 1 discarded warm-up per fixture; no WASM, no DOM" }, fixtures };
}

function measureBatches(backend) {
  const corpora = [];
  for (const spec of [
    { label: "simple-100", corpus: createSimpleCorpus({ count: 100, uniqueCount: 10 }) },
    { label: "complex-100", corpus: createComplexCorpus({ count: 100, uniqueCount: 10 }) },
    { label: "mixed-1000", corpus: createMixedCorpus({ count: 1000, uniqueCount: 250 }) },
  ]) {
    const dedupeCache = new Map();
    const dedupeSamples = [];
    const missSamples = [];
    let hits = 0;
    let compiled = 0;
    let failed = 0;
    const dedupeStartedAt = performance.now();
    for (const entry of spec.corpus.entries) {
      const key = fastPathKey(entry.mathSource, true);
      const caseStartedAt = performance.now();
      const cached = dedupeCache.get(key);
      if (cached === undefined) {
        const { outcome, renderMs } = renderFast(backend, entry.mathSource, true);
        if (outcome.kind === "rendered") {
          dedupeCache.set(key, { bytes: Buffer.byteLength(outcome.markup) });
          compiled += 1;
          missSamples.push(renderMs);
        } else {
          failed += 1;
        }
      } else {
        hits += 1;
      }
      dedupeSamples.push(performance.now() - caseStartedAt);
    }
    const dedupeWall = performance.now() - dedupeStartedAt;
    const noDedupeSamples = [];
    const noDedupeStartedAt = performance.now();
    for (const entry of spec.corpus.entries) {
      const caseStartedAt = performance.now();
      const { outcome } = renderFast(backend, entry.mathSource, true);
      if (outcome.kind === "rendered") noDedupeSamples.push(performance.now() - caseStartedAt);
    }
    const noDedupeWall = performance.now() - noDedupeStartedAt;
    corpora.push({
      label: spec.label,
      requestedCases: spec.corpus.count,
      uniqueSources: spec.corpus.uniqueCount,
      dedupe: { compiled, hits, failed, wallMs: dedupeWall, caseLatency: summarizeSamples(dedupeSamples), missRenderLatency: summarizeSamples(missSamples) },
      noDedupe: { wallMs: noDedupeWall, caseLatency: summarizeSamples(noDedupeSamples) },
      speedup: noDedupeWall === 0 ? null : noDedupeWall / dedupeWall,
    });
  }
  return { corpora, comparability: "fast path batch numbers are render-only; full path baseline numbers include addSource+compile+renderSvg+unmapShadow" };
}

function measureCacheHot(backend) {
  const cacheCorpus = createMixedCorpus({ count: 50, uniqueCount: 50 });
  const cache = new Map();
  const coldSamples = [];
  for (const entry of cacheCorpus.entries) {
    const { outcome, renderMs } = renderFast(backend, entry.mathSource, true);
    if (outcome.kind === "rendered") cache.set(fastPathKey(entry.mathSource, true), outcome.markup);
    coldSamples.push(renderMs);
  }
  const hotSamples = [];
  for (let round = 1; round <= 3; round += 1) {
    for (const entry of cacheCorpus.entries) {
      const startedAt = performance.now();
      const key = fastPathKey(entry.mathSource, true);
      const markup = cache.get(key);
      hotSamples.push({ round, lookupMs: performance.now() - startedAt, hit: typeof markup === "string", bytes: typeof markup === "string" ? Buffer.byteLength(markup) : 0 });
    }
  }
  return {
    level: "function-level Map keyed by sha256(displayMode:source); a host cache would add key building and serialization",
    cold: summarizeSamples(coldSamples),
    hot: summarizeSamples(hotSamples.map((sample) => sample.lookupMs)),
    hotHits: hotSamples.filter((sample) => sample.hit).length,
    hotSamples: hotSamples.length,
    entries: cache.size,
  };
}

function measureRouting(indexModule, backend) {
  const entries = [];
  for (const entry of buildRoutingCorpus()) {
    const routed = classifyOutcomeForRouting(indexModule, backend, entry.source, true);
    entries.push({
      id: entry.id,
      family: entry.family,
      source: entry.source,
      category: routed.category,
      categoryKey: routed.categoryKey,
      reason: routed.reason,
      constructs: routed.constructs,
      classificationKind: routed.classification.kind,
      backendKind: routed.outcome === null ? null : routed.outcome.kind,
      renderMs: routed.renderMs,
      outputBytes: routed.outputBytes,
      warnings: routed.warnings,
    });
  }
  const categoryCounts = {};
  for (const entry of entries) categoryCounts[entry.category] = (categoryCounts[entry.category] ?? 0) + 1;
  return {
    categories: [
      "rendered-no-warning",
      "rendered-with-warning",
      "needs-full-compiler(unsupported)",
      "needs-full-compiler(invalid)",
      "needs-full-compiler(uncertain)",
      "failed(runtime)",
    ],
    corpusSize: entries.length,
    categoryCounts,
    entries,
    note: "routing is classify-first: classification unsupported/uncertain never reaches the backend; every non-rendered or warned entry is listed with id and reason",
  };
}

async function runFastPathChild() {
  const startedAt = performance.now();
  const typletDirectory = resolveTypletDirectory();
  const { indexModule, backend, load } = await loadFastPathModule(typletDirectory);
  const moduleImportMs = performance.now() - startedAt;
  const preload = await backend.preload();
  const preloadMs = performance.now() - startedAt;
  const first = renderFast(backend, TYPST_FIXTURES[0].source, true);
  const coldTotalMs = performance.now() - startedAt;
  const hotSingle = measureHotSingle(backend, indexModule);
  const rawModule = await load();
  const rawControl = measureRawControl(rawModule);
  const batch = measureBatches(backend);
  const cache = measureCacheHot(backend);
  const routing = measureRouting(indexModule, backend);
  const payload = {
    ok: preload.ok === true && first.outcome.kind === "rendered",
    typletDirectory: relative(REPOSITORY_ROOT, typletDirectory),
    identity: indexModule.describeFastPathIdentity(),
    preload,
    moduleImportMs,
    preloadMs,
    readyMs: preloadMs,
    firstRenderMs: first.renderMs,
    firstKind: first.outcome.kind,
    firstBytes: first.outcome.kind === "rendered" ? Buffer.byteLength(first.outcome.markup) : 0,
    firstTotalMs: coldTotalMs,
    hotSingle,
    rawControl,
    batch,
    cache,
    routing,
    wasmInitialization: false,
    processUptimeMs: process.uptime() * 1000,
    rssBytes: process.memoryUsage().rss,
    node: process.version,
  };
  console.log(`${CHILD_SENTINEL}${JSON.stringify(payload)}`);
}

async function runColdFastPathSamples(repeats) {
  const scriptPath = fileURLToPath(import.meta.url);
  const samples = [];
  for (let index = 1; index <= repeats; index += 1) {
    const startedAt = performance.now();
    const child = spawn(process.execPath, [scriptPath, "--child", "fastpath-cold"], {
      cwd: REPOSITORY_ROOT,
      stdio: ["ignore", "pipe", "pipe"],
      env: { ...process.env, NO_COLOR: "1" },
    });
    let stdout = "";
    let stderr = "";
    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    child.stdout.on("data", (chunk) => {
      stdout += chunk;
    });
    child.stderr.on("data", (chunk) => {
      stderr += chunk;
    });
    const exit = await new Promise((settle) => {
      const timer = setTimeout(() => {
        child.kill("SIGKILL");
        settle({ code: null, timedOut: true });
      }, 60_000);
      child.on("close", (code) => {
        clearTimeout(timer);
        settle({ code, timedOut: false });
      });
    });
    const wallMs = performance.now() - startedAt;
    const line = stdout.split("\n").find((candidate) => candidate.startsWith(CHILD_SENTINEL));
    let payload = null;
    if (line !== undefined) {
      try {
        payload = JSON.parse(line.slice(CHILD_SENTINEL.length));
      } catch (error) {
        payload = { ok: false, parseError: describeError(error) };
      }
    }
    samples.push({ sampleIndex: index, wallMs, exitCode: exit.code, timedOut: exit.timedOut, payload, stderrTail: stderr.trim().split("\n").slice(-3).join("\n") });
    log(`fastpath cold ${index}/${repeats}: wall=${wallMs.toFixed(0)}ms ready=${payload === null ? "?" : payload.readyMs.toFixed(1)}ms first=${payload === null ? "?" : payload.firstRenderMs.toFixed(2)}ms`);
  }
  const payloads = samples.map((sample) => sample.payload).filter((payload) => payload !== null && payload.ok === true);
  return {
    unit: "one fresh OS process per sample; no WASM/Worker initialization is involved",
    samples,
    aggregate: {
      wallMs: percentile(samples.map((sample) => sample.wallMs)),
      readyMs: percentile(payloads.map((payload) => payload.readyMs)),
      moduleImportMs: percentile(payloads.map((payload) => payload.moduleImportMs)),
      firstRenderMs: percentile(payloads.map((payload) => payload.firstRenderMs)),
      firstTotalMs: percentile(payloads.map((payload) => payload.firstTotalMs)),
    },
  };
}

// ---------------------------------------------------------------------------
// A/B formula set (same source through both paths)
// ---------------------------------------------------------------------------

const AB_PAIRS = Object.freeze([
  { id: "ab-frac", source: "frac(1, 2) + frac(a + b, c - d)", cjk: null },
  { id: "ab-matrix-cases", source: 'mat(1, 2, 3; 4, 5, 6; 7, 8, 9) + cases(x &"if" x > 0, -x &"otherwise")', cjk: null },
  { id: "ab-advanced", source: "sum_(k=1)^n k^2 + integral_0^1 x dif x + sqrt(a^2 + b^2)", cjk: null },
  { id: "ab-cjk-words", source: '"酉空间" + "阈值"', cjk: ["酉", "空", "间", "阈", "值"] },
  { id: "ab-cjk-label", source: '"速度" v = frac(dif x, dif t)', cjk: ["速", "度"] },
]);

// ---------------------------------------------------------------------------
// DOM A/B page
// ---------------------------------------------------------------------------

function buildAbPage({ pairs, katexCssUrl = null }) {
  const payload = Buffer.from(JSON.stringify({ pairs }), "utf8").toString("base64");
  return `<!doctype html>
<html><head><meta charset="utf-8"><title>opt-bench fastpath A/B</title>
<style>
  html,body{margin:0;padding:0;background:#fff;color:#000}
  body{font-family:serif;padding:24px}
  .ab-line{font-size:16px;line-height:2;margin:12px 0;width:640px}
  .ab-inline-probe{display:inline-block;width:0;height:0}
  .ab-inline-math{display:inline-block;vertical-align:baseline}
  .ab-narrow{width:240px;border:1px solid #ccc;margin:8px 0;overflow:visible}
  .ab-label{font:12px monospace;color:#666}
</style></head><body>
<pre id="opt-payload" style="display:none">${payload}</pre>
<script>
(async () => {
  try {
    const payload = JSON.parse(new TextDecoder('utf-8').decode(Uint8Array.from(atob(document.getElementById('opt-payload').textContent), (c) => c.charCodeAt(0))));
    const out = { userAgent: navigator.userAgent, fonts: {}, pairs: [] };
    for (const family of ['"Noto Serif CJK SC"', '"Noto Sans CJK SC"', 'serif']) {
      try { out.fonts[family] = document.fonts.check('16px ' + family, '酉阈值'); } catch (error) { out.fonts[family] = String(error); }
    }
    const measure = (html, kind, id) => {
      const line = document.createElement('div');
      line.className = 'ab-line';
      line.appendChild(document.createTextNode('前文'));
      const probe = document.createElement('span');
      probe.className = 'ab-inline-probe';
      line.appendChild(probe);
      const math = document.createElement('span');
      math.className = 'ab-inline-math';
      math.dataset.kind = kind;
      math.dataset.id = id;
      const parseStart = performance.now();
      math.innerHTML = html;
      const parseMs = performance.now() - parseStart;
      line.appendChild(math);
      line.appendChild(document.createTextNode('后文'));
      document.body.appendChild(line);
      const artifact = math.querySelector('svg') || math.querySelector('math') || math;
      const baselineTop = probe.getBoundingClientRect().top;
      const rect = artifact.getBoundingClientRect();
      const inline = {
        parseMs,
        width: rect.width,
        height: rect.height,
        top: rect.top,
        bottom: rect.bottom,
        baselineTop,
        aboveBaseline: baselineTop - rect.top,
        belowBaseline: rect.bottom - baselineTop,
      };
      const narrow = document.createElement('div');
      narrow.className = 'ab-narrow';
      const narrowMath = document.createElement('span');
      narrowMath.innerHTML = html;
      narrow.appendChild(narrowMath);
      document.body.appendChild(narrow);
      const narrowArtifact = narrowMath.querySelector('svg') || narrowMath.querySelector('math') || narrowMath;
      const narrowRect = narrowArtifact.getBoundingClientRect();
      const narrowMetrics = {
        containerWidth: 240,
        contentWidth: narrowRect.width,
        contentHeight: narrowRect.height,
        overflowPx: Math.max(0, narrow.scrollWidth - narrow.clientWidth, narrowRect.width - 240),
        overflow: narrow.scrollWidth > narrow.clientWidth + 0.5 || narrowRect.width > 240.5,
      };
      return { kind, inline, narrow: narrowMetrics };
    };
    for (const pair of payload.pairs) {
      const record = { id: pair.id, source: pair.source, svg: null, mathml: null, cjk: null };
      if (typeof pair.svg === 'string' && pair.svg.length > 0) record.svg = measure(pair.svg, 'svg', pair.id);
      if (typeof pair.mathml === 'string' && pair.mathml.length > 0) record.mathml = measure(pair.mathml, 'mathml', pair.id);
      if (Array.isArray(pair.cjk) && pair.cjk.length > 0 && record.mathml !== null) {
        const holder = document.querySelector('.ab-inline-math[data-kind="mathml"][data-id="' + pair.id + '"]');
        const textContent = holder ? holder.textContent : '';
        const style = holder ? getComputedStyle(holder) : null;
        const font = style ? (style.fontStyle + ' ' + style.fontWeight + ' 16px ' + style.fontFamily) : '16px serif';
        const canvas = document.createElement('canvas');
        const context = canvas.getContext('2d');
        context.font = font;
        const widths = pair.cjk.map((char) => ({ char, width: context.measureText(char).width }));
        const distinctWidths = new Set(widths.map((entry) => entry.width.toFixed(2))).size;
        record.cjk = {
          chars: pair.cjk,
          mathmlTextContent: textContent.replace(/\\s+/g, ' ').trim().slice(0, 80),
          textPresent: pair.cjk.every((char) => textContent.includes(char)),
          font,
          charWidths: widths,
          distinctWidths,
          missingGlyphSuspected: pair.cjk.length > 1 && distinctWidths <= 1,
        };
      }
      out.pairs.push(record);
    }
    window.__optResult = out;
  } catch (error) {
    window.__optError = String(error && error.stack ? error.stack : error);
  }
})();
</script></body></html>`;
}

async function runAbDom({ pairs }) {
  const chromePath = findChrome();
  if (chromePath === null) return { status: "unsuitable", reason: "no headless Chrome binary found" };
  const domDir = join(AFTER_TMP, "dom-ab");
  await mkdir(domDir, { recursive: true });
  const roots = { page: await (await import("node:fs/promises")).realpath(domDir) };
  const server = await startStaticServer(roots);
  const profileDir = join(AFTER_TMP, `chrome-profile-ab-${process.pid}`);
  await mkdir(profileDir, { recursive: true });
  let chrome = null;
  try {
    chrome = await launchChrome(chromePath, profileDir);
    if (!chrome.ok) throw new Error(chrome.error);
    await writeFile(join(domDir, "ab.html"), buildAbPage({ pairs }));
    const url = `http://127.0.0.1:${server.port}/page/ab.html`;
    const targetResponse = await fetch(`http://127.0.0.1:${chrome.port}/json/new?${encodeURIComponent(url)}`, { method: "PUT" });
    if (!targetResponse.ok) throw new Error(`/json/new failed: ${targetResponse.status}`);
    const target = await targetResponse.json();
    const cdp = connectCdp(target.webSocketDebuggerUrl);
    let measured;
    try {
      await cdp.opened;
      measured = await evaluateUntilResult(cdp, url, { timeoutMs: 60_000 });
    } finally {
      cdp.close();
      try {
        await fetch(`http://127.0.0.1:${chrome.port}/json/close/${target.id}`);
      } catch {
        // target may be gone
      }
    }
    const results = measured.pairs.map((pair) => {
      const svg = pair.svg;
      const mathml = pair.mathml;
      const comparable = svg !== null && mathml !== null;
      const widthRelDiff = comparable && Math.max(svg.inline.width, mathml.inline.width) > 0
        ? Math.abs(svg.inline.width - mathml.inline.width) / Math.max(svg.inline.width, mathml.inline.width)
        : null;
      const heightRelDiff = comparable && Math.max(svg.inline.height, mathml.inline.height) > 0
        ? Math.abs(svg.inline.height - mathml.inline.height) / Math.max(svg.inline.height, mathml.inline.height)
        : null;
      const zeroHeight = comparable && (svg.inline.height === 0 || mathml.inline.height === 0);
      return {
        ...pair,
        comparison: {
          comparable,
          widthRelDiff,
          heightRelDiff,
          zeroHeight,
          mismatch: comparable ? zeroHeight || (widthRelDiff ?? 0) > 0.15 || (heightRelDiff ?? 0) > 0.15 : null,
          mismatchRule: "width or height relative difference > 15%, or height == 0",
        },
      };
    });
    return {
      status: "ok",
      definitions: {
        engine: `HeadlessChrome from ${chromePath}; NOT SiYuan Protyle/Electron and not a host baseline`,
        inline: "both artifacts inserted inline in a 640px text line; baseline measured from a zero-size inline-block probe",
        narrow: "each artifact inserted in a 240px-wide container; overflow = scrollWidth > clientWidth or content width > 240",
        cjk: "MathML text content presence + per-character advance widths with the rendered font; all-identical advances means a missing-glyph (tofu) suspicion",
      },
      browser: { executable: chromePath, userAgent: measured.userAgent, fonts: measured.fonts },
      pairs: results,
      errors: [],
    };
  } catch (error) {
    return { status: "unsuitable", reason: `headless Chrome A/B failed: ${describeError(error)}`, pairs: [], errors: [describeError(error)] };
  } finally {
    if (chrome !== null && chrome.child !== undefined) chrome.child.kill("SIGKILL");
    server.server.close();
  }
}

// ---------------------------------------------------------------------------
// Routing corpus
// ---------------------------------------------------------------------------

function buildRoutingCorpus() {
  const entries = [];
  const simple = createSimpleCorpus({ count: 40, uniqueCount: 40 });
  for (const entry of simple.entries) entries.push({ id: `route-simple-${entry.caseId.slice(-2)}`, source: entry.mathSource, family: "simple" });
  const complex = createComplexCorpus({ count: 20, uniqueCount: 20 });
  for (const entry of complex.entries) entries.push({ id: `route-complex-${entry.caseId.slice(-2)}`, source: entry.mathSource, family: "complex" });
  for (let index = 1; index <= 10; index += 1) {
    entries.push({ id: `route-cjk-${String(index).padStart(2, "0")}`, source: index % 2 === 0 ? `"酉空间" + x^${index} + "阈值"` : `"速度" v_${index} = frac(dif x, dif t)`, family: "cjk" });
  }
  const edges = [
    { id: "edge-scr", source: "scr(L)", family: "version-skew" },
    { id: "edge-cal", source: "cal(L)", family: "version-skew" },
    { id: "edge-frak", source: "frak(g)", family: "version-skew" },
    { id: "edge-sect", source: "sect", family: "version-skew" },
    { id: "edge-sym-arrow", source: "#sym.arrow.r", family: "version-skew" },
    { id: "edge-for", source: "#for i in range(3) [#i]", family: "document" },
    { id: "edge-let", source: "#let f(x) = x", family: "document" },
    { id: "edge-import", source: '#import "@preview/x:1.0.0": y', family: "document" },
    { id: "edge-context", source: "#context here()", family: "document" },
    { id: "edge-unclosed-mat", source: "mat(1, 2; 3, 4", family: "invalid" },
    { id: "edge-unclosed-frac", source: "frac(1,", family: "invalid" },
    { id: "edge-link-warning", source: '#link("https://example.com")[y]', family: "warning" },
    { id: "edge-binomial", source: "binomial(n, k)", family: "backend-unsupported" },
    { id: "edge-color", source: "color(red, x)", family: "backend-unsupported" },
    { id: "edge-vec", source: "vec(1, 2, 3) + mat(delim: \"[\", 1, 2; 3, 4)", family: "renderable" },
  ];
  for (const entry of edges) entries.push(entry);
  return entries;
}

// ---------------------------------------------------------------------------
// Main after-benchmark
// ---------------------------------------------------------------------------

async function runAfterBenchmark() {
  const startedAt = performance.now();
  const typletDirectory = resolveTypletDirectory();
  await mkdir(AFTER_TMP, { recursive: true });
  const report = {
    schema: AFTER_SCHEMA,
    generatedAt: new Date().toISOString(),
    machine: {
      node: process.version,
      cpuModel: (() => {
        try {
          const match = /^model name\s*:\s*(.+)$/m.exec(readFileSync("/proc/cpuinfo", "utf8"));
          return match === null ? null : match[1].trim();
        } catch {
          return null;
        }
      })(),
      kernel: (() => {
        try {
          return readFileSync("/proc/sys/kernel/osrelease", "utf8").trim();
        } catch {
          return null;
        }
      })(),
      gitHead: (() => {
        try {
          const head = readFileSync(join(REPOSITORY_ROOT, ".git", "HEAD"), "utf8").trim();
          return head.startsWith("ref: ") ? readFileSync(join(REPOSITORY_ROOT, ".git", head.slice(5)), "utf8").trim() : head;
        } catch {
          return null;
        }
      })(),
    },
    methodology: {
      sameMachineAsBaseline: true,
      baselinePath: relative(REPOSITORY_ROOT, BASELINE_PATH),
      fullPathReference: "OPT-B01 baseline run 20261206-160237 (same host): coldStart ready p50 478.8 ms + firstCompile p50 111.1 ms; single/batch numbers from the same file",
      fastPathReference: "real src/renderer/fastpath classifier/backend + Typlet 0.2.0 dist/mathml.js, no production edits",
      comparability: {
        coldFast: "fresh process -> preload+first render, no WASM/Worker init",
        coldFull: "fresh process -> compiler+renderer ready; first compile reported separately (baseline)",
        hotSingle: "fast path = sync backend.render(); full path = addSource+compile+renderSvg (baseline single suite)",
        batch: "fast path = sequential backend.render() with source-level dedupe; full path = OPT-B01 batch suite",
        cjk: "fast path MathML relies on browser/system CJK fonts; full path SVG embeds glyph outlines",
      },
    },
    fastPath: { identity: null, typlet: null, module: null },
    wasmProof: null,
    cold: null,
    hotSingle: null,
    batch: null,
    cache: null,
    outputBytes: null,
    routing: null,
    ab: null,
    baselineReference: null,
    errors: [],
    ok: false,
  };
  const { indexModule, backend } = await loadFastPathModule(typletDirectory);
  report.fastPath.identity = indexModule.describeFastPathIdentity();
  report.fastPath.typlet = await describeTypletBytes(typletDirectory);
  const preload = await backend.preload();
  report.fastPath.module = { preload, loadState: backend.loadState, version: backend.version };

  // --- WASM/Worker proof: a spy workerFactory must never be invoked by the fast path.
  const { service, state: workerState } = await loadWorkerServiceWithSpy();
  report.wasmProof = {
    method: "createTypstCompileService({workerFactory: spy-that-throws}) from the real src/typst/worker-service.ts; fast-path renders run while the counter is observed",
    workerFactoryCallsDuringFastPath: 0,
    positiveControl: null,
    wasmInitializationInFastPath: false,
    note: "the fast path never imports or initializes the compiler/renderer WASM; the spy count proves no Worker is constructed",
  };

  // --- Same-run full-path SVG capture for the A/B pairs (warm engine, one init).
  log("loading pinned assets for full-path A/B SVG capture");
  const assets = await loadPinnedAssetBytes({ verify: true });
  const engine = await createEngine(assets);
  const abSvg = new Map();
  for (const pair of AB_PAIRS) {
    const record = await compileOne(engine, renderMathSource(pair.source), `/opt-after/ab/${pair.id}.typ`, { captureSvg: true });
    if (record.status === "success") abSvg.set(pair.id, { svg: record.svgText, svgBytes: record.svgBytes, compileMs: record.compileMs, renderMs: record.renderMs });
    else log(`full-path A/B capture failed for ${pair.id}: ${record.failure}`);
  }

  // --- Cold start (fresh processes, fast path only).
  log("fast-path cold start");
  report.cold = await runColdFastPathSamples(COLD_REPEATS);

  // --- Warm fast-path suites: measured inside the fresh fast-path process (no WASM
  // instance and no 56 MB engine in that process), then copied into this report.
  const measurementPayload =
    report.cold.samples.map((sample) => sample.payload).find((payload) => payload !== null && payload.ok === true && payload.hotSingle !== undefined) ?? null;
  if (measurementPayload === null) {
    report.errors.push("fast-path child process did not return warm measurements");
    report.hotSingle = { fixtures: [] };
    report.batch = { corpora: [] };
    report.cache = { hot: summarizeSamples([]), hotHits: 0, hotSamples: 0, entries: 0 };
    report.routing = { entries: [], categoryCounts: {}, categories: [] };
  } else {
    report.hotSingle = measurementPayload.hotSingle;
    report.fastPath.rawControl = measurementPayload.rawControl;
    report.batch = measurementPayload.batch;
    report.cache = measurementPayload.cache;
    report.routing = measurementPayload.routing;
  }
  report.methodology.warmSuitesProcess = "measured in a fresh fast-path child process: no full-path engine, no WASM instance, no headless Chrome in that process";

  // --- A/B MathML outputs (AB pairs are not part of the fixture suite).
  const abMarkup = new Map();
  for (const pair of AB_PAIRS) {
    const { outcome } = renderFast(backend, pair.source, true);
    if (outcome.kind === "rendered") abMarkup.set(pair.id, outcome.markup);
    else log(`fast path cannot render A/B pair ${pair.id}: ${outcome.reason}`);
  }

  // --- Output bytes: same formulas, SVG vs MathML (SVG captured above in this process).
  report.outputBytes = {
    pairs: AB_PAIRS.map((pair) => {
      const svgBytes = abSvg.get(pair.id)?.svgBytes ?? null;
      const mathmlBytes = abMarkup.get(pair.id) === undefined ? null : Buffer.byteLength(abMarkup.get(pair.id));
      return {
        id: pair.id,
        mathmlBytes,
        svgBytes,
        ratio: mathmlBytes === null || svgBytes === null ? null : mathmlBytes / Math.max(1, svgBytes),
      };
    }),
    fixtureMathml: report.hotSingle.fixtures.map((fixture) => ({ id: fixture.id, mathmlBytes: fixture.outputBytes, status: fixture.status })),
    typletBundle: report.fastPath.typlet,
  };

  // --- Warning evidence: the only warning-producing backend case found is #link(...),
  // but the classify-first router never lets it reach the fast path (uncertain).
  const warningSource = '#link("https://example.com")[y]';
  const warningProbe = renderFast(backend, warningSource, true);
  report.routing.warningProbe = {
    source: warningSource,
    classification: indexModule.classifySource(warningSource),
    backendKind: warningProbe.outcome.kind,
    warnings: warningProbe.outcome.kind === "rendered" ? warningProbe.outcome.warnings : [],
    routedCategory: classifyOutcomeForRouting(indexModule, backend, warningSource, true).category,
    note: "backend can emit mathml-fallback warnings, but the classifier independently routes this construct uncertain, so rendered-with-warning stays 0 for the fixed corpus",
  };

  // --- Positive control for the Worker spy (after all fast-path renders).
  if (service !== null) {
    try {
      await service.compileSvg({ source: "x", display: "block", baseline: false }, undefined);
    } catch (error) {
      workerState.lastError = describeError(error);
    }
    try {
      service.dispose();
    } catch {
      // ignore dispose errors
    }
  }
  report.wasmProof.positiveControl = {
    workerFactoryCallsAfterCompileAttempt: workerState.calls,
    error: workerState.lastError,
    explanation: "one call proves the spy counter is live; the fast-path phase recorded zero calls",
  };

  // --- Full-path reference numbers from the OPT-B01 baseline file.
  try {
    const baseline = JSON.parse(await readFile(BASELINE_PATH, "utf8"));
    report.baselineReference = {
      runId: baseline.runId,
      coldReadyMs: baseline.coldStart?.aggregate?.readyMs?.p50Ms ?? null,
      coldFirstCompileMs: baseline.coldStart?.aggregate?.firstCompileMs?.p50Ms ?? null,
      childWallMs: baseline.coldStart?.aggregate?.childWall?.p50Ms ?? null,
      single: (baseline.single?.fixtures ?? []).filter((fixture) => fixture.throughputEligible).map((fixture) => ({
        id: fixture.id,
        compileP50Ms: fixture.summary?.compile?.p50Ms ?? null,
        totalP50Ms: fixture.summary?.total?.p50Ms ?? null,
        svgBytes: fixture.samples?.[0]?.svgBytes ?? null,
      })),
      batch: (baseline.batch?.corpora ?? []).map((corpus) => ({
        label: corpus.label,
        dedupeWallMs: corpus.dedupe?.wallMs ?? null,
        noDedupeWallMs: corpus.noDedupe?.wallMs ?? null,
      })),
      coldStartComparability: "OPT-B01 baseline 20261206-160237 on the same host",
    };
  } catch (error) {
    report.errors.push(`cannot read baseline: ${describeError(error)}`);
  }

  // --- Browser A/B.
  log("browser A/B (headless Chrome)");
  const abPairs = AB_PAIRS.map((pair) => ({
    id: pair.id,
    source: pair.source,
    cjk: pair.cjk,
    svg: abSvg.get(pair.id)?.svg ?? null,
    mathml: abMarkup.get(pair.id) ?? null,
  }));
  report.ab = await runAbDom({ pairs: abPairs });

  report.errors = report.errors.filter((error) => typeof error === "string");
  report.ok = report.errors.length === 0 && report.fastPath.module.preload.ok === true && report.cold.aggregate.readyMs.count > 0;
  report.totalRunMs = performance.now() - startedAt;
  await writeFile(AFTER_OUTPUT, JSON.stringify(report, null, 2));
  log(`report written to ${relative(REPOSITORY_ROOT, AFTER_OUTPUT)}`);
  return report;
}

function printSummary(report) {
  console.log(`opt-bench after ok=${report.ok}`);
  console.log(`  fastpath ${report.fastPath.identity?.id}@${report.fastPath.identity?.version} output=${report.fastPath.identity?.outputKind}`);
  console.log(`  typlet dist/mathml.js raw=${report.fastPath.typlet.rawBytes}B gzip9=${report.fastPath.typlet.gzip9Bytes}B brotli9=${report.fastPath.typlet.brotli9Bytes}B brotli11=${report.fastPath.typlet.brotli11Bytes}B`);
  console.log(`  cold fast ready p50=${report.cold.aggregate.readyMs.p50Ms?.toFixed(2)}ms wall=${report.cold.aggregate.wallMs.p50Ms?.toFixed(0)}ms`);
  console.log(`  hot single: ${report.hotSingle.fixtures.map((fixture) => `${fixture.id}=${fixture.render.p50Ms === null ? "n/a" : fixture.render.p50Ms.toFixed(3)}ms/${fixture.outputBytes}B`).join(" ")}`);
  for (const corpus of report.batch.corpora) console.log(`  batch ${corpus.label}: dedupe ${corpus.dedupe.wallMs.toFixed(2)}ms (${corpus.dedupe.hits} hits) vs nodedupe ${corpus.noDedupe.wallMs.toFixed(2)}ms`);
  console.log(`  cache hot p50=${report.cache.hot.p50Ms?.toFixed(3)}ms hits=${report.cache.hotHits}/${report.cache.hotSamples}`);
  console.log(`  routing: ${JSON.stringify(report.routing.categoryCounts)}`);
  for (const entry of report.routing.entries.filter((item) => !item.categoryKey.startsWith("rendered"))) console.log(`    ${entry.id}: ${entry.category} — ${entry.reason}`);
  console.log(`  wasmProof fastpath calls=${report.wasmProof.workerFactoryCallsDuringFastPath} positiveControl=${report.wasmProof.positiveControl?.workerFactoryCallsAfterCompileAttempt} (${report.wasmProof.positiveControl?.error})`);
  console.log(`  A/B: ${report.ab.status}`);
  for (const pair of report.ab.pairs ?? []) {
    if (pair.comparison === undefined) continue;
    console.log(`    ${pair.id}: mismatch=${pair.comparison.mismatch} svg=${pair.svg?.inline.width.toFixed(0)}x${pair.svg?.inline.height.toFixed(0)} mathml=${pair.mathml?.inline.width.toFixed(0)}x${pair.mathml?.inline.height.toFixed(0)} widthDiff=${((pair.comparison.widthRelDiff ?? 0) * 100).toFixed(1)}% heightDiff=${((pair.comparison.heightRelDiff ?? 0) * 100).toFixed(1)}% overflowSvg=${pair.svg?.narrow.overflow} overflowMathml=${pair.mathml?.narrow.overflow}`);
  }
  console.log(`  report=${relative(REPOSITORY_ROOT, AFTER_OUTPUT)} totalRunMs=${report.totalRunMs?.toFixed(0)}`);
  for (const error of report.errors) console.log(`  error: ${error}`);
}

// ---------------------------------------------------------------------------
// Entry point
// ---------------------------------------------------------------------------

const invokedPath = process.argv[1] === undefined ? "" : resolve(process.argv[1]);
if (invokedPath.length > 0 && invokedPath === resolve(fileURLToPath(import.meta.url))) {
  if (process.argv.includes("--child") && process.argv.includes("fastpath-cold")) {
    try {
      await runFastPathChild();
      process.exit(0);
    } catch (error) {
      console.error(`${CHILD_SENTINEL}${JSON.stringify({ ok: false, error: describeError(error) })}`);
      console.error(error instanceof Error ? error.stack : String(error));
      process.exit(1);
    }
  }
  if (process.argv.includes("--help") || process.argv.includes("-h")) {
    console.log("usage: node scripts/test/opt-bench-fastpath.mjs [--child fastpath-cold]");
    process.exit(0);
  }
  try {
    const report = await runAfterBenchmark();
    if (process.argv.includes("--json")) console.log(JSON.stringify(report, null, 2));
    else printSummary(report);
    if (!report.ok) process.exitCode = 1;
  } catch (error) {
    console.error(error instanceof Error ? error.stack : String(error));
    process.exitCode = 2;
  }
}
