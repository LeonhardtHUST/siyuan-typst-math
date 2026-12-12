import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { fileURLToPath, pathToFileURL } from "node:url";

import { ASSET_STORAGE_FILE, parseAssetStorage } from "../../src/typst/asset-storage.ts";

export const PLUGIN_NAME = "siyuan-typst-math";
export const WORKER_BUNDLE_NAME = "typst-worker.mjs";
export const MAX_WORKER_BUNDLE_BYTES = 32 * 1024 * 1024;
export const HOST_MODES = Object.freeze(["legacy", "stock", "registry"]);
export const helpText = [
  "Usage: node scripts/test/plugin-fixture-server.mjs --serve --port 0 [--legacy-sdk-eval] [--host-mode legacy|stock|registry]",
  "",
  "Read-only loopback fixture host for the built plugin bundle and locked assets.",
  "Without --serve only this help is printed; no server or asset read happens.",
  "Strict CSP is the default. --legacy-sdk-eval is an explicit 127.0.0.1-only compatibility opt-in.",
  "--host-mode selects the fixed mock host shape: legacy (default), stock or registry.",
  "TYPST_OUTPUT_DIR overrides the directory holding the built index.js and typst-worker.mjs.",
  "Routes: /, /bundle.js, /metrics, /plugins/siyuan-typst-math/typst-worker.mjs (when built),",
  "and locked raw or packed files under /plugins/siyuan-typst-math/.",
  "Packed builds also serve asset-storage.json and, for Brotli, vendor/brotli-dec.wasm.",
].join("\n");

const cspWarnings = {
  strict: "Strict CSP mode: script-src has no unsafe-eval permission; the legacy SDK compatibility opt-in is disabled.",
  "legacy-sdk": "LOCAL COMPAT OPT-IN: script-src adds the 'unsafe-eval' token for the legacy SDK. This is scoped to this 127.0.0.1 fixture and is not a global browser or remote security change.",
};

const loopbackHostNames = new Set(["127.0.0.1", "localhost", "::1", "[::1]"]);
const activeServers = new Set();

export function contentSecurityPolicy(cspMode) {
  const scriptSources =
    cspMode === "legacy-sdk"
      ? "'self' 'unsafe-inline' 'wasm-unsafe-eval' 'unsafe-eval'"
      : "'self' 'unsafe-inline' 'wasm-unsafe-eval'";
  return `default-src 'self'; script-src ${scriptSources}; style-src 'self' 'unsafe-inline'; connect-src 'self'; img-src 'self' data:; font-src 'self'; object-src 'none'; base-uri 'none'; worker-src 'self'`;
}

export function activeServerCount() {
  return activeServers.size;
}

export function loadLockedAssets(lockPath) {
  return validateLockedAssets(JSON.parse(fs.readFileSync(lockPath, "utf8")));
}

function validateLockedAssets(document) {
  if (!document || !Array.isArray(document.assets)) {
    throw new Error("asset lock must expose an assets array");
  }
  const assets = new Map();
  for (const asset of document.assets) {
    const relativePath = asset && asset.path;
    if (typeof relativePath !== "string" || relativePath.length === 0) {
      throw new Error("locked asset path must be a non-empty string");
    }
    if (relativePath.includes("\\") || relativePath.includes("\0") || relativePath.startsWith("/")) {
      throw new Error(`locked asset path is not relative: ${relativePath}`);
    }
    if (!/^(fonts|wasm)\/[A-Za-z0-9._-]+$/.test(relativePath)) {
      throw new Error(`locked asset path is not allowed: ${relativePath}`);
    }
    if (relativePath.split("/").some((segment) => segment === "." || segment === "..")) {
      throw new Error(`locked asset path contains a traversal segment: ${relativePath}`);
    }
    if (assets.has(relativePath)) {
      throw new Error(`duplicate locked asset: ${relativePath}`);
    }
    if (!Number.isSafeInteger(asset.size) || asset.size <= 0) {
      throw new Error(`locked asset size is invalid: ${relativePath}`);
    }
    assets.set(relativePath, asset.size);
  }
  if (assets.size === 0) {
    throw new Error("asset lock must list at least one asset");
  }
  return assets;
}

function defaultRepositoryRoot() {
  return path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
}

function outputDirectoryFromEnvironment() {
  const value = process.env.TYPST_OUTPUT_DIR;
  if (value === undefined || value.trim().length === 0) return null;
  return path.resolve(value);
}

export function loadWorkerBundle(distDirectory, workerBundlePath = path.join(distDirectory, WORKER_BUNDLE_NAME)) {
  const realDistDirectory = fs.realpathSync(distDirectory);
  let linkInfo;
  try {
    linkInfo = fs.lstatSync(workerBundlePath);
  } catch (error) {
    throw new Error(`worker bundle is missing: ${workerBundlePath} (${error.code ?? error.message})`);
  }
  if (linkInfo.isSymbolicLink()) {
    throw new Error(`worker bundle must not be a symbolic link: ${workerBundlePath}`);
  }
  if (!linkInfo.isFile()) {
    throw new Error(`worker bundle must be a regular file: ${workerBundlePath}`);
  }
  if (path.extname(workerBundlePath) !== ".mjs") {
    throw new Error(`worker bundle must use the .mjs extension: ${workerBundlePath}`);
  }
  const realWorkerPath = fs.realpathSync(workerBundlePath);
  if (realWorkerPath !== realDistDirectory && !realWorkerPath.startsWith(realDistDirectory + path.sep)) {
    throw new Error(`worker bundle escapes the dist directory: ${workerBundlePath}`);
  }
  const stat = fs.statSync(realWorkerPath);
  if (stat.size === 0) {
    throw new Error(`worker bundle must not be empty: ${workerBundlePath}`);
  }
  if (stat.size > MAX_WORKER_BUNDLE_BYTES) {
    throw new Error(`worker bundle exceeds ${MAX_WORKER_BUNDLE_BYTES} bytes: ${workerBundlePath}`);
  }
  const bytes = fs.readFileSync(realWorkerPath);
  return Object.freeze({
    path: realWorkerPath,
    relativePath: path.relative(realDistDirectory, realWorkerPath).split(path.sep).join("/"),
    size: bytes.length,
    sha256: createHash("sha256").update(bytes).digest("hex"),
    contentType: "text/javascript; charset=utf-8",
    route: `/plugins/${PLUGIN_NAME}/${WORKER_BUNDLE_NAME}`,
  });
}

function findWorkerBundle(distDirectory) {
  for (const candidate of [
    path.join(distDirectory, WORKER_BUNDLE_NAME),
    path.join(distDirectory, "assets", WORKER_BUNDLE_NAME),
  ]) {
    let info;
    try {
      info = fs.lstatSync(candidate);
    } catch (error) {
      if (error.code === "ENOENT" || error.code === "ENOTDIR") continue;
      throw error;
    }
    if (info.isSymbolicLink()) {
      throw new Error(`worker bundle must not be a symbolic link: ${candidate}`);
    }
    return loadWorkerBundle(distDirectory, candidate);
  }
  return null;
}

function responseHeaders(contentType) {
  return {
    "content-type": contentType,
    "cache-control": "no-store",
    "x-content-type-options": "nosniff",
    "referrer-policy": "no-referrer",
  };
}

function isLoopbackHost(hostHeader, expectedPort) {
  if (typeof hostHeader !== "string" || hostHeader.length === 0) {
    return false;
  }
  const match = /^(\[[0-9a-fA-F:]+\]|[A-Za-z0-9.-]+)(?::(\d+))?$/.exec(hostHeader);
  if (match === null) {
    return false;
  }
  const hostName = match[1];
  if (!loopbackHostNames.has(hostName)) {
    return false;
  }
  if (match[2] !== undefined && Number(match[2]) !== expectedPort) {
    return false;
  }
  return true;
}

function parseAssetRequest(rawUrl) {
  if (!rawUrl.startsWith("/")) {
    return null;
  }
  const rawPath = rawUrl.split("?")[0];
  if (rawPath.includes("\\") || /%00/i.test(rawPath)) {
    return null;
  }
  let decodedPath;
  try {
    decodedPath = decodeURIComponent(rawPath);
  } catch {
    return null;
  }
  if (decodedPath.includes("\\") || decodedPath.includes("\0")) {
    return null;
  }
  if (decodedPath.split("/").some((segment) => segment === "." || segment === "..")) {
    return null;
  }
  return decodedPath;
}

export function createFixtureServer(options = {}) {
  const hostMode = options.hostMode === undefined ? "legacy" : options.hostMode;
  if (typeof hostMode !== "string" || !HOST_MODES.includes(hostMode)) {
    throw new TypeError(`hostMode must be one of: ${HOST_MODES.join(", ")}`);
  }
  const repositoryRoot = path.resolve(options.repositoryRoot ?? defaultRepositoryRoot());
  const configuredOutputDirectory =
    options.repositoryRoot === undefined && options.bundlePath === undefined
      ? outputDirectoryFromEnvironment()
      : null;
  const defaultBundlePath = configuredOutputDirectory === null
    ? path.join(repositoryRoot, "dist", "index.js")
    : path.join(configuredOutputDirectory, "index.js");
  const lockPath = path.resolve(options.lockPath ?? path.join(repositoryRoot, "scripts", "assets-lock.json"));
  const publicDirectory = path.resolve(options.publicDirectory ?? path.join(repositoryRoot, "public"));
  const bundlePath = path.resolve(options.bundlePath ?? defaultBundlePath);
  const lock = JSON.parse(fs.readFileSync(lockPath, "utf8"));
  const lockedAssets = validateLockedAssets(lock);
  const realBundlePath = fs.realpathSync(bundlePath);
  if (!fs.statSync(realBundlePath).isFile()) {
    throw new Error(`bundle must be a regular file: ${bundlePath}`);
  }
  const dist = path.dirname(realBundlePath);
  const packed = fs.existsSync(path.join(dist, ASSET_STORAGE_FILE));
  // Older, bundle-only fixtures keep their raw assets under public/.
  const builtAssets = packed || ["fonts", "wasm"].some((directory) => fs.existsSync(path.join(dist, directory)));
  const assetRoot = builtAssets ? dist : fs.realpathSync(publicDirectory);
  const assetRoutes = new Map();
  const registerAsset = (relativePath, contentType, declaredSize, sha256) => {
    const absolutePath = path.join(assetRoot, relativePath);
    if (!fs.existsSync(absolutePath)) {
      throw new Error(`locked asset is missing: ${relativePath}`);
    }
    const realAssetPath = fs.realpathSync(absolutePath);
    if (!realAssetPath.startsWith(assetRoot + path.sep)) {
      throw new Error(`locked asset escapes the ${builtAssets ? "dist" : "public"} directory: ${relativePath}`);
    }
    const stat = fs.statSync(realAssetPath);
    if (!stat.isFile()) {
      throw new Error(`locked asset is not a regular file: ${relativePath}`);
    }
    if (stat.size === 0 || (declaredSize !== undefined && stat.size !== declaredSize)) {
      throw new Error(`locked asset size mismatch: ${relativePath}`);
    }
    if (sha256 && createHash("sha256").update(fs.readFileSync(realAssetPath)).digest("hex") !== sha256) {
      throw new Error(`locked asset digest mismatch: ${relativePath}`);
    }
    assetRoutes.set(`/plugins/${PLUGIN_NAME}/${relativePath}`, { path: realAssetPath, size: stat.size, contentType });
    return realAssetPath;
  };
  const transports = new Map();
  if (packed) {
    const manifest = registerAsset(ASSET_STORAGE_FILE, "application/json");
    const storage = parseAssetStorage(fs.readFileSync(manifest, "utf8"), lock.assets);
    for (const entry of storage.assets) transports.set(entry.path, entry.transport);
    if (storage.assets.some((entry) => entry.transport.codec === "br")) {
      registerAsset("vendor/brotli-dec.wasm", "application/wasm");
    }
  }
  const storageRoutes = Array.from(assetRoutes.keys());
  for (const [relativePath, declaredSize] of lockedAssets) {
    const transport = transports.get(relativePath);
    if (transport) {
      registerAsset(transport.path, "application/octet-stream", transport.size, transport.sha256);
    } else {
      const type = relativePath.startsWith("wasm/") ? "application/wasm" : "application/octet-stream";
      registerAsset(relativePath, type, declaredSize);
    }
  }
  const bundleStat = fs.statSync(realBundlePath);
  const workerBundle = findWorkerBundle(path.dirname(realBundlePath));
  const legacySdkEval = options.legacySdkEval ?? false;
  if (typeof legacySdkEval !== "boolean") {
    throw new TypeError("legacySdkEval option must be a boolean");
  }
  const cspMode = legacySdkEval ? "legacy-sdk" : "strict";
  const cspWarning = cspWarnings[cspMode];
  const renderedHtml = renderMockHostHtml(cspMode, hostMode);
  const renderedHtmlBytes = Buffer.byteLength(renderedHtml, "utf8");
  const cspHeader = contentSecurityPolicy(cspMode);
  const metrics = new Map();
  let expectedPort = 0;

  const recordMetric = (requestPath, size) => {
    const current = metrics.get(requestPath) ?? { count: 0, bytes: 0 };
    current.count += 1;
    current.bytes += size;
    metrics.set(requestPath, current);
  };

  const sendText = (response, status, text, extraHeaders = {}) => {
    const body = Buffer.from(text, "utf8");
    response.writeHead(status, { ...responseHeaders("text/plain; charset=utf-8"), ...extraHeaders, "content-length": String(body.length) });
    response.end(body);
  };

  const sendHtml = (request, response) => {
    recordMetric("/", renderedHtmlBytes);
    response.writeHead(200, {
      ...responseHeaders("text/html; charset=utf-8"),
      "content-length": String(renderedHtmlBytes),
      "content-security-policy": cspHeader,
    });
    if (request.method === "HEAD") {
      response.end();
      return;
    }
    response.end(renderedHtml);
  };

  const sendMetrics = (request, response) => {
    const rows = Array.from(metrics.entries())
      .map(([requestPath, entry]) => ({ path: requestPath, count: entry.count, bytes: entry.bytes }))
      .sort((left, right) => left.path.localeCompare(right.path));
    const body = Buffer.from(JSON.stringify({ mockHost: true, pluginName: PLUGIN_NAME, cspMode, cspWarning, hostMode, trace: { hostMode, registry: null, source: "fixture-http" }, requests: rows }), "utf8");
    response.writeHead(200, { ...responseHeaders("application/json; charset=utf-8"), "content-length": String(body.length) });
    if (request.method === "HEAD") {
      response.end();
      return;
    }
    response.end(body);
  };

  const sendFile = (request, response, recordPath, file, extraHeaders = {}) => {
    recordMetric(recordPath, file.size);
    response.writeHead(200, { ...responseHeaders(file.contentType), ...extraHeaders, "content-length": String(file.size) });
    if (request.method === "HEAD") {
      response.end();
      return;
    }
    const stream = fs.createReadStream(file.path);
    stream.on("error", () => response.destroy());
    stream.pipe(response);
  };

  const server = http.createServer((request, response) => {
    if (request.method !== "GET" && request.method !== "HEAD") {
      sendText(response, 405, "Method Not Allowed", { allow: "GET, HEAD" });
      return;
    }
    if (!isLoopbackHost(request.headers.host, expectedPort)) {
      sendText(response, 403, "Forbidden Host");
      return;
    }
    const requestPath = parseAssetRequest(request.url ?? "");
    if (requestPath === null) {
      sendText(response, 400, "Bad Request");
      return;
    }
    if (requestPath === "/") {
      sendHtml(request, response);
      return;
    }
    if (requestPath === "/bundle.js") {
      sendFile(request, response, "/bundle.js", { path: realBundlePath, size: bundleStat.size, contentType: "text/javascript; charset=utf-8" });
      return;
    }
    if (requestPath === "/metrics") {
      sendMetrics(request, response);
      return;
    }
    if (workerBundle !== null && requestPath === workerBundle.route) {
      // A URL-loaded Worker uses the CSP on its own script response.
      sendFile(request, response, workerBundle.route, workerBundle, { "content-security-policy": cspHeader });
      return;
    }
    const asset = assetRoutes.get(requestPath);
    if (asset === undefined) {
      sendText(response, 404, "Not Found");
      return;
    }
    sendFile(request, response, requestPath, asset);
  });
  server.on("listening", () => {
    expectedPort = server.address().port;
  });
  activeServers.add(server);
  server.on("close", () => activeServers.delete(server));

  return {
    server,
    assetCount: lockedAssets.size,
    storageRoutes,
    routes: workerBundle === null
      ? Array.from(assetRoutes.keys())
      : [...assetRoutes.keys(), workerBundle.route],
    workerBundle,
    workerRoute: workerBundle === null ? null : workerBundle.route,
    cspMode,
    cspWarning,
    legacySdkEval,
    hostMode,
    metrics: () => Array.from(metrics.entries()).map(([requestPath, entry]) => ({ path: requestPath, count: entry.count, bytes: entry.bytes })),
    listen: (port = 0) =>
      new Promise((resolve, reject) => {
        const onError = (error) => reject(error);
        server.once("error", onError);
        server.listen(port, "127.0.0.1", () => {
          server.removeListener("error", onError);
          const address = server.address();
          resolve({ port: address.port, host: address.address, url: `http://127.0.0.1:${address.port}/` });
        });
      }),
    close: () =>
      new Promise((resolve, reject) => {
        if (!server.listening) {
          resolve();
          return;
        }
        server.closeAllConnections?.();
        server.close((error) => (error ? reject(error) : resolve()));
      }),
  };
}

export function parseArguments(argv) {
  if (argv.length === 0) {
    return { mode: "help" };
  }
  let serve = false;
  let port = null;
  let legacySdkEval = false;
  let hostMode = null;
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];
    if (argument === "--serve") {
      serve = true;
    } else if (argument === "--legacy-sdk-eval") {
      legacySdkEval = true;
    } else if (argument === "--host-mode") {
      const value = argv[index + 1];
      if (value === undefined) {
        return { mode: "error", message: `--host-mode requires one of: ${HOST_MODES.join(", ")}` };
      }
      if (!HOST_MODES.includes(value)) {
        return { mode: "error", message: `--host-mode must be one of: ${HOST_MODES.join(", ")} (got: ${value})` };
      }
      hostMode = value;
      index += 1;
    } else if (argument === "--port") {
      const value = argv[index + 1];
      if (value === undefined || !/^\d+$/.test(value)) {
        return { mode: "error", message: "--port requires an integer" };
      }
      port = Number(value);
      index += 1;
    } else if (argument === "--help" || argument === "-h") {
      return { mode: "help" };
    } else {
      return { mode: "error", message: `unknown argument: ${argument}` };
    }
  }
  if (!serve) {
    return { mode: "help" };
  }
  if (port === null) {
    return { mode: "error", message: "--serve requires an explicit --port (use 0 for a random loopback port)" };
  }
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    return { mode: "error", message: "port must be between 0 and 65535" };
  }
  const serveArguments = { mode: "serve", port };
  if (legacySdkEval) {
    serveArguments.legacySdkEval = true;
  }
  if (hostMode !== null) {
    serveArguments.hostMode = hostMode;
  }
  return serveArguments;
}

export async function runCli(argv) {
  const parsed = parseArguments(argv);
  if (parsed.mode !== "serve") {
    const output = parsed.mode === "help" ? helpText : `${parsed.message}\n\n${helpText}`;
    (parsed.mode === "help" ? process.stdout : process.stderr).write(`${output}\n`);
    return parsed.mode === "help" ? 0 : 2;
  }
  const fixture = createFixtureServer({ legacySdkEval: parsed.legacySdkEval === true, hostMode: parsed.hostMode ?? "legacy" });
  const address = await fixture.listen(parsed.port);
  process.stdout.write(`${JSON.stringify({ url: address.url, port: address.port, host: address.host, pid: process.pid, pluginName: PLUGIN_NAME, assetCount: fixture.assetCount, workerBundle: fixture.workerBundle === null ? null : { route: fixture.workerBundle.route, bytes: fixture.workerBundle.size, sha256: fixture.workerBundle.sha256 }, cspMode: fixture.cspMode, cspWarning: fixture.cspWarning, hostMode: fixture.hostMode })}\n`);
  const shutdown = () => {
    fixture.close().then(
      () => process.exit(0),
      () => process.exit(1),
    );
  };
  process.once("SIGINT", shutdown);
  process.once("SIGTERM", shutdown);
  return null;
}

const mockHostHtmlTemplate = String.raw`<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>Typst plugin fixture (mock host)</title>
<style>
  :root { --b3-graph-doc-point: #262626; --b3-theme-error: #d32f2f; --b3-theme-background: #ffffff; --b3-theme-on-background: #1f1f1f; }
  html, body { background: var(--b3-theme-background); color: var(--b3-theme-on-background); font-family: "Segoe UI", Arial, sans-serif; margin: 0; }
  body { padding: 24px; }
  .fixture-banner { padding: 8px 12px; border: 1px solid #d0a000; background: #fff8d6; margin-bottom: 16px; }
  .fixture-doc { border: 1px solid #d9d9d9; padding: 8px; }
  .protyle-wysiwyg { font-size: 16px; line-height: 26px; }
  .protyle-wysiwyg div.render-node[data-type="NodeMathBlock"] { min-height: 62px; padding: 4px; line-height: 26px; box-sizing: border-box; }
  .protyle-wysiwyg div.render-node[data-type="NodeMathBlock"] > .protyle-wysiwyg__embed { padding: 4px; line-height: 26px; }
  .protyle-wysiwyg span[data-type="inline-math"] { display: inline-block; }
  .fixture-case { margin: 4px 0; }
  .fixture-label { color: #666; font-size: 12px; }
</style>
</head>
<body>
<div class="fixture-banner">Synthetic mock host for local fixture testing only. This page is not SiYuan; it does not execute host documents or user source.</div>
<div class="fixture-banner fixture-csp" data-fixture-csp-mode="__CSP_MODE__">CSP mode: __CSP_MODE__. __CSP_WARNING__</div>
<div class="fixture-banner fixture-host-mode" data-fixture-host-mode="__HOST_MODE__">Host mode: __HOST_MODE__. Fixed loopback fixture shape; not a SiYuan compatibility claim.</div>
<div id="fixture-topbar"></div>
<div class="fixture-doc">
  <div class="protyle" data-protyle-id="fixture-protyle">
    <div class="protyle-content">
      <div class="protyle-wysiwyg" id="fixture-wysiwyg" data-doc-id="fixture-doc"></div>
    </div>
  </div>
</div>
<div class="fixture-label">API on window.__pluginFixture.api: addCases(), summary(), editCase(id, preset), enableAllTypst(flag), unload(); registry hostMode also exposes canRenderRegisteredCases() and renderRegisteredCases().</div>
<script>
(function () {
  "use strict";
  const SOURCE_PRESETS = {
    "block-a-b": "\\t{a + b}",
    "block-a-b-alt": "\\t{a - b}",
    "block-riemann": "\\t{f \" Riemann 可积\" arrow.r.double f \" Lebesgue 可积\",}",
    "block-riemann-alt": "\\t{f \" Riemann 可积\" arrow.r.double g}",
    "block-mat": "\\t{mat(1, 2; 3, 4)}",
    "block-raw": "\\traw{Hello, *raw* Typst!}",
    "block-error": "\\t{mat(1, 2; 3, 4}",
    "inline-a-b": "\\t{a + b}",
    "inline-a-b-alt": "\\t{a - b}",
    "plain-a-b": "a + b",
    "plain-inline": "c + d"
  };
  const CASE_DEFINITIONS = [
    { caseId: "block-a-b", kind: "block", presets: ["block-a-b", "block-a-b-alt", "plain-a-b"] },
    { caseId: "block-riemann", kind: "block", presets: ["block-riemann", "block-riemann-alt"] },
    { caseId: "inline-a-b", kind: "inline", presets: ["inline-a-b", "inline-a-b-alt", "plain-inline"] },
    { caseId: "block-mat", kind: "block", presets: ["block-mat"] },
    { caseId: "block-raw", kind: "block", presets: ["block-raw"] },
    { caseId: "block-error", kind: "block", presets: ["block-error", "block-a-b"] },
    { caseId: "block-duplicate", kind: "block", presets: ["block-a-b", "block-a-b-alt"], duplicate: true }
  ];
  const fixture = {
    mockHost: true,
    note: "Synthetic mock host: not SiYuan; only the declared siyuan and url modules are mocked.",
    hostMode: "__HOST_MODE__",
    cspMode: "__CSP_MODE__",
    cspWarning: "__CSP_WARNING__",
    ready: false,
    readyAt: null,
    unloaded: false,
    errors: [],
    cases: [],
    edits: [],
    plugin: null,
    renderers: null,
    events: null,
    registryTrace: { canRenderCalls: 0, canRender: null, canRenderCount: 0, renderCalls: 0, render: null, renderedCount: 0, failedCount: 0, inlineBoundaryCalls: 0, nodeCount: 0 },
    api: null
  };
  const renderers = new Map();
  const eventCounts = new Map();
  const eventLog = [];
  const savedData = new Map();
  const wysiwyg = document.getElementById("fixture-wysiwyg");
  const protyle = {
    id: "fixture-protyle",
    contentElement: wysiwyg,
    wysiwyg: { element: wysiwyg, background: { element: document.body } },
    block: { id: "fixture-doc" }
  };

  function pushError(scope, error) {
    const message = error && error.message ? error.message : String(error);
    fixture.errors.push(scope + ": " + message.slice(0, 200));
  }

  function registryPhaseReady() {
    if (fixture.hostMode !== "registry") {
      return true;
    }
    if (fixture.ready !== true || fixture.readyAt === null) {
      return false;
    }
    return Date.now() - fixture.readyAt >= 1600;
  }

  function assertRegistryPhase(apiName) {
    if (fixture.hostMode !== "registry") {
      throw new Error(apiName + " is only available when the fixture hostMode is registry");
    }
    if (fixture.ready !== true || fixture.readyAt === null) {
      throw new Error(apiName + " requires the plugin onload to complete first");
    }
    const elapsed = Date.now() - fixture.readyAt;
    if (elapsed < 1600) {
      throw new Error(apiName + " must wait for the fixture fallback scan phase (>=1600ms after ready); elapsed=" + elapsed + "ms; poll summary().registryPhaseReady first");
    }
  }

  function countEvent(name) {
    eventCounts.set(name, (eventCounts.get(name) || 0) + 1);
    eventLog.push(name);
    if (eventLog.length > 200) {
      eventLog.shift();
    }
  }

  class FixtureEventBus {
    constructor() {
      this.handlers = new Map();
    }
    on(name, handler) {
      countEvent("on:" + name);
      const list = this.handlers.get(name) || [];
      list.push(handler);
      this.handlers.set(name, list);
      return this;
    }
    off(name, handler) {
      countEvent("off:" + name);
      const list = this.handlers.get(name) || [];
      this.handlers.set(name, list.filter((candidate) => candidate !== handler));
      return this;
    }
    emit(name, event) {
      countEvent("emit:" + name);
      const list = this.handlers.get(name) || [];
      list.slice().forEach((handler) => {
        try {
          handler(event);
        } catch (error) {
          pushError("event:" + name, error);
        }
      });
      return this;
    }
  }

  class FixturePlugin {
    constructor(options) {
      this.name = options && options.name ? options.name : "siyuan-typst-math";
      this.eventBus = new FixtureEventBus();
      this.setting = undefined;
    }
    loadData(key) {
      if (key === "settings.json") {
        return Promise.resolve({ mode: "katex-first" });
      }
      return Promise.resolve(null);
    }
    saveData(key, value) {
      savedData.set(key, value);
      return Promise.resolve();
    }
    addTopBar(options) {
      const button = document.createElement("button");
      button.type = "button";
      button.setAttribute("contenteditable", "false");
      button.setAttribute("data-fixture-control", "top-bar");
      button.textContent = options && options.title ? options.title : "fixture action";
      (document.getElementById("fixture-topbar") || document.body).appendChild(button);
      return button;
    }
  }

  class FixturePluginRegistry extends FixturePlugin {
    registerMathRenderer(name, renderer) {
      renderers.set(name, renderer);
      return true;
    }
    unregisterMathRenderer(name) {
      return renderers.delete(name);
    }
  }

  const FixturePluginClass = fixture.hostMode === "stock" ? FixturePlugin : FixturePluginRegistry;

  class FixtureSetting {
    constructor(options) {
      this.options = options || {};
      this.items = [];
    }
    addItem(item) {
      this.items.push(item);
      return this;
    }
  }

  const siyuanModule = { Plugin: FixturePluginClass, Setting: FixtureSetting };
  const urlModule = {
    pathToFileURL(input) {
      const normalized = String(input).replace(/\\/g, "/");
      const encoded = normalized.split("/").map((segment) => encodeURIComponent(segment)).join("/");
      return new URL("file://" + (encoded.startsWith("/") ? "" : "/") + encoded);
    },
    fileURLToPath(input) {
      const parsed = new URL(String(input));
      if (parsed.protocol !== "file:") {
        throw new TypeError("fixture url mock only converts file: URLs");
      }
      return decodeURIComponent(parsed.pathname);
    }
  };
  window.module = { exports: {} };
  window.exports = window.module.exports;
  window.require = function requireFixture(name) {
    if (name === "siyuan") {
      return siyuanModule;
    }
    if (name === "url") {
      return urlModule;
    }
    throw new Error("fixture mock require denied: " + name);
  };

  function hashText(text) {
    let hash = 0x811c9dc5;
    for (let index = 0; index < text.length; index += 1) {
      hash ^= text.charCodeAt(index);
      hash = Math.imul(hash, 0x01000193) >>> 0;
    }
    return hash.toString(16).padStart(8, "0");
  }

  function roundValue(value) {
    return Math.round(value * 100) / 100;
  }

  function measure(element) {
    const rect = element.getBoundingClientRect();
    return { x: roundValue(rect.x), y: roundValue(rect.y), width: roundValue(rect.width), height: roundValue(rect.height), top: roundValue(rect.top), bottom: roundValue(rect.bottom) };
  }

  function readStyle(element, names) {
    const computed = window.getComputedStyle(element);
    const result = {};
    names.forEach((name) => {
      result[name] = computed.getPropertyValue(name);
    });
    return result;
  }

  function createBlockNode(nodeId, source) {
    const node = document.createElement("div");
    node.setAttribute("class", "render-node fixture-case");
    node.setAttribute("data-type", "NodeMathBlock");
    node.setAttribute("data-subtype", "math");
    node.setAttribute("data-node-id", nodeId);
    node.setAttribute("data-content", source);
    const frame = document.createElement("div");
    frame.setAttribute("class", "protyle-wysiwyg__embed");
    const placeholder = document.createElement("span");
    placeholder.setAttribute("class", "katex");
    placeholder.textContent = "placeholder";
    frame.appendChild(placeholder);
    node.appendChild(frame);
    return node;
  }

  function createInlineNode(nodeId, source) {
    const node = document.createElement("span");
    node.setAttribute("data-type", "inline-math");
    node.setAttribute("data-subtype", "inlineMath");
    node.setAttribute("data-node-id", nodeId);
    node.setAttribute("data-content", source);
    const placeholder = document.createElement("span");
    placeholder.setAttribute("class", "katex");
    placeholder.textContent = "x";
    node.appendChild(placeholder);
    return node;
  }

  function appendCase(definition) {
    const entry = { caseId: definition.caseId, kind: definition.kind, presets: definition.presets.slice(), nodeIds: [] };
    const source = SOURCE_PRESETS[definition.presets[0]];
    if (definition.kind === "inline") {
      const paragraph = document.createElement("div");
      paragraph.setAttribute("class", "p fixture-case");
      paragraph.setAttribute("data-type", "NodeParagraph");
      const label = document.createElement("span");
      label.textContent = "inline: ";
      const nodeId = "fixture-case-" + definition.caseId;
      paragraph.appendChild(label);
      paragraph.appendChild(createInlineNode(nodeId, source));
      wysiwyg.appendChild(paragraph);
      entry.nodeIds.push(nodeId);
      return entry;
    }
    const count = definition.duplicate ? 2 : 1;
    for (let index = 1; index <= count; index += 1) {
      const nodeId = count === 1 ? "fixture-case-" + definition.caseId : "fixture-case-" + definition.caseId + "-" + index;
      wysiwyg.appendChild(createBlockNode(nodeId, source));
      entry.nodeIds.push(nodeId);
    }
    return entry;
  }

  function addCases() {
    if (!fixture.ready) {
      throw new Error("plugin onload has not completed");
    }
    if (fixture.hostMode === "registry") {
      assertRegistryPhase("addCases");
    }
    if (fixture.cases.length > 0) {
      return { cases: fixture.cases.map((entry) => entry.caseId), nodes: fixture.cases.reduce((total, entry) => total + entry.nodeIds.length, 0), already: true, hostMode: fixture.hostMode, observed: fixture.hostMode !== "registry" };
    }
    fixture.cases = CASE_DEFINITIONS.map(appendCase);
    const observed = fixture.hostMode !== "registry";
    if (observed) {
      fixture.events.emit("loaded-protyle-static", { detail: { protyle } });
    }
    return { cases: fixture.cases.map((entry) => entry.caseId), nodes: fixture.cases.reduce((total, entry) => total + entry.nodeIds.length, 0), already: false, hostMode: fixture.hostMode, observed: observed };
  }

  function summarizeSvg(svg) {
    let bbox;
    try {
      const box = svg.getBBox();
      bbox = { x: box.x, y: box.y, width: box.width, height: box.height };
    } catch (error) {
      bbox = { error: String(error && error.message ? error.message : error).slice(0, 120) };
    }
    const firstChild = svg.firstElementChild;
    return {
      viewBox: svg.getAttribute("viewBox"),
      width: svg.getAttribute("width"),
      height: svg.getAttribute("height"),
      dataWidth: svg.getAttribute("data-width"),
      dataHeight: svg.getAttribute("data-height"),
      style: svg.getAttribute("style"),
      diagnostic: svg.getAttribute("data-typst-diagnostic"),
      rect: measure(svg),
      bbox: bbox,
      firstChildTag: firstChild ? firstChild.tagName.toLowerCase() : null,
      themeApplied: firstChild && firstChild.getAttribute ? firstChild.getAttribute("data-typst-theme") : null
    };
  }

  function summarizeDiagnostic(element) {
    const text = element.textContent || "";
    return { status: element.getAttribute("data-typst-diagnostic"), entries: element.children.length, textLength: text.length, textPreview: text.slice(0, 120) };
  }

  function scanShadow(shadowRoot, found) {
    const visit = (root, depth) => {
      if (!root || depth > 5) {
        return;
      }
      Array.from(root.children || []).forEach((child) => {
        if (found.tags.length < 24) {
          found.tags.push(child.tagName.toLowerCase());
        }
        if (child.tagName === "svg") {
          found.svgs.push(summarizeSvg(child));
        }
        if (child.hasAttribute && child.hasAttribute("data-typst-diagnostic")) {
          found.diagnostics.push(summarizeDiagnostic(child));
        }
        if (child.shadowRoot) {
          visit(child.shadowRoot, depth + 1);
        }
        visit(child, depth + 1);
      });
    };
    visit(shadowRoot, 0);
  }

  function summarizeNode(element) {
    const frame = element.firstElementChild;
    const shadowHost = element.tagName === "DIV" ? frame && frame.firstElementChild : frame;
    const shadowRoot = shadowHost && shadowHost.shadowRoot ? shadowHost.shadowRoot : null;
    const found = { tags: [], svgs: [], diagnostics: [] };
    if (shadowRoot) {
      scanShadow(shadowRoot, found);
    }
    const content = element.getAttribute("data-content") || "";
    const renderKey = element.getAttribute("data-render-typst") || "";
    return {
      nodeId: element.getAttribute("data-node-id"),
      layout: element.getAttribute("data-typst-layout"),
      renderKey: { present: renderKey.length > 0, length: renderKey.length, hash: hashText(renderKey) },
      contentLength: content.length,
      typstPrefixed: content.indexOf("\\t") === 0,
      classTokens: element.firstElementChild ? String(element.firstElementChild.className || "").split(/\s+/).filter(Boolean) : [],
      rootRect: measure(element),
      frameRect: frame ? measure(frame) : null,
      frameStyle: frame ? readStyle(frame, ["min-height", "padding", "margin", "line-height", "display", "align-items", "box-sizing"]) : null,
      shadow: { present: shadowRoot !== null, tags: found.tags, svgs: found.svgs, diagnostics: found.diagnostics }
    };
  }

  function summarizeCase(entry) {
    const nodes = entry.nodeIds
      .map((nodeId) => document.querySelector('[data-node-id="' + nodeId + '"]'))
      .filter((node) => node !== null);
    return { caseId: entry.caseId, kind: entry.kind, nodeCount: nodes.length, nodes: nodes.map(summarizeNode) };
  }

  function summary() {
    const modeApi = window.__typstNextRenderMode || null;
    const styleElement = document.getElementById("siyuan-typst-math-style");
    const assetUrls = performance.getEntriesByType("resource")
      .map((entry) => entry.name)
      .filter((name) => name.indexOf("/plugins/siyuan-typst-math/") >= 0);
    return {
      mockHost: true,
      note: fixture.note,
      hostMode: fixture.hostMode,
      cspMode: fixture.cspMode,
      cspWarning: fixture.cspWarning,
      ready: fixture.ready,
      readyAt: fixture.readyAt,
      registryPhaseReady: registryPhaseReady(),
      unloaded: fixture.unloaded,
      trace: {
        hostMode: fixture.hostMode,
        registry: fixture.registryTrace,
        canRender: fixture.registryTrace.canRender,
        render: fixture.registryTrace.render,
        inlineBoundaryCalls: fixture.registryTrace.inlineBoundaryCalls
      },
      pluginName: fixture.plugin ? fixture.plugin.name : null,
      errors: fixture.errors.slice(-20),
      rendererNames: Array.from(renderers.keys()),
      eventCounts: Array.from(eventCounts.entries()).sort().map(([name, count]) => ({ name: name, count: count })),
      eventLog: eventLog.slice(-40),
      renderMode: modeApi ? modeApi.get() : null,
      modeApiPresent: Boolean(modeApi),
      stylePresent: Boolean(styleElement),
      settingPresent: Boolean(fixture.plugin && fixture.plugin.setting),
      caseCount: fixture.cases.length,
      cases: fixture.cases.map(summarizeCase),
      container: { rect: measure(wysiwyg), customTypstMath: wysiwyg.getAttribute("custom-typstmath"), dataTypstMath: wysiwyg.getAttribute("data-typst-math") },
      assetRequestUrls: assetUrls
    };
  }

  function editCase(caseId, preset) {
    const entry = fixture.cases.find((candidate) => candidate.caseId === caseId);
    if (!entry) {
      throw new Error("unknown fixture case: " + caseId);
    }
    if (entry.presets.indexOf(preset) < 0) {
      throw new Error("preset is not allowed for case: " + preset);
    }
    const source = SOURCE_PRESETS[preset];
    entry.nodeIds.forEach((nodeId) => {
      const node = document.querySelector('[data-node-id="' + nodeId + '"]');
      if (node) {
        node.setAttribute("data-content", source);
      }
    });
    fixture.edits.push({ caseId: caseId, preset: preset, contentLength: source.length });
    return { caseId: caseId, preset: preset, contentLength: source.length, editedNodes: entry.nodeIds.length, explicitRenderRequired: fixture.hostMode === "registry" };
  }

  function enableAllTypst(flag) {
    if (flag === false) {
      wysiwyg.removeAttribute("custom-typstmath");
    } else {
      wysiwyg.setAttribute("custom-typstmath", "1");
    }
    const observed = fixture.hostMode !== "registry";
    if (observed && fixture.events) {
      fixture.events.emit("loaded-protyle-static", { detail: { protyle } });
    }
    return { customTypstMath: wysiwyg.getAttribute("custom-typstmath"), hostMode: fixture.hostMode, observed: observed, explicitRenderRequired: !observed };
  }

  function requireRegistryCases(apiName) {
    if (fixture.hostMode !== "registry") {
      throw new Error(apiName + " is only available when the fixture hostMode is registry");
    }
    assertRegistryPhase(apiName);
    if (fixture.cases.length === 0) {
      throw new Error(apiName + " requires addCases() to run first");
    }
  }

  function requireRegisteredRenderer(apiName) {
    if (fixture.plugin === null) {
      throw new Error(apiName + " requires a constructed plugin");
    }
    const renderer = renderers.get(fixture.plugin.name);
    if (renderer === undefined || renderer === null || typeof renderer.canRender !== "function" || typeof renderer.render !== "function") {
      throw new Error(apiName + " found no registered renderer for: " + fixture.plugin.name);
    }
    return renderer;
  }

  function caseNode(nodeId) {
    return document.querySelector('[data-node-id="' + nodeId + '"]');
  }

  function errorMessage(error) {
    return error && error.message ? String(error.message).slice(0, 200) : String(error).slice(0, 200);
  }

  function canRenderRegisteredCases() {
    requireRegistryCases("canRenderRegisteredCases");
    const renderer = requireRegisteredRenderer("canRenderRegisteredCases");
    const results = [];
    fixture.cases.forEach((entry) => {
      entry.nodeIds.forEach((nodeId) => {
        const element = caseNode(nodeId);
        const row = { caseId: entry.caseId, nodeId: nodeId, present: element !== null, elementType: element === null ? null : element.tagName.toLowerCase(), canRender: null, ok: false };
        if (element === null) {
          row.error = "node is missing from the fixture DOM";
          results.push(row);
          return;
        }
        try {
          row.canRender = Boolean(renderer.canRender({ element: element }));
          row.ok = true;
        } catch (error) {
          row.error = errorMessage(error);
        }
        results.push(row);
      });
    });
    fixture.registryTrace.canRenderCalls += 1;
    fixture.registryTrace.nodeCount = results.length;
    fixture.registryTrace.canRenderCount = results.filter((row) => row.canRender === true).length;
    fixture.registryTrace.canRender = results;
    return results;
  }

  async function renderRegisteredCases() {
    requireRegistryCases("renderRegisteredCases");
    const renderer = requireRegisteredRenderer("renderRegisteredCases");
    const results = [];
    let inlineBoundaryCalls = 0;
    for (const entry of fixture.cases) {
      for (const nodeId of entry.nodeIds) {
        const element = caseNode(nodeId);
        const row = { caseId: entry.caseId, nodeId: nodeId, present: element !== null, elementType: element === null ? null : element.tagName.toLowerCase(), renderResult: false, inlineBoundaries: 0, ok: false };
        if (element === null) {
          row.error = "node is missing from the fixture DOM";
          results.push(row);
          continue;
        }
        let boundaries = 0;
        try {
          const rendered = await renderer.render({
            element: element,
            applyInlineMathBoundaries: () => {
              boundaries += 1;
              inlineBoundaryCalls += 1;
            },
          });
          row.renderResult = Boolean(rendered);
          row.inlineBoundaries = boundaries;
          row.ok = true;
        } catch (error) {
          row.inlineBoundaries = boundaries;
          row.error = errorMessage(error);
        }
        results.push(row);
      }
    }
    const renderedCount = results.filter((row) => row.renderResult === true).length;
    fixture.registryTrace.renderCalls += 1;
    fixture.registryTrace.nodeCount = results.length;
    fixture.registryTrace.render = results;
    fixture.registryTrace.renderedCount = renderedCount;
    fixture.registryTrace.failedCount = results.length - renderedCount;
    fixture.registryTrace.inlineBoundaryCalls = inlineBoundaryCalls;
    const ok = results.length > 0 && results.every((row) => row.ok === true && row.renderResult === true);
    fixture.registryTrace.ok = ok;
    return ok;
  }

  function unload() {
    if (fixture.plugin === null) {
      throw new Error("plugin was not constructed");
    }
    if (fixture.unloaded) {
      return { unloaded: true, alreadyUnloaded: true, stylePresent: Boolean(document.getElementById("siyuan-typst-math-style")), modeApiPresent: Boolean(window.__typstNextRenderMode) };
    }
    try {
      fixture.plugin.onunload();
    } catch (error) {
      pushError("unload", error);
    }
    fixture.unloaded = true;
    return {
      unloaded: true,
      stylePresent: Boolean(document.getElementById("siyuan-typst-math-style")),
      modeApiPresent: Boolean(window.__typstNextRenderMode),
      rendererNames: Array.from(renderers.keys()),
      eventCounts: Array.from(eventCounts.entries()).sort().map(([name, count]) => ({ name: name, count: count }))
    };
  }

  fixture.renderers = renderers;
  fixture.api = { addCases: addCases, summary: summary, editCase: editCase, enableAllTypst: enableAllTypst, unload: unload, canRenderRegisteredCases: canRenderRegisteredCases, renderRegisteredCases: renderRegisteredCases };
  window.__pluginFixture = fixture;
  window.addEventListener("error", (event) => pushError("window-error", event.error || event.message));
  window.addEventListener("unhandledrejection", (event) => pushError("unhandled-rejection", event.reason));

  async function boot() {
    try {
      const exported = window.module.exports;
      const PluginClass = exported && exported.default ? exported.default : exported;
      if (typeof PluginClass !== "function") {
        throw new Error("built bundle did not expose a plugin class");
      }
      const plugin = new PluginClass({ name: "siyuan-typst-math" });
      fixture.plugin = plugin;
      fixture.events = plugin.eventBus;
      await plugin.onload();
      fixture.ready = true;
      fixture.readyAt = Date.now();
    } catch (error) {
      pushError("boot", error);
    }
  }

  window.__fixtureBoot = boot;
})();
</script>
<script src="/bundle.js"></script>
<script>
window.__fixtureBoot();
</script>
</body>
</html>`;

export function renderMockHostHtml(cspMode, hostMode = "legacy") {
  const warning = cspWarnings[cspMode];
  if (warning === undefined) {
    throw new Error(`unknown CSP mode: ${cspMode}`);
  }
  if (typeof hostMode !== "string" || !HOST_MODES.includes(hostMode)) {
    throw new Error(`unknown host mode: ${String(hostMode)}`);
  }
  return mockHostHtmlTemplate
    .split("__CSP_MODE__").join(cspMode)
    .split("__CSP_WARNING__").join(warning)
    .split("__HOST_MODE__").join(hostMode);
}

export const mockHostHtml = renderMockHostHtml("strict");

const directRun = process.argv[1] !== undefined && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;
if (directRun) {
  runCli(process.argv.slice(2)).then(
    (exitCode) => {
      if (exitCode !== null) {
        process.exitCode = exitCode;
      }
    },
    (error) => {
      process.stderr.write(`${error instanceof Error ? error.stack : String(error)}\n`);
      process.exitCode = 1;
    },
  );
}
