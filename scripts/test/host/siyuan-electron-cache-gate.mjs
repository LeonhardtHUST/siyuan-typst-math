// Run only inside the fresh workspace and Bubblewrap namespaces created by the shell driver.
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, readlinkSync, writeFileSync } from "node:fs";
import { networkInterfaces } from "node:os";
import { setTimeout as delay } from "node:timers/promises";

const root = "/opt/siyuan";
const executable = `${root}/siyuan`;
const kernelExecutable = `${root}/resources/kernel/SiYuan-Kernel`;
const workspace = "/fixture/workspace";
const childHome = "/fixture/seed-home";
const plugin = "siyuan-typst-plugin-next";
const pluginFolder = `${workspace}/data/plugins/${plugin}`;
const seedOrigin = "http://127.0.0.1:38175";
const debugOrigin = "http://127.0.0.1:39224";
const args = process.argv.slice(2);
const scheduler = args.length === 1 && args[0] === "--scheduler";
const scanPressure = args.length === 1 && args[0] === "--scan-pressure";
const workerInitTimeout = args.length === 1 && args[0] === "--worker-init-timeout";
const workerLifecycle = workerInitTimeout || (args.length === 1 && args[0] === "--worker-lifecycle");
const stockUnload = args.length === 1 && args[0] === "--stock-unload";
const stockHeight = args.length === 1 && args[0] === "--stock-height";
const stockWindowsDocs = args.length === 2 && args[0] === "--stock-windows" && args[1] === "--e108-r163-doc-candidate";
const stockWindows = stockWindowsDocs || (args.length === 1 && args[0] === "--stock-windows");
const stockDocumentPins = new Map([
  ["candidate-a", ["9feb5b555e5065e44dbe3aadca585d6e4d8301e1d1205a335815fc548a8afffb", "c7a6a4c53ef94e3d906213c5725784aa17573bb771beb56760be9b270750c936"]],
  ["candidate-b", ["72b3cbce182e6e74c782943e8bd392929173aba2292d7846706d2aed9c54b95a", "22c06248673523cf8806dc47be18a7daae3c4a044bc37833a62d9b5fa0b65973"]],
  ["candidate-c", ["635443495684660a527e31f6156ca9e941b2b8ad0894c45142050c7b39252beb", "6ae9ad9c77d930bce90e0b0d34bf3cc085a1fb4691f2f6fd12aab28c7716737b"]],
  ["candidate-d-final", ["c2b07cd6ceb831e8e961547708895b15b6ced809c9abfd2d68a9b177cfc8b2c5", "e2efe307d5ed9cf51025e2c63b9cc7f8856645c0db0873e3480a542e4d3e5f6b"]],
  ["candidate-e-final", ["930a54f0bd07e80bdab1fe076fee3a831762c07d2d966538fac5ae66fae1729c", "85f01c5b3e7b3e2258c099cf30a96bfce6485e4f217def2e7fcf4c3f6267c8ea"]],
]);
const stockDocumentMode = args.length === 2 && args[0] === "--stock-document-mode" && stockDocumentPins.has(args[1]);
const stockRealms = stockWindows || stockDocumentMode;
const stockDraftReadonly = args.length === 2 && args[0] === "--stock-draft" && args[1] === "--r173-readonly";
const stockDraftIme = args.length === 2 && args[0] === "--stock-draft" && args[1] === "--r178-ime-b";
const stockDraftHighlight = args.length === 2 && args[0] === "--stock-draft" && ["--r179-highlight-b", "--r179-highlight-c"].includes(args[1]);
const stockDraftHighlightC = stockDraftHighlight && args[1] === "--r179-highlight-c";
const stockDraftCompletion = args.length === 2 && args[0] === "--stock-draft" && args[1] === "--r180-completion";
const stockDraftSnippets = args.length === 2 && args[0] === "--stock-draft" && args[1] === "--r181-snippets";
const stockDraftPreferences = args.length === 2 && args[0] === "--stock-draft" && args[1] === "--r182-snippet-preferences-b";
const stockDraft = stockDraftPreferences || stockDraftSnippets || stockDraftCompletion || stockDraftHighlight || stockDraftIme || stockDraftReadonly || (args.length === 1 && args[0] === "--stock-draft");
const stockNative = stockRealms || stockDraft;
const stockExport = args.length === 1 && args[0] === "--stock-export";
assert.ok(args.length === 0 || scheduler || scanPressure || workerLifecycle || stockUnload || stockHeight || stockExport || stockNative, "expected a recognized gate mode");
const probeName = stockDraft ? "probe-e2-02-stock-draft.js" : stockDocumentMode ? "probe-e2-01-stock-mode.js" : stockWindows ? "probe-e1-08-stock-windows.js" : stockExport ? "probe-e1-07-stock-export.js" : stockHeight ? "probe-e1-06-height.js" : stockUnload ? "probe-e1-06-stock-unload.js" : workerLifecycle ? "probe-e1-04-worker-lifecycle.js" : scanPressure ? "probe-e1-03-scan-pressure.js" : scheduler ? "probe-e1-03-scheduler.js" : "probe-e1-02-cache.js";
const probeFile = `/gate/${probeName}`;
const exportProbe = (stockExport || stockNative) ? await import(probeFile) : null;
const idPattern = /^\d{14}-[a-z0-9]{7}$/;
const marker = "E1-02 synthetic KaTeX control";
const markdown = `${marker}: $c+d$.\n`;
const mode = stockDraft ? "stock-draft" : stockDocumentMode ? "stock-document-mode" : stockWindows ? "stock-windows" : stockExport ? "stock-export" : stockHeight ? "stock-height" : stockUnload ? "stock-unload" : workerInitTimeout ? "worker-init-timeout" : workerLifecycle ? "worker-lifecycle" : scanPressure ? "scan-pressure" : scheduler ? "scheduler" : "cache";
const report = { gate: `${stockDocumentMode || stockDraft ? "E2" : "E1"}-${stockDraft ? "02" : stockDocumentMode ? "01" : stockWindows ? "08" : stockExport ? "07" : stockUnload || stockHeight ? "06" : workerLifecycle ? "04" : mode === "cache" ? "02" : "03"} Linux Electron ${mode}`, mode, passed: false, errors: [] };
const owned = [];
const hash = (value) => createHash("sha256").update(value).digest("hex");
const fileHash = (path) => hash(readFileSync(path));
const readJson = (path) => JSON.parse(readFileSync(path, "utf8"));
const make = (path) => mkdirSync(path, { recursive: true, mode: 0o700 });

function pathGuard() {
  assert.notEqual(process.getuid(), 0);
  assert.ok(!existsSync("/mnt") && !existsSync("/init"));
  const interfaces = networkInterfaces();
  assert.ok(interfaces.lo?.some((address) => address.address === "127.0.0.1"));
  assert.ok(Object.values(interfaces).flat().every((address) => address.internal), "fixture must have loopback only");
  report.isolation = { uid: process.getuid(), namespaces: Object.fromEntries(
    ["pid", "mnt", "net"].map((name) => [name, readlinkSync(`/proc/self/ns/${name}`)])), interfaces };
  assert.equal(process.env.HOME, "/fixture/home");
  for (const name of ["HOME", "XDG_CONFIG_HOME", "XDG_CACHE_HOME", "XDG_DATA_HOME", "XDG_STATE_HOME", "XDG_RUNTIME_DIR", "TMPDIR"]) {
    assert.ok(/^\/fixture\/[a-z-]+$/.test(process.env[name] ?? ""), `${name} must be inside the fixture`);
    make(process.env[name]);
  }
  assert.ok(!existsSync(workspace), "refusing to reuse a prior workspace");
}

function child(file, args) {
  const status = { pid: null, exit: null, log: "" };
  const proc = spawn(file, args, { cwd: "/fixture", stdio: ["ignore", "pipe", "pipe"] });
  status.pid = proc.pid;
  for (const stream of [proc.stdout, proc.stderr]) stream.on("data", (chunk) => {
    status.log = (status.log + chunk.toString()).slice(-12000);
  });
  const done = new Promise((resolve) => {
    proc.once("error", (error) => { status.launchError = error.message; });
    proc.once("close", (code, signal) => { status.exit = { code, signal }; resolve(status.exit); });
  });
  const handle = { proc, done, status };
  owned.push(handle);
  return handle;
}

async function waitUntil(fn, timeout, description) {
  const start = performance.now();
  while (performance.now() - start < timeout) {
    const result = await fn();
    if (result) return result;
    await delay(200);
  }
  throw new Error(`timeout: ${description}`);
}

function finish(handle, timeout) {
  return Promise.race([handle.done, delay(timeout, null, { ref: false })]);
}

function assertRunning(handle) {
  assert.ok(handle.proc.pid && !handle.status.exit && !handle.status.launchError,
    `owned process unavailable (${handle.status.launchError ?? JSON.stringify(handle.status.exit)})`);
}

function appProcesses() {
  return readdirSync("/proc").filter((entry) => /^\d+$/.test(entry)).flatMap((entry) => {
    try {
      const exe = readlinkSync(`/proc/${entry}/exe`);
      return exe.startsWith(`${root}/`) ? [{ pid: Number(entry), exe }] : [];
    } catch { return []; } // Exited (including zombies), or a protected process.
  });
}

async function json(url, options) {
  const response = await fetch(url, { signal: AbortSignal.timeout(6000), redirect: "error", ...options });
  assert.equal(response.status, 200, url);
  return response.json();
}

async function seedApi(path, data, allowFailure = false) {
  const response = await json(seedOrigin + path, data === undefined ? {} : {
    method: "POST", body: JSON.stringify(data), headers: { "content-type": "application/json" },
  });
  if (allowFailure) return response;
  assert.equal(response.code, 0, `${path}: ${response.msg}`);
  return response.data;
}

// No type filter: a new or deleted stored block must make the comparison fail.
const sql = (docId) => {
  assert.match(docId, idPattern);
  return { stmt: `select id,type,box from blocks where root_id = '${docId}' order by id` };
};

async function captureStorage(api, docId, notebook) {
  const rows = await api("/api/query/sql", sql(docId));
  assert.deepEqual(rows.map(({ type }) => type).sort(), ["d", "p"], "only the root and control paragraph should exist");
  assert.equal(rows.find(({ type }) => type === "d").id, docId);
  return Promise.all(rows.map(async ({ id, type, box }) => {
    assert.match(id, idPattern);
    assert.equal(box, notebook);
    const attrs = await api("/api/attr/getBlockAttrs", { id });
    assert.equal(attrs.id, id);
    assert.equal(attrs["custom-e1-02-control"], id);
    // Root Kramdown is not a block export; the entire .sy tree is separately fingerprinted.
    const kramdown = type === "d" ? null : (await api("/api/block/getBlockKramdown", { id })).kramdown;
    if (type === "p") assert.ok(kramdown.startsWith(markdown), "synthetic text and native formula source must match");
    return { id, type, box, attrs, kramdown };
  }));
}

async function capturePressureStorage(api, fixture) {
  const rows = await api("/api/query/sql", sql(fixture.docId));
  const pending = new Map(fixture.refs.filter(({ via }) => via === "scan").map((ref) => [ref.name, ref]));
  assert.deepEqual(rows.map(({ type }) => type).sort(), ["d", ...Array(pending.size).fill("m"), "p"],
    "only the root, control paragraph and all native pressure math blocks may exist");
  assert.equal(rows.find(({ type }) => type === "d").id, fixture.docId);
  const recorded = await Promise.all(rows.map(async ({ id, type, box }) => {
    assert.match(id, idPattern);
    assert.equal(box, fixture.notebook);
    const attrs = await api("/api/attr/getBlockAttrs", { id });
    assert.equal(attrs.id, id);
    assert.equal(attrs["custom-e1-03-pressure"], id);
    const kramdown = type === "d" ? null : (await api("/api/block/getBlockKramdown", { id })).kramdown;
    let ref = null;
    if (type === "p") assert.ok(kramdown.startsWith(markdown), "missing native KaTeX control");
    if (type === "m") {
      const matches = [...pending.values()].filter(({ source }) => kramdown.includes(source));
      assert.equal(matches.length, 1, `missing or ambiguous exact raw source in stored math block ${id}`);
      ref = matches[0].name;
      pending.delete(ref);
    }
    return { id, type, box, attrs, kramdown, ref };
  }));
  assert.equal(pending.size, 0, "missing persisted pressure formula");
  return recorded;
}

async function createFixtureDoc(notebook, path, markdown) {
  const created = await waitUntil(async () => {
    const result = await seedApi("/api/filetree/createDocWithMd", { notebook, path, markdown, withMath: true }, true);
    if (result.code === 0) return result;
    assert.equal(result.data?.reason, "indexUnavailable", `cannot seed fixture: ${result.msg}`);
    return false;
  }, 8000, "path index available for fixture creation");
  const docId = typeof created.data === "string" ? created.data : created.data.id;
  assert.match(docId, idPattern);
  return docId;
}

async function seedPressureFixture() {
  const notebook = (await seedApi("/api/notebook/createNotebook", { name: "E1-03 synthetic scan pressure" })).notebook.id;
  assert.match(notebook, idPattern);
  const notebookDir = `${workspace}/data/${notebook}`;
  const refs = [["scan", 32, 37], ["mutation", 16, 79]].flatMap(([via, count, base]) =>
    Array.from({ length: count }, (_, idx) => {
      const name = `e103-${via}-${String(idx).padStart(2, "0")}.txt`;
      const width = base + idx;
      return { via, name, width, kernelPath: `data/${notebook}/${name}`, file: `${notebookDir}/${name}`,
        sha256: hash(String(width)), source: `\\traw{#rect(width: int(read("./${name}")) * 1pt, height: 9pt, fill: red, stroke: none)}` };
    }));
  const blocks = refs.filter(({ via }) => via === "scan").map(({ source }) => `$$\n${source}\n$$\n`).join("\n");
  const docId = await createFixtureDoc(notebook, "/E1-03 scan pressure", `${markdown}\n${blocks}`);
  const fixture = { label: "pressure", notebook, docId, docFile: `${notebookDir}/${docId}.sy`, refs };
  report.seed.pressure = fixture;
  const rows = await waitUntil(async () => {
    const values = await seedApi("/api/query/sql", sql(docId));
    return values.length === 34 ? values : false;
  }, 8000, "root and all 32 persisted pressure blocks (with native control)");
  for (const { id, box } of rows) {
    assert.match(id, idPattern);
    assert.equal(box, notebook);
    await seedApi("/api/attr/setBlockAttrs", { id, attrs: { "custom-e1-03-pressure": id } });
  }
  fixture.before = await capturePressureStorage(seedApi, fixture);
  for (const ref of refs) writeFileSync(ref.file, String(ref.width), { flag: "wx" });
  return fixture;
}

function stagePackage() {
  make(pluginFolder);
  const mainPackage = readJson("/gate/package.json");
  const lock = readJson("/gate/assets-lock.json");
  assert.equal(lock.schemaVersion, 1);
  const expectedAssets = new Map();
  for (const { path, size, sha256 } of lock.assets) {
    assert.match(path, /^(?:fonts|wasm)\/[\w.-]+$/);
    assert.match(sha256, /^[a-f\d]{64}$/);
    assert.ok(Number.isSafeInteger(size) && size > 0 && !expectedAssets.has(path));
    expectedAssets.set(path, { size, sha256 });
  }
  assert.ok(expectedAssets.has("wasm/typst_ts_web_compiler_bg.wasm") && expectedAssets.has("wasm/typst_ts_renderer_bg.wasm"));
  assert.ok([...expectedAssets.keys()].some((path) => path.startsWith("fonts/")));
  const installation = { archiveSha256: fileHash("/gate/package.zip"), distSha256: {}, lockedAssetsSha256: {} };
  report.candidate.plugin = installation;
  if (stockWindows) {
    installation.stockWindowInput = stockWindowsDocs ? "e108-r163-doc-candidate" : "e107-accepted-root";
    const expectedArchive = stockWindowsDocs
      ? "0e12a5c4ef7be7fb5145347d617fb4d69d523349bc03232e42f28574d3a58ecc"
      : "7950af05d5302093f2f9903eae9533936196f6b86a70ad73113ef037201a44c6";
    assert.equal(installation.archiveSha256, expectedArchive, `unexpected ZIP for ${installation.stockWindowInput}`);
    assert.equal(fileHash("/gate/dist/index.js"), "2b63bc2855a97ee2b115f564e0b4b592a2ee1946ab2181be80b84ac539ff5eb1", "not the accepted entry");
    if (stockWindowsDocs) {
      assert.equal(fileHash("/gate/assets-lock.json"), "7bd00476e0c7cba49e179546391a433f4ef5b11186bb4005bbbb04da7386a232", "staged build asset lock mismatch");
      assert.equal(fileHash("/gate/bun.lock"), "7514b45258c8ba82a335b2d620458bfcc4ecfef636ccfdf2d214cefeb85a6636", "staged build Bun lock mismatch");
    }
  }
  if (stockDocumentMode) {
    installation.stockDocumentModeInput = args[1];
    const [expectedArchive, expectedEntry] = stockDocumentPins.get(args[1]);
    assert.equal(installation.archiveSha256, expectedArchive, "unexpected stock mode archive");
    assert.equal(fileHash("/gate/dist/index.js"), expectedEntry, "unexpected stock mode entry");
    assert.equal(fileHash("/gate/assets-lock.json"), "7bd00476e0c7cba49e179546391a433f4ef5b11186bb4005bbbb04da7386a232");
    assert.equal(fileHash("/gate/bun.lock"), "7514b45258c8ba82a335b2d620458bfcc4ecfef636ccfdf2d214cefeb85a6636");
  }
  if (stockDraft) {
    installation.stockDraftInput = stockDraftPreferences ? "e108-ci-r182-snippet-preferences-b" : stockDraftSnippets ? "e108-ci-r181-snippets" : stockDraftCompletion ? "e108-ci-r180-completion" : stockDraftHighlightC ? "e108-ci-r179-highlight-c" : stockDraftHighlight ? "e108-ci-r179-highlight-b" : stockDraftIme ? "e108-ci-r178-ime-b" : stockDraftReadonly ? "e108-ci-r173-readonly" : "e202-draft-stage-r167-b";
    const [expectedArchive, expectedEntry] = stockDraftPreferences
      ? ["276c3350a26088a3cfd420e4c29746048b70e13ace151417e300cd7b82a61a73", "a22fd20576a5b2a763c12918ccedf46b4141714ee119ecfd8cb99a78e8fd0a95"]
      : stockDraftSnippets
      ? ["5e7d54092b986ee66c8f47b24f5db0bb3f240ef588ee642eb5913b1a39912590", "6d27d78647f552bdcfbbdb61a3a44f512340d62b744189a5232d538470262dba"]
      : stockDraftCompletion
      ? ["3aa738273316946d3ff411c5bde29be51fa35dc28ace0d3c591e114ec7f77903", "d34a91c2bd142225be5f02d4e66150c2b1796cd77895ae66590f88b24dad83af"]
      : stockDraftHighlightC
      ? ["8b75d895e1490bdf13c327fed4427bbc8f4a0ec9f2fe5d9791f2892f2808a986", "99e0b183b2c33115e30373fddc13e76cb0b4b8fa559898d4e8db08e0bbd43445"]
      : stockDraftHighlight
      ? ["6cd95e9ac6b35171bce6c785e7e34c4f19245f350a1fdb9fdc061debefa43811", "0c004e021fd3adac6c5147b0e85504e46ec9215dd9ac5eada7c1831e3c85c219"]
      : stockDraftIme
      ? ["3288468d08bdc582a9f29ee369c5b1b342c22a99e575e83b9f7964eebafb8065", "bcd413c2790828f2264f59f2ad91fe3c93e2a2992aaa00377572331b08f64e94"]
      : stockDraftReadonly
      ? ["747bc0469e8c3c2b50bb4ddc66ce86d9b209b876f0f034c2173759afae4f41de", "ae546f5af2dd412c25e21c5b10fc43cc13516c910e5b0922add6649f4faa9a46"]
      : ["0390ba80e2eb3f6ce9e15cc1bf5f74e4188991d43b01546f08073dcb00e659d9", "d743a1f263591ee4077d50b7f2c2dd91d3cec8d9111a5e750679596237630fec"];
    assert.equal(installation.archiveSha256, expectedArchive, "unexpected stock draft ZIP");
    assert.equal(fileHash("/gate/dist/index.js"), expectedEntry, "unexpected stock draft entry");
    assert.equal(fileHash("/gate/dist/typst-worker.mjs"),"39a424cff4ab83e2142c87f4033c773fee92c9009ab41edaf91e986bbe047e9f", "unexpected stock draft Worker");
    assert.equal(fileHash("/gate/assets-lock.json"),"7bd00476e0c7cba49e179546391a433f4ef5b11186bb4005bbbb04da7386a232");
    assert.equal(fileHash("/gate/bun.lock"),"7514b45258c8ba82a335b2d620458bfcc4ecfef636ccfdf2d214cefeb85a6636");
  }
  if (stockNative) {
    report.candidate.stockResourcesSha256 = {};
    for (const [path, expected] of Object.entries(exportProbe.stockResources)) {
      const actual = fileHash(`${root}/resources/${path}`);
      assert.equal(actual, expected, `stock resource mismatch: ${path}`);
      report.candidate.stockResourcesSha256[path] = actual;
    }
  }
  execFileSync("/usr/bin/unzip", ["-q", "/gate/package.zip", "-d", pluginFolder], { timeout: 10000 });
  for (const file of ["index.js", "typst-worker.mjs", "plugin.json"]) {
    const digest = fileHash(`/gate/dist/${file}`);
    assert.equal(fileHash(`${pluginFolder}/${file}`), digest, `package.zip and dist mismatch: ${file}`);
    installation.distSha256[file] = digest;
  }
  for (const [path, { size, sha256 }] of expectedAssets) {
    const bytes = readFileSync(`${pluginFolder}/${path}`);
    assert.equal(bytes.length, size, path);
    assert.equal(hash(bytes), sha256, path);
    installation.lockedAssetsSha256[path] = sha256;
  }
  const installedManifest = readJson(`${pluginFolder}/plugin.json`);
  assert.equal(installedManifest.name, plugin);
  assert.equal(mainPackage.name, plugin);
  assert.match(installedManifest.version, /^\d+\.\d+\.\d+(?:[-+].+)?$/);
  assert.equal(installedManifest.version, mainPackage.version);
  installation.version = installedManifest.version;
  if (stockWindowsDocs) {
    // These are the only different payloads, so verify them from the live host as well as the runtime files.
    installation.packagedReadmeSha256 = {};
    const expectedDocs = {
      "README.md": "0e0b2f6ad63fde36a8e151fa05b8203b9347de9a24d55da264be4d1727d6a0d8",
      "README_zh_CN.md": "16600acfd28d95db01f24b6c10efd28b237599ffd0ddafe7410d184611ee7f3c",
    };
    for (const [file, expected] of Object.entries(expectedDocs)) {
      const actual = fileHash(`${pluginFolder}/${file}`);
      assert.equal(actual, expected, `unexpected staged README payload: ${file}`);
      installation.packagedReadmeSha256[file] = actual;
    }
    return { ...installation.distSha256, ...installation.packagedReadmeSha256 };
  }
  return installation.distSha256;
}

const unloadMarkdown = `Stock inline $e+f$.\n\n$$\ng+h\n$$\n\n| Header |\n| --- |\n| $i+j$ |\n`;
const heightMarkdown = `${unloadMarkdown}\n$$\nf " Riemann 可积" arrow.r.double f " Lebesgue 可积",\n$$\n\n$$\n\\traw{#rect(width: 37pt, height: 9pt, fill: red, stroke: none)}\n$$\n`;
const bootMode = stockHeight ? "typst-first" : "katex-first";
async function captureUnloadStorage(api, fixture) {
  const rows = await api("/api/query/sql", sql(fixture.docId));
  if (!stockNative && fixture.label !== "stock-export") assert.ok(rows.some(({type}) => type === 'm') && rows.some(({type}) => type === 't'), 'expected persisted math and table blocks');
  else assert.ok(rows.some(({type, id}) => type === "d" && id === fixture.docId), "expected native doc root");
  return Promise.all(rows.map(async ({id, type, box}) => {
    assert.match(id, idPattern);
    assert.equal(box, fixture.notebook);
    return { id, type, box, attrs: await api('/api/attr/getBlockAttrs', { id }),
      kramdown: type === 'd' ? null : (await api('/api/block/getBlockKramdown', { id })).kramdown };
  }));
}

async function prepare() {
  make(workspace);
  make(childHome);
  const settings = `${workspace}/data/storage/petal/${plugin}`;
  make(settings);
  writeFileSync(`${settings}/settings.json`, JSON.stringify({mode:bootMode}), { flag: "wx" });
  const handle = child(kernelExecutable, ["serve", "--wd", `${root}/resources`, "--workspace", workspace,
    "--home-dir", childHome, "--port", "38175", "--fixed-port=false", "--mode", "prod", "--lang", "en"]);
  report.seed = { process: handle.status };
  await waitUntil(async () => {
    assertRunning(handle);
    try { return (await seedApi("/api/system/bootProgress")).progress === 100; } catch { return false; }
  }, 35000, "seed kernel readiness");
  assert.equal(await seedApi("/api/system/version"), "3.8.12");
  assert.equal((await seedApi("/api/system/getWorkspaceInfo", {})).workspaceDir, workspace);
  assert.equal((await seedApi("/api/setting/setBazaar", { trust: true })).trust, true);
  assert.equal((await seedApi("/api/petal/setPetalEnabled", { packageName: plugin, enabled: true })).enabled, true);
  const fixtures = report.seed.fixtures = [];
  if (stockDraft) {
    for (const { label,title,markdown,source,sibling,rowCount } of (stockDraftCompletion ? exportProbe.completionSeed : exportProbe.seed)) {
      const notebook=(await seedApi("/api/notebook/createNotebook",{name:`E2-02 synthetic ${label}`})).notebook.id;
      assert.match(notebook,idPattern);
      const docId=await createFixtureDoc(notebook,`/${title}`,markdown);
      const fixture={label,notebook,docId,docFile:`${workspace}/data/${notebook}/${docId}.sy`,source,sibling};
      fixtures.push(fixture);
      const rows=await waitUntil(async()=>{
        const got=await seedApi("/api/query/sql",sql(docId));
        return got.length===rowCount?got:false;
      },8000,`E2-02 native ${label} fixture rows`);
      for(const {id} of rows)await seedApi("/api/attr/setBlockAttrs",{id,attrs:{"custom-e202-sentinel":id}});
      fixture.before=await captureUnloadStorage(seedApi,fixture);
      const carriers=fixture.before.filter(r=>r.kramdown?.includes(source)&&r.type===(label.startsWith("block")?"m":"p"));
      assert.equal(carriers.length,1,`identify owned ${label} math source`);
      assert.equal(fixture.before.filter(r=>r.kramdown?.includes(sibling)).length,1);
      assert.ok(fixture.before.every(r=>r.attrs["custom-e202-sentinel"]===r.id));
      fixture.targetId=carriers[0].id;
    }
  }
  if (stockDocumentMode) {
    for (const { label, title, markdown, formulas } of exportProbe.seed) {
      const notebook = (await seedApi("/api/notebook/createNotebook", { name: `E2-01 synthetic ${label}` })).notebook.id;
      assert.match(notebook, idPattern);
      const docId = await createFixtureDoc(notebook, `/${title}`, markdown);
      const fixture = { label, notebook, docId, docFile: `${workspace}/data/${notebook}/${docId}.sy` };
      fixtures.push(fixture);
      const rows = await waitUntil(async () => {
        const current = await seedApi("/api/query/sql", sql(docId));
        return current.length === 2 + Object.keys(formulas).length ? current : false;
      }, 8000, `E2-01 persisted fixture ${label}`);
      for (const { id } of rows) await seedApi("/api/attr/setBlockAttrs", { id, attrs: { "custom-e201-keep": `keep-${id}` } });
      fixture.before = await captureUnloadStorage(seedApi, fixture);
      fixture.formulas = {};
      for (const [role, source] of Object.entries(formulas)) {
        const matches = fixture.before.filter(r => r.type === "m" && r.kramdown?.split("\n").includes(source));
        assert.equal(matches.length, 1, `cannot identify exact stored ${label}/${role} (${source})`);
        fixture.formulas[role] = { id:matches[0].id, source };
      }
      assert.equal(new Set(Object.values(fixture.formulas).map(f=>f.id)).size, Object.keys(formulas).length);
    }
  }
  if (stockWindows) {
    for (const { label, title, markdown, hasMath } of exportProbe.seed) {
      const notebook = (await seedApi("/api/notebook/createNotebook", { name: `E1-08 synthetic ${label}` })).notebook.id;
      assert.match(notebook, idPattern);
      const docId = await createFixtureDoc(notebook, `/${title}`, markdown);
      const fixture = { label, notebook, docId, docFile: `${workspace}/data/${notebook}/${docId}.sy` };
      fixtures.push(fixture);
      await waitUntil(async () => {
        const rows = await seedApi("/api/query/sql", sql(docId));
        return rows.length === (hasMath ? 3 : 2) && rows.some(({ type }) => type === "m") === hasMath;
      }, 8000, `E1-08 persisted synthetic blocks in ${label}`);
      fixture.before = await captureUnloadStorage(seedApi, fixture);
    }
  }
  if (stockExport) {
    const { title, markdown, displaySources, marker } = exportProbe.seed;
    const notebook = (await seedApi("/api/notebook/createNotebook", { name: "E1-07 synthetic stock export" })).notebook.id;
    assert.match(notebook, idPattern);
    const docId = await createFixtureDoc(notebook, `/${title}`, markdown);
    const fixture = { label: mode, notebook, docId, docFile: `${workspace}/data/${notebook}/${docId}.sy` };
    fixtures.push(fixture);
    await waitUntil(async () => {
      const rows = await seedApi("/api/query/sql", sql(docId));
      return rows.filter(({ type }) => type === 'm').length === displaySources.length;
    }, 8000, "E1-07 persisted explicit native math blocks");
    fixture.before = await captureUnloadStorage(seedApi, fixture);
    assert.ok(fixture.before.some(({ kramdown }) => kramdown?.includes(marker)));
    for (const source of displaySources) assert.ok(fixture.before.some(({ type, kramdown }) => type === "m" && kramdown.includes(source)), `missing exact synthetic math source: ${source}`);
    const preview = await seedApi("/api/export/preview", { id: docId });
    assert.equal(typeof preview.html, "string");
    writeFileSync("/fixture/native-preview.html", preview.html, { flag: "wx" });
    fixture.nativePreviewSha256 = hash(preview.html);
  }
  for (const [label, assetContent] of (stockExport || stockNative) ? [] : [["A", "37"], ["B", "79"]]) {
    const notebook = (await seedApi("/api/notebook/createNotebook", { name: `E1-02 synthetic ${label}` })).notebook.id;
    assert.match(notebook, idPattern);
    const docId = await createFixtureDoc(notebook, `/E1-02 empty control ${label}`, markdown);
    const notebookDir = `${workspace}/data/${notebook}`;
    const fixture = { label, notebook, docId, docFile: `${notebookDir}/${docId}.sy`, assetFile: `${notebookDir}/e102-cache-size.txt`, assetContent };
    fixtures.push(fixture);
    const rows = await waitUntil(async () => {
      const values = await seedApi("/api/query/sql", sql(docId));
      return values.length === 2 ? values : false;
    }, 8000, "root and control paragraph stored");
    for (const { id, box } of rows) {
      assert.match(id, idPattern);
      assert.equal(box, notebook);
      await seedApi("/api/attr/setBlockAttrs", { id, attrs: { "custom-e1-02-control": id } });
    }
    fixture.before = await captureStorage(seedApi, docId, notebook);
    writeFileSync(fixture.assetFile, assetContent, { flag: "wx" });
    fixture.assetSha256 = fileHash(fixture.assetFile);
  }
  if (!stockExport) {
    assert.notEqual(fixtures[0].docId, fixtures[1].docId);
    assert.notEqual(fixtures[0].notebook, fixtures[1].notebook);
  }
  if (stockUnload || stockHeight) {
    const notebook = (await seedApi('/api/notebook/createNotebook', { name: 'E1-06 synthetic stock' })).notebook.id;
    assert.match(notebook, idPattern);
    const docId = await createFixtureDoc(notebook, '/E1-06 stock math', stockHeight ? heightMarkdown : unloadMarkdown);
    const fixture = { label: mode, notebook, docId, docFile: `${workspace}/data/${notebook}/${docId}.sy` };
    await waitUntil(async () => {
      const rows = await seedApi('/api/query/sql', sql(docId));
      return rows.some(({type}) => type === 'm') && rows.some(({type}) => type === 't');
    }, 8000, 'stock persisted table and display math');
    fixture.before = await captureUnloadStorage(seedApi, fixture);
    fixtures.push(fixture);
  }
  if (scanPressure) {
    const pressure = await seedPressureFixture();
    assert.ok(fixtures.every(({ docId, notebook }) => docId !== pressure.docId && notebook !== pressure.notebook));
    fixtures.push(pressure);
  }
  handle.proc.kill("SIGTERM");
  assert.deepEqual(await finish(handle, 12000), { code: 0, signal: null }, "seed kernel did not flush and exit");
  await waitUntil(() => appProcesses().length === 0, 8000, "seed processes exited");
  for (const fixture of fixtures) fixture.documentSha256 = fileHash(fixture.docFile);
  make(`${process.env.HOME}/.config/siyuan`);
  writeFileSync(`${process.env.HOME}/.config/siyuan/workspace.json`, JSON.stringify([workspace]), { flag: "wx" });
  return fixtures;
}

async function connectCdp(url, type = "page") {
  const endpoint = new URL(url);
  assert.equal(endpoint.protocol, "ws:");
  assert.equal(endpoint.host, new URL(debugOrigin).host);
  assert.match(endpoint.pathname, type === "browser" ? /^\/devtools\/browser\/[a-f\d-]+$/i : /^\/devtools\/page\/[a-f\d]+$/i);
  const socket = new WebSocket(url);
  try {
    await Promise.race([new Promise((resolve, reject) => {
      socket.addEventListener("open", resolve, { once: true });
      socket.addEventListener("error", () => reject(new Error("CDP websocket connection failed")), { once: true });
    }), delay(8000, null, { ref: false }).then(() => { throw new Error("CDP websocket connection timed out"); })]);
  } catch (error) { socket.close(); throw error; }
  const pending = new Map();
  const parsed = new Map();
  const eventListeners = new Set();
  let sequence = 0;
  socket.addEventListener("message", (event) => {
    const response = JSON.parse(event.data);
    if (response.method === "Debugger.scriptParsed") parsed.set(response.params.scriptId, response.params);
    if (response.method !== undefined) for (const listener of eventListeners) listener(response);
    if (!pending.has(response.id)) return;
    const { resolve, reject, timer } = pending.get(response.id);
    pending.delete(response.id);
    clearTimeout(timer);
    if (response.error || response.result?.exceptionDetails) reject(new Error(JSON.stringify(response.error ?? response.result.exceptionDetails)));
    else resolve(response.result);
  });
  socket.addEventListener("close", () => {
    for (const { reject, timer } of pending.values()) { clearTimeout(timer); reject(new Error("CDP closed")); }
    pending.clear();
  });
  return {
    parsed,
    onEvent(listener) { eventListeners.add(listener); return () => eventListeners.delete(listener); },
    call(method, params = {}, timeout = 10000) {
      assert.equal(socket.readyState, WebSocket.OPEN, "CDP socket is not open");
      const id = ++sequence;
      return new Promise((resolve, reject) => {
        socket.send(JSON.stringify({ id, method, params }));
        const timer = setTimeout(() => { pending.delete(id); reject(new Error(`CDP timed out: ${method}`)); }, timeout);
        pending.set(id, { resolve, reject, timer });
      });
    },
    close() { socket.close(); },
  };
}

async function evalPage(cdp, expression, timeout) {
  return (await cdp.call("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true }, timeout)).result.value;
}

async function verifyLoadedPlugin(page) {
  await page.call("Debugger.enable");
  const url = `plugin:${plugin}`; // Exact stock sourceURL, not the separate asset-fetch URL.
  const script = await waitUntil(() => {
    const candidates = [...page.parsed.values()].filter((candidate) => candidate.url === url);
    assert.ok(candidates.length <= 1, "more than one loaded plugin script");
    return candidates[0];
  }, 5000, "loaded plugin sourceURL");
  const { scriptId } = script;
  const { scriptSource } = await page.call("Debugger.getScriptSource", { scriptId });
  const source = readFileSync(`${pluginFolder}/index.js`, "utf8");
  // Stock 3.8.12 compiles this exact wrapper in window.eval when loading the plugin.
  assert.equal(scriptSource, `(function anonymous(require, module, exports){${source}\n})\n//# sourceURL=${url}\n`);
  return { url, scriptId, scriptSource };
}

async function installServiceLogpoint(page) {
  const { url, scriptId, scriptSource } = await verifyLoadedPlugin(page);
  const matches = [...scriptSource.matchAll(/\basync compileSvg\([^\r\n()]*\)\s*\{\s*/g)];
  assert.equal(matches.length, 1, "expected one async compileSvg method in the measured candidate");
  const offset = matches[0].index + matches[0][0].length;
  const lines = scriptSource.slice(0, offset).split("\n");
  const location = { scriptId, lineNumber: lines.length - 1, columnNumber: lines.at(-1).length };
  const condition = "(globalThis.__e102CacheGate.hitService(), false)";
  const { breakpointId, actualLocation } = await page.call("Debugger.setBreakpoint", { location, condition });
  report.desktop.serviceLogpoint = { url, scriptSha256: hash(scriptSource), condition, breakpointId, requestedLocation: location, actualLocation };
  assert.ok(breakpointId && actualLocation?.scriptId === scriptId && actualLocation.lineNumber === location.lineNumber);
  const statementEnd = scriptSource.indexOf(";", offset);
  assert.ok(statementEnd >= offset && actualLocation.columnNumber >= location.columnNumber &&
    actualLocation.columnNumber <= location.columnNumber + statementEnd - offset, "breakpoint did not resolve in the first executable statement");
  return breakpointId;
}

async function installSchedulerLogpoints(page, scriptId, scriptSource) {
  // The evidence belongs to this hash-verified loaded bundle. Fail closed if the
  // minifier changes the observable expressions or their local variables.
  const specs = [
    { name: "submit", pattern: /\b([\w$]+)=this\.scheduler\.request\(\{consumerId:([\w$]+),revision:([\w$]+)\.revision[^;]+?\}\),([\w$]+)=\1\.jobId,([\w$]+)=\4===null\?void 0:this\.trackSubscription\(\4,[\w$]+\);(let [\w$]+=!1)/g,
      point: 6, values: (m) => `${m[3]}.target,${m[4]},${m[5]}?.waiters,${m[3]}.priority??'visible'` },
    { name: "release", pattern: /\breleaseConsumer\(([\w$]+)\)\{const ([\w$]+)=this\.consumerIds\.get\(\1\);return \2===void 0\?!1:\(this\.consumerIds\.delete\(\1\),(this\.scheduler\.releaseConsumer\(\2\))/g,
      point: 3, values: (m) => `${m[1]},null,null,null` },
  ];
  const bound = [];
  for (const spec of specs) {
    const matches = [...scriptSource.matchAll(spec.pattern)];
    assert.equal(matches.length, 1, `scheduler logpoint ${spec.name} is not unique`);
    const match = matches[0];
    const expression = match[spec.point];
    const offset = match.index + match[0].lastIndexOf(expression);
    const lines = scriptSource.slice(0, offset).split("\n");
    const location = { scriptId, lineNumber: lines.length - 1, columnNumber: lines.at(-1).length };
    const condition = `(globalThis.__e103SchedulerGate.schedulerEvent('${spec.name}',${spec.values(match)}), false)`;
    const { breakpointId, actualLocation } = await page.call("Debugger.setBreakpoint", { location, condition });
    assert.ok(breakpointId && actualLocation?.scriptId === scriptId && actualLocation.lineNumber === location.lineNumber &&
      actualLocation.columnNumber >= location.columnNumber && actualLocation.columnNumber < location.columnNumber + expression.length,
    `scheduler logpoint ${spec.name} did not resolve within the intended expression`);
    bound.push({ name: spec.name, breakpointId, condition, expression, requestedLocation: location, actualLocation });
  }
  return bound;
}

async function installPressureLogpoints(page, scriptId, scriptSource) {
  // Bind only against the loaded, byte-verified entry. The class methods/keys
  // are preserved by the build (bound locals are captured from the source).
  const requests = [...scriptSource.matchAll(/\brequest\(([\w$]+),([\w$]+)\)\{(?=.{0,96}this\.active\.get\(\1\))/g)];
  const executes = [...scriptSource.matchAll(/\basync execute\(([\w$]+),([\w$]+)\)\{\s*(?:var [\w$, ]+;\s*)?try\s*\{\s*(await this\.options\.run\(\1,\s*\2\.work,\s*\2\.controller\.signal\))/g)];
  assert.equal(requests.length, 1, "pressure admission request must be unique in the loaded entry");
  assert.equal(executes.length, 1, "pressure admission execute must be unique in the loaded entry");
  const [request] = requests;
  const [execute] = executes;
  const deletion = `this.active.delete(${execute[1]})`;
  const end = scriptSource.indexOf(deletion, execute.index + execute[0].length);
  assert.ok(end > execute.index && end < execute.index + execute[0].length + 500,
    "pressure admission settlement must immediately follow its loaded execute callback");
  const points = [
    { name: "request", offset: request.index + request[0].length, width: 40, args: `${request[1]},${request[2]}` },
    { name: "enter", offset: execute.index + execute[0].lastIndexOf(execute[3]), width: execute[3].length,
      args: `${execute[1]},${execute[2]}.work` },
    { name: "settle", offset: end, width: deletion.length, args: `${execute[1]},${execute[2]}.work` },
  ];
  const bound = [];
  for (const { name, offset, width, args } of points) {
    const lines = scriptSource.slice(0, offset).split("\n");
    const location = { scriptId, lineNumber: lines.length - 1, columnNumber: lines.at(-1).length };
    const condition = `(globalThis.__e103PressureGate?.admission('${name}',this,${args}), false)`;
    const { breakpointId, actualLocation } = await page.call("Debugger.setBreakpoint", { location, condition });
    assert.ok(breakpointId && actualLocation?.scriptId === scriptId && actualLocation.lineNumber === location.lineNumber &&
      actualLocation.columnNumber >= location.columnNumber && actualLocation.columnNumber < location.columnNumber + width,
    `pressure logpoint ${name} did not resolve within the intended statement`);
    bound.push({ name, breakpointId, condition, requestedLocation: location, actualLocation });
  }
  return bound;
}

async function controlState(page, docId) {
  return evalPage(page, `((docId) => {
    const visible = (node) => {
      const box = node?.getBoundingClientRect();
      return !!box && box.width > 0 && box.height > 0 && getComputedStyle(node).visibility === 'visible';
    };
    const editors = [...document.querySelectorAll('.protyle[data-node-id]')]
      .filter((node) => visible(node) && node.querySelector('.protyle-wysiwyg'));
    const editor = editors.find((node) => node.dataset.nodeId === docId);
    const bodies = [...editor?.querySelectorAll('.protyle-wysiwyg') ?? []].filter(visible);
    const body = bodies.find((node) => node.querySelector('span[data-type~="inline-math"]'));
    const control = [...body?.querySelectorAll('span[data-type~="inline-math"]') ?? []];
    return {
      frontend: document.documentElement.dataset.frontend,
      activeDocIds: editors.map((node) => node.dataset.nodeId),
      hasText: !!body?.textContent.includes(${JSON.stringify(marker)}),
      hasBlockMath: !!body?.querySelector('[data-type="NodeMathBlock"]'),
      math: control.map((node) => ({ content: node.dataset.content, katexVisible: visible(node.querySelector('.katex')),
        claimed: node.hasAttribute('data-render-typst'), preview: !!node.querySelector('[data-typst-preview]') })),
    };
  })(${JSON.stringify(docId)})`);
}

async function openControl(page, docId) {
  const dispatch = await evalPage(page, `window.openFileByURL('siyuan://blocks/${docId}?focus=1')`);
  const state = await waitUntil(async () => {
    const current = await controlState(page, docId);
    return current.activeDocIds.includes(docId) && current.math.some(({ katexVisible }) => katexVisible) ? current : false;
  }, 12000, `visible fixture and native KaTeX control ${docId}`);
  assert.deepEqual(state, { frontend: "desktop", activeDocIds: [docId], hasText: true, hasBlockMath: false,
    math: [{ content: "c+d", katexVisible: true, claimed: false, preview: false }] });
  return { dispatch, state };
}

async function pluginWorkerTargets(page, origin) {
  const { targetInfos } = await page.call("Target.getTargets");
  const wanted = `${origin}/plugins/${plugin}/typst-worker.mjs`;
  return targetInfos.filter(({ type, url }) => type === "worker" && url === wanted).map(({ targetId }) => targetId).sort();
}

async function runWorkerLifecycle(page, origin, expression, docId, entry) {
  const wanted = `${origin}/plugins/${plugin}/typst-worker.mjs`;
  const targetEvents = entry.workerTargetEvents = [];
  const sessions = new Map();
  const unsubscribe = page.onEvent(({ method, params }) => {
    if (method === "Target.attachedToTarget" && params.targetInfo.type === "worker") {
      sessions.set(params.sessionId, params.targetInfo);
      targetEvents.push({ stage: "attached", sessionId: params.sessionId, ...params.targetInfo });
    } else if (method === "Target.detachedFromTarget" && sessions.has(params.sessionId)) {
      targetEvents.push({ stage: "detached", sessionId: params.sessionId, ...sessions.get(params.sessionId) });
    }
  });
  assert.deepEqual(await pluginWorkerTargets(page, origin), [], "KaTeX-only native editor already has a plugin Worker target");
  await page.call("Target.setAutoAttach", { autoAttach: true, waitForDebuggerOnStart: false, flatten: true, filter: [{ type: "worker" }, { exclude: true }] });
  let observed;
  try {
    assert.equal(targetEvents.filter(({ url }) => url === wanted).length, 0, "ordinary KaTeX opened a native Worker");
    observed = entry.probe = await evalPage(page, `${expression}.run(${JSON.stringify({ docId, initialization: workerInitTimeout })})`, workerInitTimeout ? 260000 : 200000);
  } finally {
    unsubscribe(); // disabling attachment emits an instrumentation detach, not a Worker teardown
    await page.call("Target.setAutoAttach", { autoAttach: false, waitForDebuggerOnStart: false, flatten: true });
  }
  assert.equal(observed?.passed, true, observed?.error ?? "the native lifecycle probe did not pass");
  const lifecycle = targetEvents.filter(({ url }) => url === wanted);
  const expectedLifecycle = workerInitTimeout ? ["attached", "detached", "attached"] : ["attached", "detached", "attached", "detached", "attached"];
  assert.deepEqual(lifecycle.map(({ stage }) => stage), expectedLifecycle,
    "each retired Worker target must detach before its replacement is attached");
  const identities = lifecycle.filter(({ stage }) => stage === "attached").map(({ targetId }) => targetId);
  assert.equal(new Set(identities).size, workerInitTimeout ? 2 : 3);
  assert.equal(lifecycle[1].targetId, identities[0]);
  if (!workerInitTimeout) assert.equal(lifecycle[3].targetId, identities[1]);
  const lock = readJson("/gate/assets-lock.json").assets;
  const expected = lock.map(({ path, size, sha256 }) => ({ virtualPath: `/project/.typst-assets/${path}`, sha256,
    actualByteLength: size, sizeBytes: size, role: path.startsWith("fonts/") ? "font" : "asset" }));
  const init = observed.trace.filter(({ kind }) => kind === "worker-initialize");
  assert.equal(init.length, workerInitTimeout ? 1 : 3);
  for (const item of init) {
    assert.equal(item.assetBaseUrl, `${origin}/plugins/${plugin}/`);
    assert.deepEqual(item.manifest, expected, "every native initialization must transfer exact manifest sizes under the pinned subpath");
  }
  const expectedPaths = lock.map(({ path }) => path);
  if (workerInitTimeout) {
    const delayed = observed.initialization.held;
    assert.equal(delayed.actualByteLength, lock.find(({ path }) => path === delayed.path)?.size);
    expectedPaths.push(delayed.path);
  }
  assert.deepEqual(observed.assetReads.map(({ path }) => path).sort(), expectedPaths.sort());
  for (const { path, url, status, mime } of observed.assetReads) {
    assert.equal(status, 200);
    assert.equal(url, new URL(path, `${origin}/plugins/${plugin}/`).href);
    if (path.endsWith(".wasm")) assert.match(mime ?? "", /^application\/wasm\b/);
    else assert.ok(typeof mime === "string" && mime.length > 0, `missing font MIME: ${path}`);
  }
  entry.nativeLifecycleIdentities = identities;
}

async function boot(fixtures, expectedHashes) {
  const [{ docId }, { docId: docBId } = {}] = fixtures;
  const flags = ["--disable-setuid-sandbox", "--disable-gpu", "--ozone-platform=x11", "--remote-debugging-port=39224"];
  const handle = child(executable, flags);
  const entry = report.desktop = { flags, process: handle.status };
  let page;
  try {
    const desktop = await waitUntil(async () => {
      assertRunning(handle);
      try {
        const info = await json(`${debugOrigin}/json/version`);
        const targets = await json(`${debugOrigin}/json/list`);
        const candidates = targets.filter((target) => target.type === "page" && /^https?:\/\/127\.0\.0\.1:\d+\/stage\/build\/app\//.test(target.url));
        entry.lastTargets = targets.filter((x) => x.type === "page").map((x) => x.url);
        return candidates.length === 1 ? { info, target: candidates[0] } : false;
      } catch { return false; }
    }, 30000, "packaged Electron editor target");
    entry.userAgent = desktop.info["User-Agent"];
    assert.match(entry.userAgent, /SiYuan\/3\.8\.12 .* Electron\/44\.11\.5/);
    const origin = new URL(desktop.target.url).origin;
    entry.origin = origin;
    page = await connectCdp(desktop.target.webSocketDebuggerUrl);
    assert.equal(await evalPage(page, "location.origin"), origin);
    const kernels = appProcesses().filter(({ exe }) => exe === kernelExecutable);
    assert.equal(kernels.length, 1);
    entry.kernelPid = kernels[0].pid;
    assert.notEqual(entry.kernelPid, report.seed.process.pid);
    const api = async (endpoint, data) => {
      const options = { redirect: "error" };
      if (data !== undefined) Object.assign(options, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(data) });
      const response = await evalPage(page, `(async()=>{const r=await fetch(${JSON.stringify(endpoint)},${JSON.stringify(options)});if(r.status!==200)throw Error('API status '+r.status);return r.json();})()`);
      assert.equal(response.code, 0, `${endpoint}: ${response.msg}`);
      return response.data;
    };
    entry.version = await api("/api/system/version");
    assert.equal(entry.version, "3.8.12");
    assert.equal((await api("/api/system/getWorkspaceInfo", {})).workspaceDir, workspace);
    await waitUntil(() => evalPage(page, `window.siyuan?.isReady === true && typeof window.openFileByURL === 'function' && window.__typstNextRenderMode?.get() === ${JSON.stringify(bootMode)}`), 20000, "native editor and persisted plugin mode ready");
    entry.beforeOpen = await controlState(page, docId);
    assert.equal(entry.beforeOpen.frontend, "desktop");
    assert.ok(!entry.beforeOpen.activeDocIds.some((id) => fixtures.some((fixture) => fixture.docId === id)),
      "synthetic fixtures must not already be visible before instrumenting");
    if (workerLifecycle || stockUnload) {
      entry.preProbeAssets = await evalPage(page, `performance.getEntriesByType('resource').map(({name}) => name).filter((url) => /(?:fonts\\/|wasm\\/|typst-worker\\.mjs$)/.test(new URL(url).pathname.replace(/^\\/plugins\\/${plugin}\\//, '')) && new URL(url).pathname.startsWith('/plugins/${plugin}/'))`);
      assert.deepEqual(entry.preProbeAssets, [], "host startup fetched pinned Typst core assets before any Typst formula");
    }
    if (workerLifecycle) {
      entry.desktopCspHeader = await evalPage(page, `(async()=>{const result=await fetch(location.href,{cache:'no-store',redirect:'error'});return {status:result.status,contentSecurityPolicy:result.headers.get('content-security-policy')};})()`);
      assert.equal(entry.desktopCspHeader.status, 200);
      entry.workerAssetResponse = await evalPage(page, `(async()=>{const result=await fetch('/plugins/${plugin}/typst-worker.mjs',{cache:'no-store',redirect:'error'});return {status:result.status,mime:result.headers.get('content-type'),csp:result.headers.get('content-security-policy')};})()`);
      assert.equal(entry.workerAssetResponse.status, 200);
      assert.match(entry.workerAssetResponse.mime ?? "", /^(text|application)\/(?:javascript|ecmascript)\b/);
    }
    const fingerprintServed = async () => {
      entry.servedSha256 = {};
      for (const [file, expected] of Object.entries(expectedHashes)) {
        const path = `/plugins/${plugin}/${file}`;
        entry.servedSha256[file] = await evalPage(page, `(async()=>{const path=${JSON.stringify(path)};const r=await fetch(path,{cache:'no-store',redirect:'error'});if(r.status!==200 || r.url!==location.origin+path)throw Error('unexpected asset response '+r.status+' '+r.url);return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',await r.arrayBuffer())),b=>b.toString(16).padStart(2,'0')).join('');})()`);
        assert.equal(entry.servedSha256[file], expected, `served asset differs from package and dist: ${file}`);
      }
    };
    // Resource Timing entries for explicit verification fetches can arrive after
    // the read even when their promises resolved. Don't fetch any core URL
    // until after the stock unload probe's clean cold KaTeX lane.
    if (!stockUnload && !stockNative) await fingerprintServed();
    const probe = readFileSync(probeFile, "utf8");
    const expression = `(${probe}\n)`;
    if (!stockHeight && !stockExport && !stockNative) entry.installResult = await evalPage(page, `${expression}.install()`);
    if (scanPressure) assert.equal(entry.installResult?.installed, true, "scan pressure hooks not installed");
    let breakpointId;
    let exportLoaded;
    const pressure = scanPressure ? fixtures.find(({ label }) => label === "pressure") : null;
    if (pressure) {
      const { url, scriptId, scriptSource } = await verifyLoadedPlugin(page);
      entry.loadedPlugin = { url, scriptSha256: hash(scriptSource) };
      entry.pressureLogpoints = await installPressureLogpoints(page, scriptId, scriptSource);
      const storedIds = Object.fromEntries(pressure.before.filter(({ ref }) => ref).map(({ ref, id }) => [ref, id]));
      const refs = pressure.refs.map(({ file, ...ref }) => ({ ...ref, storedId: storedIds[ref.name] ?? null }));
      entry.probe = await evalPage(page, `${expression}.run(${JSON.stringify({ docId: pressure.docId, refs })})`, 120000);
      for (const { breakpointId } of entry.pressureLogpoints) await page.call("Debugger.removeBreakpoint", { breakpointId });
      await page.call("Debugger.disable");
      entry.renderModeAfter = await evalPage(page, "window.__typstNextRenderMode?.get()");
      assert.equal(entry.renderModeAfter, "katex-first", "scan-pressure must leave render mode unchanged");
    } else if (scheduler) {
      const { url, scriptId, scriptSource } = await verifyLoadedPlugin(page);
      entry.loadedPlugin = { url, scriptSha256: hash(scriptSource) };
      entry.schedulerLogpoints = await installSchedulerLogpoints(page, scriptId, scriptSource);
    } else if (workerLifecycle || stockUnload || stockHeight || stockExport || stockNative) {
      if (!stockHeight && !stockExport && !stockNative) assert.equal(entry.installResult?.installed, true);
      const loaded = await verifyLoadedPlugin(page);
      entry.loadedPlugin = { url: loaded.url, scriptSha256: hash(loaded.scriptSource) };
      if (stockExport) exportLoaded = loaded;
      else await page.call("Debugger.disable");
    } else {
      assert.equal(await evalPage(page, "typeof globalThis.__e102CacheGate?.hitService"), "function");
      breakpointId = await installServiceLogpoint(page);
    }
    const unload = stockUnload ? fixtures.find(({ label }) => label === 'stock-unload') : null;
    const height = stockHeight ? fixtures.find(({ label }) => label === 'stock-height') : null;
    if (stockDraft) {
      entry.probe={passed:false};
      try {
        await exportProbe.run({page,origin,fixtures,entry:entry.probe,evalPage,waitUntil,api,ime:stockDraftIme,highlight:stockDraftHighlight,completion:stockDraftCompletion,snippets:stockDraftSnippets,preferences:stockDraftPreferences});
        await fingerprintServed();
      } catch (error) {
        entry.probe.passed=false;
        entry.probe.error=error.stack??String(error);
      }
    } else if (stockRealms) {
      const browser = await connectCdp(desktop.info.webSocketDebuggerUrl, "browser");
      entry.probe = { passed: false };
      try {
        await exportProbe.run({ page, browser, origin, fixtures, entry: entry.probe, evalPage, waitUntil,
          connectCdp, list: () => json(`${debugOrigin}/json/list`), mainId: desktop.target.id,
          verifyLoadedPlugin, hash, api, candidate: stockDocumentMode ? args[1] : null });
        await fingerprintServed();
      } catch (error) {
        entry.probe.passed = false;
        entry.probe.error = error.stack ?? String(error);
      } finally { browser.close(); }
    } else if (stockExport) {
      const browser = await connectCdp(desktop.info.webSocketDebuggerUrl, "browser");
      entry.probe = { passed: false };
      try {
        await exportProbe.run({ page, browser, origin, docId, loaded: exportLoaded, entry: entry.probe, assetLock: readJson("/gate/assets-lock.json").assets, evalPage });
      } catch (error) {
        entry.probe.error = error.stack ?? String(error);
      } finally { browser.close(); }
      entry.renderModeAfter = await evalPage(page, "window.__typstNextRenderMode?.get()");
      assert.equal(entry.renderModeAfter, bootMode);
    } else if (height) {
      entry.restoredMode = await evalPage(page, 'window.__typstNextRenderMode?.get()');
      assert.equal(entry.restoredMode, 'typst-first');
      await evalPage(page, `window.openFileByURL('siyuan://blocks/${height.docId}')`);
      const options = { origin, docId: height.docId, cases: [
        { id: 'block', source: 'g+h', role: 'block-control' },
        { id: 'inline', source: 'e+f', role: 'inline-control' },
        { id: 'raw', source: '\\traw{#rect(width: 37pt, height: 9pt, fill: red, stroke: none)}', role: 'raw-control' },
      ] };
      try {
        await waitUntil(async () => {
          entry.heightReadback = await evalPage(page, `${expression}(${JSON.stringify(options)})`);
          return entry.heightReadback?.ready;
        }, 15000, 'native height fixture, block/inline/raw controls');
        entry.probe = await evalPage(page, `${expression}(${JSON.stringify({ ...options, recreate: true })})`);
        entry.layoutCascade = await evalPage(page, `(() => {
          const element = [...document.querySelectorAll('[data-typst-layout="measured"]')].find(e => e.dataset.content?.includes('Riemann'));
          if (!element) return null;
          const rows = [], inaccessible = [];
          const visit = (rules, sheet, guards = []) => {
            for (const rule of rules) {
              if (rule.constructor.name === 'CSSMediaRule' && !matchMedia(rule.conditionText).matches || rule.constructor.name === 'CSSSupportsRule' && !CSS.supports(rule.conditionText)) continue;
              if (rule.selectorText) {
                for (const property of ['min-height','min-block-size']) {
                  const declaration = rule.style?.getPropertyValue(property);
                  if (!declaration) continue;
                  try { if (element.matches(rule.selectorText)) rows.push({sheet, guards, selector:rule.selectorText, property, declaration, priority:rule.style.getPropertyPriority(property)}); }
                  catch { /* Unmatchable pseudo components are not evidence of a matching rule. */ }
                }
              }
              if (rule.cssRules?.length) visit(rule.cssRules, sheet, [...guards, rule.conditionText ?? rule.constructor.name]);
            }
          };
          for (const s of document.styleSheets) {
            const sheet = s.href ? new URL(s.href).pathname : s.ownerNode?.id ?? null;
            try { visit(s.cssRules, sheet); } catch { inaccessible.push(sheet); }
          }
          return { matches: rows, inaccessible, outerStyle:element.getAttribute('style'), computed:getComputedStyle(element).minHeight };
        })()`);
      } catch (e) { entry.probe = { passed: false, error: e.message }; }
      if (entry.probe?.pass === true) entry.probe.passed = true;
    } else if (unload) {
      const before = await pluginWorkerTargets(page, origin);
      assert.deepEqual(before, []);
      const targets = entry.workerTargetEvents = [];
      const attached = new Map();
      const listenOff = page.onEvent((event) => {
        if (event.method === 'Target.attachedToTarget') {
          const {sessionId, targetInfo} = event.params;
          if (targetInfo.type === 'worker' && targetInfo.url === `${origin}/plugins/${plugin}/typst-worker.mjs`) {
            attached.set(sessionId, targetInfo.targetId);
            targets.push({stage:'attached', targetId:targetInfo.targetId});
          }
        } else if (event.method === 'Target.detachedFromTarget' && attached.has(event.params.sessionId)) {
          targets.push({stage:'detached', targetId:attached.get(event.params.sessionId)});
          attached.delete(event.params.sessionId);
        }
      });
      await page.call('Target.setAutoAttach', {autoAttach:true, waitForDebuggerOnStart:false, flatten:true});
      try {
        entry.probe = await evalPage(page, `${expression}.run(${JSON.stringify({docId:unload.docId, secondDocId:docBId, origin})})`, 170000);
        entry.workerTargetsAfter = await pluginWorkerTargets(page, origin);
        await fingerprintServed();
      } finally {
        listenOff();
        await page.call('Target.setAutoAttach', {autoAttach:false, waitForDebuggerOnStart:false, flatten:true});
      }
      if (entry.probe?.passed) {
        assert.deepEqual(targets.map(({stage})=>stage), ['attached','detached','attached','detached']);
        assert.equal(targets[0].targetId, targets[1].targetId);
        assert.equal(targets[2].targetId, targets[3].targetId);
        assert.notEqual(targets[0].targetId, targets[2].targetId);
        assert.deepEqual(entry.workerTargetsAfter, []);
      }
    } else if (!pressure) {
      entry.controlBefore = await openControl(page, docId);
      if (workerLifecycle) await runWorkerLifecycle(page, origin, expression, docId, entry);
      else entry.probe = await evalPage(page, `${expression}.run(${JSON.stringify({ docId, docBId })})`, scheduler ? 150000 : 80000);
    }
    if (breakpointId) await page.call("Debugger.removeBreakpoint", { breakpointId });
    if (scheduler) {
      for (const { breakpointId } of entry.schedulerLogpoints) await page.call("Debugger.removeBreakpoint", { breakpointId });
      await page.call("Debugger.disable");
      entry.renderModeAfter = await evalPage(page, "window.__typstNextRenderMode?.get()");
      assert.equal(entry.renderModeAfter, "katex-first", "scheduler probe must restore katex-first before native controls");
    }
    entry.controlsAfter = {};
    entry.storageAfter = {};
    for (const fixture of fixtures) {
      let after;
      if (fixture === pressure) {
        after = await capturePressureStorage(api, fixture);
      } else if (fixture === unload || fixture === height || stockExport || stockNative) {
        after = await captureUnloadStorage(api, fixture);
      } else {
        if (!height) entry.controlsAfter[fixture.label] = await openControl(page, fixture.docId);
        after = await captureStorage(api, fixture.docId, fixture.notebook);
      }
      entry.storageAfter[fixture.label] = after;
      if (!stockRealms) assert.deepEqual(after, fixture.before, `persisted block IDs, Kramdown, or attrs changed in ${fixture.label}`);
    }
    if (stockRealms) {
      entry.stockWindowStorage = {};
      for (const fixture of fixtures) entry.stockWindowStorage[fixture.label] = fileHash(fixture.docFile);
    }

    // Refocus the owner when a failed detached probe leaves another native window open.
    if (stockRealms) await page.call("Page.bringToFront");
    assert.equal(await evalPage(page, `Boolean(document.querySelector('#barMainMenu')?.click() ?? document.querySelector('#barMainMenu'))`), true);
    await waitUntil(() => evalPage(page, `Boolean(document.querySelector('#commonMenu button[data-id="safeQuit"]'))`), 6000, "stock Safe Quit menu item");
    assert.equal(await evalPage(page, `(() => {const item=document.querySelector('#commonMenu button[data-id="safeQuit"]');if(!item)return false;setTimeout(()=>item.click(),50);return true;})()`), true);
    entry.quit = { via: "stock-safeQuit", exit: await finish(handle, 20000) };
    assert.deepEqual(entry.quit.exit, { code: 0, signal: null }, "desktop did not quit cleanly");
    await waitUntil(() => appProcesses().length === 0, 10000, "Electron, its kernel and app descendants to exit");
    entry.sha256AfterSafeQuit = {};
    for (const fixture of fixtures) {
      const document = fileHash(fixture.docFile);
      assert.equal(document, stockRealms ? entry.stockWindowStorage[fixture.label] : fixture.documentSha256,
        `exact stored .sy bytes changed in ${fixture.label}`);
      if (fixture === pressure) {
        const assets = Object.fromEntries(fixture.refs.map(({ name, file, sha256 }) => {
          const actual = fileHash(file);
          assert.equal(actual, sha256, `exact synthetic resource bytes changed in ${name}`);
          return [name, actual];
        }));
        entry.sha256AfterSafeQuit[fixture.label] = { document, assets };
      } else if (fixture === unload || fixture === height || stockExport || stockNative) {
        entry.sha256AfterSafeQuit[fixture.label] = { document };
      } else {
        const asset = fileHash(fixture.assetFile);
        entry.sha256AfterSafeQuit[fixture.label] = { document, asset };
        assert.equal(asset, fixture.assetSha256, `exact synthetic asset bytes changed in ${fixture.label}`);
      }
    }
    if (stockDocumentMode && entry.probe?.completed) {
      for (const fixture of fixtures) {
        const normalize = rows => rows.map(row => {
          const { "custom-typstmath": typst, "custom-katexmath": katex, updated, ...attrs } = row.attrs;
          assert.ok(!typst && !katex, `${fixture.label}/${row.id} policy not restored to Follow`);
          assert.equal(attrs["custom-e201-keep"],`keep-${row.id}`);
          // getBlockKramdown includes its own IAL metadata; ignore no content/source lines.
          const kramdown = row.kramdown?.replace(/^\{: [^\r\n]+\}$/gm, line =>
            line.replace(/ (?:updated|custom-typstmath|custom-katexmath)="[^"]*"/g, "")) ?? null;
          return { ...row, attrs, kramdown };
        });
        assert.deepEqual(normalize(entry.storageAfter[fixture.label]),normalize(fixture.before),`unexpected foreign storage or formula change in ${fixture.label}`);
        entry.sha256AfterSafeQuit[fixture.label].exactSeedBytes = entry.sha256AfterSafeQuit[fixture.label].document===fixture.documentSha256;
      }
    }
    if (stockWindows && entry.probe?.passed) {
      for (const fixture of fixtures) {
        const expected = fixture.before;
        const actual = entry.storageAfter[fixture.label];
        // Native document-mode menu legitimately rewrites root IAL; temporary policy values may be serialized empty.
        const withoutPolicy = (rows) => rows.map((row) => {
          if (row.type !== "d" || fixture.label === "cold") return row;
          const { "custom-typstmath": typst, "custom-katexmath": katex, updated, ...attrs } = row.attrs;
          assert.ok(!typst && !katex, `policy not restored to Follow in ${fixture.label}`);
          return { ...row, attrs };
        });
        assert.deepEqual(withoutPolicy(actual), withoutPolicy(expected), `unexpected storage change: ${fixture.label}`);
        if (fixture.label === "cold") assert.equal(entry.sha256AfterSafeQuit[fixture.label].document, fixture.documentSha256);
      }
    }
    assert.equal(entry.probe?.passed, true, `${report.mode} probe did not pass${entry.probe?.error ? `: ${entry.probe.error}` : ""}`);
  } finally { page?.close(); }
}

try {
  pathGuard();
  assert.equal(appProcesses().length, 0, "host processes already visible before seed");
  report.candidate = {
    archiveSha256: readFileSync("/gate/host-archive-sha256.txt", "utf8").trim(),
    electronSha256: fileHash(executable), kernelSha256: fileHash(kernelExecutable), nodeSha256: fileHash("/opt/node"),
    lockSha256: { assets: fileHash("/gate/assets-lock.json"), bun: fileHash("/gate/bun.lock") },
    runnerSha256: Object.fromEntries(["siyuan-electron-cache-gate.sh", "siyuan-electron-cache-gate.mjs", probeName]
      .map((file) => [file, fileHash(`/gate/${file}`)])),
    sourceSha256: Object.fromEntries(readFileSync("/gate/source-sha256.txt", "utf8").trim().split("\n")
      .map((line) => line.split(/\s+/).reverse())),
  };
  const expectedHashes = stagePackage();
  const fixtures = await prepare();
  await boot(fixtures, expectedHashes);
  report.passed = true;
  console.log(`${report.gate} PASS: ${fixtures.map(({ docId }) => docId).join(", ")}`);
} catch (error) {
  report.errors.push(error.stack ?? String(error));
  throw error;
} finally {
  for (const handle of owned) {
    if (!handle.status.exit) {
      handle.proc.kill("SIGTERM");
      if (!await finish(handle, 4000)) { handle.proc.kill("SIGKILL"); await finish(handle, 2000); }
    }
  }
  if (!report.passed) {
    // Extra cleanup on failed runs only. Bubblewrap destroys the rest of the namespace at exit.
    for (const { pid } of appProcesses()) {
      try { process.kill(pid, "SIGTERM"); } catch (error) { if (error.code !== "ESRCH") report.errors.push(error.message); }
    }
    try { await waitUntil(() => appProcesses().length === 0, 4000, "failure cleanup"); } catch (error) { report.errors.push(error.message); }
  }
  report.remainingAppProcesses = appProcesses();
  writeFileSync("/fixture/report.json", JSON.stringify(report, null, 2), { flag: "wx" });
}
