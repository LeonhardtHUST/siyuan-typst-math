import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createFixtureServer, PLUGIN_NAME } from "./plugin-fixture-server.mjs";

const SCRIPT_DIRECTORY = path.dirname(fileURLToPath(import.meta.url));
const REPOSITORY_ROOT = path.resolve(SCRIPT_DIRECTORY, "..", "..");
const TMP_DIRECTORY = path.join(REPOSITORY_ROOT, "tmp");
const AGENT_BROWSER_BINARY = process.env.AGENT_BROWSER_BIN || "agent-browser";

export const SMOKE_SCHEMA_VERSION = 1;
export const DEFAULT_COMMAND_TIMEOUT_MS = 120000;
export const DEFAULT_PROBE_TIMEOUT_MS = 30000;
export const DEFAULT_SCREENSHOT_TIMEOUT_MS = 60000;
export const DEFAULT_CLOSE_TIMEOUT_MS = 30000;
export const DEFAULT_PHASE_TIMEOUT_MS = 180000;
export const DEFAULT_POLL_INTERVAL_MS = 500;

export const SMOKE_CASES = Object.freeze([
  Object.freeze({ caseId: "block-a-b", kind: "block", nodes: Object.freeze(["fixture-case-block-a-b"]), outcome: "svg" }),
  Object.freeze({ caseId: "block-riemann", kind: "block", nodes: Object.freeze(["fixture-case-block-riemann"]), outcome: "svg" }),
  Object.freeze({ caseId: "inline-a-b", kind: "inline", nodes: Object.freeze(["fixture-case-inline-a-b"]), outcome: "svg" }),
  Object.freeze({ caseId: "block-mat", kind: "block", nodes: Object.freeze(["fixture-case-block-mat"]), outcome: "svg" }),
  Object.freeze({ caseId: "block-raw", kind: "block", nodes: Object.freeze(["fixture-case-block-raw"]), outcome: "svg" }),
  Object.freeze({ caseId: "block-error", kind: "block", nodes: Object.freeze(["fixture-case-block-error"]), outcome: "diagnostic" }),
  Object.freeze({ caseId: "block-duplicate", kind: "block", nodes: Object.freeze(["fixture-case-block-duplicate-1", "fixture-case-block-duplicate-2"]), outcome: "svg" }),
]);

export const EXPECTED_EDITS = Object.freeze([
  Object.freeze({ caseId: "block-riemann", preset: "block-riemann-alt", nodes: Object.freeze(["fixture-case-block-riemann"]) }),
  Object.freeze({ caseId: "inline-a-b", preset: "inline-a-b-alt", nodes: Object.freeze(["fixture-case-inline-a-b"]) }),
  Object.freeze({ caseId: "block-error", preset: "block-a-b", nodes: Object.freeze(["fixture-case-block-error"]) }),
]);

export const helpText = [
  "Usage: node scripts/test/host-adapter-smoke.mjs --run --bundle-dir <absolute dist directory>",
  "",
  "Runs a stock and registry host-mode smoke test in agent-browser against a built",
  "plugin bundle served by the local loopback fixture host. Only --run starts the",
  "fixture server and the browser. Results, screenshots, and candidate hashes are",
  "written to a new tmp/host-adapter-smoke-<random> directory.",
  "",
  "Options:",
  "  --run                 explicitly run the smoke test",
  "  --bundle-dir <path>   absolute directory containing index.js and typst-worker.mjs",
  "  -h, --help            print this help",
  "",
  "The report describes a synthetic mock host. It is not evidence of real SiYuan",
  "behavior, real CSP enforcement, plugin lifecycle or dispose behavior, or release packaging.",
].join("\n");

function sha256Hex(bytes) {
  return createHash("sha256").update(bytes).digest("hex");
}

function errorMessage(error) {
  return error instanceof Error ? error.message : String(error);
}

function sleep(milliseconds) {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

export function inspectBundleDirectory(bundleDirectory) {
  if (typeof bundleDirectory !== "string" || bundleDirectory.length === 0) {
    throw new TypeError("bundle directory must be a non-empty string");
  }
  if (!path.isAbsolute(bundleDirectory)) {
    throw new Error(`bundle directory must be absolute: ${bundleDirectory}`);
  }
  const resolvedDirectory = path.resolve(bundleDirectory);
  const directoryStat = fs.statSync(resolvedDirectory);
  if (!directoryStat.isDirectory()) {
    throw new Error(`bundle path is not a directory: ${resolvedDirectory}`);
  }
  const inspectFile = (fileName) => {
    const filePath = path.join(resolvedDirectory, fileName);
    const stat = fs.statSync(filePath);
    if (!stat.isFile()) {
      throw new Error(`bundle artifact is not a regular file: ${filePath}`);
    }
    if (stat.size === 0) {
      throw new Error(`bundle artifact is empty: ${filePath}`);
    }
    const bytes = fs.readFileSync(filePath);
    return { path: filePath, bytes: bytes.byteLength, sha256: sha256Hex(bytes) };
  };
  const index = inspectFile("index.js");
  const worker = inspectFile("typst-worker.mjs");
  return {
    bundleDirectory: resolvedDirectory,
    index,
    worker,
    combinedSha256: sha256Hex(Buffer.from(`${index.sha256}:${worker.sha256}`, "utf8")),
  };
}

export function parseArgs(argv) {
  if (!Array.isArray(argv)) {
    throw new TypeError("argv must be an array");
  }
  if (argv.length === 0) {
    return { mode: "help" };
  }
  if (argv.includes("--help") || argv.includes("-h")) {
    return { mode: "help" };
  }
  let run = false;
  let bundleDirectory = null;
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];
    if (argument === "--run") {
      if (run) {
        return { mode: "error", message: "--run may only be given once" };
      }
      run = true;
      continue;
    }
    if (argument === "--bundle-dir") {
      if (bundleDirectory !== null) {
        return { mode: "error", message: "--bundle-dir may only be given once" };
      }
      const value = argv[index + 1];
      if (value === undefined || value.startsWith("--")) {
        return { mode: "error", message: "--bundle-dir requires an absolute directory path" };
      }
      if (!path.isAbsolute(value)) {
        return { mode: "error", message: `--bundle-dir must be absolute: ${value}` };
      }
      bundleDirectory = path.resolve(value);
      index += 1;
      continue;
    }
    if (argument.startsWith("-")) {
      return { mode: "error", message: `unknown option: ${argument}` };
    }
    return { mode: "error", message: `unexpected argument: ${argument}` };
  }
  if (!run) {
    return { mode: "error", message: "--run is required to start the smoke test" };
  }
  if (bundleDirectory === null) {
    return { mode: "error", message: "--bundle-dir is required with --run" };
  }
  return { mode: "run", bundleDir: bundleDirectory };
}

export function parseJsonOutput(text, label) {
  const trimmed = String(text ?? "").replace(/\u001b\[[0-9;]*m/g, "").trim();
  if (trimmed.length === 0) {
    throw new Error(`${label}: agent-browser returned no output`);
  }
  const candidates = new Set([trimmed]);
  const starts = [trimmed.indexOf("{"), trimmed.indexOf("[")].filter((position) => position >= 0);
  for (const start of starts) {
    candidates.add(trimmed.slice(start));
    for (const closer of ["}", "]"]) {
      const end = trimmed.lastIndexOf(closer);
      if (end > start) {
        candidates.add(trimmed.slice(start, end + 1));
      }
    }
  }
  for (const candidate of candidates) {
    try {
      let parsed = JSON.parse(candidate);
      if (typeof parsed === "string") {
        parsed = JSON.parse(parsed);
      }
      return parsed;
    } catch {
      continue;
    }
  }
  throw new Error(`${label}: agent-browser output is not JSON: ${trimmed.slice(0, 300)}`);
}

function indexNodes(summary) {
  const nodes = new Map();
  for (const entry of summary?.cases ?? []) {
    for (const node of entry.nodes ?? []) {
      nodes.set(node.nodeId, node);
    }
  }
  return nodes;
}

function geometrySignature(node) {
  return JSON.stringify({
    rootRect: node?.rootRect ?? null,
    frameRect: node?.frameRect ?? null,
    svgs: (node?.shadow?.svgs ?? []).map((svg) => ({
      viewBox: svg.viewBox,
      width: svg.width,
      height: svg.height,
      dataWidth: svg.dataWidth,
      dataHeight: svg.dataHeight,
      bbox: svg.bbox,
    })),
  });
}

function diagnosticStatus(node) {
  return node?.shadow?.diagnostics?.[0]?.status ?? null;
}

export function evaluateHttpMetrics({ rows, assetPaths, workerRoute, phase }) {
  const failures = [];
  if (!Array.isArray(rows)) {
    return { ok: false, failures: ["metrics rows are not an array"], phase, rows: [] };
  }
  const assets = Array.isArray(assetPaths) ? assetPaths : [];
  if (assets.length === 0) {
    failures.push("asset path list is empty");
  }
  if (typeof workerRoute !== "string" || workerRoute.length === 0) {
    failures.push("worker route is missing");
  }
  const counts = new Map();
  for (const row of rows) {
    counts.set(row.path, { count: row.count, bytes: row.bytes });
  }
  const countOf = (requestPath) => counts.get(requestPath)?.count ?? 0;
  const allowed = new Set(["/", "/bundle.js", ...(typeof workerRoute === "string" ? [workerRoute] : []), ...assets]);
  for (const row of rows) {
    if (!allowed.has(row.path)) {
      failures.push(`unexpected request path ${row.path} (count ${row.count})`);
    }
  }
  if (countOf("/") !== 1) {
    failures.push(`page request count must be 1, saw ${countOf("/")}`);
  }
  if (countOf("/bundle.js") !== 1) {
    failures.push(`bundle request count must be 1, saw ${countOf("/bundle.js")}`);
  }
  let expectedTotal = 2;
  if (phase === "idle") {
    for (const assetPath of assets) {
      if (countOf(assetPath) !== 0) {
        failures.push(`asset ${assetPath} was requested before render (count ${countOf(assetPath)})`);
      }
    }
    if (countOf(workerRoute) !== 0) {
      failures.push(`worker bundle was requested before render (count ${countOf(workerRoute)})`);
    }
  } else if (phase === "rendered") {
    for (const assetPath of assets) {
      if (countOf(assetPath) !== 1) {
        failures.push(`asset ${assetPath} request count must be 1, saw ${countOf(assetPath)}`);
      }
    }
    if (countOf(workerRoute) !== 1) {
      failures.push(`worker bundle request count must be 1, saw ${countOf(workerRoute)}`);
    }
    expectedTotal = 2 + assets.length + 1;
  } else {
    failures.push(`unknown metrics phase: ${phase}`);
  }
  const total = rows.reduce((sum, row) => sum + row.count, 0);
  if (total !== expectedTotal) {
    failures.push(`total request count must be ${expectedTotal}, saw ${total}`);
  }
  return {
    ok: failures.length === 0,
    failures,
    phase,
    expectedTotal,
    total,
    counts: Object.fromEntries(Array.from(counts.entries()).sort(([left], [right]) => left.localeCompare(right))),
  };
}

export function evaluateNodeEvidence({ summary, phase, scan, expectedHostMode }) {
  const failures = [];
  if (summary?.mockHost !== true) {
    failures.push("summary is not marked mockHost");
  }
  if (summary?.hostMode !== expectedHostMode) {
    failures.push(`summary hostMode is ${summary?.hostMode}, expected ${expectedHostMode}`);
  }
  if (summary?.cspMode !== "strict") {
    failures.push(`summary cspMode is ${summary?.cspMode}, expected strict`);
  }
  if (summary?.ready !== true) {
    failures.push("plugin onload did not report ready");
  }
  if (Array.isArray(summary?.errors) && summary.errors.length > 0) {
    failures.push(`fixture page errors: ${summary.errors.join(" | ")}`);
  }
  if (summary?.cases?.length !== SMOKE_CASES.length) {
    failures.push(`case count is ${summary?.cases?.length}, expected ${SMOKE_CASES.length}`);
  }
  const nodes = indexNodes(summary);
  const expectedNodes = SMOKE_CASES.flatMap((entry) => entry.nodes);
  if (nodes.size !== expectedNodes.length) {
    failures.push(`node count is ${nodes.size}, expected ${expectedNodes.length}`);
  }
  const evidence = [];
  for (const entry of SMOKE_CASES) {
    for (const nodeId of entry.nodes) {
      const node = nodes.get(nodeId);
      if (node === undefined) {
        failures.push(`node ${nodeId} is missing from the summary`);
        continue;
      }
      const svgCount = node.shadow?.svgs?.length ?? 0;
      const diagnostics = node.shadow?.diagnostics ?? [];
      const status = diagnosticStatus(node);
      const renderKeyPresent = node.renderKey?.present === true;
      const initial = phase === "initial";
      if (initial && entry.outcome === "diagnostic") {
        if (status !== "compile-error") {
          failures.push(`${nodeId} diagnostic status is ${status}, expected compile-error`);
        }
        if (svgCount !== 0) {
          failures.push(`${nodeId} rendered ${svgCount} svg elements despite the compile error`);
        }
      } else {
        if (svgCount < 1) {
          failures.push(`${nodeId} has no svg in ${phase} phase`);
        }
        if (diagnostics.length > 0) {
          failures.push(`${nodeId} has an unexpected diagnostic ${status} in ${phase} phase`);
        }
        if (!renderKeyPresent) {
          failures.push(`${nodeId} has no render key in ${phase} phase`);
        }
      }
      evidence.push({
        nodeId,
        svgCount,
        diagnosticStatus: status,
        renderKeyPresent,
        renderKeyHash: node.renderKey?.hash ?? null,
        rootRect: node.rootRect ?? null,
        frameRect: node.frameRect ?? null,
      });
    }
  }
  const scanTotals = scan !== null && typeof scan === "object" && !Array.isArray(scan) ? scan : null;
  if (scanTotals === null) {
    failures.push("shadow DOM scan result is missing");
  } else {
    if (scanTotals.error !== undefined && scanTotals.error !== null && scanTotals.error !== "") {
      failures.push(`shadow DOM scan failed: ${scanTotals.error}`);
    }
    for (const name of ["script", "foreignObject", "image", "onAttributes"]) {
      if ((scanTotals[name] ?? 0) !== 0) {
        failures.push(`shadow DOM scan found ${scanTotals[name]} ${name} entries`);
      }
    }
    if (scanTotals.nodes !== expectedNodes.length) {
      failures.push(`shadow DOM scan covered ${scanTotals.nodes} nodes, expected ${expectedNodes.length}`);
    }
    const summarySvgCount = evidence.reduce((sum, node) => sum + node.svgCount, 0);
    if (scanTotals.svg !== summarySvgCount) {
      failures.push(`shadow DOM scan counted ${scanTotals.svg} svg elements, summary reported ${summarySvgCount}`);
    }
  }
  return { ok: failures.length === 0, failures, phase, nodes: evidence, scan: scanTotals };
}

export function evaluateCanRenderResult({ rows, trace } = {}) {
  const failures = [];
  if (trace?.hostMode !== "registry") {
    failures.push(`canRender trace hostMode is ${trace?.hostMode}, expected registry`);
  }
  const registry = trace?.registry ?? null;
  if (registry?.nodeCount !== 8) {
    failures.push(`canRender trace nodeCount is ${registry?.nodeCount}, expected 8`);
  }
  const canRenderRows = Array.isArray(rows) ? rows : [];
  if (canRenderRows.length !== 8) {
    failures.push(`canRender returned ${canRenderRows.length} rows, expected 8`);
  }
  for (const row of canRenderRows) {
    if (row.present !== true) {
      failures.push(`canRender row ${row.nodeId} is not present`);
    }
    if (row.ok !== true) {
      failures.push(`canRender row ${row.nodeId} failed: ${row.error ?? "unknown error"}`);
    }
    if (row.canRender !== true) {
      failures.push(`canRender row ${row.nodeId} returned ${row.canRender}`);
    }
  }
  if (registry?.canRenderCount !== 8) {
    failures.push(`canRender trace canRenderCount is ${registry?.canRenderCount}, expected 8`);
  }
  if (!Array.isArray(registry?.canRender) || registry.canRender.length !== 8) {
    failures.push(`canRender trace recorded ${Array.isArray(registry?.canRender) ? registry.canRender.length : "no"} rows, expected 8`);
  }
  return {
    ok: failures.length === 0,
    failures,
    nodeCount: registry?.nodeCount ?? null,
    canRenderCount: registry?.canRenderCount ?? null,
    rows: canRenderRows,
  };
}

export function evaluateRenderResult({ ok, trace } = {}) {
  const failures = [];
  if (ok !== true) {
    failures.push(`renderRegisteredCases returned ${String(ok)}, expected true`);
  }
  if (trace?.hostMode !== "registry") {
    failures.push(`render trace hostMode is ${trace?.hostMode}, expected registry`);
  }
  const registry = trace?.registry ?? null;
  if (registry?.nodeCount !== 8) {
    failures.push(`render trace nodeCount is ${registry?.nodeCount}, expected 8`);
  }
  const rows = Array.isArray(registry?.render) ? registry.render : [];
  if (rows.length !== 8) {
    failures.push(`render trace recorded ${rows.length} rows, expected 8`);
  }
  let inlineBoundaryTotal = 0;
  for (const row of rows) {
    if (row.present !== true) {
      failures.push(`render row ${row.nodeId} is not present`);
    }
    if (row.ok !== true) {
      failures.push(`render row ${row.nodeId} failed: ${row.error ?? "unknown error"}`);
    }
    if (row.renderResult !== true) {
      failures.push(`render row ${row.nodeId} returned ${row.renderResult}`);
    }
    inlineBoundaryTotal += Number(row.inlineBoundaries ?? 0);
  }
  if (registry?.renderedCount !== 8) {
    failures.push(`renderedCount is ${registry?.renderedCount}, expected 8`);
  }
  if (registry?.failedCount !== 0) {
    failures.push(`failedCount is ${registry?.failedCount}, expected 0`);
  }
  if (registry?.ok !== true) {
    failures.push("render trace is not marked ok");
  }
  const inlineBoundaryCalls = registry?.inlineBoundaryCalls ?? null;
  if (!(inlineBoundaryCalls >= 1)) {
    failures.push(`inline boundary callback ran ${inlineBoundaryCalls} times, expected at least 1`);
  }
  if (inlineBoundaryTotal !== inlineBoundaryCalls) {
    failures.push(`inline boundaries in rows (${inlineBoundaryTotal}) differ from the reported total (${inlineBoundaryCalls})`);
  }
  return {
    ok: failures.length === 0,
    failures,
    nodeCount: registry?.nodeCount ?? null,
    renderedCount: registry?.renderedCount ?? null,
    failedCount: registry?.failedCount ?? null,
    inlineBoundaryCalls,
    inlineBoundaryTotal,
    rows,
  };
}

export function evaluateWrapperStats({
  smoke,
  expectedCanRenderCalls,
  expectedRenderCalls,
  nodesPerRender,
  fixtureRenderInlineBoundaries,
}) {
  const failures = [];
  if (smoke === null || typeof smoke !== "object") {
    return { ok: false, failures: ["renderer wrapper stats are missing"], stats: null };
  }
  const canRenderCalls = Number(smoke.canRenderCalls ?? 0);
  const renderCalls = Number(smoke.renderCalls ?? 0);
  const inlineBoundaryCalls = Number(smoke.inlineBoundaryCalls ?? 0);
  const boundaries = Array.isArray(smoke.renderBoundaries) ? smoke.renderBoundaries.map((value) => Number(value)) : [];
  const fixturePasses = Array.isArray(fixtureRenderInlineBoundaries) ? fixtureRenderInlineBoundaries.map((value) => Number(value)) : [];
  const boundarySum = boundaries.reduce((sum, value) => sum + value, 0);
  const fixtureTotal = fixturePasses.reduce((sum, value) => sum + value, 0);
  const passTotals = [];
  const validNodesPerRender = Number.isInteger(nodesPerRender) && nodesPerRender > 0;
  if (!validNodesPerRender) {
    failures.push(`nodes per render is ${nodesPerRender}, expected a positive integer`);
  }
  if (canRenderCalls !== expectedCanRenderCalls) {
    failures.push(`wrapper canRender calls are ${canRenderCalls}, expected ${expectedCanRenderCalls}`);
  }
  if (renderCalls !== expectedRenderCalls) {
    failures.push(`wrapper render calls are ${renderCalls}, expected ${expectedRenderCalls}`);
  }
  if (boundaries.length !== renderCalls) {
    failures.push(`wrapper recorded ${boundaries.length} node render rows, expected ${renderCalls}`);
  }
  if (boundarySum !== inlineBoundaryCalls) {
    failures.push(`wrapper boundary sum is ${boundarySum}, counter says ${inlineBoundaryCalls}`);
  }
  if (validNodesPerRender) {
    if (fixturePasses.length * nodesPerRender !== renderCalls) {
      failures.push(`fixture recorded ${fixturePasses.length} single render passes for ${renderCalls} node renders with ${nodesPerRender} nodes per render`);
    }
    for (let index = 0; index < fixturePasses.length; index += 1) {
      const passRows = boundaries.slice(index * nodesPerRender, (index + 1) * nodesPerRender);
      const passTotal = passRows.reduce((sum, value) => sum + value, 0);
      passTotals.push(passTotal);
      if (passRows.length !== nodesPerRender) {
        failures.push(`wrapper render pass ${index + 1} recorded ${passRows.length} node rows, expected ${nodesPerRender}`);
      } else if (passTotal !== fixturePasses[index]) {
        failures.push(`wrapper render pass ${index + 1} recorded ${passTotal} inline boundaries, fixture single render reported ${fixturePasses[index]}`);
      }
    }
  }
  if (inlineBoundaryCalls !== fixtureTotal) {
    failures.push(`wrapper cumulative inline boundary calls are ${inlineBoundaryCalls}, fixture per render traces total ${fixtureTotal}`);
  }
  return {
    ok: failures.length === 0,
    failures,
    stats: {
      canRenderCalls,
      renderCalls,
      inlineBoundaryCalls,
      boundarySum,
      nodesPerRender,
      passTotals,
      fixtureRenderInlineBoundaries: fixturePasses,
      fixtureTotal,
      renderBoundaryRows: boundaries,
    },
  };
}

export function evaluateEdits({ beforeSummary, afterSummary }) {
  const failures = [];
  const before = indexNodes(beforeSummary);
  const after = indexNodes(afterSummary);
  const rows = [];
  const editedNodeIds = new Set();
  for (const edit of EXPECTED_EDITS) {
    for (const nodeId of edit.nodes) {
      editedNodeIds.add(nodeId);
      const beforeNode = before.get(nodeId);
      const afterNode = after.get(nodeId);
      if (beforeNode === undefined || afterNode === undefined) {
        failures.push(`edit node ${nodeId} is missing from the before or after summary`);
        continue;
      }
      const keyChanged = afterNode.renderKey?.present === true
        && (beforeNode.renderKey?.present !== true || beforeNode.renderKey.hash !== afterNode.renderKey.hash);
      const geometryChanged = geometrySignature(beforeNode) !== geometrySignature(afterNode);
      const rendered = (afterNode.shadow?.svgs?.length ?? 0) >= 1
        && (afterNode.shadow?.diagnostics?.length ?? 0) === 0;
      const errorCleared = nodeId === "fixture-case-block-error"
        ? diagnosticStatus(beforeNode) === "compile-error" && diagnosticStatus(afterNode) === null && rendered
        : true;
      if (!keyChanged) {
        failures.push(`${nodeId} render key did not change after editCase`);
      }
      if (!rendered) {
        failures.push(`${nodeId} did not render after editCase`);
      }
      if (!errorCleared) {
        failures.push(`${nodeId} compile error did not clear after editCase`);
      }
      rows.push({
        nodeId,
        caseId: edit.caseId,
        preset: edit.preset,
        keyChanged,
        geometryChanged,
        rendered,
        errorCleared,
        before: {
          renderKeyHash: beforeNode.renderKey?.hash ?? null,
          diagnosticStatus: diagnosticStatus(beforeNode),
          geometry: geometrySignature(beforeNode),
        },
        after: {
          renderKeyHash: afterNode.renderKey?.hash ?? null,
          diagnosticStatus: diagnosticStatus(afterNode),
          geometry: geometrySignature(afterNode),
        },
      });
    }
  }
  const untouched = [];
  for (const [nodeId, afterNode] of after.entries()) {
    if (editedNodeIds.has(nodeId)) {
      continue;
    }
    const beforeNode = before.get(nodeId);
    const stableKey = beforeNode !== undefined && beforeNode.renderKey?.hash === afterNode.renderKey?.hash;
    const rendered = (afterNode.shadow?.svgs?.length ?? 0) >= 1
      && (afterNode.shadow?.diagnostics?.length ?? 0) === 0;
    if (!stableKey) {
      failures.push(`untouched node ${nodeId} changed its render key`);
    }
    if (!rendered) {
      failures.push(`untouched node ${nodeId} is not rendered after the edits`);
    }
    untouched.push({ nodeId, stableKey, rendered });
  }
  return { ok: failures.length === 0, failures, edits: rows, untouched };
}

const PROBE_SCRIPT = `
(() => {
  try {
    const fixture = window.__pluginFixture;
    if (!fixture) {
      return JSON.stringify({ present: false, ready: false, registryPhaseReady: false, errors: [], hostMode: null, cspMode: null });
    }
    const summary = fixture.api.summary();
    return JSON.stringify({
      present: true,
      ready: summary.ready === true,
      registryPhaseReady: summary.registryPhaseReady === true,
      hostMode: summary.hostMode,
      cspMode: summary.cspMode,
      rendererNames: summary.rendererNames,
      errors: summary.errors
    });
  } catch (error) {
    return JSON.stringify({ present: true, ready: false, registryPhaseReady: false, errors: [String(error && error.message || error)], hostMode: null, cspMode: null });
  }
})()
`;

const ADD_CASES_SCRIPT = `
(() => {
  try {
    return JSON.stringify({ ok: true, result: window.__pluginFixture.api.addCases() });
  } catch (error) {
    return JSON.stringify({ ok: false, error: String(error && error.message || error) });
  }
})()
`;

const WRAP_RENDERER_SCRIPT = `
(() => {
  try {
    const fixture = window.__pluginFixture;
    const name = fixture.api.summary().pluginName;
    const renderers = fixture.renderers;
    const renderer = renderers.get(name);
    if (!renderer) {
      return JSON.stringify({ ok: false, error: "registered renderer missing for " + name });
    }
    const smoke = window.__hostSmoke = window.__hostSmoke || { canRenderCalls: 0, renderCalls: 0, inlineBoundaryCalls: 0, renderBoundaries: [] };
    if (!renderer.__hostSmokeWrapped) {
      const originalCanRender = renderer.canRender;
      const originalRender = renderer.render;
      renderer.canRender = function (context) {
        smoke.canRenderCalls += 1;
        return originalCanRender.call(this, context);
      };
      renderer.render = async function (context) {
        smoke.renderCalls += 1;
        let boundaries = 0;
        const originalBoundary = context && context.applyInlineMathBoundaries;
        const wrapped = Object.assign({}, context, {
          applyInlineMathBoundaries: () => {
            boundaries += 1;
            smoke.inlineBoundaryCalls += 1;
            if (typeof originalBoundary === "function") {
              return originalBoundary();
            }
          }
        });
        const result = await originalRender.call(this, wrapped);
        smoke.renderBoundaries.push(boundaries);
        return result;
      };
      renderer.__hostSmokeWrapped = true;
    }
    return JSON.stringify({ ok: true, name, rendererCount: renderers.size });
  } catch (error) {
    return JSON.stringify({ ok: false, error: String(error && error.message || error) });
  }
})()
`;

const CAN_RENDER_SCRIPT = `
(() => {
  try {
    const fixture = window.__pluginFixture;
    const rows = fixture.api.canRenderRegisteredCases();
    const trace = fixture.api.summary().trace;
    return JSON.stringify({ ok: true, rows, trace, smoke: window.__hostSmoke });
  } catch (error) {
    return JSON.stringify({ ok: false, error: String(error && error.message || error) });
  }
})()
`;

const RENDER_START_SCRIPT = `
(() => {
  try {
    window.__hostSmokeRender = { startedAt: Date.now(), done: false, ok: null, error: null };
    window.__pluginFixture.api.renderRegisteredCases().then((result) => {
      window.__hostSmokeRender.ok = result;
      window.__hostSmokeRender.done = true;
      window.__hostSmokeRender.finishedAt = Date.now();
    }, (error) => {
      window.__hostSmokeRender.error = String(error && error.message || error);
      window.__hostSmokeRender.done = true;
      window.__hostSmokeRender.finishedAt = Date.now();
    });
    return JSON.stringify({ started: true });
  } catch (error) {
    return JSON.stringify({ started: false, error: String(error && error.message || error) });
  }
})()
`;

const RENDER_PROBE_SCRIPT = `
(() => {
  const state = window.__hostSmokeRender;
  if (!state || !state.done) {
    return JSON.stringify({ done: false });
  }
  let trace = null;
  let traceError = null;
  try {
    trace = window.__pluginFixture.api.summary().trace;
  } catch (error) {
    traceError = String(error && error.message || error);
  }
  return JSON.stringify({ done: true, error: state.error, ok: state.ok, trace, traceError, smoke: window.__hostSmoke, finishedAt: state.finishedAt });
})()
`;

const SUMMARY_SCRIPT = `
(() => {
  try {
    return JSON.stringify(window.__pluginFixture.api.summary());
  } catch (error) {
    return JSON.stringify({ mockHost: false, error: String(error && error.message || error) });
  }
})()
`;

const SCAN_SCRIPT = `
(() => {
  const result = { script: 0, foreignObject: 0, image: 0, onAttributes: 0, svg: 0, diagnostic: 0, nodes: 0 };
  const visit = (element) => {
    if (!element || typeof element.tagName !== "string") {
      return;
    }
    const tag = element.tagName.toLowerCase();
    if (tag === "script") result.script += 1;
    if (tag === "foreignobject") result.foreignObject += 1;
    if (tag === "image") result.image += 1;
    for (const attribute of Array.from(element.attributes || [])) {
      if (attribute.name.toLowerCase().indexOf("on") === 0) result.onAttributes += 1;
    }
    if (tag === "svg") result.svg += 1;
    if (element.hasAttribute && element.hasAttribute("data-typst-diagnostic")) result.diagnostic += 1;
    if (element.shadowRoot) {
      for (const child of Array.from(element.shadowRoot.children || [])) visit(child);
    }
    for (const child of Array.from(element.children || [])) visit(child);
  };
  try {
    for (const entry of window.__pluginFixture.api.summary().cases) {
      for (const node of entry.nodes) {
        result.nodes += 1;
        const host = document.querySelector('[data-node-id="' + node.nodeId + '"]');
        if (host) visit(host);
      }
    }
    return JSON.stringify(result);
  } catch (error) {
    return JSON.stringify(Object.assign(result, { error: String(error && error.message || error) }));
  }
})()
`;

const INITIAL_NODES_SCRIPT = `
(() => {
  try {
    const summary = window.__pluginFixture.api.summary();
    const nodes = [];
    for (const entry of summary.cases) {
      for (const node of entry.nodes) {
        const diagnostics = node.shadow.diagnostics || [];
        nodes.push({
          nodeId: node.nodeId,
          svg: (node.shadow.svgs || []).length,
          diag: diagnostics.length > 0 ? diagnostics[0].status : null,
          key: node.renderKey.present === true
        });
      }
    }
    const ready = nodes.length === 8 && nodes.every((node) => node.svg > 0 || (node.nodeId === "fixture-case-block-error" && node.diag === "compile-error"));
    const badDiagnostics = nodes.filter((node) => node.diag !== null && node.diag !== "compile-error");
    return JSON.stringify({ ready, nodes, badDiagnostics, errors: summary.errors });
  } catch (error) {
    return JSON.stringify({ ready: false, nodes: [], badDiagnostics: [], errors: [String(error && error.message || error)] });
  }
})()
`;

function editProbeScript(expectedHashes) {
  return `
(() => {
  const expected = ${JSON.stringify(expectedHashes)};
  try {
    const summary = window.__pluginFixture.api.summary();
    const nodes = [];
    for (const entry of summary.cases) {
      for (const node of entry.nodes) {
        const diagnostics = node.shadow.diagnostics || [];
        nodes.push({
          nodeId: node.nodeId,
          svg: (node.shadow.svgs || []).length,
          diag: diagnostics.length > 0 ? diagnostics[0].status : null,
          key: node.renderKey.present === true,
          hash: node.renderKey.hash
        });
      }
    }
    const byId = new Map(nodes.map((node) => [node.nodeId, node]));
    const keysChanged = Object.keys(expected).every((nodeId) => {
      const node = byId.get(nodeId);
      return node !== undefined && node.key === true && node.hash !== expected[nodeId];
    });
    const allRendered = nodes.length === 8 && nodes.every((node) => node.svg > 0);
    const clean = nodes.every((node) => node.diag === null);
    return JSON.stringify({ ready: keysChanged && allRendered && clean, keysChanged, allRendered, clean, nodes, errors: summary.errors });
  } catch (error) {
    return JSON.stringify({ ready: false, keysChanged: false, allRendered: false, clean: false, nodes: [], errors: [String(error && error.message || error)] });
  }
})()
`;
}

function editScript(caseId, preset) {
  return `
(() => {
  try {
    return JSON.stringify({ ok: true, result: window.__pluginFixture.api.editCase(${JSON.stringify(caseId)}, ${JSON.stringify(preset)}) });
  } catch (error) {
    return JSON.stringify({ ok: false, error: String(error && error.message || error) });
  }
})()
`;
}

export const browserScripts = Object.freeze({
  ready: PROBE_SCRIPT,
  addCases: ADD_CASES_SCRIPT,
  wrapRenderer: WRAP_RENDERER_SCRIPT,
  canRender: CAN_RENDER_SCRIPT,
  renderStart: RENDER_START_SCRIPT,
  renderProbe: RENDER_PROBE_SCRIPT,
  summary: SUMMARY_SCRIPT,
  scan: SCAN_SCRIPT,
  initialNodes: INITIAL_NODES_SCRIPT,
  editProbe: editProbeScript,
  editCase: editScript,
});

function createSpawner({ resultDirectory }) {
  const commandDirectory = path.join(resultDirectory, "commands");
  let counter = 0;
  return async function spawnAgentBrowser({ phase, args, timeoutMs }) {
    counter += 1;
    const label = `${String(counter).padStart(3, "0")}-${String(phase).replace(/[^A-Za-z0-9_.-]+/g, "-")}`;
    const stdoutPath = path.join(commandDirectory, `${label}-stdout.log`);
    const stderrPath = path.join(commandDirectory, `${label}-stderr.log`);
    const stdoutFd = fs.openSync(stdoutPath, "w");
    const stderrFd = fs.openSync(stderrPath, "w");
    const startedAt = Date.now();
    return await new Promise((resolve) => {
      let settled = false;
      let timer = null;
      let child;
      const finish = (payload) => {
        if (settled) {
          return;
        }
        settled = true;
        if (timer !== null) {
          clearTimeout(timer);
        }
        try {
          fs.closeSync(stdoutFd);
        } catch {
          void 0;
        }
        try {
          fs.closeSync(stderrFd);
        } catch {
          void 0;
        }
        const stderrText = fs.existsSync(stderrPath) ? fs.readFileSync(stderrPath, "utf8") : "";
        resolve({
          phase,
          args,
          exitCode: payload.exitCode,
          signal: payload.signal ?? null,
          spawnError: payload.spawnError ?? null,
          timedOut: payload.timedOut === true,
          durationMs: Date.now() - startedAt,
          stdoutPath,
          stderrPath,
          stderrTail: stderrText.trim().slice(-2000),
        });
      };
      try {
        child = spawn(AGENT_BROWSER_BINARY, args, {
          cwd: REPOSITORY_ROOT,
          env: process.env,
          shell: false,
          windowsHide: true,
          stdio: ["ignore", stdoutFd, stderrFd],
        });
      } catch (error) {
        finish({ exitCode: null, spawnError: errorMessage(error) });
        return;
      }
      timer = setTimeout(() => {
        try {
          child.kill();
        } catch {
          void 0;
        }
        finish({ exitCode: null, timedOut: true });
      }, timeoutMs);
      child.once("error", (error) => {
        finish({ exitCode: null, spawnError: errorMessage(error) });
      });
      child.once("close", (code, signal) => {
        finish({ exitCode: code, signal });
      });
    });
  };
}

function readCommandOutput(record) {
  return fs.readFileSync(record.stdoutPath, "utf8");
}

function describeArgs(args) {
  if (args[0] === "eval") {
    return ["eval", "-b", `<base64 ${String(args[2] ?? "").length} chars>`];
  }
  if (args[0] === "screenshot") {
    return ["screenshot", path.basename(String(args[1] ?? "")), ...args.slice(2)];
  }
  return args.map((argument) => String(argument));
}

function createBrowserRunner({ spawner, resultDirectory }) {
  const commands = [];
  let session = null;
  const toCommandRecord = (record, describedArgs) => ({
    ...record,
    args: describedArgs,
    stdout: path.relative(resultDirectory, record.stdoutPath),
    stderr: path.relative(resultDirectory, record.stderrPath),
  });
  const run = async (phase, args, timeoutMs = DEFAULT_COMMAND_TIMEOUT_MS) => {
    if (session === null) {
      throw new Error("browser session is not initialized");
    }
    const record = await spawner({ phase, args: ["--session", session, ...args], timeoutMs });
    const described = toCommandRecord(record, describeArgs(args));
    commands.push(described);
    return described;
  };
  const runChecked = async (phase, args, timeoutMs = DEFAULT_COMMAND_TIMEOUT_MS) => {
    const record = await run(phase, args, timeoutMs);
    if (record.spawnError) {
      throw new Error(`${phase}: failed to start agent-browser: ${record.spawnError}`);
    }
    if (record.timedOut) {
      throw new Error(`${phase}: agent-browser ${args[0]} timed out after ${timeoutMs}ms${record.stderrTail ? `\nstderr: ${record.stderrTail}` : ""}`);
    }
    if (record.exitCode !== 0) {
      throw new Error(`${phase}: agent-browser ${args[0]} exited with code ${record.exitCode}${record.stderrTail ? `\nstderr: ${record.stderrTail}` : ""}`);
    }
    return record;
  };
  const start = async () => {
    const record = await spawner({ phase: "browser:session-id", args: ["session", "id", "--scope", "worktree", "--prefix", "typst-host-smoke"], timeoutMs: DEFAULT_PROBE_TIMEOUT_MS });
    commands.push(toCommandRecord(record, describeArgs(record.args)));
    if (record.spawnError) {
      throw new Error(`session id: failed to start agent-browser: ${record.spawnError}`);
    }
    if (record.timedOut || record.exitCode !== 0) {
      throw new Error(`session id: agent-browser failed with code ${record.exitCode}${record.stderrTail ? `\nstderr: ${record.stderrTail}` : ""}`);
    }
    const baseName = readCommandOutput(record).replace(/\u001b\[[0-9;]*m/g, "").trim();
    if (!/^[A-Za-z0-9_-]+$/.test(baseName)) {
      throw new Error(`session id output is not a usable session name: ${JSON.stringify(baseName.slice(0, 120))}`);
    }
    session = `${baseName}-${process.pid}`;
  };
  const close = async () => {
    if (session === null) {
      return { attempted: false, closed: true };
    }
    const record = await run("browser:close", ["close"], DEFAULT_CLOSE_TIMEOUT_MS);
    return { attempted: true, closed: record.exitCode === 0 && record.timedOut !== true && record.spawnError === null, record };
  };
  return {
    get session() {
      return session;
    },
    get commands() {
      return commands;
    },
    start,
    run,
    runChecked,
    close,
  };
}

function addCheck(modeResult, checkName, checkValue) {
  modeResult.checks[checkName] = checkValue;
  if (checkValue?.ok !== true) {
    const failures = Array.isArray(checkValue?.failures) && checkValue.failures.length > 0 ? checkValue.failures : [`${checkName} failed`];
    for (const failure of failures) {
      modeResult.failures.push(`${checkName}: ${failure}`);
    }
  }
}

async function evalValue(browser, phase, script, timeoutMs = DEFAULT_PROBE_TIMEOUT_MS) {
  const record = await browser.runChecked(phase, ["eval", "-b", Buffer.from(script, "utf8").toString("base64")], timeoutMs);
  return parseJsonOutput(readCommandOutput(record), phase);
}

async function pollValue(browser, phase, script, predicate, options = {}) {
  const timeoutMs = options.timeoutMs ?? DEFAULT_PHASE_TIMEOUT_MS;
  const intervalMs = options.intervalMs ?? DEFAULT_POLL_INTERVAL_MS;
  const deadline = Date.now() + timeoutMs;
  let attempts = 0;
  let lastValue = null;
  while (Date.now() <= deadline) {
    attempts += 1;
    lastValue = await evalValue(browser, phase, script, options.probeTimeoutMs ?? DEFAULT_PROBE_TIMEOUT_MS);
    const verdict = predicate(lastValue);
    if (verdict.done) {
      return { value: lastValue, attempts };
    }
    if (verdict.fatal) {
      throw new Error(`${phase}: ${verdict.message ?? "fatal probe state"}; last=${JSON.stringify(lastValue).slice(0, 400)}`);
    }
    await sleep(intervalMs);
  }
  throw new Error(`${phase}: timed out after ${timeoutMs}ms; last=${JSON.stringify(lastValue).slice(0, 500)}`);
}

function expectedHashes(summary) {
  const nodes = indexNodes(summary);
  const result = {};
  for (const nodeId of EXPECTED_EDITS.flatMap((edit) => edit.nodes)) {
    const node = nodes.get(nodeId);
    result[nodeId] = node?.renderKey?.present === true ? node.renderKey.hash : null;
  }
  return result;
}

export function summarizeRequestPaths(fixture) {
  const assetPaths = fixture.routes.filter((route) => route !== fixture.workerRoute);
  return {
    assetPaths,
    storageRoutes: fixture.storageRoutes,
    workerRoute: fixture.workerRoute,
    assetCount: fixture.assetCount,
  };
}

async function captureScreenshot({ browser, directory, modeResult, resultDirectory, phase, fileName }) {
  const filePath = path.join(directory, fileName);
  await browser.runChecked(`${phase}:screenshot`, ["screenshot", filePath, "--full"], DEFAULT_SCREENSHOT_TIMEOUT_MS);
  const stat = fs.statSync(filePath);
  if (!stat.isFile() || stat.size === 0) {
    throw new Error(`${phase}: screenshot was not written or is empty: ${filePath}`);
  }
  modeResult.screenshots.push({
    phase,
    file: path.relative(resultDirectory, filePath),
    bytes: stat.size,
  });
}

async function runMode({ mode, artifacts, resultDirectory, browser }) {
  const directory = path.join(resultDirectory, mode);
  fs.mkdirSync(directory, { recursive: true });
  const modeResult = {
    hostMode: mode,
    ok: false,
    failures: [],
    checks: {},
    samples: {},
    screenshots: [],
    metrics: {},
    cleanup: { fixtureClosed: false, unloadCalled: false },
  };
  const commandStart = browser.commands.length;
  let fixture = null;
  try {
    fixture = createFixtureServer({
      bundlePath: artifacts.index.path,
      hostMode: mode,
      legacySdkEval: false,
    });
    const address = await fixture.listen(0);
    const inventory = summarizeRequestPaths(fixture);
    modeResult.fixture = {
      url: address.url,
      hostMode: fixture.hostMode,
      cspMode: fixture.cspMode,
      legacySdkEval: fixture.legacySdkEval,
      assetCount: fixture.assetCount,
      workerRoute: fixture.workerRoute,
    };
    const expectedPaths = 25 + inventory.storageRoutes.length;
    const inventoryOk = inventory.assetCount === 25 && inventory.assetPaths.length === expectedPaths;
    modeResult.checks.assetInventory = {
      ok: inventoryOk,
      failures: inventoryOk ? [] : [`expected 25 locked assets with ${expectedPaths} paths, fixture reported ${inventory.assetCount} assets (${inventory.assetPaths.length} paths)`],
      storageRoutes: inventory.storageRoutes,
      assetCount: inventory.assetCount,
      assetPaths: inventory.assetPaths,
    };
    addCheck(modeResult, "assetInventory", modeResult.checks.assetInventory);

    await browser.runChecked(`${mode}:open`, ["open", address.url], DEFAULT_COMMAND_TIMEOUT_MS);

    const readyPoll = await pollValue(browser, `${mode}:ready`, PROBE_SCRIPT, (probe) => {
      if (probe.ready === true) {
        return { done: true };
      }
      if (Array.isArray(probe.errors) && probe.errors.length > 0) {
        return { fatal: true, message: `fixture page reported errors: ${probe.errors.join(" | ")}` };
      }
      return { done: false };
    }, { timeoutMs: DEFAULT_PROBE_TIMEOUT_MS });
    const ready = readyPoll.value;
    modeResult.samples.ready = ready;
    const pageCheck = {
      ok: ready.ready === true && ready.hostMode === mode && ready.cspMode === "strict",
      failures: [],
      ready: ready.ready,
      hostMode: ready.hostMode,
      cspMode: ready.cspMode,
      rendererNames: ready.rendererNames,
      attempts: readyPoll.attempts,
    };
    if (ready.hostMode !== mode) {
      pageCheck.failures.push(`hostMode is ${ready.hostMode}, expected ${mode}`);
    }
    if (ready.cspMode !== "strict") {
      pageCheck.failures.push(`cspMode is ${ready.cspMode}, expected strict`);
    }
    const rendererNames = Array.isArray(ready.rendererNames) ? ready.rendererNames : [];
    if (mode === "stock" && rendererNames.length !== 0) {
      pageCheck.failures.push(`stock host mode exposed registered renderers: ${rendererNames.join(", ")}`);
    }
    if (mode === "registry" && !rendererNames.includes(PLUGIN_NAME)) {
      pageCheck.failures.push(`registry host mode did not register ${PLUGIN_NAME}`);
    }
    pageCheck.rendererNames = rendererNames;
    pageCheck.ok = pageCheck.failures.length === 0;
    addCheck(modeResult, "page", pageCheck);

    if (mode === "registry") {
      const phasePoll = await pollValue(browser, `${mode}:registry-phase`, PROBE_SCRIPT, (probe) => {
        return probe.registryPhaseReady === true ? { done: true } : { done: false };
      }, { timeoutMs: DEFAULT_PROBE_TIMEOUT_MS });
      modeResult.samples.registryPhase = phasePoll.value;
      addCheck(modeResult, "registryPhase", {
        ok: phasePoll.value.registryPhaseReady === true,
        failures: phasePoll.value.registryPhaseReady === true ? [] : ["registryPhaseReady was not observed before addCases"],
        attempts: phasePoll.attempts,
        observed: phasePoll.value.registryPhaseReady,
      });
    }

    const idleBaseline = evaluateHttpMetrics({
      rows: fixture.metrics(),
      assetPaths: inventory.assetPaths,
      workerRoute: inventory.workerRoute,
      phase: "idle",
    });
    modeResult.metrics.beforeAddCases = fixture.metrics();
    addCheck(modeResult, "httpIdle", idleBaseline);

    if (mode === "registry") {
      const wrapper = await evalValue(browser, `${mode}:wrap-renderer`, WRAP_RENDERER_SCRIPT, DEFAULT_PROBE_TIMEOUT_MS);
      if (wrapper.ok !== true) {
        throw new Error(`renderer wrapper failed: ${wrapper.error ?? "unknown error"}`);
      }
      modeResult.samples.wrapperInstall = wrapper;
    }

    const addCases = await evalValue(browser, `${mode}:add-cases`, ADD_CASES_SCRIPT, DEFAULT_PROBE_TIMEOUT_MS);
    if (addCases.ok !== true) {
      throw new Error(`addCases failed: ${addCases.error ?? "unknown error"}`);
    }
    modeResult.samples.addCases = addCases.result;
    const expectedObserved = mode === "stock";
    const addCasesCheck = {
      ok: addCases.result.observed === expectedObserved
        && addCases.result.cases?.length === SMOKE_CASES.length
        && addCases.result.nodes === 8,
      failures: [],
      observed: addCases.result.observed,
      cases: addCases.result.cases,
      nodes: addCases.result.nodes,
      already: addCases.result.already,
    };
    if (addCases.result.observed !== expectedObserved) {
      addCasesCheck.failures.push(`observed is ${addCases.result.observed}, expected ${expectedObserved}`);
    }
    if (addCases.result.cases?.length !== SMOKE_CASES.length) {
      addCasesCheck.failures.push(`case count is ${addCases.result.cases?.length}, expected ${SMOKE_CASES.length}`);
    }
    if (addCases.result.nodes !== 8) {
      addCasesCheck.failures.push(`node count is ${addCases.result.nodes}, expected 8`);
    }
    addCasesCheck.ok = addCasesCheck.failures.length === 0;
    addCheck(modeResult, "addCases", addCasesCheck);

    if (mode === "registry") {
      const afterAddCases = evaluateHttpMetrics({
        rows: fixture.metrics(),
        assetPaths: inventory.assetPaths,
        workerRoute: inventory.workerRoute,
        phase: "idle",
      });
      modeResult.metrics.afterAddCases = fixture.metrics();
      addCheck(modeResult, "httpAddCases", afterAddCases);

      const canRender = await evalValue(browser, `${mode}:can-render`, CAN_RENDER_SCRIPT, DEFAULT_COMMAND_TIMEOUT_MS);
      if (canRender.ok !== true) {
        throw new Error(`canRenderRegisteredCases failed: ${canRender.error ?? "unknown error"}`);
      }
      modeResult.samples.canRender = { rows: canRender.rows, trace: canRender.trace };
      modeResult.samples.wrapperAfterCanRender = canRender.smoke;
      addCheck(modeResult, "canRender", evaluateCanRenderResult({ rows: canRender.rows, trace: canRender.trace }));
      const canRenderHttp = evaluateHttpMetrics({
        rows: fixture.metrics(),
        assetPaths: inventory.assetPaths,
        workerRoute: inventory.workerRoute,
        phase: "idle",
      });
      modeResult.metrics.afterCanRender = fixture.metrics();
      addCheck(modeResult, "httpCanRender", canRenderHttp);
      addCheck(modeResult, "wrapperCanRender", evaluateWrapperStats({
        smoke: canRender.smoke,
        expectedCanRenderCalls: 8,
        expectedRenderCalls: 0,
        nodesPerRender: 8,
        fixtureRenderInlineBoundaries: [],
      }));

      const renderStart = await evalValue(browser, `${mode}:render-start`, RENDER_START_SCRIPT, DEFAULT_PROBE_TIMEOUT_MS);
      if (renderStart.started !== true) {
        throw new Error(`renderRegisteredCases did not start: ${renderStart.error ?? "unknown error"}`);
      }
      const renderPoll = await pollValue(browser, `${mode}:render`, RENDER_PROBE_SCRIPT, (probe) => {
        if (probe.done !== true) {
          return { done: false };
        }
        if (probe.error) {
          return { fatal: true, message: `renderRegisteredCases rejected: ${probe.error}` };
        }
        return { done: true };
      }, { timeoutMs: DEFAULT_PHASE_TIMEOUT_MS });
      const render = renderPoll.value;
      modeResult.samples.render = { ok: render.ok, trace: render.trace };
      modeResult.samples.wrapperAfterRender = render.smoke;
      addCheck(modeResult, "render", evaluateRenderResult({ ok: render.ok, trace: render.trace }));
      addCheck(modeResult, "wrapperRender", evaluateWrapperStats({
        smoke: render.smoke,
        expectedCanRenderCalls: 8,
        expectedRenderCalls: 8,
        nodesPerRender: 8,
        fixtureRenderInlineBoundaries: [render.trace?.registry?.inlineBoundaryCalls ?? 0],
      }));
      await pollValue(browser, `${mode}:initial-nodes`, INITIAL_NODES_SCRIPT, (probe) => {
        if (probe.ready === true) {
          return { done: true };
        }
        if (Array.isArray(probe.errors) && probe.errors.length > 0) {
          return { fatal: true, message: `fixture page errors: ${probe.errors.join(" | ")}` };
        }
        if (Array.isArray(probe.badDiagnostics) && probe.badDiagnostics.length > 0) {
          return { fatal: true, message: `unexpected diagnostics: ${JSON.stringify(probe.badDiagnostics).slice(0, 300)}` };
        }
        return { done: false };
      }, { timeoutMs: DEFAULT_PROBE_TIMEOUT_MS });
    } else {
      await pollValue(browser, `${mode}:initial-nodes`, INITIAL_NODES_SCRIPT, (probe) => {
        if (probe.ready === true) {
          return { done: true };
        }
        if (Array.isArray(probe.errors) && probe.errors.length > 0) {
          return { fatal: true, message: `fixture page errors: ${probe.errors.join(" | ")}` };
        }
        if (Array.isArray(probe.badDiagnostics) && probe.badDiagnostics.length > 0) {
          return { fatal: true, message: `unexpected diagnostics: ${JSON.stringify(probe.badDiagnostics).slice(0, 300)}` };
        }
        return { done: false };
      }, { timeoutMs: DEFAULT_PHASE_TIMEOUT_MS });
    }

    const initialSummary = await evalValue(browser, `${mode}:summary-initial`, SUMMARY_SCRIPT, DEFAULT_COMMAND_TIMEOUT_MS);
    const initialScan = await evalValue(browser, `${mode}:scan-initial`, SCAN_SCRIPT, DEFAULT_COMMAND_TIMEOUT_MS);
    modeResult.samples.summaryInitial = initialSummary;
    modeResult.samples.scanInitial = initialScan;
    addCheck(modeResult, "initialNodes", evaluateNodeEvidence({
      summary: initialSummary,
      phase: "initial",
      scan: initialScan,
      expectedHostMode: mode,
    }));
    await captureScreenshot({ browser, directory, modeResult, resultDirectory, phase: `${mode}:initial`, fileName: "initial.png" });

    const beforeHashes = expectedHashes(initialSummary);
    modeResult.samples.initialHashes = beforeHashes;
    modeResult.samples.edits = [];
    for (const edit of EXPECTED_EDITS) {
      const value = await evalValue(browser, `${mode}:edit:${edit.caseId}`, editScript(edit.caseId, edit.preset), DEFAULT_PROBE_TIMEOUT_MS);
      if (value.ok !== true) {
        throw new Error(`editCase ${edit.caseId} failed: ${value.error ?? "unknown error"}`);
      }
      modeResult.samples.edits.push(value.result);
      if (mode === "registry" && value.result.explicitRenderRequired !== true) {
        modeResult.failures.push(`edits: registry editCase ${edit.caseId} did not require an explicit render`);
      }
    }

    if (mode === "registry") {
      const renderStart = await evalValue(browser, `${mode}:render-edit-start`, RENDER_START_SCRIPT, DEFAULT_PROBE_TIMEOUT_MS);
      if (renderStart.started !== true) {
        throw new Error(`edit render did not start: ${renderStart.error ?? "unknown error"}`);
      }
      const renderPoll = await pollValue(browser, `${mode}:render-edit`, RENDER_PROBE_SCRIPT, (probe) => {
        if (probe.done !== true) {
          return { done: false };
        }
        if (probe.error) {
          return { fatal: true, message: `edit render rejected: ${probe.error}` };
        }
        return { done: true };
      }, { timeoutMs: DEFAULT_PHASE_TIMEOUT_MS });
      const render = renderPoll.value;
      modeResult.samples.renderEdit = { ok: render.ok, trace: render.trace };
      modeResult.samples.wrapperAfterEditRender = render.smoke;
      addCheck(modeResult, "renderEdit", evaluateRenderResult({ ok: render.ok, trace: render.trace }));
      const initialInline = modeResult.samples.render?.trace?.registry?.inlineBoundaryCalls ?? 0;
      addCheck(modeResult, "wrapperEditRender", evaluateWrapperStats({
        smoke: render.smoke,
        expectedCanRenderCalls: 8,
        expectedRenderCalls: 16,
        nodesPerRender: 8,
        fixtureRenderInlineBoundaries: [initialInline, render.trace?.registry?.inlineBoundaryCalls ?? 0],
      }));
    }

    await pollValue(browser, `${mode}:edit-nodes`, editProbeScript(beforeHashes), (probe) => {
      if (probe.ready === true) {
        return { done: true };
      }
      if (Array.isArray(probe.errors) && probe.errors.length > 0) {
        return { fatal: true, message: `fixture page errors after edits: ${probe.errors.join(" | ")}` };
      }
      return { done: false };
    }, { timeoutMs: DEFAULT_PHASE_TIMEOUT_MS });

    const finalSummary = await evalValue(browser, `${mode}:summary-final`, SUMMARY_SCRIPT, DEFAULT_COMMAND_TIMEOUT_MS);
    const finalScan = await evalValue(browser, `${mode}:scan-final`, SCAN_SCRIPT, DEFAULT_COMMAND_TIMEOUT_MS);
    modeResult.samples.summaryFinal = finalSummary;
    modeResult.samples.scanFinal = finalScan;
    addCheck(modeResult, "finalNodes", evaluateNodeEvidence({
      summary: finalSummary,
      phase: "final",
      scan: finalScan,
      expectedHostMode: mode,
    }));
    addCheck(modeResult, "edits", evaluateEdits({ beforeSummary: initialSummary, afterSummary: finalSummary }));
    modeResult.metrics.final = fixture.metrics();
    addCheck(modeResult, "httpFinal", evaluateHttpMetrics({
      rows: modeResult.metrics.final,
      assetPaths: inventory.assetPaths,
      workerRoute: inventory.workerRoute,
      phase: "rendered",
    }));
    await captureScreenshot({ browser, directory, modeResult, resultDirectory, phase: `${mode}:final`, fileName: "final.png" });
    modeResult.ok = modeResult.failures.length === 0;
  } catch (error) {
    modeResult.failures.push(`${mode}: ${errorMessage(error)}`);
    modeResult.ok = false;
  } finally {
    modeResult.commands = browser.commands.slice(commandStart);
    if (fixture !== null) {
      try {
        await fixture.close();
        modeResult.cleanup.fixtureClosed = true;
      } catch (error) {
        modeResult.failures.push(`cleanup: fixture close failed: ${errorMessage(error)}`);
        modeResult.ok = false;
      }
    } else {
      modeResult.cleanup.fixtureClosed = true;
    }
  }
  return modeResult;
}

export async function runSmoke({ bundleDir, artifacts, deps = {} }) {
  fs.mkdirSync(TMP_DIRECTORY, { recursive: true });
  const resultDirectory = fs.mkdtempSync(path.join(TMP_DIRECTORY, "host-adapter-smoke-"));
  fs.mkdirSync(path.join(resultDirectory, "commands"), { recursive: true });
  const startedAt = Date.now();
  const spawner = deps.spawnAgentBrowser === undefined ? createSpawner({ resultDirectory }) : deps.spawnAgentBrowser({ resultDirectory });
  const browser = createBrowserRunner({ spawner, resultDirectory });
  const modes = {};
  const failures = [];
  let fatalFailure = null;
  const result = {
    schemaVersion: SMOKE_SCHEMA_VERSION,
    kind: "host-adapter-smoke",
    mockHost: true,
    note: "Synthetic loopback fixture host. This report is not evidence of real SiYuan, real CSP, plugin lifecycle, dispose, or packaging behavior.",
    startedAt: new Date(startedAt).toISOString(),
    finishedAt: null,
    durationMs: null,
    invocation: {
      bundleDir,
      command: "node scripts/test/host-adapter-smoke.mjs --run --bundle-dir <absolute dist directory>",
      modes: ["stock", "registry"],
    },
    candidate: {
      index: artifacts.index,
      worker: artifacts.worker,
      combinedSha256: artifacts.combinedSha256,
    },
    outputDirectory: resultDirectory,
    browser: { session: null, commands: [] },
    fixture: {
      pluginName: PLUGIN_NAME,
      hostModes: ["stock", "registry"],
      cspMode: "strict",
      legacySdkEval: false,
    },
    modes,
    cleanup: { unloadCalled: false, browserClosed: false, fixtureClosed: false, note: "Only this run's agent-browser session and fixture servers are closed. The fixture unload API is not called, so this is not a plugin dispose or lifecycle acceptance test." },
    limitations: [
      "The fixture host is synthetic and runs on 127.0.0.1. It is not SiYuan and does not test real host documents or real CSP enforcement.",
      "Request counts come from the fixture HTTP server. Real SiYuan caching and network policy are outside this test.",
      "The registry path exercises the frozen mock registration API, not patched SiYuan beyond that API shape.",
      "The command does not install dependencies or build the plugin; the bundle directory must already contain built artifacts.",
    ],
    failures,
    ok: false,
  };
  try {
    await browser.start();
    result.browser.session = browser.session;
    for (const mode of ["stock", "registry"]) {
      modes[mode] = await runMode({ mode, artifacts, resultDirectory, browser });
    }
  } catch (error) {
    fatalFailure = errorMessage(error);
  }
  let closeResult = { attempted: false, closed: false };
  try {
    closeResult = await browser.close();
  } catch (error) {
    closeResult = { attempted: true, closed: false, error: errorMessage(error) };
  }
  result.cleanup.browserClosed = closeResult.closed === true;
  result.cleanup.browserClose = { attempted: closeResult.attempted === true, closed: closeResult.closed === true };
  if (fatalFailure !== null) {
    failures.push(`fatal: ${fatalFailure}`);
  }
  for (const mode of ["stock", "registry"]) {
    const modeResult = modes[mode];
    if (!modeResult) {
      failures.push(`${mode}: mode did not run`);
      continue;
    }
    for (const failure of modeResult.failures) {
      failures.push(`${mode}: ${failure}`);
    }
  }
  result.cleanup.fixtureClosed = ["stock", "registry"].every((mode) => modes[mode] === undefined || modes[mode].cleanup.fixtureClosed === true);
  if (!result.cleanup.fixtureClosed) {
    failures.push("cleanup: one or more fixture servers did not close cleanly");
  }
  if (!result.cleanup.browserClosed) {
    failures.push("cleanup: browser session did not close cleanly");
  }
  result.finishedAt = new Date().toISOString();
  result.durationMs = Date.now() - startedAt;
  result.browser.commands = browser.commands;
  result.ok = failures.length === 0 && modes.stock?.ok === true && modes.registry?.ok === true;
  fs.writeFileSync(path.join(resultDirectory, "result.json"), `${JSON.stringify(result, null, 2)}\n`, "utf8");
  return { ok: result.ok, resultDirectory, candidate: result.candidate, modes: { stock: modes.stock?.ok === true, registry: modes.registry?.ok === true }, result };
}

export async function runCli(argv, deps = {}) {
  const stdout = deps.stdout ?? process.stdout;
  const stderr = deps.stderr ?? process.stderr;
  const parsed = parseArgs(argv);
  if (parsed.mode === "help") {
    stdout.write(`${helpText}\n`);
    return 0;
  }
  if (parsed.mode === "error") {
    stderr.write(`host-adapter-smoke: ${parsed.message}\n\n${helpText}\n`);
    return 2;
  }
  try {
    const inspect = deps.inspectBundleDirectory ?? inspectBundleDirectory;
    const artifacts = inspect(parsed.bundleDir);
    const run = deps.runSmoke ?? runSmoke;
    const outcome = await run({ bundleDir: parsed.bundleDir, artifacts, parsed, deps });
    stdout.write(`${JSON.stringify({
      ok: outcome.ok,
      resultDirectory: outcome.resultDirectory,
      candidate: outcome.candidate,
      modes: outcome.modes,
      failures: outcome.result?.failures ?? outcome.failures ?? [],
    })}\n`);
    return outcome.ok ? 0 : 1;
  } catch (error) {
    stderr.write(`host-adapter-smoke failed: ${errorMessage(error)}\n`);
    return 1;
  }
}

const directRun = process.argv[1] !== undefined && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;
if (directRun) {
  runCli(process.argv.slice(2)).then(
    (exitCode) => {
      process.exitCode = exitCode;
    },
    (error) => {
      process.stderr.write(`${error instanceof Error ? error.stack : String(error)}\n`);
      process.exitCode = 1;
    },
  );
}
