import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath, pathToFileURL } from "node:url";
import { renderMockHostHtml, PLUGIN_NAME } from "../../scripts/test/plugin-fixture-server.mjs";
import {
  DEFAULT_COMMAND_TIMEOUT_MS,
  DEFAULT_PHASE_TIMEOUT_MS,
  EXPECTED_EDITS,
  SMOKE_CASES,
  browserScripts,
  evaluateCanRenderResult,
  evaluateEdits,
  evaluateHttpMetrics,
  evaluateNodeEvidence,
  evaluateRenderResult,
  evaluateWrapperStats,
  helpText,
  parseArgs,
  parseJsonOutput,
  runCli,
} from "../../scripts/test/host-adapter-smoke.mjs";

const TEST_DIRECTORY = path.dirname(fileURLToPath(import.meta.url));
const REPOSITORY_ROOT = path.resolve(TEST_DIRECTORY, "..", "..");
const TMP_DIRECTORY = path.join(REPOSITORY_ROOT, "tmp");
const ABSOLUTE_BUNDLE_DIRECTORY = path.join(os.tmpdir(), "host-adapter-smoke-bundle");

const DEFAULT_ASSET_COUNT = 25;

function collectElements(root, output = []) {
  for (const child of root.children) {
    output.push(child);
    collectElements(child, output);
  }
  return output;
}

function matchesMiniSelector(element, selector) {
  const attribute = /^\[([A-Za-z0-9_:-]+)="([^"]*)"\]$/.exec(selector);
  if (attribute !== null) {
    return element.getAttribute(attribute[1]) === attribute[2];
  }
  if (selector.startsWith(".")) {
    return String(element.className).split(/\s+/).filter(Boolean).includes(selector.slice(1));
  }
  return element.tagName.toLowerCase() === selector.toLowerCase();
}

function createMiniDom() {
  class MiniElement {
    constructor(tagName) {
      this.tagName = String(tagName).toUpperCase();
      this.children = [];
      this.parentElement = null;
      this.attributeValues = new Map();
      this.className = "";
      this.textContent = "";
      this.style = {};
    }
    setAttribute(name, value) {
      this.attributeValues.set(name, String(value));
      if (name === "class") {
        this.className = String(value);
      }
    }
    getAttribute(name) {
      return this.attributeValues.has(name) ? this.attributeValues.get(name) : null;
    }
    hasAttribute(name) {
      return this.attributeValues.has(name);
    }
    removeAttribute(name) {
      this.attributeValues.delete(name);
      if (name === "class") {
        this.className = "";
      }
    }
    appendChild(child) {
      child.parentElement = this;
      this.children.push(child);
      return child;
    }
    removeChild(child) {
      const index = this.children.indexOf(child);
      if (index >= 0) {
        this.children.splice(index, 1);
        child.parentElement = null;
      }
      return child;
    }
    replaceChildren(...nodes) {
      this.children.forEach((child) => {
        child.parentElement = null;
      });
      this.children = nodes;
      nodes.forEach((child) => {
        child.parentElement = this;
      });
    }
    get attributes() {
      return Array.from(this.attributeValues, ([name, value]) => ({ name, value }));
    }
    get firstElementChild() {
      return this.children.length > 0 ? this.children[0] : null;
    }
    getBoundingClientRect() {
      return { x: 0, y: 0, width: 120, height: 24, top: 0, bottom: 24, left: 0, right: 120 };
    }
    querySelector(selector) {
      return collectElements(this).find((element) => matchesMiniSelector(element, selector)) ?? null;
    }
    querySelectorAll(selector) {
      return collectElements(this).filter((element) => matchesMiniSelector(element, selector));
    }
    matches(selector) {
      return matchesMiniSelector(this, selector);
    }
    closest(selector) {
      let current = this;
      while (current !== null) {
        if (matchesMiniSelector(current, selector)) {
          return current;
        }
        current = current.parentElement;
      }
      return null;
    }
  }
  const body = new MiniElement("body");
  const head = new MiniElement("head");
  const wysiwyg = new MiniElement("div");
  wysiwyg.setAttribute("id", "fixture-wysiwyg");
  wysiwyg.setAttribute("class", "protyle-wysiwyg");
  body.appendChild(wysiwyg);
  const topbar = new MiniElement("div");
  topbar.setAttribute("id", "fixture-topbar");
  body.appendChild(topbar);
  const document = {
    body,
    head,
    createElement: (tagName) => new MiniElement(tagName),
    getElementById(id) {
      return collectElements(body).find((element) => element.getAttribute("id") === id)
        ?? collectElements(head).find((element) => element.getAttribute("id") === id)
        ?? null;
    },
    querySelector(selector) {
      return collectElements(body).find((element) => matchesMiniSelector(element, selector)) ?? null;
    },
    querySelectorAll(selector) {
      return collectElements(body).filter((element) => matchesMiniSelector(element, selector));
    },
  };
  const window = {
    document,
    getComputedStyle: () => ({ getPropertyValue: () => "" }),
    addEventListener: () => {},
  };
  window.window = window;
  return { window, document, body, head, wysiwyg };
}

function inlineScriptsOf(html) {
  return [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((match) => match[1]);
}

async function bootMockHost(hostMode) {
  const dom = createMiniDom();
  const context = vm.createContext({
    window: dom.window,
    document: dom.document,
    performance: { getEntriesByType: () => [] },
    console: { log: () => {}, warn: () => {}, error: () => {} },
  });
  const scripts = inlineScriptsOf(renderMockHostHtml("strict", hostMode));
  assert.equal(scripts.length, 2);
  vm.runInContext(scripts[0], context);
  const PluginBase = dom.window.require("siyuan").Plugin;
  const pluginState = { registryApiType: null, loadedStatic: 0, canRender: [], render: [] };
  class FakePlugin extends PluginBase {
    async onload() {
      pluginState.registryApiType = typeof this.registerMathRenderer;
      if (typeof this.registerMathRenderer === "function") {
        this.registerMathRenderer(PLUGIN_NAME, {
          canRender: ({ element }) => {
            pluginState.canRender.push(element.getAttribute("data-node-id"));
            return true;
          },
          render: async ({ element, applyInlineMathBoundaries }) => {
            pluginState.render.push(element.getAttribute("data-node-id"));
            if (element.tagName === "SPAN" && typeof applyInlineMathBoundaries === "function") {
              applyInlineMathBoundaries();
            }
            return true;
          },
        });
      }
      this.eventBus.on("loaded-protyle-static", () => {
        pluginState.loadedStatic += 1;
      });
    }
  }
  dom.window.module.exports = { default: FakePlugin };
  await dom.window.__fixtureBoot();
  return { ...dom, context, pluginState };
}

function probeValue(script, context) {
  return parseJsonOutput(String(vm.runInContext(script, context)), "probe");
}

async function flushRenderWork() {
  await new Promise((resolve) => setImmediate(resolve));
}

function makeAssetPaths() {
  return Array.from({ length: DEFAULT_ASSET_COUNT }, (_, index) => `/plugins/siyuan-typst-math/fonts/font-${index}.ttf`);
}

function makeHttpRows(assetPaths, options = {}) {
  const workerRoute = options.workerRoute ?? "/plugins/siyuan-typst-math/typst-worker.mjs";
  const rows = [
    { path: "/", count: 1, bytes: 100 },
    { path: "/bundle.js", count: 1, bytes: 200 },
  ];
  if (options.rendered !== false) {
    for (const assetPath of assetPaths) {
      rows.push({ path: assetPath, count: options.assetCount ?? 1, bytes: 10 });
    }
    rows.push({ path: workerRoute, count: options.workerCount ?? 1, bytes: 20 });
  }
  if (options.extraRow) {
    rows.push(options.extraRow);
  }
  return { rows, workerRoute };
}

function defaultHash(nodeId) {
  return `hash-${nodeId}`;
}

function makeNode(caseId, nodeId, options) {
  const diagnostic = caseId === "block-error" && options.errorAsDiagnostic !== false;
  const hash = options.hashes[nodeId] ?? defaultHash(nodeId);
  return {
    nodeId,
    layout: SMOKE_CASES.find((entry) => entry.caseId === caseId).kind,
    renderKey: { present: !diagnostic, length: hash.length, hash },
    contentLength: 5,
    typstPrefixed: true,
    classTokens: [],
    rootRect: { x: 0, y: 0, width: 100, height: 20 },
    frameRect: { x: 0, y: 0, width: 100, height: 20 },
    frameStyle: {},
    shadow: {
      present: true,
      tags: diagnostic ? ["div", "div"] : ["div", "svg"],
      svgs: diagnostic ? [] : [{ viewBox: "0 0 10 10", width: "10", height: "10", dataWidth: "10", dataHeight: "10", bbox: { x: 0, y: 0, width: 10, height: 10 } }],
      diagnostics: diagnostic ? [{ status: "compile-error", entries: 1, textLength: 3, textPreview: "err" }] : [],
    },
  };
}

function makeSummary(options = {}) {
  const hostMode = options.hostMode ?? "stock";
  const hashes = options.hashes ?? {};
  const errorAsDiagnostic = options.errorAsDiagnostic ?? true;
  const cases = SMOKE_CASES.map((entry) => ({
    caseId: entry.caseId,
    kind: entry.kind,
    nodeCount: entry.nodes.length,
    nodes: entry.nodes.map((nodeId) => makeNode(entry.caseId, nodeId, {
      hashes,
      errorAsDiagnostic,
    })),
  }));
  return {
    mockHost: true,
    note: "synthetic",
    hostMode,
    cspMode: options.cspMode ?? "strict",
    cspWarning: "",
    ready: true,
    readyAt: 1,
    registryPhaseReady: true,
    unloaded: false,
    trace: { hostMode, registry: { canRenderCalls: 0, canRender: null, renderCalls: 0, render: null, lastInlineBoundaryCalls: 0 } },
    pluginName: "siyuan-typst-math",
    errors: options.errors ?? [],
    rendererNames: [],
    eventCounts: [],
    eventLog: [],
    renderMode: "katex-first",
    modeApiPresent: true,
    stylePresent: true,
    settingPresent: true,
    caseCount: SMOKE_CASES.length,
    cases,
    container: { rect: { x: 0, y: 0, width: 100, height: 100 }, customTypstMath: null, dataTypstMath: null },
    assetRequestUrls: [],
  };
}

function makeScan(options = {}) {
  return { script: 0, foreignObject: 0, image: 0, onAttributes: 0, svg: 7, diagnostic: 0, nodes: 8, ...options };
}

function makeCanRenderRows(options = {}) {
  return Array.from({ length: 8 }, (_, index) => ({
    caseId: "case",
    nodeId: `node-${index}`,
    present: true,
    elementType: index === 2 ? "span" : "div",
    canRender: options.canRender ?? true,
    ok: true,
  }));
}

function makeCanRenderPayload(options = {}) {
  const rows = makeCanRenderRows();
  return {
    rows,
    trace: {
      hostMode: "registry",
      registry: {
        canRenderCalls: 1,
        canRender: rows,
        canRenderCount: options.canRenderCount ?? 8,
        nodeCount: 8,
      },
    },
  };
}

function makeRenderPayload(options = {}) {
  const inlineBoundaryCalls = options.inlineBoundaryCalls ?? 1;
  const rows = Array.from({ length: 8 }, (_, index) => ({
    caseId: "case",
    nodeId: `node-${index}`,
    present: true,
    elementType: index === 2 ? "span" : "div",
    renderResult: true,
    inlineBoundaries: index === 2 ? inlineBoundaryCalls : 0,
    ok: true,
  }));
  return {
    ok: options.ok ?? true,
    trace: {
      hostMode: "registry",
      registry: {
        nodeCount: 8,
        render: rows,
        renderedCount: options.renderedCount ?? 8,
        failedCount: options.failedCount ?? 0,
        inlineBoundaryCalls,
        ok: options.traceOk ?? true,
      },
    },
  };
}

function makeWrapperStats(options = {}) {
  return {
    canRenderCalls: options.canRenderCalls ?? 8,
    renderCalls: options.renderCalls ?? 8,
    inlineBoundaryCalls: options.inlineBoundaryCalls ?? 1,
    renderBoundaries: options.renderBoundaries ?? [0, 0, 1, 0, 0, 0, 0, 0],
  };
}

function captureStream() {
  return {
    chunks: [],
    write(text) {
      this.chunks.push(String(text));
      return true;
    },
    text() {
      return this.chunks.join("");
    },
  };
}

test("help and invalid arguments stop before bundle inspection or smoke execution", async () => {
  const run = ["--run", "--bundle-dir", ABSOLUTE_BUNDLE_DIRECTORY];
  assert.deepEqual(parseArgs(run), {mode:"run", bundleDir:path.resolve(ABSOLUTE_BUNDLE_DIRECTORY)});
  assert.match(helpText, /--bundle-dir <path>/);
  assert.match(helpText, /synthetic mock host/i);
  assert.ok(DEFAULT_COMMAND_TIMEOUT_MS >= 60000);
  assert.ok(DEFAULT_PHASE_TIMEOUT_MS >= DEFAULT_COMMAND_TIMEOUT_MS);

  const help = [[], ["--help"], ["-h"], ["--run", "--help"]];
  const errors = [
    ["--run"], run.slice(1), ["--wat"], ["--run", "--bundle-dir", "relative/dist"],
    ["--run", "--bundle-dir", "--nope"], ...["--run", "--unknown", "extra"].map(arg => [...run, arg]),
  ];
  for (const argv of [...help, ...errors]) {
    const usage = help.includes(argv);
    const label = JSON.stringify(argv);
    assert.equal(parseArgs(argv).mode, usage ? "help" : "error", label);
    const stdout = captureStream(), stderr = captureStream();
    const calls = [];
    const code = await runCli(argv, {
      stdout, stderr,
      inspectBundleDirectory: () => calls.push("inspect"),
      runSmoke: () => calls.push("smoke"),
    });
    assert.equal(code, usage ? 0 : 2, label);
    assert.deepEqual(calls, [], label);
    if (usage) {
      assert.match(stdout.text(), /--run --bundle-dir/, label);
      assert.equal(stderr.text(), "", label);
    } else assert.match(stderr.text(), /host-adapter-smoke:/, label);
  }
});

test("run mode reports bundle inspection failures without starting the smoke test", async () => {
  const stdout = captureStream();
  const stderr = captureStream();
  let ran = 0;
  const exitCode = await runCli(["--run", "--bundle-dir", ABSOLUTE_BUNDLE_DIRECTORY], {
    stdout,
    stderr,
    inspectBundleDirectory: () => {
      throw new Error("missing index.js");
    },
    runSmoke: async () => {
      ran += 1;
      return { ok: true };
    },
  });
  assert.equal(exitCode, 1);
  assert.equal(ran, 0);
  assert.match(stderr.text(), /missing index\.js/);
});

test("run mode calls the injected smoke runner and prints its summary", async () => {
  const stdout = captureStream();
  const stderr = captureStream();
  let received = null;
  const exitCode = await runCli(["--run", "--bundle-dir", ABSOLUTE_BUNDLE_DIRECTORY], {
    stdout,
    stderr,
    inspectBundleDirectory: () => ({ index: { path: "index.js" } }),
    runSmoke: async (options) => {
      received = options;
      return { ok: true, resultDirectory: "tmp/host-adapter-smoke-test", candidate: { combinedSha256: "abc" }, modes: { stock: true, registry: true } };
    },
  });
  assert.equal(exitCode, 0);
  assert.equal(stderr.text(), "");
  assert.equal(received.bundleDir, ABSOLUTE_BUNDLE_DIRECTORY);
  const output = JSON.parse(stdout.text().trim());
  assert.equal(output.ok, true);
  assert.equal(output.resultDirectory, "tmp/host-adapter-smoke-test");
  assert.deepEqual(output.modes, { stock: true, registry: true });
});

test("importing the module again has no tmp or result side effect", async () => {
  const listSmokeDirectories = () => fs.existsSync(TMP_DIRECTORY)
    ? fs.readdirSync(TMP_DIRECTORY).filter((name) => name.startsWith("host-adapter-smoke-")).sort()
    : [];
  const before = listSmokeDirectories();
  const moduleUrl = `${pathToFileURL(path.join(REPOSITORY_ROOT, "scripts", "test", "host-adapter-smoke.mjs")).href}?side-effect=${Date.now()}`;
  const imported = await import(moduleUrl);
  assert.equal(typeof imported.parseArgs, "function");
  const after = listSmokeDirectories();
  assert.deepEqual(after, before);
});

test("parseJsonOutput accepts raw JSON and JSON-encoded strings", () => {
  assert.deepEqual(parseJsonOutput('{"a":1}', "probe"), { a: 1 });
  assert.deepEqual(parseJsonOutput('"{\\"a\\":2}"', "probe"), { a: 2 });
  assert.deepEqual(parseJsonOutput('noise {"a":3}', "probe"), { a: 3 });
  assert.deepEqual(parseJsonOutput('{"a":4} trailing', "probe"), { a: 4 });
  assert.throws(() => parseJsonOutput("", "probe"), /no output/);
  assert.throws(() => parseJsonOutput("not json", "probe"), /not JSON/);
});

test("http evaluation accepts one page, one bundle, and one of each asset after render", () => {
  const assetPaths = makeAssetPaths();
  const { rows, workerRoute } = makeHttpRows(assetPaths);
  const rendered = evaluateHttpMetrics({ rows, assetPaths, workerRoute, phase: "rendered" });
  assert.equal(rendered.ok, true, rendered.failures.join("; "));
  assert.equal(rendered.expectedTotal, 2 + assetPaths.length + 1);
  assert.equal(rendered.total, rendered.expectedTotal);

  const idleRows = makeHttpRows(assetPaths, { rendered: false }).rows;
  const idle = evaluateHttpMetrics({ rows: idleRows, assetPaths, workerRoute, phase: "idle" });
  assert.equal(idle.ok, true, idle.failures.join("; "));
});

test("http evaluation rejects duplicate, missing, and unexpected requests", () => {
  const assetPaths = makeAssetPaths();
  const duplicate = makeHttpRows(assetPaths, { assetCount: 2 });
  const duplicateResult = evaluateHttpMetrics({ rows: duplicate.rows, assetPaths, workerRoute: duplicate.workerRoute, phase: "rendered" });
  assert.equal(duplicateResult.ok, false);
  assert.match(duplicateResult.failures.join("; "), /request count must be 1/);

  const missing = makeHttpRows(assetPaths);
  missing.rows = missing.rows.filter((row) => row.path !== assetPaths[0]);
  const missingResult = evaluateHttpMetrics({ rows: missing.rows, assetPaths, workerRoute: missing.workerRoute, phase: "rendered" });
  assert.equal(missingResult.ok, false);

  const extra = makeHttpRows(assetPaths, { extraRow: { path: "/plugins/siyuan-typst-math/extra.js", count: 1, bytes: 1 } });
  const extraResult = evaluateHttpMetrics({ rows: extra.rows, assetPaths, workerRoute: extra.workerRoute, phase: "rendered" });
  assert.equal(extraResult.ok, false);
  assert.match(extraResult.failures.join("; "), /unexpected request path/);

  const early = makeHttpRows(assetPaths, { rendered: false });
  early.rows.push({ path: assetPaths[0], count: 1, bytes: 1 });
  const earlyResult = evaluateHttpMetrics({ rows: early.rows, assetPaths, workerRoute: early.workerRoute, phase: "idle" });
  assert.equal(earlyResult.ok, false);
  assert.match(earlyResult.failures.join("; "), /before render/);
});

test("node evidence accepts seven svg nodes plus one compile-error diagnostic", () => {
  const summary = makeSummary();
  const result = evaluateNodeEvidence({ summary, phase: "initial", scan: makeScan(), expectedHostMode: "stock" });
  assert.equal(result.ok, true, result.failures.join("; "));
  const errorNode = result.nodes.find((node) => node.nodeId === "fixture-case-block-error");
  assert.equal(errorNode.svgCount, 0);
  assert.equal(errorNode.diagnosticStatus, "compile-error");

  const finalSummary = makeSummary({ errorAsDiagnostic: false });
  const finalResult = evaluateNodeEvidence({ summary: finalSummary, phase: "final", scan: makeScan({ svg: 8 }), expectedHostMode: "stock" });
  assert.equal(finalResult.ok, true, finalResult.failures.join("; "));
});

test("node evidence rejects missing svg, wrong diagnostics, and forbidden shadow content", () => {
  const summary = makeSummary();
  const brokenNode = summary.cases[0].nodes[0];
  brokenNode.shadow.svgs = [];
  const result = evaluateNodeEvidence({ summary, phase: "initial", scan: makeScan(), expectedHostMode: "stock" });
  assert.equal(result.ok, false);
  assert.match(result.failures.join("; "), /no svg/);

  const wrongDiagnostic = makeSummary();
  wrongDiagnostic.cases[5].nodes[0].shadow.diagnostics = [{ status: "infrastructure-error", entries: 1, textLength: 1, textPreview: "x" }];
  const diagnosticResult = evaluateNodeEvidence({ summary: wrongDiagnostic, phase: "initial", scan: makeScan(), expectedHostMode: "stock" });
  assert.equal(diagnosticResult.ok, false);
  assert.match(diagnosticResult.failures.join("; "), /expected compile-error/);

  const forbidden = evaluateNodeEvidence({ summary: makeSummary(), phase: "initial", scan: makeScan({ script: 1, onAttributes: 2 }), expectedHostMode: "stock" });
  assert.equal(forbidden.ok, false);
  assert.match(forbidden.failures.join("; "), /script/);
  assert.match(forbidden.failures.join("; "), /onAttributes/);

  const wrongMode = evaluateNodeEvidence({ summary: makeSummary({ hostMode: "registry" }), phase: "initial", scan: makeScan(), expectedHostMode: "stock" });
  assert.equal(wrongMode.ok, false);

  const wrongCsp = evaluateNodeEvidence({ summary: makeSummary({ cspMode: "legacy-sdk" }), phase: "initial", scan: makeScan(), expectedHostMode: "stock" });
  assert.equal(wrongCsp.ok, false);
});

test("node evidence fails closed when the shadow DOM scan is missing or inconsistent", () => {
  const summary = makeSummary();
  const accepted = evaluateNodeEvidence({ summary, phase: "initial", scan: makeScan(), expectedHostMode: "stock" });
  assert.equal(accepted.ok, true, accepted.failures.join("; "));

  const missing = evaluateNodeEvidence({ summary, phase: "initial", scan: null, expectedHostMode: "stock" });
  assert.equal(missing.ok, false);
  assert.match(missing.failures.join("; "), /scan result is missing/);

  const scanError = evaluateNodeEvidence({ summary, phase: "initial", scan: makeScan({ error: "boom" }), expectedHostMode: "stock" });
  assert.equal(scanError.ok, false);
  assert.match(scanError.failures.join("; "), /scan failed: boom/);

  const shortScan = evaluateNodeEvidence({ summary, phase: "initial", scan: makeScan({ nodes: 7 }), expectedHostMode: "stock" });
  assert.equal(shortScan.ok, false);
  assert.match(shortScan.failures.join("; "), /covered 7 nodes/);

  const svgMismatch = evaluateNodeEvidence({ summary, phase: "initial", scan: makeScan({ svg: 8 }), expectedHostMode: "stock" });
  assert.equal(svgMismatch.ok, false);
  assert.match(svgMismatch.failures.join("; "), /counted 8 svg elements/);
});

test("canRender evaluation requires all eight registered nodes", () => {
  const payload = makeCanRenderPayload();
  assert.equal(evaluateCanRenderResult(payload).ok, true);
  const broken = makeCanRenderPayload();
  broken.rows[4].canRender = false;
  broken.trace.registry.canRenderCount = 7;
  const result = evaluateCanRenderResult(broken);
  assert.equal(result.ok, false);
  assert.match(result.failures.join("; "), /returned false/);

  const missingRows = evaluateCanRenderResult({ rows: [], trace: payload.trace });
  assert.equal(missingRows.ok, false);
  assert.match(missingRows.failures.join("; "), /returned 0 rows/);

  const missingTrace = evaluateCanRenderResult({ rows: payload.rows, trace: null });
  assert.equal(missingTrace.ok, false);
  assert.match(missingTrace.failures.join("; "), /trace hostMode/);
});

test("render evaluation requires eight rendered nodes and a real inline boundary callback", () => {
  assert.equal(evaluateRenderResult(makeRenderPayload()).ok, true);
  const zeroBoundary = evaluateRenderResult(makeRenderPayload({ inlineBoundaryCalls: 0 }));
  assert.equal(zeroBoundary.ok, false);
  assert.match(zeroBoundary.failures.join("; "), /inline boundary callback/);

  const broken = makeRenderPayload({ renderedCount: 7, failedCount: 1 });
  broken.trace.registry.render[0].renderResult = false;
  const result = evaluateRenderResult(broken);
  assert.equal(result.ok, false);
  assert.match(result.failures.join("; "), /returned false/);

  const realResultFalse = evaluateRenderResult({ ok: false, trace: makeRenderPayload().trace });
  assert.equal(realResultFalse.ok, false);
  assert.match(realResultFalse.failures.join("; "), /returned false, expected true/);

  const traceOnlySuccess = evaluateRenderResult({ ok: undefined, trace: makeRenderPayload().trace });
  assert.equal(traceOnlySuccess.ok, false);

  const traceNotOk = evaluateRenderResult(makeRenderPayload({ traceOk: false }));
  assert.equal(traceNotOk.ok, false);
  assert.match(traceNotOk.failures.join("; "), /trace is not marked ok/);
});

test("wrapper evaluation checks pass-through counts and fixture agreement", () => {
  const stats = makeWrapperStats();
  assert.equal(evaluateWrapperStats({
    smoke: stats,
    expectedCanRenderCalls: 8,
    expectedRenderCalls: 8,
    nodesPerRender: 8,
    fixtureRenderInlineBoundaries: [1],
  }).ok, true);
  const mismatch = evaluateWrapperStats({
    smoke: makeWrapperStats({ inlineBoundaryCalls: 2 }),
    expectedCanRenderCalls: 8,
    expectedRenderCalls: 8,
    nodesPerRender: 8,
    fixtureRenderInlineBoundaries: [1],
  });
  assert.equal(mismatch.ok, false);
  assert.match(mismatch.failures.join("; "), /wrapper boundary sum/);
  assert.equal(evaluateWrapperStats({
    smoke: null,
    expectedCanRenderCalls: 8,
    expectedRenderCalls: 8,
    nodesPerRender: 8,
    fixtureRenderInlineBoundaries: [],
  }).ok, false);
});

test("wrapper evaluation compares per-node rows with single-render fixture counts", () => {
  const cumulativeRows = [0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0];
  const stats = makeWrapperStats({ renderCalls: 16, inlineBoundaryCalls: 2, renderBoundaries: cumulativeRows });
  const ok = evaluateWrapperStats({
    smoke: stats,
    expectedCanRenderCalls: 8,
    expectedRenderCalls: 16,
    nodesPerRender: 8,
    fixtureRenderInlineBoundaries: [1, 1],
  });
  assert.equal(ok.ok, true, ok.failures.join("; "));

  const cumulativeTreatedAsSingle = evaluateWrapperStats({
    smoke: stats,
    expectedCanRenderCalls: 8,
    expectedRenderCalls: 16,
    nodesPerRender: 8,
    fixtureRenderInlineBoundaries: [2],
  });
  assert.equal(cumulativeTreatedAsSingle.ok, false);

  const secondPassMissing = evaluateWrapperStats({
    smoke: stats,
    expectedCanRenderCalls: 8,
    expectedRenderCalls: 16,
    nodesPerRender: 8,
    fixtureRenderInlineBoundaries: [1],
  });
  assert.equal(secondPassMissing.ok, false);
  assert.match(secondPassMissing.failures.join("; "), /single render passes/);
});

test("wrapper evaluation keeps the inline boundary callback requirement for every render pass", () => {
  const noBoundary = makeWrapperStats({ renderBoundaries: [0, 0, 0, 0, 0, 0, 0, 0], inlineBoundaryCalls: 0 });
  const result = evaluateWrapperStats({
    smoke: noBoundary,
    expectedCanRenderCalls: 8,
    expectedRenderCalls: 8,
    nodesPerRender: 8,
    fixtureRenderInlineBoundaries: [1],
  });
  assert.equal(result.ok, false);
  assert.match(result.failures.join("; "), /render pass 1 recorded 0 inline boundaries/);
});

test("edit evaluation requires new keys, rendered output, and a cleared compile error", () => {
  const before = makeSummary({ errorAsDiagnostic: true });
  const afterHashes = {};
  for (const edit of EXPECTED_EDITS) {
    for (const nodeId of edit.nodes) {
      afterHashes[nodeId] = `edited-${nodeId}`;
    }
  }
  const after = makeSummary({ errorAsDiagnostic: false, hashes: afterHashes });
  const result = evaluateEdits({ beforeSummary: before, afterSummary: after });
  assert.equal(result.ok, true, result.failures.join("; "));
  assert.equal(result.edits.length, 3);
  assert.ok(result.edits.every((row) => row.keyChanged && row.rendered && row.errorCleared));

  const stale = makeSummary({ errorAsDiagnostic: false, hashes: {} });
  const staleResult = evaluateEdits({ beforeSummary: before, afterSummary: stale });
  assert.equal(staleResult.ok, false);
  assert.match(staleResult.failures.join("; "), /render key did not change/);

  const stillBroken = makeSummary({ errorAsDiagnostic: true, hashes: afterHashes });
  const brokenResult = evaluateEdits({ beforeSummary: before, afterSummary: stillBroken });
  assert.equal(brokenResult.ok, false);
  assert.match(brokenResult.failures.join("; "), /compile error did not clear/);
});

function allBrowserScripts() {
  return [
    browserScripts.ready,
    browserScripts.addCases,
    browserScripts.wrapRenderer,
    browserScripts.canRender,
    browserScripts.renderStart,
    browserScripts.renderProbe,
    browserScripts.summary,
    browserScripts.scan,
    browserScripts.initialNodes,
    browserScripts.editProbe({}),
    browserScripts.editCase("block-a-b", "block-a-b-alt"),
  ];
}

test("browser probe scripts target the real fixture api surface", () => {
  assert.equal(Object.isFrozen(browserScripts), true);
  for (const script of allBrowserScripts()) {
    assert.match(script, /\.api\./);
    assert.equal(/__pluginFixture\.summary\s*\(/.test(script), false);
    assert.equal(/fixture\.summary\s*\(/.test(script), false);
  }
  assert.equal(typeof browserScripts.editProbe, "function");
  assert.equal(typeof browserScripts.editCase, "function");
  assert.equal(browserScripts.editCase("block-a-b", "block-a-b-alt"), browserScripts.editCase("block-a-b", "block-a-b-alt"));
});

test("legacy and stock hosts use observer events regardless of registry availability", async () => {
  for (const mode of ["legacy", "stock"]) {
    const {window, pluginState} = await bootMockHost(mode);
    const fixture = window.__pluginFixture;
    const apiType = mode === "legacy" ? "function" : "undefined";
    assert.equal(fixture.hostMode, mode);
    assert.equal(pluginState.registryApiType, apiType);
    assert.equal(typeof fixture.plugin.registerMathRenderer, apiType);
    assert.equal(typeof fixture.plugin.unregisterMathRenderer, apiType);
    const added = fixture.api.addCases();
    assert.deepEqual([added.already, added.nodes, added.observed], [false, 8, true], mode);
    assert.equal(pluginState.loadedStatic, 1);
    const summary = fixture.api.summary();
    assert.equal(summary.mockHost, true);
    assert.equal(summary.hostMode, mode);
    assert.equal(summary.trace.hostMode, mode);
    assert.equal(summary.registryPhaseReady, true);
    assert.equal(summary.rendererNames.length, fixture.renderers.size);
    assert.equal(fixture.renderers.size, mode === "stock" ? 0 : 1);
    const unavailable = /only available when the fixture hostMode is registry/;
    assert.throws(() => fixture.api.canRenderRegisteredCases(), unavailable);
    await assert.rejects(fixture.api.renderRegisteredCases(), unavailable);
    assert.equal(pluginState.canRender.length, 0);
    assert.equal(pluginState.render.length, 0);
  }
});

test("registry probes drive the real fixture from initialization through edits and rerender", async () => {
  const booted = await bootMockHost("registry");
  const fixture = booted.window.__pluginFixture;
  assert.equal(fixture.hostMode, "registry");
  assert.equal(booted.pluginState.registryApiType, "function");
  assert.equal(typeof fixture.plugin.registerMathRenderer, "function");
  assert.equal(fixture.renderers.size, 1);
  fixture.readyAt = Date.now();
  const before = probeValue(browserScripts.ready, booted.context);
  assert.equal(before.present, true);
  assert.equal(before.ready, true);
  assert.equal(before.hostMode, "registry");
  assert.equal(before.cspMode, "strict");
  assert.deepEqual(before.rendererNames, [PLUGIN_NAME]);
  assert.deepEqual(before.errors, []);

  const summary = probeValue(browserScripts.summary, booted.context);
  assert.equal(summary.mockHost, true);
  assert.equal(summary.hostMode, "registry");
  assert.equal(summary.cspMode, "strict");
  assert.equal(summary.ready, true);
  assert.equal(summary.trace.hostMode, "registry");
  assert.equal(summary.registryPhaseReady, false);

  assert.throws(() => fixture.api.addCases(), /fallback scan phase/);
  assert.throws(() => fixture.api.canRenderRegisteredCases(), /fallback scan phase/);
  await assert.rejects(fixture.api.renderRegisteredCases(), /fallback scan phase/);
  assert.equal(booted.pluginState.loadedStatic, 0);
  fixture.readyAt = Date.now() - 1700;
  const ready = probeValue(browserScripts.ready, booted.context);
  assert.equal(ready.registryPhaseReady, true);
  const wrapped = probeValue(browserScripts.wrapRenderer, booted.context);
  assert.equal(wrapped.ok, true, wrapped.error);
  const added = probeValue(browserScripts.addCases, booted.context);
  assert.equal(added.ok, true);
  assert.deepEqual([added.result.already, added.result.nodes, added.result.observed], [false, 8, false]);
  assert.equal(booted.pluginState.loadedStatic, 0);
  assert.equal(fixture.api.summary().eventCounts.some(row => row.name === "emit:loaded-protyle-static"), false);

  const canRender = probeValue(browserScripts.canRender, booted.context);
  assert.equal(canRender.ok, true, canRender.error);
  assert.equal(Array.isArray(canRender.rows), true);
  assert.equal(canRender.rows.length, 8);
  assert.equal(canRender.rows.every((row) => row.present === true && row.ok === true && row.canRender === true), true);
  assert.equal(canRender.trace.hostMode, "registry");
  assert.equal(canRender.trace.registry.nodeCount, 8);
  assert.equal(canRender.trace.registry.canRenderCount, 8);
  assert.equal(canRender.trace.registry.canRender.length, 8);

  const evaluation = evaluateCanRenderResult({ rows: canRender.rows, trace: canRender.trace });
  assert.equal(evaluation.ok, true, evaluation.failures.join("; "));

  const notRenderable = canRender.rows.map((row, index) => (index === 0 ? { ...row, canRender: false } : row));
  assert.equal(evaluateCanRenderResult({ rows: notRenderable, trace: canRender.trace }).ok, false);

  assert.equal(booted.pluginState.canRender.length, 8);
  assert.equal(booted.pluginState.render.length, 0);
  const wrappedCalls = evaluateWrapperStats({
    smoke: canRender.smoke,
    expectedCanRenderCalls: 8,
    expectedRenderCalls: 0,
    nodesPerRender: 8,
    fixtureRenderInlineBoundaries: [],
  });
  assert.equal(wrappedCalls.ok, true, wrappedCalls.failures.join("; "));

  assert.equal(probeValue(browserScripts.renderStart, booted.context).started, true);
  await flushRenderWork();
  const first = probeValue(browserScripts.renderProbe, booted.context);
  assert.equal(first.done, true);
  assert.equal(first.error, null);
  assert.equal(first.ok, true);
  assert.equal(typeof first.ok, "boolean");
  assert.equal(first.trace.registry.renderedCount, 8);
  assert.equal(first.trace.registry.failedCount, 0);
  assert.equal(first.trace.registry.ok, true);
  assert.equal(first.trace.registry.inlineBoundaryCalls, 1);
  assert.equal(first.trace.registry.render.length, 8);
  const firstEvaluation = evaluateRenderResult({ ok: first.ok, trace: first.trace });
  assert.equal(firstEvaluation.ok, true, firstEvaluation.failures.join("; "));
  assert.equal(evaluateRenderResult({ ok: false, trace: first.trace }).ok, false);
  assert.equal(evaluateRenderResult({ ok: first.ok, trace: null }).ok, false);

  const trace = fixture.api.summary().trace;
  assert.equal(trace.registry.canRenderCalls, 1);
  assert.equal(trace.registry.renderCalls, 1);
  assert.equal(trace.registry.render.every(row => row.renderResult === true), true);
  assert.deepEqual([trace.canRender.length, trace.render.length, trace.inlineBoundaryCalls], [8, 8, 1]);
  const edited = fixture.api.editCase("block-a-b", "plain-a-b");
  assert.equal(edited.explicitRenderRequired, true);
  assert.equal(edited.editedNodes, 1);
  assert.equal(probeValue(browserScripts.editCase("inline-a-b", "inline-a-b-alt"), booted.context).ok, true);
  assert.equal(booted.pluginState.render.length, 8);
  assert.equal(probeValue(browserScripts.renderStart, booted.context).started, true);
  await flushRenderWork();
  const second = probeValue(browserScripts.renderProbe, booted.context);
  assert.equal(second.ok, true);
  assert.equal(booted.pluginState.render.length, 16);
  assert.equal(second.trace.registry.renderedCount, 8);
  assert.equal(second.trace.registry.inlineBoundaryCalls, 1);
  assert.equal(second.smoke.inlineBoundaryCalls, 2);
  assert.equal(second.smoke.renderCalls, 16);
  assert.equal(second.trace.registry.render.every((row) => row.renderResult === true), true);

  const wrapper = evaluateWrapperStats({
    smoke: second.smoke,
    expectedCanRenderCalls: 8,
    expectedRenderCalls: 16,
    nodesPerRender: 8,
    fixtureRenderInlineBoundaries: [first.trace.registry.inlineBoundaryCalls, second.trace.registry.inlineBoundaryCalls],
  });
  assert.equal(wrapper.ok, true, wrapper.failures.join("; "));
  assert.equal(evaluateWrapperStats({
    smoke: second.smoke,
    expectedCanRenderCalls: 8,
    expectedRenderCalls: 16,
    nodesPerRender: 8,
    fixtureRenderInlineBoundaries: [second.smoke.inlineBoundaryCalls],
  }).ok, false);
});

test("node probes read the real fixture summary and probe errors fail", async () => {
  const booted = await bootMockHost("registry");
  const fixture = booted.window.__pluginFixture;
  fixture.readyAt = Date.now() - 1700;

  const canRenderError = probeValue(browserScripts.canRender, booted.context);
  assert.equal(canRenderError.ok, false);
  assert.match(String(canRenderError.error), /requires addCases/);

  assert.equal(probeValue(browserScripts.renderStart, booted.context).started, true);
  await flushRenderWork();
  const renderError = probeValue(browserScripts.renderProbe, booted.context);
  assert.equal(renderError.done, true);
  assert.match(String(renderError.error), /requires addCases/);
  assert.equal(evaluateRenderResult({ ok: renderError.ok, trace: renderError.trace }).ok, false);

  assert.equal(probeValue(browserScripts.addCases, booted.context).ok, true);
  const initial = probeValue(browserScripts.initialNodes, booted.context);
  assert.equal(initial.nodes.length, 8);
  assert.equal(initial.nodes.every((node) => node.diag === null), true);
  assert.deepEqual(initial.errors, []);

  const editProbe = probeValue(browserScripts.editProbe({}), booted.context);
  assert.equal(editProbe.nodes.length, 8);

  const scan = probeValue(browserScripts.scan, booted.context);
  assert.equal(scan.nodes, 8);
  assert.equal(scan.error, undefined);
});
