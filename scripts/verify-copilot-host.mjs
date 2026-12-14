#!/usr/bin/env node
/**
 * Linux only. Requires private mount, PID and network namespaces.
 * node scripts/verify-copilot-host.mjs <SiYuan 3.8.12 resources> <Copilot 2.8.24 checkout> <plugin dist>
 * Use a trusted build and the official Linux x86_64 resources. Never pass a running workspace.
 * Only the pinned Copilot transport functions run. No model, browser, token or external service.
 */
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { closeSync, mkdirSync, openSync, readFileSync, readlinkSync, realpathSync, writeFileSync } from 'node:fs';
import { networkInterfaces } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const kernelSha = '444d1444d0b1d5cd653fcbd1f5266365ce48e42ac27f48b5ee30ace99d3f7e31';
// Achuan-2/siyuan-plugin-copilot @ 8a4336f941eff9e4d7d612be38932eb980540a37
const clientSha = '5a1395acc4ad0661bd909443c94e6dd357d420d867696c3c8764f4e5566b1b03';

function isolate(stock, copilot, dist) {
  assert.equal(process.platform, 'linux');
  assert.ok(stock && copilot && dist, 'Expected SiYuan resources, Copilot checkout and plugin dist');
  const inputs = [
    stock, join(copilot, 'src/tools/index.ts'), join(dist, 'plugin.json'), join(dist, 'kernel.js'),
    process.execPath, fileURLToPath(import.meta.url),
  ].map(path => realpathSync(path));
  const namespaces = ['net', 'mnt', 'pid'].map(name => readlinkSync('/proc/self/ns/' + name));
  execFileSync('/usr/bin/unshare', [
    '--net', '--mount', '--pid', '--fork', '--mount-proc', '--propagation', 'private', '--kill-child=KILL',
    '/bin/bash', '-ec', `
      set -u
      umask 077
      [[ "$BASHPID" == 1 && "$(readlink /proc/self/ns/net)" != "$7" &&
         "$(readlink /proc/self/ns/mnt)" != "$8" && "$(readlink /proc/self/ns/pid)" != "$9" ]]
      /usr/sbin/ip link set lo up
      mount -t tmpfs -o mode=700,nosuid,nodev tmpfs /run
      cd /run
      mkdir home stock
      mount --bind "$1" stock
      mount -o remount,bind,ro,nosuid,nodev stock
      cp "$2" tools.ts
      cp "$3" plugin.json
      cp "$4" kernel.js
      cp "$5" node
      cp "$6" host.mjs
      for dir in /home /root /tmp /dev/shm; do
        mount -t tmpfs -o mode=700,nosuid,nodev tmpfs "$dir"
      done
      exec ./node host.mjs --isolated
    `, 'copilot-check', ...inputs, ...namespaces,
  ], { cwd: '/', env: { HOME: '/run/home', PATH: '/usr/bin:/bin:/usr/sbin:/sbin', LANG: 'C.UTF-8' },
    stdio: 'inherit', timeout: 120000, killSignal: 'SIGKILL' });
}

async function run() {
  assert.equal(process.pid, 1);
  assert.equal(process.cwd(), '/run');
  assert.deepEqual(Object.keys(networkInterfaces()), ['lo']);
  assert.ok(readFileSync('/proc/self/mountinfo', 'utf8').split('\n').some(line =>
    line.split(' ')[4] === '/run/stock' && line.split(' ')[5].split(',').includes('ro')));
  const binary = '/run/stock/kernel/SiYuan-Kernel';
  assert.equal(digest(readFileSync(binary)), kernelSha);
  const source = readFileSync('tools.ts', 'utf8').replaceAll('\r\n', '\n');
  const client = source.slice(source.indexOf('let mcpSessionId = null;'), source.indexOf('export async function initializeMcpTools()'));
  assert.equal(digest(client), clientSha, 'The Copilot MCP transport changed. Review it before using this test.');
  writeFileSync('client.mjs', client);
  const { listSiyuanMcpTools, callSiyuanMcpTool } = await import('./client.mjs');

  const { name } = JSON.parse(readFileSync('plugin.json', 'utf8'));
  assert.equal(name, 'siyuan-typst-math');
  const workspace = '/run/workspace';
  const plugin = join(workspace, 'data/plugins', name);
  const storage = join(workspace, 'data/storage/petal', name);
  mkdirSync(plugin, { recursive: true });
  mkdirSync(storage, { recursive: true });
  for (const file of ['plugin.json', 'kernel.js']) writeFileSync(join(plugin, file), readFileSync(file));
  writeFileSync(join(plugin, 'index.js'), '// kernel-only integration test');
  const saveMode = mode => writeFileSync(join(storage, 'settings.json'), JSON.stringify({ mode, usage: { infinity: 'oo' } }));
  saveMode('typst-first');

  const port = '38176';
  const origin = 'http://127.0.0.1:' + port;
  const nativeFetch = globalThis.fetch;
  globalThis.fetch = (url, opts) => {
    const endpoint = new URL(url, origin);
    assert.equal(endpoint.origin, origin);
    return nativeFetch(endpoint, { ...opts, redirect: 'error', signal: AbortSignal.timeout(8000) });
  };
  const api = async (path, body = {}) => {
    const response = await fetch(path, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
    });
    assert.equal(response.status, 200, path);
    const result = await response.json();
    if (path === '/api/filetree/createDocWithMd' && result.data?.reason === 'indexUnavailable') return null;
    assert.equal(result.code, 0, path + ' ' + result.msg);
    return result.data;
  };
  const log = openSync('kernel.log', 'wx');
  const kernel = spawn(binary, ['serve', '--wd', '/run/stock', '--workspace', workspace, '--home-dir', '/run/home',
    '--port', port, '--fixed-port=false', '--mode', 'prod', '--lang', 'en'], { stdio: ['ignore', log, log] });
  closeSync(log);
  const stopped = new Promise(resolve => kernel.once('exit', resolve));
  async function waitFor(fn) {
    const end = Date.now() + 30000;
    do {
      assert.equal(kernel.exitCode, null);
      const value = await fn();
      if (value) return value;
      await sleep(120);
    } while (Date.now() < end);
    throw new Error('Timed out waiting for synthetic workspace');
  }
  try {
    await waitFor(async () => (await api('/api/system/bootProgress').catch(() => null))?.progress === 100);
    assert.equal(await api('/api/system/version'), '3.8.12');
    assert.equal((await api('/api/system/getWorkspaceInfo')).workspaceDir, workspace);
    await api('/api/setting/setBazaar', { trust: true });
    const petal = await api('/api/petal/setPetalEnabled', { packageName: name, enabled: true });
    assert.ok(petal.enabled && petal.kernel?.existed && !petal.kernel.incompatible);

    const notebook = (await api('/api/notebook/createNotebook', { name: 'Synthetic formulas' })).notebook.id;
    const markdown = String.raw`# Chapter

Test $a+b$ and $c_d$ here. $x<y$ and $"text"$ and $x&y$ and $x > y$ and $\t{f(x)}$.

$$
x & = "a" + b
$$

## Section

$$
y = 3
$$

$$
\t{z+1}
$$`;
    const doc = await waitFor(() => api('/api/filetree/createDocWithMd', { notebook, path: '/Formula fixtures', markdown, withMath: true }));
    const id = typeof doc === 'string' ? doc : doc.id;
    const rows = await waitFor(async () => {
      const rows = await api('/api/block/getChildBlocks', { id });
      return rows.filter(row => row.type === 'm').length === 3 && rows;
    });
    const [block, other, prefix] = rows.filter(row => row.type === 'm').map(row => row.id);
    const inline = rows.find(row => row.type === 'p' && row.markdown.includes('c_d')).id;
    await api('/api/attr/setBlockAttrs', { id: block, attrs: {
      'custom-typst-equation-label': 'eq:first', 'custom-typst-equation-style': 'roman', 'custom-katexmath': '1',
    } });
    const kramdown = async id => (await api('/api/block/getBlockKramdown', { id })).kramdown;
    const tools = await listSiyuanMcpTools();
    const report = await verify({ tools, callSiyuanMcpTool, id, block, other, prefix, inline, kramdown, api, saveMode });
    console.log(JSON.stringify({ ...report, kernelSha, clientSha, pluginKernelSha: digest(readFileSync('kernel.js')) }));
  } catch (error) {
    console.error(readFileSync('kernel.log', 'utf8').split('\n').filter(line => line.includes('plugin:' + name)).slice(-10));
    throw error;
  } finally {
    kernel.kill('SIGTERM');
    assert.equal(await Promise.race([stopped, sleep(10000, null, { ref: false })]), 0);
  }
}

async function verify({ tools, callSiyuanMcpTool, id, block, other, prefix, inline, kramdown, api, saveMode }) {
  let calls = 0;
  const cases = [];
  const passed = name => { console.log('PASS', name); cases.push(name); };
  const expected = ['formula_context', 'formula_edit', 'formula_number'];
  const byName = {};
  for (const name of expected) {
    const matches = tools.filter(t => t.name.startsWith('plugin__siyuan_typst_math__' + name + '__'));
    assert.equal(matches.length, 1, name);
    const [tool] = matches;
    assert.ok(tool?.description && tool.inputSchema?.type === 'object', name);
    assert.ok(tool.name.length <= 64);
    byName[name] = tool.name;
  }
  passed('Copilot 2.8.24 discovers all three tools via tools/list');
  const call = async (name, args, error) => {
    ++calls;
    const text = await callSiyuanMcpTool(byName['formula_' + name], args);
    let value;
    try { value = JSON.parse(text); } catch { throw Error('Invalid JSON: ' + text.slice(0, 350)); }
    assert.equal(value.ok, !error, JSON.stringify(value).slice(0, 450));
    if (error) assert.equal(value.error, error);
    return value;
  };
  const context = async (opts = {}) => call('context', { documentId: id, ...opts });
  const read = async (blockId, slot = 0) => {
    const value = await call('context', { blockId });
    assert.equal(value.documentId, id);
    const found = value.rows.find(r => r.slot === slot && r.blockId === blockId);
    assert.ok(found, JSON.stringify(value).slice(0, 450));
    return found;
  };
  const target = row => ({ documentId: id, blockId: row.blockId, revision: row.revision });
  const edit = (row, source) => ({ ...target(row), slot: row.slot, source, engine: row.engine });
  const attrs = (key, attrs) => api('/api/attr/setBlockAttrs', { id: key, attrs });
  const defaults = await call('context', {});
  assert.equal(defaults.globalMode, 'typst-first');
  assert.equal(defaults.typstPreferences.infinity, 'oo');
  const initial = await context({ limit: 20 });
  assert.equal(initial.documentEngine, 'typst');
  assert.equal(initial.total, 10);
  const first = await read(block);
  assert.equal(first.engine, 'katex');
  assert.equal(first.label, 'eq:first');
  assert.equal(first.number, '(T-R.I)');
  assert.equal((await read(other)).engine, 'typst');
  assert.equal((await read(inline, 1)).source, 'c_d');
  assert.equal((await context({ query: 'eq:first' })).total, 1);
  assert.equal((await context({ limit: 2 })).nextOffset, 2);
  assert.equal((await context({ offset: 2, limit: 2 })).rows[0].source, 'x<y');
  for (let i = 0; i < 3; i++) assert.equal((await read(block)).revision, first.revision);
  passed('block language override, stored numbering, source filtering, paging, stable revisions');
  const old = await read(other);
  saveMode('katex-first');
  assert.equal((await call('context', {})).globalMode, 'katex-first');
  assert.equal((await read(other)).engine, 'katex');
  assert.equal((await read(prefix)).engine, 'typst');
  assert.equal((await read(inline, 6)).engine, 'typst');
  await call('edit', { ...edit(old, 'y = 42'), apply: true }, 'stale');
  await attrs(id, { 'custom-typstmath': '1' });
  assert.equal((await context()).documentEngine, 'typst');
  assert.equal((await read(block)).engine, 'katex');
  saveMode('typst-first');
  await attrs(id, { 'custom-typstmath': null, 'custom-katexmath': '1' });
  assert.equal((await context()).documentEngine, 'katex');
  assert.equal((await read(other)).engine, 'katex');
  assert.equal((await read(inline, 1)).engine, 'katex');
  await attrs(other, { 'custom-typstmath': '1' });
  assert.equal((await read(other)).engine, 'typst');
  await attrs(id, { 'custom-katexmath': null });
  passed('alias preference, live global change, document and block overrides, explicit prefixes, stale mode refusal');
  const current = await read(other);
  const fresh = edit(current, 'y = 42');
  const before = await kramdown(other);
  await call('edit', { ...fresh, engine: 'katex', apply: true }, 'language-mismatch');
  assert.equal((await call('edit', fresh)).applied, false);
  assert.equal(await kramdown(other), before);
  assert.equal((await call('edit', { ...fresh, apply: true })).applied, true);
  assert.equal((await read(other)).source, 'y = 42');
  await call('edit', { ...fresh, apply: true }, 'stale');
  assert.equal((await read(other)).engine, 'typst');
  passed('block edit preview, apply, readback, language mismatch and stale replay');
  const row = await read(inline, 1);
  const previous = await kramdown(inline);
  const change = edit(row, 'sqrt(3)');
  assert.equal((await call('edit', change)).applied, false);
  assert.equal(await kramdown(inline), previous);
  assert.equal((await call('edit', { ...change, apply: true })).applied, true);
  const clean = s => s.replace(/updated="\d{14}"/, '');
  assert.equal(clean(await kramdown(inline)), clean(previous.replace('$c_d$', '$sqrt(3)$')));
  assert.equal((await read(inline, 1)).source, 'sqrt(3)');
  passed('inline slot edit keeps text, siblings, quotes, ampersands and IAL');
  await call('number', { ...target(await read(inline)), style: 'chapter', apply: true }, 'block-only');
  await call('number', { ...target(await read(other)), label: 'eq:first', apply: true }, 'duplicate-label');
  const numbering = { ...target(await read(other)), style: 'roman', label: 'eq:second' };
  assert.equal((await call('number', numbering)).applied, false);
  assert.equal((await read(other)).label, null);
  const result = await call('number', { ...numbering, apply: true });
  assert.equal(result.number, '(T-R.II)');
  assert.equal(result.reference, '((' + other + ' "Typst"))');
  assert.equal((await read(other)).number, result.number);
  for (const [style, expected] of [['section', '(T-1.1.1)'], ['chapter', '(T-C1.1)'], ['decimal', '(T-N1)'], ['alphabetic', '(T-A)']]) {
    const changed = await call('number', { ...target(await read(other)), style, apply: true });
    assert.equal(changed.number, expected);
    assert.equal(changed.label, 'eq:second');
  }
  const cleared = await call('number', { ...target(await read(other)), label: '', apply: true });
  assert.equal(cleared.number, null);
  assert.equal((await read(other)).label, null);
  assert.equal((await read(other)).source, 'y = 42');
  assert.equal((await read(block)).label, 'eq:first');
  passed('number preview, duplicate/inline refusal, five formats, native reference, removal');
  return { calls, cases, tools: byName };
}

if (process.argv[2] === '--isolated') await run();
else isolate(...process.argv.slice(2));
