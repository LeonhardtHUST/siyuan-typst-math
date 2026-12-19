#!/usr/bin/env node
/**
 * Linux only. Requires private mount, PID and network namespaces.
 * node scripts/verify-copilot-host.mjs <SiYuan resources> <Copilot 2.8.24 checkout> <plugin dist> [official Linux tar.gz]
 * Use a trusted build and the official Linux x86_64 resources. Never pass a running workspace.
 * Only the pinned Copilot transport functions run. No model, browser, token or external service.
 */
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { closeSync, mkdirSync, openSync, readFileSync, readlinkSync, realpathSync, writeFileSync } from 'node:fs';
import { once } from 'node:events';
import { pipeline } from 'node:stream/promises';
import { networkInterfaces } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

const digest = bytes => createHash('sha256').update(bytes).digest('hex');
// Achuan-2/siyuan-plugin-copilot @ 8a4336f941eff9e4d7d612be38932eb980540a37
const clientSha = '5a1395acc4ad0661bd909443c94e6dd357d420d867696c3c8764f4e5566b1b03';

async function verifyArchive(stock, archive) {
  const { version, linuxSha256 } = JSON.parse(readFileSync(new URL('../siyuan-target.json', import.meta.url), 'utf8'));
  assert.match(version, /^\d+\.\d+\.\d+$/);
  assert.match(linuxSha256, /^[a-f0-9]{64}$/);
  const root = `siyuan-${version}-linux`;
  const bytes = readFileSync(archive ?? join(stock, '../..', root + '.tar.gz'));
  assert.equal(digest(bytes), linuxSha256, 'SiYuan archive does not match the pinned upstream release');
  // Hash the kernel from the very same verified bytes, independently of the unpacked resources.
  const tar = spawn('/usr/bin/tar', ['-xzOf', '-', '--', root + '/resources/kernel/SiYuan-Kernel'],
    { env: { PATH: '/usr/bin:/bin' }, stdio: ['pipe', 'pipe', 'inherit'] });
  const kernel = createHash('sha256');
  const [[code]] = await Promise.all([once(tar, 'close'), pipeline([bytes], tar.stdin), pipeline(tar.stdout, kernel)]);
  assert.equal(code, 0, 'Cannot extract pinned kernel');
  return { version, kernelSha: kernel.digest('hex') };
}

async function isolate(stock, copilot, dist, archive) {
  assert.equal(process.platform, 'linux');
  assert.ok(stock && copilot && dist, 'Expected SiYuan resources, Copilot checkout and plugin dist');
  const inputs = [
    stock, join(copilot, 'src/tools/index.ts'), join(dist, 'plugin.json'), join(dist, 'kernel.js'),
    process.execPath, fileURLToPath(import.meta.url),
  ].map(path => realpathSync(path));
  const { version, kernelSha } = await verifyArchive(inputs[0], archive);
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
      exec ./node host.mjs --isolated "\${10}" "\${11}"
    `, 'copilot-check', ...inputs, ...namespaces, version, kernelSha,
  ], { cwd: '/', env: { HOME: '/run/home', PATH: '/usr/bin:/bin:/usr/sbin:/sbin', LANG: 'C.UTF-8' },
    stdio: 'inherit', timeout: 120000, killSignal: 'SIGKILL' });
}

async function run(version, kernelSha) {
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
    assert.equal(await api('/api/system/version'), version);
    assert.equal((await api('/api/system/getWorkspaceInfo')).workspaceDir, workspace);
    await api('/api/setting/setBazaar', { trust: true });
    const petal = await api('/api/petal/setPetalEnabled', { packageName: name, enabled: true });
    assert.ok(petal.enabled && petal.kernel?.existed && !petal.kernel.incompatible);

    const notebook = (await api('/api/notebook/createNotebook', { name: 'Synthetic formulas' })).notebook.id;
    const markdown = String.raw`# Chapter

Test $a+b$ and $c_d$ here. $x<y$ and $f(x) := x + infinity + "text"$ and $x&y$ and $x > y$ and $\t{f(x)}$.

$$
\infty
$$

## Section

$$
y = 3
$$

$$
\t{f(z)+f}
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
    const report = await verify({ tools, callSiyuanMcpTool, id, block, other, prefix, inline, kramdown, api, saveMode, waitFor });
    console.log(JSON.stringify({ ...report, kernelSha, clientSha, pluginKernelSha: digest(readFileSync('kernel.js')) }));
  } catch (error) {
    console.error(readFileSync('kernel.log', 'utf8').split('\n').filter(line => line.includes('plugin:' + name)).slice(-10));
    throw error;
  } finally {
    kernel.kill('SIGTERM');
    assert.equal(await Promise.race([stopped, sleep(10000, null, { ref: false })]), 0);
  }
}

async function verify({ tools, callSiyuanMcpTool, id, block, other, prefix, inline, kramdown, api, saveMode, waitFor }) {
  let calls = 0;
  const cases = [];
  const passed = name => { console.log('PASS', name); cases.push(name); };
  const expected = ['formula_context', 'formula_create', 'formula_edit', 'formula_number', 'formula_convert', 'formula_format', 'formula_references', 'formula_audit',
    'formula_settings', 'formula_mode', 'formula_export', 'formula_symbols',
    'formula_outline', 'formula_trace', 'formula_usage', 'formula_complete', 'formula_check', 'formula_debug', 'formula_help',
    'search_equations', 'resolve_equation_reference', 'get_equation_backlinks',
    'insert_equation_reference', 'inspect_equation_references', 'repair_equation_reference'];
  const byName = {};
  // The kernel preserves a 12-hex hash and clips the capability name to 23 characters.
  for (const name of expected) {
    const matches = tools.filter(t => t.name.startsWith('plugin__siyuan_typst_math__' + name.slice(0, 23) + '__'));
    assert.equal(matches.length, 1, name);
    const [tool] = matches;
    assert.ok(tool?.description && tool.inputSchema?.type === 'object', name);
    assert.ok(tool.name.length <= 64);
    assert.doesNotMatch(tool.title ?? '', /^Typst Math · /);
    byName[name] = tool.name;
  }
  passed('Copilot 2.8.24 discovers all registered formula tools via tools/list');
  const call = async (name, args, error) => {
    ++calls;
    const text = await callSiyuanMcpTool(byName[name] ?? byName['formula_' + name], args);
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
  assert.ok(initial.typstEditing.join(" ").includes("W_T (0)"));
  assert.ok(defaults.typstEditing.length);
  assert.equal((await call("context", {blockId:block})).typstEditing, undefined);
  const scripts = await call('check', { source: 'W_T(0) + x^2(y) + X_alpha[k]', engine: 'typst' });
  assert.deepEqual(scripts.issues.map(i => i.start), [3, 25]);
  passed("Typst editing guidance and script attachment checks");
  const first = await read(block);
  assert.equal(first.engine, 'katex');
  assert.equal(first.label, 'eq:first');
  assert.equal(first.number, '(ⅰ)');
  assert.equal((await read(other)).engine, 'typst');
  assert.equal((await read(inline, 1)).source, 'c_d');
  assert.equal((await context({ query: 'eq:first' })).total, 1);
  assert.equal((await context({ limit: 2 })).nextOffset, 2);
  assert.equal((await context({ offset: 2, limit: 2 })).rows[0].source, 'x<y');
  for (let i = 0; i < 3; i++) assert.equal((await read(block)).revision, first.revision);
  passed('block language override, stored numbering, source filtering, paging, stable revisions');
  const overview = await call('outline', {documentId: id, kind: 'function'});
  assert.ok(overview.symbols.some(s => s.name === 'f' && s.definitions === 1 && s.calls === 2));
  const trace = await call('trace', {blockId: inline, slot: 6, position: 3});
  assert.equal(trace.definition.blockId, inline);
  assert.equal(trace.definition.slot, 3);
  assert.deepEqual(trace.occurrences.map(hit => hit.role), ['definition', 'call', 'call', 'reference']);
  assert.equal(trace.occurrences[3].blockId, prefix);
  const usage = await call('usage', {documentId: id});
  assert.equal(usage.counts.infinity, 1);
  assert.equal(usage.changes[0].target, 'f(x) := x + oo + "text"');
  assert.ok((await call('help', {keyword: 'frac'})).help);
  assert.ok((await call('complete', {source: 'al'})).matches.some(m => m.label === 'alpha'));
  assert.ok((await call('check', {source: '(x'})).issues.length);
  passed('document definitions, calls, alias preview, help, completion and diagnostics');
  const savedInline = await kramdown(inline);
  const converted = await call('convert', { blockId: inline, slot: 1 });
  assert.equal(converted.direction, 'typst-to-latex');
  const asTypst = await call('convert', { blockId: block });
  assert.equal(asTypst.direction, 'latex-to-typst');
  assert.equal(asTypst.target, '\\t{oo}');
  const formatted = await call('format', { blockId: inline, slot: 0 });
  assert.equal(formatted.target, 'a + b');
  assert.equal(await kramdown(inline), savedInline);
  const links = await call('references', { documentId: id, label: first.label });
  assert.equal(links.reference, '((' + block + ' "式"))');
  assert.equal((await call('audit', { documentId: id })).total, 0);
  passed('read-only conversion and formatting, reference generation and numbering audit');
  const settings = await call('settings', {});
  assert.equal(settings.current.mode, 'typst-first');
  assert.equal(settings.current.usage.infinity, 'oo');
  const update = { lightMath: 'on', usage: { infinity: 'infinity' } };
  const previewSettings = await call('settings', update);
  assert.equal(previewSettings.applied, false);
  assert.equal(previewSettings.next.lightMath, 'on');
  assert.equal((await call('settings', {})).current.lightMath, 'off');
  const saveSettings = { ...update, apply: true, revision: previewSettings.revision };
  const confirmedSettings = await call('settings', saveSettings);
  assert.ok(confirmedSettings.applied && confirmedSettings.reloadRequired);
  assert.equal((await call('settings', {})).current.lightMath, 'on');
  assert.equal((await call('context', {})).typstPreferences.infinity, 'infinity');
  await call('settings', saveSettings, 'stale');
  await call('settings', { lightMath: 'off', usage: { infinity: 'oo' }, apply: true, revision: confirmedSettings.revision });
  assert.equal((await call('context', {})).typstPreferences.infinity, 'oo');
  passed('settings preview, preference and light rendering writes, live readback and stale refusal');

  const symbols = await call('symbols', { query: 'alpha', blockId: block, limit: 3 });
  assert.equal(symbols.engine, 'katex');
  assert.ok(symbols.matches.some(item => item.insert === '\\alpha'));
  const typstSymbols = await call('symbols', { query: 'alpha', blockId: other, limit: 3 });
  assert.equal(typstSymbols.engine, 'typst');
  assert.ok(typstSymbols.matches.some(item => item.insert === 'alpha'));
  passed('symbol search follows formula and document language');

  const docSwitch = { documentId: id, mode: 'katex' };
  const docPreview = await call('mode', docSwitch);
  assert.equal(docPreview.current.mode, 'follow');
  assert.equal(docPreview.next.engine, 'katex');
  assert.equal((await read(other)).engine, 'typst');
  const saveDoc = { ...docSwitch, revision: docPreview.revision, apply: true };
  const confirmedDoc = await call('mode', saveDoc);
  assert.equal(confirmedDoc.applied, true);
  assert.equal((await read(other)).engine, 'katex');
  assert.equal((await read(prefix)).engine, 'typst');
  await call('mode', saveDoc, 'stale');
  const override = { blockId: other, mode: 'typst' };
  const blockPreview = await call('mode', override);
  assert.equal(blockPreview.next.engine, 'typst');
  const confirmedBlock = await call('mode', { ...override, apply: true, revision: blockPreview.revision });
  assert.equal((await read(other)).reason, 'block-attribute');
  await call('mode', { blockId: other, mode: 'follow', revision: confirmedBlock.revision, apply: true });
  assert.equal((await read(other)).engine, 'katex');
  await call('mode', { documentId: id, mode: 'follow', revision: (await call('mode', { documentId: id })).revision, apply: true });
  assert.equal((await read(other)).engine, 'typst');
  await call('mode', { blockId: inline }, 'block-only');
  passed('document and block language previews, writes, explicit prefixes, follow and stale refusal');

  const source = await call('export', { blockId: block, format: 'source' });
  assert.equal(source.text, first.source);
  assert.equal(source.applied, false);
  const markdown = await call('export', { blockId: block, format: 'markdown' });
  assert.equal(markdown.text, '$$\n' + first.source + '\n$$');
  assert.equal((await call('export', { blockId: inline, slot: 1, format: 'markdown' })).text, '$c_d$');
  const svg = { blockId: other, format: 'svg', scale: 2, background: 'white' };
  const svgPreview = await call('export', svg);
  assert.equal(svgPreview.applied, false);
  assert.equal(svgPreview.scale, 2);
  assert.equal(svgPreview.source, (await read(other)).source);
  assert.equal(svgPreview.background, 'white');
  await call('export', { ...svg, apply: true, revision: svgPreview.revision }, 'frontend-unavailable');
  assert.equal((await read(other)).revision, svgPreview.revision);
  passed('source and Markdown exports, SVG preview and refusal without a connected frontend');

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
  const preview = await call('edit', { ...fresh, source: 'W_T(0)' });
  assert.equal(preview.source, 'W_T(0)');
  assert.equal(preview.warnings[0].start, 3);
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
  assert.equal(result.number, '(ⅱ)');
  assert.equal(result.reference, '((' + other + ' "式"))');
  assert.equal((await read(other)).number, result.number);
  for (const [style, expected] of [['section', '(1.1.1)'], ['chapter', '(1-1)'], ['decimal', '(1)'], ['roman-upper', '(Ⅰ)'], ['circled', '①'], ['alphabetic', '(A)']]) {
    const changed = await call('number', { ...target(await read(other)), style, apply: true });
    assert.equal(changed.number, expected);
    assert.equal(changed.label, 'eq:second');
  }
  await api('/api/block/insertBlock', { dataType: 'markdown', data: 'See ' + result.reference + ' and ' + result.reference, previousID: prefix });
  await waitFor(async () => (await call('references', { blockId: other })).total === 2);
  const refs = await call('references', { blockId: other, limit: 1 });
  assert.equal(refs.nextOffset, 1);
  assert.equal(refs.backlinks[0].kind, 'native');
  const cleared = await call('number', { ...target(await read(other)), label: '', apply: true });
  assert.equal(cleared.number, null);
  assert.equal((await read(other)).label, null);
  assert.equal((await read(other)).source, 'y = 42');
  assert.equal((await read(block)).label, 'eq:first');
  passed('number preview, duplicate/inline refusal, seven formats, native reference, removal');
  const audit = await call('audit', { documentId: id });
  assert.equal(audit.issues[0].kind, 'unnumbered-target');
  passed('two native references in one paragraph and detection after removing a number');
  // The second notebook deliberately uses a different origin document.
  const library = (await api('/api/notebook/createNotebook', { name: 'Cross-book fixtures' })).notebook.id;
  const created = await waitFor(() => api('/api/filetree/createDocWithMd', {
    notebook: library, path: '/Citations', markdown: 'See the result.', withMath: true,
  }));
  const documentId = typeof created === 'string' ? created : created.id;
  const paragraph = await waitFor(async () => (await api('/api/block/getChildBlocks', { id: documentId })).find(row => row.type === 'p'));
  await waitFor(async () => (await api("/api/query/sql", {stmt: "SELECT id FROM blocks WHERE id='" + documentId + "'"}))?.length);
  const search = await call('search_equations', { scope: 'workspace', query: 'eq:first' });
  assert.ok(search.matches.some(item => item.blockId === block && item.number === '(ⅰ)'));
  const resolved = await call('resolve_equation_reference', { blockId: block, sourceDocumentId: documentId });
  assert.equal(resolved.state, 'resolved');
  assert.equal(resolved.text, 'Synthetic formulas › Formula fixtures › 式 (ⅰ)');
  const refSource = { documentId, blockId: paragraph.id, targetBlockId: block };
  const previewRef = await call('insert_equation_reference', refSource);
  assert.equal(previewRef.applied, false);
  assert.ok(!(await kramdown(paragraph.id)).includes(block));
  await call('insert_equation_reference', { ...refSource, revision: previewRef.revision, apply: true });
  assert.ok((await kramdown(paragraph.id)).includes(resolved.reference));
  await call('insert_equation_reference', { ...refSource, revision: previewRef.revision, apply: true }, 'stale');
  const backlinks = await waitFor(async () => (await call('get_equation_backlinks', { blockId: block })).backlinks.find(item => item.blockId === paragraph.id));
  assert.equal(backlinks.path, '/Cross-book fixtures/Citations');
  assert.deepEqual(backlinks.slots, [0]);
  const inspect = async () => (await call('inspect_equation_references', { documentId })).references[0];
  assert.equal((await inspect()).state, 'resolved');
  await attrs(block, { 'custom-typst-equation-label': '' });
  await attrs(other, { 'custom-typst-equation-label': 'eq:repaired', 'custom-typst-equation-style': 'decimal' });
  await waitFor(async () => (await inspect()).state === 'unnumbered');
  const repair = { ...refSource, kind: 'native', slot: 0, targetBlockId: other };
  const plan = await call('repair_equation_reference', repair);
  assert.equal(plan.previousTarget, block);
  await call('repair_equation_reference', { ...repair, revision: plan.revision, apply: true });
  const repaired = await inspect();
  assert.equal(repaired.state, 'resolved');
  assert.equal(repaired.targetBlockId, other);
  await attrs(paragraph.id, { 'custom-typst-equation-ref': id + '#eq:unknown' });
  const replaceLabel = { ...refSource, kind: 'label', targetBlockId: other };
  const next = await call('repair_equation_reference', replaceLabel);
  assert.equal(next.previous, id + '#eq:unknown');
  await call('repair_equation_reference', { ...replaceLabel, revision: next.revision, apply: true });
  await waitFor(async () => (await call('inspect_equation_references', { documentId })).references
    .some(entry => entry.kind === 'label' && entry.state === 'resolved' && entry.targetBlockId === other));
  passed('workspace search, citation formatting, native insertion, backlinks, audit and verified repair across notebooks');
  const draft = { documentId: id, engine: "typst", source: "\\t{t=nT_s}" };
  const proposed = await call("create", draft);
  assert.equal(proposed.syntax.issues[0].fix, "n T");
  const debug = await call("debug", { engine: draft.engine, source: draft.source });
  assert.equal(debug.syntax.cached, true);
  assert.equal(debug.compilation.status, "unavailable");
  const corrected = { ...draft, source: "\\t{t=n T_s}" };
  const confirmed = await call("create", corrected);
  assert.equal(confirmed.syntax.status, "clean");
  const save = { ...corrected, revision: confirmed.revision, apply: true };
  const added = await call("create", save);
  assert.equal(added.syntax.cached, true);
  const createdFormula = await read(added.blockId);
  assert.equal(createdFormula.source, corrected.source);
  assert.equal(createdFormula.syntax.cached, true);
  await call("create", save, "stale");
  passed("create, debug fallback, product hints, syntax cache and append replay protection");
  return { calls, cases, tools: byName };
}

if (process.argv[2] === '--isolated') await run(process.argv[3], process.argv[4]);
else await isolate(...process.argv.slice(2));
