import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import vm from "node:vm";
import { createHash } from "node:crypto";
import { brotliCompressSync, gzipSync } from "node:zlib";
import { transportPathFor } from "../../src/typst/asset-storage.ts";
import { evaluateHttpMetrics, summarizeRequestPaths } from "../../scripts/test/host-adapter-smoke.mjs";
import {
  activeServerCount,
  contentSecurityPolicy,
  createFixtureServer,
  helpText,
  HOST_MODES,
  loadLockedAssets,
  loadWorkerBundle,
  mockHostHtml,
  parseArguments,
  renderMockHostHtml,
  runCli,
  PLUGIN_NAME,
  WORKER_BUNDLE_NAME,
} from "../../scripts/test/plugin-fixture-server.mjs";

const fixturePrefix = "typst-plugin-fixture-";

function createFixtureRoot(options = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), fixturePrefix));
  for (const directory of ["dist", "scripts", "public/fonts", "public/wasm"]) {
    fs.mkdirSync(path.join(root, directory), { recursive: true });
  }
  const bundle = Buffer.from("globalThis.__fixtureBundle = true;\n", "utf8");
  const font = Buffer.from("FIXTURE-FONT-BYTES", "utf8");
  const wasm = Buffer.from([0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00]);
  fs.writeFileSync(path.join(root, "dist", "index.js"), bundle);
  fs.writeFileSync(path.join(root, "public", "fonts", "fixture-font.ttf"), font);
  fs.writeFileSync(path.join(root, "public", "wasm", "fixture.wasm"), wasm);
  fs.writeFileSync(path.join(root, "public", "secret.txt"), "NOT-WHITELISTED");
  const assets = options.assets ?? [
    { path: "fonts/fixture-font.ttf", size: font.length, sha256: "0".repeat(64) },
    { path: "wasm/fixture.wasm", size: wasm.length, sha256: "1".repeat(64) },
  ];
  fs.writeFileSync(path.join(root, "scripts", "assets-lock.json"), JSON.stringify({ schemaVersion: 1, assets }));
  return { root, bundle, font, wasm, assets, lockPath: path.join(root, "scripts", "assets-lock.json") };
}

function removeFixtureRoot(root) {
  const resolved = path.resolve(root);
  const temporaryRoot = path.resolve(os.tmpdir()) + path.sep;
  if (!resolved.startsWith(temporaryRoot) || !path.basename(resolved).startsWith(fixturePrefix)) {
    throw new Error(`refusing to remove unexpected path: ${resolved}`);
  }
  fs.rmSync(resolved, { recursive: true, force: true });
}

function writeWorkerBundle(root, bytes, directory = "dist") {
  const workerDirectory = path.join(root, directory);
  fs.mkdirSync(workerDirectory, { recursive: true });
  fs.writeFileSync(path.join(workerDirectory, WORKER_BUNDLE_NAME), bytes);
  return path.join(workerDirectory, WORKER_BUNDLE_NAME);
}

function request(address, options = {}) {
  const method = options.method ?? "GET";
  return new Promise((resolve, reject) => {
    const clientRequest = http.request(
      {
        host: "127.0.0.1",
        port: address.port,
        method,
        path: options.path ?? "/",
        headers: { host: options.host ?? `127.0.0.1:${address.port}` },
        agent: false,
      },
      (clientResponse) => {
        const chunks = [];
        clientResponse.on("data", (chunk) => chunks.push(chunk));
        clientResponse.on("end", () => {
          resolve({ status: clientResponse.statusCode, headers: clientResponse.headers, body: Buffer.concat(chunks) });
        });
      },
    );
    clientRequest.on("error", reject);
    clientRequest.end();
  });
}

async function withFixture(run, { workerBytes, ...serverOptions } = {}) {
  const fixtureRoot = createFixtureRoot();
  if (workerBytes !== undefined) writeWorkerBundle(fixtureRoot.root, workerBytes);
  const fixture = createFixtureServer({ repositoryRoot: fixtureRoot.root, ...serverOptions });
  const address = await fixture.listen(0);
  try {
    await run({ fixture, address, fixtureRoot });
  } finally {
    await fixture.close();
    removeFixtureRoot(fixtureRoot.root);
  }
}

function scriptSourceTokens(headers) {
  const policy = String(headers["content-security-policy"] || "");
  const directive = policy
    .split(";")
    .map((part) => part.trim())
    .find((part) => part.startsWith("script-src "));
  return directive ? directive.split(/\s+/).slice(1) : [];
}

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
      this.attributes = new Map();
      this.className = "";
      this.textContent = "";
      this.style = {};
    }
    setAttribute(name, value) {
      this.attributes.set(name, String(value));
      if (name === "class") {
        this.className = String(value);
      }
    }
    getAttribute(name) {
      return this.attributes.has(name) ? this.attributes.get(name) : null;
    }
    hasAttribute(name) {
      return this.attributes.has(name);
    }
    removeAttribute(name) {
      this.attributes.delete(name);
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

async function bootMockHost(html) {
  const dom = createMiniDom();
  const context = vm.createContext({
    window: dom.window,
    document: dom.document,
    performance: { getEntriesByType: () => [] },
    console: { log: () => {}, warn: () => {}, error: () => {} },
  });
  const scripts = inlineScriptsOf(html);
  assert.equal(scripts.length, 2);
  vm.runInContext(scripts[0], context);
  const PluginBase = dom.window.require("siyuan").Plugin;
  const pluginState = { registryApiType: null, loadedStatic: 0, canRender: [], render: [] };
  class FakePlugin extends PluginBase {
    async onload() {
      pluginState.registryApiType = typeof this.registerMathRenderer;
      if (typeof this.registerMathRenderer === "function") {
        this.registerMathRenderer("siyuan-typst-math", {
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

test("importing the fixture module does not start a server", async () => {
  assert.equal(activeServerCount(), 0);
  assert.equal(typeof mockHostHtml, "string");
  assert.match(helpText, /--serve --port 0/);
  assert.match(helpText, /typst-worker\.mjs/);
  assert.equal(parseArguments([]).mode, "help");
  assert.equal(parseArguments(["--help"]).mode, "help");
});

test("CLI parsing requires --serve and an explicit port", () => {
  assert.deepEqual(parseArguments(["--serve", "--port", "0"]), { mode: "serve", port: 0 });
  assert.deepEqual(parseArguments(["--serve", "--port", "0", "--legacy-sdk-eval"]), { mode: "serve", port: 0, legacySdkEval: true });
  assert.equal(parseArguments(["--serve"]).mode, "error");
  assert.equal(parseArguments(["--port", "0"]).mode, "help");
  assert.equal(parseArguments(["--serve", "--port", "not-a-number"]).mode, "error");
  assert.equal(parseArguments(["--serve", "--port", "70000"]).mode, "error");
  assert.equal(parseArguments(["--serve", "--port", "0", "--legacy-sdk-eval=true"]).mode, "error");
  assert.equal(parseArguments(["--unknown"]).mode, "error");
});

test("strict CSP is the default and never allows unsafe-eval", async () => {
  await withFixture(async ({ address, fixture }) => {
    assert.equal(fixture.cspMode, "strict");
    assert.match(fixture.cspWarning, /no unsafe-eval permission/);
    const page = await request(address, { path: "/" });
    assert.equal(page.status, 200);
    const tokens = scriptSourceTokens(page.headers);
    assert.ok(tokens.includes("'wasm-unsafe-eval'"));
    assert.equal(tokens.includes("'unsafe-eval'"), false);
    assert.match(String(page.headers["content-security-policy"]), /worker-src 'self'/);
    const html = page.body.toString("utf8");
    assert.match(html, /data-fixture-csp-mode="strict"/);
    assert.match(html, /cspMode: "strict"/);
    assert.equal(html.includes("__CSP_MODE__"), false);
    assert.equal(html.includes("__CSP_WARNING__"), false);
    const metrics = JSON.parse((await request(address, { path: "/metrics" })).body.toString("utf8"));
    assert.equal(metrics.cspMode, "strict");
    assert.match(metrics.cspWarning, /no unsafe-eval permission/);
  });
});

test("legacy SDK CSP opt-in adds unsafe-eval only to this loopback fixture", async () => {
  await withFixture(async ({ address, fixture }) => {
    assert.equal(fixture.cspMode, "legacy-sdk");
    assert.equal(fixture.legacySdkEval, true);
    const page = await request(address, { path: "/" });
    const tokens = scriptSourceTokens(page.headers);
    assert.ok(tokens.includes("'unsafe-eval'"));
    assert.ok(tokens.includes("'wasm-unsafe-eval'"));
    assert.match(String(page.headers["content-security-policy"]), /worker-src 'self'/);
    const html = page.body.toString("utf8");
    assert.match(html, /data-fixture-csp-mode="legacy-sdk"/);
    assert.match(html, /LOCAL COMPAT OPT-IN/);
    assert.match(html, /cspWarning: "LOCAL COMPAT OPT-IN/);
    const metrics = JSON.parse((await request(address, { path: "/metrics" })).body.toString("utf8"));
    assert.equal(metrics.cspMode, "legacy-sdk");
    assert.match(metrics.cspWarning, /unsafe-eval/);
    const font = await request(address, { path: `/plugins/${PLUGIN_NAME}/fonts/fixture-font.ttf` });
    assert.equal(font.status, 200);
    assert.equal((await request(address, { path: "/", method: "POST" })).status, 405);
    assert.equal((await request(address, { path: "/package.json" })).status, 404);
    assert.equal((await request(address, { path: "/", host: "evil.example" })).status, 403);
  }, { legacySdkEval: true });
});

test("only HTML and the exact Worker route send the fixture CSP on GET and HEAD", async () => {
  const workerBytes = Buffer.from("export {};\n");
  const pluginPath = `/plugins/${PLUGIN_NAME}`;
  const workerPath = `${pluginPath}/${WORKER_BUNDLE_NAME}`;
  let strictPolicy;
  for (const options of [{ workerBytes }, { workerBytes, legacySdkEval: true }]) {
    await withFixture(async ({ address }) => {
      for (const method of ["GET", "HEAD"]) {
        const page = await request(address, { method, path: "/" });
        const worker = await request(address, { method, path: workerPath });
        assert.equal(page.status, 200);
        assert.equal(page.headers["content-type"], "text/html; charset=utf-8");
        assert.equal(worker.status, 200);
        assert.equal(worker.headers["content-type"], "text/javascript; charset=utf-8");
        const policy = page.headers["content-security-policy"];
        assert.equal(worker.headers["content-security-policy"], policy);
        if (!options.legacySdkEval) strictPolicy ??= policy;
        assert.equal(policy, options.legacySdkEval
          ? strictPolicy.replace("'wasm-unsafe-eval'", "'wasm-unsafe-eval' 'unsafe-eval'")
          : strictPolicy);
        const tokens = scriptSourceTokens(worker.headers);
        assert.ok(tokens.includes("'wasm-unsafe-eval'"));
        assert.equal(tokens.includes("'unsafe-eval'"), options.legacySdkEval === true);
        for (const [path, mime] of [
          [`${pluginPath}/fonts/fixture-font.ttf`, "application/octet-stream"],
          [`${pluginPath}/wasm/fixture.wasm`, "application/wasm"],
          ["/bundle.js", "text/javascript; charset=utf-8"],
        ]) {
          const response = await request(address, { method, path });
          assert.equal(response.status, 200);
          assert.equal(response.headers["content-type"], mime);
          assert.equal(response.headers["content-security-policy"], undefined, `${method} ${path}`);
        }
      }
    }, options);
  }
});

test("legacySdkEval option and CSP modes are strictly validated", () => {
  const fixtureRoot = createFixtureRoot();
  try {
    assert.throws(() => createFixtureServer({ repositoryRoot: fixtureRoot.root, legacySdkEval: "true" }), /boolean/);
    assert.throws(() => renderMockHostHtml("unsafe"), /unknown CSP mode/);
    assert.match(contentSecurityPolicy("strict"), /script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval';/);
    assert.match(contentSecurityPolicy("legacy-sdk"), /script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval' 'unsafe-eval';/);
  } finally {
    removeFixtureRoot(fixtureRoot.root);
  }
});

test("CLI help and argument errors do not start a server", async () => {
  const originalStdoutWrite = process.stdout.write;
  const originalStderrWrite = process.stderr.write;
  let stdout = "";
  let stderr = "";
  process.stdout.write = (chunk) => {
    stdout += String(chunk);
    return true;
  };
  process.stderr.write = (chunk) => {
    stderr += String(chunk);
    return true;
  };
  try {
    assert.equal(await runCli([]), 0);
    assert.equal(await runCli(["--serve"]), 2);
  } finally {
    process.stdout.write = originalStdoutWrite;
    process.stderr.write = originalStderrWrite;
  }
  assert.match(stdout, /--serve --port 0/);
  assert.match(stderr, /requires an explicit --port/);
  assert.equal(activeServerCount(), 0);
});

test("HTML page is a declared mock host without external resources", async () => {
  await withFixture(async ({ address }) => {
    const response = await request(address, { path: "/" });
    assert.equal(response.status, 200);
    assert.match(String(response.headers["content-type"]), /^text\/html/);
    const html = response.body.toString("utf8");
    assert.equal(html.includes('http://'), false);
    assert.equal(html.includes('https://'), false);
    assert.equal(html.includes("innerHTML"), false);
    assert.equal(html.includes("eval("), false);
    assert.equal(html.includes("new Function"), false);
    assert.match(html, /<script src="\/bundle\.js"><\/script>/);
    assert.match(html, /This page is not SiYuan/);
    assert.match(html, /window\.require = function requireFixture/);
    assert.match(html, /fixture mock require denied/);
    assert.match(html, /class FixturePlugin/);
    assert.match(html, /class FixtureSetting/);
    assert.match(html, /registerMathRenderer/);
    assert.match(html, /unregisterMathRenderer/);
    assert.match(html, /addTopBar/);
    assert.match(html, /contenteditable", "false"/);
    assert.match(html, /window\.__pluginFixture = fixture/);
    assert.match(html, /node\.setAttribute\("data-content", source\)/);
    assert.match(html, /node\.setAttribute\("data-type", "NodeMathBlock"\)/);
    assert.match(html, /node\.setAttribute\("data-subtype", "math"\)/);
    assert.match(html, /node\.setAttribute\("data-type", "inline-math"\)/);
    assert.match(html, /min-height: 62px/);
    assert.match(html, /--b3-graph-doc-point/);
    assert.equal(html.includes("addCases();"), false);
    for (const caseId of ["block-a-b", "block-riemann", "inline-a-b", "block-mat", "block-raw", "block-error", "block-duplicate"]) {
      assert.ok(html.includes(`"${caseId}"`), `missing case ${caseId}`);
    }
    const scriptSources = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((match) => match[1]);
    assert.equal(scriptSources.length, 2);
    for (const source of scriptSources) {
      assert.doesNotThrow(() => new Function(source));
    }
    const externalScripts = [...html.matchAll(/<script src="([^"]+)"/g)].map((match) => match[1]);
    assert.deepEqual(externalScripts, ["/bundle.js"]);
  });
});

test("GET and HEAD serve the bundle bytes", async () => {
  await withFixture(async ({ address, fixtureRoot }) => {
    const getResponse = await request(address, { path: "/bundle.js" });
    assert.equal(getResponse.status, 200);
    assert.match(String(getResponse.headers["content-type"]), /javascript/);
    assert.deepEqual(getResponse.body, fixtureRoot.bundle);
    const headResponse = await request(address, { path: "/bundle.js", method: "HEAD" });
    assert.equal(headResponse.status, 200);
    assert.equal(headResponse.body.length, 0);
    assert.equal(Number(headResponse.headers["content-length"]), fixtureRoot.bundle.length);
  });
});

test("only GET and HEAD are accepted", async () => {
  await withFixture(async ({ address }) => {
    for (const method of ["POST", "PUT", "DELETE", "OPTIONS", "PATCH"]) {
      const response = await request(address, { path: "/", method });
      assert.equal(response.status, 405, method);
      assert.equal(response.headers.allow, "GET, HEAD");
    }
  });
});

test("unknown and non-whitelisted paths return 404", async () => {
  await withFixture(async ({ address }) => {
    const paths = [
      "/package.json",
      "/src/index.ts",
      "/secret.txt",
      "/plugins/siyuan-typst-math/fonts/",
      "/plugins/siyuan-typst-math/fonts/unknown.ttf",
      "/plugins/other-plugin/fonts/fixture-font.ttf",
    ];
    for (const requestPath of paths) {
      const response = await request(address, { path: requestPath });
      assert.equal(response.status, 404, requestPath);
    }
  });
});

test("traversal, encoded separators and absolute URLs are rejected", async () => {
  await withFixture(async ({ address }) => {
    const paths = [
      "/plugins/siyuan-typst-math/fonts/%2e%2e/package.json",
      "/plugins/siyuan-typst-math/fonts/..%2f..%2fpackage.json",
      "/%2e%2e/%2e%2e/package.json",
      "/..%5c..%5cpackage.json",
      "/plugins/siyuan-typst-math/fonts/%00fixture-font.ttf",
      "http://127.0.0.1/package.json",
      "//plugins/siyuan-typst-math/fonts/fixture-font.ttf",
    ];
    for (const requestPath of paths) {
      const response = await request(address, { path: requestPath });
      assert.equal(response.status === 200, false, requestPath);
    }
  });
});

test("non-loopback or wrong-port Host headers are rejected", async () => {
  await withFixture(async ({ address }) => {
    assert.equal((await request(address, { path: "/", host: "evil.example" })).status, 403);
    assert.equal((await request(address, { path: "/", host: `127.0.0.1:1` })).status, 403);
    assert.equal((await request(address, { path: "/", host: "127.0.0.1:" + address.port })).status, 200);
    assert.equal((await request(address, { path: "/", host: "localhost:" + address.port })).status, 200);
  });
});

test("locked fonts and wasm are served with explicit content types", async () => {
  await withFixture(async ({ address, fixtureRoot }) => {
    const font = await request(address, { path: `/plugins/${PLUGIN_NAME}/fonts/fixture-font.ttf` });
    assert.equal(font.status, 200);
    assert.equal(font.headers["content-type"], "application/octet-stream");
    assert.deepEqual(font.body, fixtureRoot.font);
    const wasm = await request(address, { path: `/plugins/${PLUGIN_NAME}/wasm/fixture.wasm` });
    assert.equal(wasm.status, 200);
    assert.equal(wasm.headers["content-type"], "application/wasm");
    assert.deepEqual(wasm.body, fixtureRoot.wasm);
  });
});

for (const codec of ["raw", "gzip", "br"]) {
  test(`built ${codec} fixture serves each logical asset and storage dependency exactly once`, async (t) => {
    const { root, wasm, lockPath, assets } = createFixtureRoot();
    t.after(() => removeFixtureRoot(root));
    writeWorkerBundle(root, "export {};");
    const dist = path.join(root, "dist");
    const write = (file, bytes) => {
      fs.mkdirSync(path.dirname(path.join(dist, file)), { recursive: true });
      fs.writeFileSync(path.join(dist, file), bytes);
    };
    const prefix = `/plugins/${PLUGIN_NAME}/`;
    const digest = (bytes) => createHash("sha256").update(bytes).digest("hex");
    const font = Buffer.alloc(512, 66);
    const raw = { path: assets[0].path, size: font.length, sha256: digest(font) };
    fs.writeFileSync(lockPath, JSON.stringify({ assets: [raw, { ...assets[1], sha256: digest(wasm) }] }));
    write(assets[1].path, wasm);
    const expected = new Map([[assets[1].path, wasm]]);
    const storage = [];
    if (codec === "raw") {
      expected.set(raw.path, font);
    } else {
      const bytes = codec === "br" ? brotliCompressSync(font) : gzipSync(font);
      const sha256 = digest(bytes);
      const transport = { path: transportPathFor(raw.path, sha256, codec), codec, sha256, size: bytes.length };
      const manifest = { schema: 1, assets: [{ path: raw.path, rawSize: raw.size, rawSha256: raw.sha256, transport }] };
      expected.set(transport.path, bytes);
      expected.set("asset-storage.json", Buffer.from(JSON.stringify(manifest)));
      storage.push(prefix + "asset-storage.json");
      if (codec === "br") {
        storage.push(prefix + "vendor/brotli-dec.wasm");
        expected.set("vendor/brotli-dec.wasm", wasm);
      }
      write("asset-storage.json", expected.get("asset-storage.json"));
      write(transport.path, Buffer.alloc(bytes.length));
      if (codec === "br") {
        assert.throws(() => createFixtureServer({ repositoryRoot: root }), /missing: vendor\/brotli-dec/);
        write("vendor/brotli-dec.wasm", wasm);
      }
      assert.throws(() => createFixtureServer({ repositoryRoot: root }), /digest mismatch/);
    }
    for (const [file, bytes] of expected) write(file, bytes);
    const fixture = createFixtureServer({ repositoryRoot: root });
    t.after(() => fixture.close());
    const address = await fixture.listen();
    const inventory = summarizeRequestPaths(fixture);
    assert.equal(inventory.assetCount, 2);
    assert.deepEqual(inventory.storageRoutes, storage);
    assert.deepEqual(inventory.assetPaths.sort(), [...expected.keys()].map((file) => prefix + file).sort());
    const metrics = (phase) => evaluateHttpMetrics({ ...inventory, phase, rows: fixture.metrics() });
    for (const file of ["/", "/bundle.js"]) assert.equal((await request(address, { path: file })).status, 200);
    assert.deepEqual(metrics("idle").failures, []);
    await request(address, { path: fixture.workerRoute });
    for (const [file, bytes] of expected) {
      const response = await request(address, { path: prefix + file + "?v=fixture" });
      assert.deepEqual(response.body, bytes);
      if (file.endsWith(".wasm")) assert.equal(response.headers["content-type"], "application/wasm");
      if (file.endsWith(".json")) assert.equal(response.headers["content-type"], "application/json");
    }
    const unused = codec === "raw" ? "asset-storage.json" : raw.path;
    assert.equal((await request(address, { path: prefix + unused })).status, 404);
    assert.deepEqual(metrics("rendered").failures, []);
    await request(address, { path: inventory.assetPaths[0] });
    assert.equal(metrics("rendered").ok, false);
  });
}

test("built ESM worker is served only at its normalized plugin route", async () => {
  const fixtureRoot = createFixtureRoot();
  const workerBytes = Buffer.from("export const workerReady = true;\nself.onmessage = () => {};\n");
  writeWorkerBundle(fixtureRoot.root, workerBytes);
  const fixture = createFixtureServer({ repositoryRoot: fixtureRoot.root });
  const workerRoute = `/plugins/${PLUGIN_NAME}/${WORKER_BUNDLE_NAME}`;
  assert.equal(fixture.workerRoute, workerRoute);
  assert.equal(fixture.workerBundle.size, workerBytes.length);
  assert.equal(fixture.workerBundle.sha256, createHash("sha256").update(workerBytes).digest("hex"));
  assert.ok(fixture.routes.includes(workerRoute));
  const address = await fixture.listen(0);
  try {
    const getResponse = await request(address, { path: workerRoute });
    assert.equal(getResponse.status, 200);
    assert.equal(getResponse.headers["content-type"], "text/javascript; charset=utf-8");
    assert.deepEqual(getResponse.body, workerBytes);
    const headResponse = await request(address, { path: workerRoute, method: "HEAD" });
    assert.equal(headResponse.status, 200);
    assert.equal(headResponse.body.length, 0);
    assert.equal(Number(headResponse.headers["content-length"]), workerBytes.length);
    assert.equal((await request(address, { path: workerRoute, method: "POST" })).status, 405);
    assert.equal((await request(address, { path: workerRoute, host: "evil.example" })).status, 403);
    for (const deniedPath of [
      `/plugins/${PLUGIN_NAME}/assets/${WORKER_BUNDLE_NAME}`,
      `/${WORKER_BUNDLE_NAME}`,
      `/dist/${WORKER_BUNDLE_NAME}`,
      `/plugins/other-plugin/${WORKER_BUNDLE_NAME}`,
    ]) {
      assert.equal((await request(address, { path: deniedPath })).status, 404, deniedPath);
    }
    const metrics = JSON.parse((await request(address, { path: "/metrics" })).body.toString("utf8"));
    const workerRow = metrics.requests.find((row) => row.path === workerRoute);
    assert.equal(workerRow.count, 2);
    assert.equal(workerRow.bytes, workerBytes.length * 2);
    assert.equal((await request(address, { path: "/metrics" })).body.toString("utf8").includes("workerReady"), false);
  } finally {
    await fixture.close();
    removeFixtureRoot(fixtureRoot.root);
  }
});

test("a worker emitted under assets/ is served at the normalized route", async () => {
  const fixtureRoot = createFixtureRoot();
  const workerBytes = Buffer.from("export const assetWorker = true;\n");
  writeWorkerBundle(fixtureRoot.root, workerBytes, "dist/assets");
  const fixture = createFixtureServer({ repositoryRoot: fixtureRoot.root });
  try {
    assert.equal(fixture.workerBundle.relativePath, `assets/${WORKER_BUNDLE_NAME}`);
    const address = await fixture.listen(0);
    const response = await request(address, { path: fixture.workerRoute });
    assert.equal(response.status, 200);
    assert.deepEqual(response.body, workerBytes);
  } finally {
    await fixture.close();
    removeFixtureRoot(fixtureRoot.root);
  }
});

test("worker route stays absent when no built worker exists", async () => {
  await withFixture(async ({ address, fixture }) => {
    assert.equal(fixture.workerBundle, null);
    assert.equal(fixture.workerRoute, null);
    assert.equal(fixture.routes.includes(`/plugins/${PLUGIN_NAME}/${WORKER_BUNDLE_NAME}`), false);
    assert.equal((await request(address, { path: `/plugins/${PLUGIN_NAME}/${WORKER_BUNDLE_NAME}` })).status, 404);
    assert.equal((await request(address, { path: "/bundle.js" })).status, 200);
  });
});

test("TYPST_OUTPUT_DIR overrides the default built bundle and worker directory", async () => {
  const fixtureRoot = createFixtureRoot();
  const outputDirectory = path.join(fixtureRoot.root, "env-dist");
  fs.mkdirSync(outputDirectory, { recursive: true });
  fs.writeFileSync(path.join(outputDirectory, "index.js"), fixtureRoot.bundle);
  const workerBytes = Buffer.from("export const envWorker = true;\n");
  fs.writeFileSync(path.join(outputDirectory, WORKER_BUNDLE_NAME), workerBytes);
  const previousOutputDirectory = process.env.TYPST_OUTPUT_DIR;
  process.env.TYPST_OUTPUT_DIR = outputDirectory;
  try {
    const fixture = createFixtureServer({
      lockPath: fixtureRoot.lockPath,
      publicDirectory: path.join(fixtureRoot.root, "public"),
    });
    try {
      assert.equal(fixture.workerBundle.size, workerBytes.length);
      const address = await fixture.listen(0);
      assert.deepEqual((await request(address, { path: "/bundle.js" })).body, fixtureRoot.bundle);
      assert.deepEqual((await request(address, { path: fixture.workerRoute })).body, workerBytes);
    } finally {
      await fixture.close();
    }
  } finally {
    if (previousOutputDirectory === undefined) {
      delete process.env.TYPST_OUTPUT_DIR;
    } else {
      process.env.TYPST_OUTPUT_DIR = previousOutputDirectory;
    }
    removeFixtureRoot(fixtureRoot.root);
  }
});

test("invalid or escaping worker artifacts fail closed", () => {
  const emptyRoot = createFixtureRoot();
  try {
    writeWorkerBundle(emptyRoot.root, Buffer.alloc(0));
    assert.throws(() => createFixtureServer({ repositoryRoot: emptyRoot.root }), /must not be empty/);
  } finally {
    removeFixtureRoot(emptyRoot.root);
  }
  const directoryRoot = createFixtureRoot();
  try {
    fs.mkdirSync(path.join(directoryRoot.root, "dist", WORKER_BUNDLE_NAME));
    assert.throws(() => createFixtureServer({ repositoryRoot: directoryRoot.root }), /regular file/);
  } finally {
    removeFixtureRoot(directoryRoot.root);
  }
  const extensionRoot = createFixtureRoot();
  const outsideRoot = fs.mkdtempSync(path.join(os.tmpdir(), fixturePrefix + "worker-outside-"));
  try {
    const distDirectory = path.join(extensionRoot.root, "dist");
    const wrongExtensionPath = path.join(distDirectory, "typst-worker.js");
    fs.writeFileSync(wrongExtensionPath, "export {};\n");
    assert.throws(() => loadWorkerBundle(distDirectory, wrongExtensionPath), /\.mjs extension/);
    const outsidePath = path.join(outsideRoot, WORKER_BUNDLE_NAME);
    fs.writeFileSync(outsidePath, "export {};\n");
    assert.throws(() => loadWorkerBundle(distDirectory, outsidePath), /escapes the dist directory/);
    assert.throws(() => loadWorkerBundle(distDirectory, path.join(distDirectory, "missing-worker.mjs")), /missing/);
  } finally {
    removeFixtureRoot(extensionRoot.root);
    removeFixtureRoot(outsideRoot);
  }
});

test("symlinked worker bundles are rejected", (t) => {
  const fixtureRoot = createFixtureRoot();
  const outsideRoot = fs.mkdtempSync(path.join(os.tmpdir(), fixturePrefix + "worker-link-"));
  try {
    const outsideFile = path.join(outsideRoot, WORKER_BUNDLE_NAME);
    fs.writeFileSync(outsideFile, "export {};\n");
    const linkPath = path.join(fixtureRoot.root, "dist", WORKER_BUNDLE_NAME);
    try {
      fs.symlinkSync(outsideFile, linkPath, "file");
    } catch (error) {
      if (error.code === "EPERM" || error.code === "EACCES") {
        t.skip("symlink creation is not permitted");
        return;
      }
      throw error;
    }
    assert.throws(() => createFixtureServer({ repositoryRoot: fixtureRoot.root }), /symbolic link/);
  } finally {
    removeFixtureRoot(fixtureRoot.root);
    removeFixtureRoot(outsideRoot);
  }
});

test("metrics aggregate served routes without leaking content", async () => {
  await withFixture(async ({ address, fixtureRoot }) => {
    const fontPath = `/plugins/${PLUGIN_NAME}/fonts/fixture-font.ttf`;
    await request(address, { path: fontPath });
    await request(address, { path: fontPath });
    await request(address, { path: "/bundle.js" });
    const response = await request(address, { path: "/metrics" });
    assert.equal(response.status, 200);
    const metrics = JSON.parse(response.body.toString("utf8"));
    const fontRow = metrics.requests.find((row) => row.path === fontPath);
    const bundleRow = metrics.requests.find((row) => row.path === "/bundle.js");
    assert.equal(fontRow.count, 2);
    assert.equal(fontRow.bytes, fixtureRoot.font.length * 2);
    assert.equal(bundleRow.count, 1);
    assert.equal(bundleRow.bytes, fixtureRoot.bundle.length);
    assert.equal(metrics.requests.some((row) => row.path === "/metrics"), false);
    assert.equal(response.body.toString("utf8").includes("FIXTURE-FONT-BYTES"), false);
  });
});

test("asset lock rejects traversal, duplicates, missing files and size drift", () => {
  const fixtureRoot = createFixtureRoot();
  try {
    assert.throws(() => loadLockedAssets(fixtureRoot.lockPath.replace("assets-lock.json", "missing-lock.json")), /ENOENT/);
    const traversalPath = path.join(fixtureRoot.root, "scripts", "traversal-lock.json");
    fs.writeFileSync(traversalPath, JSON.stringify({ assets: [{ path: "../package.json", size: 1 }] }));
    assert.throws(() => loadLockedAssets(traversalPath), /not allowed/);
    const duplicatePath = path.join(fixtureRoot.root, "scripts", "duplicate-lock.json");
    const fontEntry = { path: "fonts/fixture-font.ttf", size: fixtureRoot.font.length };
    fs.writeFileSync(duplicatePath, JSON.stringify({ assets: [fontEntry, fontEntry] }));
    assert.throws(() => loadLockedAssets(duplicatePath), /duplicate/);
    const missingPath = path.join(fixtureRoot.root, "scripts", "missing-lock.json");
    fs.writeFileSync(missingPath, JSON.stringify({ assets: [{ path: "fonts/missing.ttf", size: 1 }] }));
    assert.throws(() => createFixtureServer({ repositoryRoot: fixtureRoot.root, lockPath: missingPath }), /missing/);
    const driftPath = path.join(fixtureRoot.root, "scripts", "drift-lock.json");
    fs.writeFileSync(driftPath, JSON.stringify({ assets: [{ path: "fonts/fixture-font.ttf", size: fixtureRoot.font.length + 1 }] }));
    assert.throws(() => createFixtureServer({ repositoryRoot: fixtureRoot.root, lockPath: driftPath }), /size mismatch/);
  } finally {
    removeFixtureRoot(fixtureRoot.root);
  }
});

test("symlinked locked assets outside the public directory are rejected", (t) => {
  const fixtureRoot = createFixtureRoot();
  const outsideRoot = fs.mkdtempSync(path.join(os.tmpdir(), fixturePrefix + "outside-"));
  try {
    const outsideFile = path.join(outsideRoot, "target.ttf");
    fs.writeFileSync(outsideFile, fixtureRoot.font);
    const linkPath = path.join(fixtureRoot.root, "public", "fonts", "fixture-font.ttf");
    fs.rmSync(linkPath);
    try {
      fs.symlinkSync(outsideFile, linkPath, "file");
    } catch (error) {
      if (error.code === "EPERM" || error.code === "EACCES") {
        t.skip("symlink creation is not permitted");
        return;
      }
      throw error;
    }
    assert.throws(() => createFixtureServer({ repositoryRoot: fixtureRoot.root }), /escapes the public directory/);
  } finally {
    removeFixtureRoot(fixtureRoot.root);
    removeFixtureRoot(outsideRoot);
  }
});

test("server binds a random loopback port and closes cleanly", async () => {
  const fixtureRoot = createFixtureRoot();
  const fixture = createFixtureServer({ repositoryRoot: fixtureRoot.root });
  try {
    const address = await fixture.listen(0);
    assert.equal(address.host, "127.0.0.1");
    assert.ok(address.port > 0);
    assert.match(address.url, /^http:\/\/127\.0\.0\.1:\d+\/$/);
    assert.equal(activeServerCount(), 1);
  } finally {
    await fixture.close();
    assert.equal(activeServerCount(), 0);
    removeFixtureRoot(fixtureRoot.root);
  }
});

test("host modes are strictly whitelisted with legacy as the default", () => {
  assert.deepEqual([...HOST_MODES], ["legacy", "stock", "registry"]);
  assert.equal(renderMockHostHtml("strict"), renderMockHostHtml("strict", "legacy"));
  assert.equal(mockHostHtml, renderMockHostHtml("strict", "legacy"));
  const legacy = renderMockHostHtml("strict", "legacy");
  const stock = renderMockHostHtml("strict", "stock");
  const registry = renderMockHostHtml("strict", "registry");
  assert.notEqual(stock, legacy);
  assert.notEqual(registry, legacy);
  assert.match(stock, /data-fixture-host-mode="stock"/);
  assert.match(stock, /hostMode: "stock"/);
  assert.match(stock, /fixture\.hostMode === "stock" \? FixturePlugin : FixturePluginRegistry/);
  assert.match(registry, /data-fixture-host-mode="registry"/);
  assert.match(registry, /hostMode: "registry"/);
  assert.match(registry, /canRenderRegisteredCases/);
  assert.match(registry, /renderRegisteredCases/);
  for (const html of [legacy, stock, registry]) {
    assert.equal(html.includes("__HOST_MODE__"), false);
    assert.equal(html.includes("http://"), false);
    assert.equal(html.includes("https://"), false);
    assert.equal(html.includes("__CSP_MODE__"), false);
  }
  assert.throws(() => renderMockHostHtml("strict", "Legacy"), /unknown host mode/);
  assert.throws(() => renderMockHostHtml("strict", "query"), /unknown host mode/);
  assert.throws(() => renderMockHostHtml("strict", ""), /unknown host mode/);
});

test("invalid hostMode options fail closed", async () => {
  const fixtureRoot = createFixtureRoot();
  try {
    assert.throws(() => createFixtureServer({ repositoryRoot: fixtureRoot.root, hostMode: "unsafe" }), /hostMode must be one of/);
    assert.throws(() => createFixtureServer({ repositoryRoot: fixtureRoot.root, hostMode: 1 }), /hostMode must be one of/);
  } finally {
    removeFixtureRoot(fixtureRoot.root);
  }
  await withFixture(async ({ fixture }) => {
    assert.equal(fixture.hostMode, "legacy");
  });
});

test("fixture server hostMode is fixed and never taken from query parameters", async () => {
  for (const hostMode of ["stock", "registry"]) {
    await withFixture(async ({ address, fixture }) => {
      assert.equal(fixture.hostMode, hostMode);
      const page = await request(address, { path: "/" });
      const html = page.body.toString("utf8");
      assert.match(html, new RegExp(`data-fixture-host-mode="${hostMode}"`));
      assert.match(html, new RegExp(`hostMode: "${hostMode}"`));
      const metrics = JSON.parse((await request(address, { path: "/metrics" })).body.toString("utf8"));
      assert.equal(metrics.mockHost, true);
      assert.equal(metrics.hostMode, hostMode);
      assert.equal(metrics.trace.hostMode, hostMode);
      assert.equal(metrics.trace.registry, null);
      assert.match(String(page.headers["content-security-policy"]), /script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval';/);
    }, { hostMode });
  }
  await withFixture(async ({ address, fixture }) => {
    assert.equal(fixture.hostMode, "legacy");
    const page = await request(address, { path: "/?hostMode=registry" });
    const html = page.body.toString("utf8");
    assert.match(html, /data-fixture-host-mode="legacy"/);
    assert.equal(html.includes('data-fixture-host-mode="registry"'), false);
    const metrics = JSON.parse((await request(address, { path: "/metrics?hostMode=registry" })).body.toString("utf8"));
    assert.equal(metrics.hostMode, "legacy");
  });
});

test("CLI host-mode is a strict whitelist", async () => {
  assert.deepEqual(parseArguments(["--serve", "--port", "0", "--host-mode", "legacy"]), { mode: "serve", port: 0, hostMode: "legacy" });
  assert.deepEqual(parseArguments(["--serve", "--port", "0", "--host-mode", "stock"]), { mode: "serve", port: 0, hostMode: "stock" });
  assert.deepEqual(parseArguments(["--serve", "--port", "0", "--host-mode", "registry"]), { mode: "serve", port: 0, hostMode: "registry" });
  assert.deepEqual(parseArguments(["--serve", "--port", "0", "--host-mode", "stock", "--legacy-sdk-eval"]), { mode: "serve", port: 0, legacySdkEval: true, hostMode: "stock" });
  assert.equal(parseArguments(["--serve", "--port", "0", "--host-mode"]).mode, "error");
  assert.equal(parseArguments(["--serve", "--port", "0", "--host-mode", "katex"]).mode, "error");
  assert.equal(parseArguments(["--serve", "--port", "0", "--host-mode", "Stock"]).mode, "error");
  assert.equal(parseArguments(["--serve", "--port", "0", "--host-mode=stock"]).mode, "error");
  const originalStdoutWrite = process.stdout.write;
  const originalStderrWrite = process.stderr.write;
  let stderr = "";
  process.stdout.write = () => true;
  process.stderr.write = (chunk) => {
    stderr += String(chunk);
    return true;
  };
  try {
    assert.equal(await runCli(["--serve", "--port", "0", "--host-mode", "unsafe"]), 2);
  } finally {
    process.stdout.write = originalStdoutWrite;
    process.stderr.write = originalStderrWrite;
  }
  assert.match(stderr, /--host-mode must be one of/);
  assert.equal(activeServerCount(), 0);
});

test("legacy mock host keeps the default registry API and DOM event path", async () => {
  const booted = await bootMockHost(renderMockHostHtml("strict", "legacy"));
  const fixture = booted.window.__pluginFixture;
  assert.equal(fixture.hostMode, "legacy");
  assert.equal(booted.pluginState.registryApiType, "function");
  assert.equal(typeof fixture.plugin.registerMathRenderer, "function");
  assert.equal(typeof fixture.plugin.unregisterMathRenderer, "function");
  const added = fixture.api.addCases();
  assert.equal(added.already, false);
  assert.equal(added.nodes, 8);
  assert.equal(added.observed, true);
  assert.equal(booted.pluginState.loadedStatic, 1);
  const summary = fixture.api.summary();
  assert.equal(summary.mockHost, true);
  assert.equal(summary.hostMode, "legacy");
  assert.equal(summary.registryPhaseReady, true);
  assert.equal(summary.trace.hostMode, "legacy");
  assert.throws(() => fixture.api.canRenderRegisteredCases(), /only available when the fixture hostMode is registry/);
  await assert.rejects(fixture.api.renderRegisteredCases(), /only available when the fixture hostMode is registry/);
  assert.equal(booted.pluginState.canRender.length, 0);
  assert.equal(booted.pluginState.render.length, 0);
});

test("stock mock host hides the registry API and keeps the observer event path", async () => {
  const booted = await bootMockHost(renderMockHostHtml("strict", "stock"));
  const fixture = booted.window.__pluginFixture;
  assert.equal(fixture.hostMode, "stock");
  assert.equal(booted.pluginState.registryApiType, "undefined");
  assert.equal(typeof fixture.plugin.registerMathRenderer, "undefined");
  assert.equal(typeof fixture.plugin.unregisterMathRenderer, "undefined");
  assert.equal(fixture.renderers.size, 0);
  const added = fixture.api.addCases();
  assert.equal(added.already, false);
  assert.equal(added.nodes, 8);
  assert.equal(added.observed, true);
  assert.equal(booted.pluginState.loadedStatic, 1);
  const summary = fixture.api.summary();
  assert.equal(summary.hostMode, "stock");
  assert.equal(summary.registryPhaseReady, true);
  assert.equal(summary.rendererNames.length, 0);
  assert.throws(() => fixture.api.canRenderRegisteredCases(), /only available when the fixture hostMode is registry/);
  await assert.rejects(fixture.api.renderRegisteredCases(), /only available when the fixture hostMode is registry/);
  assert.equal(booted.pluginState.render.length, 0);
});

test("registry mock host waits out the fallback scan and renders only through registered callbacks", async () => {
  const booted = await bootMockHost(renderMockHostHtml("strict", "registry"));
  const fixture = booted.window.__pluginFixture;
  assert.equal(fixture.hostMode, "registry");
  assert.equal(booted.pluginState.registryApiType, "function");
  assert.equal(typeof fixture.plugin.registerMathRenderer, "function");
  assert.equal(fixture.renderers.size, 1);
  fixture.readyAt = Date.now();
  assert.equal(fixture.api.summary().registryPhaseReady, false);
  assert.throws(() => fixture.api.addCases(), /fallback scan phase/);
  assert.throws(() => fixture.api.canRenderRegisteredCases(), /fallback scan phase/);
  await assert.rejects(fixture.api.renderRegisteredCases(), /fallback scan phase/);
  assert.equal(booted.pluginState.loadedStatic, 0);
  fixture.readyAt = Date.now() - 1700;
  assert.equal(fixture.api.summary().registryPhaseReady, true);
  const added = fixture.api.addCases();
  assert.equal(added.already, false);
  assert.equal(added.nodes, 8);
  assert.equal(added.observed, false);
  assert.equal(booted.pluginState.loadedStatic, 0);
  const summary = fixture.api.summary();
  assert.equal(summary.hostMode, "registry");
  assert.equal(summary.registryPhaseReady, true);
  assert.equal(summary.trace.hostMode, "registry");
  assert.equal(summary.eventCounts.some((row) => row.name === "emit:loaded-protyle-static"), false);
  const canRender = fixture.api.canRenderRegisteredCases();
  assert.equal(canRender.length, 8);
  assert.equal(canRender.every((row) => row.ok === true && row.canRender === true), true);
  assert.equal(booted.pluginState.canRender.length, 8);
  assert.equal(booted.pluginState.render.length, 0);
  const rendered = await fixture.api.renderRegisteredCases();
  assert.equal(rendered, true);
  assert.equal(booted.pluginState.render.length, 8);
  const trace = fixture.api.summary().trace.registry;
  assert.equal(trace.canRenderCalls, 1);
  assert.equal(trace.nodeCount, 8);
  assert.equal(trace.canRenderCount, 8);
  assert.equal(trace.renderCalls, 1);
  assert.equal(trace.ok, true);
  assert.equal(trace.renderedCount, 8);
  assert.equal(trace.failedCount, 0);
  assert.equal(trace.canRender.length, 8);
  assert.equal(trace.render.length, 8);
  assert.equal(trace.render.every((row) => row.renderResult === true), true);
  assert.equal(trace.inlineBoundaryCalls, 1);
  const summaryTrace = fixture.api.summary().trace;
  assert.equal(summaryTrace.canRender.length, 8);
  assert.equal(summaryTrace.render.length, 8);
  assert.equal(summaryTrace.inlineBoundaryCalls, 1);
  const edited = fixture.api.editCase("block-a-b", "plain-a-b");
  assert.equal(edited.explicitRenderRequired, true);
  assert.equal(edited.editedNodes, 1);
  assert.equal(booted.pluginState.render.length, 8);
  const rerendered = await fixture.api.renderRegisteredCases();
  assert.equal(rerendered, true);
  const rerenderTrace = fixture.api.summary().trace.registry;
  assert.equal(rerenderTrace.renderedCount, 8);
  assert.equal(rerenderTrace.inlineBoundaryCalls, 1);
  assert.equal(booted.pluginState.render.length, 16);
});

