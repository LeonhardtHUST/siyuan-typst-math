// Run only inside the isolated mount/network/PID environment constructed by the shell driver.
import assert from "node:assert/strict";
import { spawn, execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, readlinkSync, writeFileSync } from "node:fs";
import { networkInterfaces } from "node:os";
import { setTimeout as delay } from "node:timers/promises";

const root = "/opt/siyuan";
const workspace = "/fixture/workspace";
const childHome = "/fixture/seed-home";
const packageFile = "/gate/package.zip";
const plugin = "siyuan-typst-plugin-next";
const seedOrigin = "http://127.0.0.1:38175";
const debugOrigin = "http://127.0.0.1:39224";
const pkgHashes = JSON.parse(readFileSync("/gate/plugin-sha256.json", "utf8"));
const measure = readFileSync(new URL("./probe-e1-01-electron.js", import.meta.url), "utf8");
const stockSurfaces = process.argv.length === 3 && process.argv[2] === '--stock-surfaces';
assert.ok(stockSurfaces || process.argv.length === 2, 'Expected --stock-surfaces or no argument');
const surfaces = stockSurfaces ? readFileSync(new URL('./probe-e1-06-stock-surfaces.js', import.meta.url), 'utf8') : null;
const mode = stockSurfaces ? 'typst-first' : 'katex-first';
const idPattern = /^\d{14}-[a-z0-9]{7}$/;
const expected = [
  { display: "inline", content: "c+d", typst: stockSurfaces },
  { display: "inline", content: String.raw`\t{ a+b }`, typst: true },
  { display: "block", content: String.raw`\t{ a+b }`, typst: true },
  { display: "block", content: String.raw`\t{ "A酉阈" }`, typst: true, cjk: true },
];
const report = { passed: false, seed: null, boots: [], errors: [] };
const owned = [];

const hash = (value) => createHash("sha256").update(value).digest("hex");
const make = (path) => mkdirSync(path, { recursive: true, mode: 0o700 });
function pathGuard() {
  assert.notEqual(process.getuid(), 0);
  assert.ok(!existsSync("/mnt") && !existsSync("/init"));
  assert.ok(Object.values(networkInterfaces()).flat().every((address) => address.internal), "fixture must not have outbound network interfaces");
  assert.equal(process.env.HOME, "/fixture/home");
  for (const name of ["HOME", "XDG_CONFIG_HOME", "XDG_CACHE_HOME", "XDG_DATA_HOME", "XDG_STATE_HOME", "XDG_RUNTIME_DIR", "TMPDIR"]) {
    assert.ok(/^\/fixture\/[a-z-]+$/.test(process.env[name] ?? ""), `${name} must be inside the fixture`);
    make(process.env[name]);
  }
  assert.ok(!existsSync(workspace), "refusing to reuse a prior workspace");
}
function child(file, args, cwd) {
  const status = { pid: null, exit: null, log: "" };
  const proc = spawn(file, args, { cwd, stdio: ["ignore", "pipe", "pipe"] });
  status.pid = proc.pid;
  for (const stream of [proc.stdout, proc.stderr]) stream.on("data", (chunk) => {
    // Last few KB are enough to diagnose boot; fixture contains no real accounts or notes.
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
async function finish(handle, timeout) {
  return Promise.race([handle.done, delay(timeout, null, { ref: false })]);
}
function assertRunning(handle) {
  assert.ok(handle.proc.pid && !handle.status.exit && !handle.status.launchError,
    `owned process unavailable (${handle.status.launchError ?? JSON.stringify(handle.status.exit)})`);
}
async function json(url, options) {
  const response = await fetch(url, { signal: AbortSignal.timeout(6000), redirect: "error", ...options });
  assert.equal(response.status, 200, url);
  return response.json();
}
async function kernel(path, data, allowFailure = false) {
  const value = await json(seedOrigin + path, data === undefined ? {} : {
    method: "POST", body: JSON.stringify(data), headers: { "content-type": "application/json" },
  });
  if (allowFailure) return value;
  assert.equal(value.code, 0, `${path}: ${value.msg}`);
  return value.data;
}
const expectedRows = (docId) => `select id,type,box from blocks where root_id = '${docId}'${stockSurfaces ? '' : " and type in ('d','p','m')"} order by id`;
async function captureStorage(call, docId, size = 4) {
  assert.match(docId, idPattern);
  const rows = await call("/api/query/sql", { stmt: expectedRows(docId) });
  assert.equal(rows.length, size, "persisted fixture has an unexpected block count");
  return Promise.all(rows.map(async ({ id, type, box }) => ({
    id, type, box,
    attrs: await call("/api/attr/getBlockAttrs", { id }),
    kramdown: type === "d" ? null : (await call("/api/block/getBlockKramdown", { id })).kramdown,
  })));
}
function kernelIds() {
  return readdirSync("/proc").filter((entry) => /^\d+$/.test(entry)).map(Number).filter((pid) => {
    try { return readlinkSync(`/proc/${pid}/exe`) === `${root}/resources/kernel/SiYuan-Kernel`; } catch { return false; }
  });
}
async function prepare() {
  make(workspace);
  make(childHome);
  const pluginFolder = `${workspace}/data/plugins/${plugin}`;
  const storage = `${workspace}/data/storage/petal/${plugin}`;
  make(pluginFolder);
  make(storage);
  assert.equal(hash(readFileSync(packageFile)), pkgHashes.package);
  execFileSync("/usr/bin/unzip", ["-q", packageFile, "-d", pluginFolder]);
  for (const file of ["index.js", "typst-worker.mjs"]) assert.equal(hash(readFileSync(`${pluginFolder}/${file}`)), pkgHashes[file]);
  writeFileSync(`${storage}/settings.json`, JSON.stringify(stockSurfaces ? {mode, fixtureSentinel: 'E1-06 preserve'} : {mode}), {flag:'wx'});
  const handle = child(`${root}/resources/kernel/SiYuan-Kernel`, ["serve", "--wd", `${root}/resources`,
    "--workspace", workspace, "--home-dir", childHome, "--port", "38175", "--fixed-port=false", "--mode", "prod", "--lang", "en"], "/fixture");
  report.seed = { status: handle.status };
  await waitUntil(async () => {
    assertRunning(handle);
    try { return (await kernel("/api/system/bootProgress")).progress === 100; } catch { return false; }
  }, 35000, "kernel seed readiness");
  assert.equal(await kernel("/api/system/version"), "3.8.12");
  assert.equal((await kernel("/api/system/getWorkspaceInfo", {})).workspaceDir, workspace);
  assert.equal((await kernel("/api/setting/setBazaar", { trust: true })).trust, true);
  assert.equal((await kernel("/api/petal/setPetalEnabled", { packageName: plugin, enabled: true })).enabled, true);
  const notebook = (await kernel("/api/notebook/createNotebook", { name: "E1-01 synthetic" })).notebook.id;
  assert.match(notebook, idPattern);
  const createDoc = async (path, markdown) => {
    const answer = await waitUntil(async () => {
      const row = await kernel('/api/filetree/createDocWithMd', { notebook, path, markdown, withMath:true }, true);
      if (row.code === 0) return row;
      assert.equal(row.data?.reason, 'indexUnavailable', `cannot create fixture: ${row.msg}`);
      return false;
    }, 8000, 'path index ready for fixture creation');
    const id = typeof answer.data === 'string' ? answer.data : answer.data.id;
    assert.match(id, idPattern);
    return id;
  };
  let other = null;
  if (stockSurfaces) {
    const second = await createDoc('/E106 Tab B', 'Stock second editor.\n\n$$\ns+t\n$$\n\n| Header |\n| --- |\n| $i+j$ |\n');
    const secondRows = await waitUntil(async () => {
      const found = await kernel('/api/query/sql', {stmt:expectedRows(second)});
      return found.length === 4 && found.some(e=>e.type==='m') && found.some(e=>e.type==='t') ? found : false;
    }, 8000, 'stored stock popup target and table');
    other = { id:second, linkBlock:secondRows.find(e=>e.type==='m').id, before:await captureStorage(kernel, second) };
    assert.match(other.linkBlock,idPattern);
  }
  const markdown = String.raw`Plain $c+d$ and explicit $\t{ a+b }$ inline.${other ? ` [Popup target](siyuan://blocks/${other.linkBlock})` : ''}

$$
\t{ a+b }
$$

$$
\t{ "A酉阈" }
$$
`;
  const docId = await createDoc(stockSurfaces ? '/E106 Tab A' : '/E1-01 restart', markdown);
  const rows = await waitUntil(async () => {
    const matches = await kernel("/api/query/sql", { stmt: expectedRows(docId) });
    if (matches.length !== 4) return false;
    assert.ok(matches.every((row) => row.box === notebook && idPattern.test(row.id)));
    return matches;
  }, 8000, "four stored fixture blocks");
  for (const { id } of rows) await kernel("/api/attr/setBlockAttrs", { id, attrs: { "custom-e1-01-restore": id } });
  const before = await captureStorage(kernel, docId);
  assert.ok(before.every((row) => row.attrs["custom-e1-01-restore"] === row.id));
  report.seed = { ...report.seed, docId, notebook, before, ...(other ? {other} : {}) };
  handle.proc.kill("SIGTERM");
  assert.ok(await finish(handle, 12000), "seed kernel did not exit");
  assert.deepEqual(kernelIds(), [], "seed kernel remains alive");
  const docs = (other ? [docId, other.id] : [docId]).map(id=>({ id, file:`${workspace}/data/${notebook}/${id}.sy` }));
  report.seed.documentHashes = Object.fromEntries(docs.map(({id,file})=>[id,hash(readFileSync(file))]));
  make(`${process.env.HOME}/.config/siyuan`);
  writeFileSync(`${process.env.HOME}/.config/siyuan/workspace.json`, JSON.stringify([workspace]), { flag: "wx" });
  return { docId, before };
}

async function connectCdp(url) {
  const endpoint = new URL(url);
  assert.equal(endpoint.protocol, "ws:");
  assert.equal(endpoint.host, "127.0.0.1:39224");
  const socket = new WebSocket(url);
  await Promise.race([new Promise((resolve, reject) => {
    socket.addEventListener("open", resolve, { once: true });
    socket.addEventListener("error", reject, { once: true });
  }), delay(8000, null, { ref: false }).then(() => { throw new Error("CDP websocket connect timed out"); })]);
  const pending = new Map();
  let sequence = 0;
  socket.addEventListener("message", (event) => {
    const response = JSON.parse(event.data);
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
    call(method, params = {}) {
      const id = ++sequence;
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => { pending.delete(id); reject(new Error(`CDP timed out: ${method}`)); }, 10000);
        pending.set(id, { resolve, reject, timer });
        socket.send(JSON.stringify({ id, method, params }));
      });
    },
    close() { socket.close(); },
  };
}
async function evalPage(cdp, expression) {
  return (await cdp.call("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true })).result.value;
}
function checkMath(state, docId, before) {
  assert.deepEqual(state.activeDocIds, [docId], "restored document must be the only visible editor");
  assert.equal(state.frontend, "desktop");
  assert.equal(state.mode, mode);
  assert.equal(state.math.length, expected.length);
  for (const [i, fixture] of expected.entries()) {
    const actual = state.math[i];
    assert.ok(before.some(({ id }) => id === actual.id), `case ${i}: kernel fixture ID is not present`);
    assert.equal(actual.display, fixture.display);
    assert.equal(actual.content, fixture.content);
    assert.equal(actual.claimed, fixture.typst);
    assert.equal(actual.previews, fixture.typst ? 1 : 0);
    assert.equal(actual.katex, !fixture.typst);
    assert.equal(actual.svgVisible, fixture.typst);
    if (fixture.typst) {
      assert.equal(actual.diagnostic, null);
      assert.ok(actual.width > 0 && actual.height > 0);
    } else assert.ok(actual.katexVisible);
    if (fixture.cjk) assert.equal(actual.glyphPathCount, 3);
  }
}
async function stockMatrix(page, origin, docId, other, entry, openFixture) {
  const frames = entry.stockSurfaces = {};
  const options = JSON.stringify({origin, docs:[docId, other.id], linkBlock:other.linkBlock});
  const observe = async (name, predicate, label) => waitUntil(async () => {
    frames[name] = await evalPage(page, `(${surfaces})(${options})`);
    return frames[name] && predicate(frames[name]) ? frames[name] : false;
  }, 15000, label);
  const svg = row => row?.claimed && row.nodeVisible && row.svgVisible && row.svgs === 1 && !row.katexVisible;
  const secondReady = state => state.mode === mode && state.active === other.id && state.math.length === 2 &&
    state.math.some(r=>r.source === 's+t' && r.block === other.linkBlock && svg(r)) &&
    state.math.some(r=>r.source === 'i+j' && r.table && svg(r));
  const click = async ({x,y,hittable}) => {
    assert.equal(hittable,true);
    await page.call('Input.dispatchMouseEvent',{type:'mouseMoved',x,y});
    await page.call('Input.dispatchMouseEvent',{type:'mousePressed',x,y,button:'left',buttons:1,clickCount:1});
    await page.call('Input.dispatchMouseEvent',{type:'mouseReleased',x,y,button:'left',buttons:0,clickCount:1});
  };
  const primary = await observe('firstVisible', state=>state.active===docId && state.mode===mode && state.math.length===expected.length && state.math.every(svg),
    'visible Typst in primary editor');
  assert.ok(primary.tabs.every(({tab}) => tab), 'fixture tabs need genuine host tab identities');
  if (openFixture) {
    const popupAnchor = await observe('hoverTarget', ({hover})=>hover?.hittable, 'native synthetic link hover target');
    const {x,y} = popupAnchor.hover;
    await page.call('Input.dispatchMouseEvent',{type:'mouseMoved',x,y});
    const popup = await observe('popup', (state)=>state.popovers.some(p=>!p.nestedInTab && p.math.some(r=>r.block===other.linkBlock && r.source==='s+t' && svg(r))),
      'native stock floating protyle, not a manually constructed DOM root');
    assert.equal(popup.active,docId);
    // Dismiss the native popup before opening B as a document. Otherwise stock
    // may save its focused-block range rather than the complete B doc view.
    await page.call('Input.dispatchMouseEvent',{type:'mouseMoved',x:1,y:1});
    await page.call('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',code:'Escape',windowsVirtualKeyCode:27});
    await page.call('Input.dispatchKeyEvent',{type:'keyUp',key:'Escape',code:'Escape',windowsVirtualKeyCode:27});
    await observe('popupClosed', (s)=>s.popovers.length===0 && s.active===docId, 'native hover popup dismissed');
    assert.equal(await evalPage(page, `window.openFileByURL('siyuan://blocks/${other.id}')`), true);
  } else {
    // Stock restores the saved inactive header before mounting its Protyle.
    // Match this fresh fixture's unique title, click the existing native header,
    // then require the exact stored Protyle/document ID and source on activation.
    assert.equal(report.boots[0].savedLayoutContainsSecond,true);
    const predicate = snapshot=>snapshot.sampleHeaders.filter(h=>h.text==='E106 Tab B' && h.target?.hittable);
    const existing = await observe('secondRestoredHeader', (state)=>predicate(state).length===1, 'restored B header (can be lazy-mounted)');
    const [header] = predicate(existing);
    assert.notEqual(header.id,primary.tabs.find(t=>t.doc===docId)?.tab);
    entry.inactiveHeaderAlreadyRestored = header.id;
    entry.inactivePaneMountedBeforeClick = existing.tabs.some(t=>t.doc===other.id);
    await click(header.target);
  }
  const second = await observe('secondVisible', secondReady, 'Typst display and table math visible on B');
  assert.equal(second.tabs.length,2);
  const firstHeader = await observe('firstHeader', state=>state.tabs.some(t=>t.doc===docId && t.header?.hittable), 'native A tab header');
  await click(firstHeader.tabs.find(t=>t.doc===docId).header);
  await observe('firstReturn', state=>state.active===docId && state.math.length===expected.length && state.math.every(svg),
    'return to tab A preserves native Typst');
}

async function boot(docId, before, openFixture) {
  const flags = ["--disable-setuid-sandbox", "--disable-gpu", "--ozone-platform=x11", "--remote-debugging-port=39224"];
  const handle = child(`${root}/siyuan`, flags, "/fixture");
  const entry = { openedManually: openFixture, flags, process: handle.status, kernelPid: null, snapshot: null };
  report.boots.push(entry);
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
    assert.match(desktop.info["User-Agent"], /SiYuan\/3\.8\.12 .* Electron\/44\.11\.5/);
    entry.userAgent = desktop.info["User-Agent"];
    const origin = new URL(desktop.target.url).origin;
    page = await connectCdp(desktop.target.webSocketDebuggerUrl);
    entry.desktopPrelude = await waitUntil(async () => {
      const actual = await evalPage(page, `({ href:location.href, origin:location.origin, app:typeof window.openFileByURL })`);
      entry.lastPrelude = actual;
      return actual?.origin === origin ? actual : false;
    }, 7000, 'stock native page committed its loopback origin');
    const pids = kernelIds();
    assert.equal(pids.length, 1);
    entry.kernelPid = pids[0];
    assert.equal(await evalPage(page, `fetch('/api/system/version').then(r=>r.json()).then(r=>r.data)`), "3.8.12");
    const info = await evalPage(page, `fetch('/api/system/getWorkspaceInfo',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'}).then(r=>r.json()).then(r=>r.data)`);
    assert.equal(info.workspaceDir, workspace);
    if (openFixture) {
      await waitUntil(async () => await evalPage(page, `window.siyuan?.isReady === true && typeof window.openFileByURL==='function' && window.__typstNextRenderMode?.get()===${JSON.stringify(mode)}`), 20000, "native editor and layout ready");
      entry.openDispatch = await evalPage(page, `window.openFileByURL('siyuan://blocks/${docId}${stockSurfaces ? '' : '?focus=1'}')`);
      if (stockSurfaces) assert.equal(entry.openDispatch,true);
    }
    await waitUntil(async () => {
      entry.snapshot = await evalPage(page, `(${measure})(${JSON.stringify({ origin, docId })})`);
      return entry.snapshot?.math?.length === expected.length && entry.snapshot.math.filter((node) => node.svgVisible).length === expected.filter(node=>node.typst).length;
    }, 35000, "visible restored fixture with typst renders");
    checkMath(entry.snapshot, docId, before);
    if (stockSurfaces) await stockMatrix(page, origin, docId, report.seed.other, entry, openFixture);
    const memory = {};
    for (const file of ["index.js", "typst-worker.mjs"]) {
      memory[file] = await evalPage(page, `(async()=>{const r=await fetch('/plugins/${plugin}/${file}',{cache:'no-store'});if(!r.ok) throw Error('asset status '+r.status);return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',await r.arrayBuffer())),b=>b.toString(16).padStart(2,'0')).join('');})()`);
      assert.equal(memory[file], pkgHashes[file]);
    }
    entry.servedSha256 = memory;
    const apiByPage = async (endpoint, data) => {
      const response = await evalPage(page, `fetch(${JSON.stringify(endpoint)},${JSON.stringify({ method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(data) })}).then(r=>r.json())`);
      assert.equal(response.code, 0, endpoint);
      return response.data;
    };
    entry.snapshotStorage = await captureStorage(apiByPage, docId);
    assert.deepEqual(entry.snapshotStorage, before, "storage changed during Electron session");
    if (stockSurfaces) {
      const {id, before:otherBefore} = report.seed.other;
      entry.secondSnapshotStorage = await captureStorage(apiByPage, id);
      assert.deepEqual(entry.secondSnapshotStorage, otherBefore);
      entry.settings = JSON.parse(readFileSync(`${workspace}/data/storage/petal/${plugin}/settings.json`, 'utf8'));
      assert.deepEqual(entry.settings,{mode, fixtureSentinel:'E1-06 preserve'});
    }
    assert.equal(await evalPage(page, "window.siyuan.config.fileTree.tabStartupMode"), 0, "stock startup should restore saved editor layout");
    assert.equal(await evalPage(page, `Boolean(document.querySelector('#barMainMenu')?.click() ?? document.querySelector('#barMainMenu'))`), true);
    await waitUntil(() => evalPage(page, `Boolean(document.querySelector('#commonMenu button[data-id="safeQuit"]'))`), 6000, "stock Safe Quit menu item");
    assert.equal(await evalPage(page, `(() => {const item=document.querySelector('#commonMenu button[data-id="safeQuit"]');if(!item)return false;setTimeout(()=>item.click(),50);return true;})()`), true);
    entry.quit = "stock-safeQuit";
    const exit = await finish(handle, 20000);
    assert.deepEqual(exit, { code: 0, signal: null }, "desktop process did not quit cleanly");
    await waitUntil(() => kernelIds().length === 0, 10000, "desktop-owned kernel exited");
    const conf = JSON.parse(readFileSync(`${workspace}/conf/conf.json`, "utf8"));
    const layout = conf.uiLayout?.layout;
    function containsDoc(value, id) {
      if (Array.isArray(value)) return value.some(item => containsDoc(item, id));
      if (!value || typeof value !== "object") return false;
      return value.rootId === id || value.blockId === id || Object.values(value).some(item => containsDoc(item, id));
    }
    entry.savedLayoutContainsFixture = containsDoc(layout, docId);
    assert.ok(entry.savedLayoutContainsFixture, "native Safe Quit did not persist the fixture's layout");
    if (stockSurfaces) {
      entry.savedLayoutContainsSecond = containsDoc(layout, report.seed.other.id);
      assert.equal(entry.savedLayoutContainsSecond,true);
      entry.persistedDocumentHashes = Object.fromEntries(Object.keys(report.seed.documentHashes).map(id =>
        [id, hash(readFileSync(`${workspace}/data/${report.seed.notebook}/${id}.sy`))]));
      assert.deepEqual(entry.persistedDocumentHashes, report.seed.documentHashes);
    }
  } finally { page?.close(); }
}

try {
  pathGuard();
  report.candidate = { electronSha256: hash(readFileSync(`${root}/siyuan`)), kernelSha256: hash(readFileSync(`${root}/resources/kernel/SiYuan-Kernel`)), ...pkgHashes };
  const { docId, before } = await prepare();
  await boot(docId, before, true);
  await boot(docId, before, false);
  assert.notEqual(report.boots[0].process.pid, report.boots[1].process.pid);
  assert.notEqual(report.boots[0].kernelPid, report.boots[1].kernelPid);
  report.passed = true;
  console.log(`${stockSurfaces ? 'E1-06 stock surfaces' : 'E1-01'} Linux Electron restart PASS: ${docId}`);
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
    // The namespace contains only this harness and its packaged app processes.
    for (const pid of kernelIds()) {
      try { process.kill(pid, "SIGTERM"); } catch (error) { if (error.code !== "ESRCH") throw error; }
    }
    try { await waitUntil(() => kernelIds().length === 0, 4000, "failure cleanup"); } catch (error) { report.errors.push(error.message); }
  }
  report.remainingKernelPids = kernelIds();
  writeFileSync("/fixture/report.json", JSON.stringify(report, null, 2), { flag: "wx" });
}
