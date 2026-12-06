#!/usr/bin/env node
/**
 * Kernel-side probe for a second SiYuan host.
 *
 * It answers the questions that do not need a browser: which version is running,
 * how the kernel answers a missing private file, and whether a synthetic document
 * can be created and read back. Rendering and export still need a browser (see
 * docs/engineering/RELEASE-RUNBOOK.md for the tunnel + assertion steps).
 *
 *   node scripts/test/second-host-kernel-probe.mjs --base http://localhost:17807 --notebook <id> [--json]
 */

const argv = process.argv.slice(2);
const option = (name) => {
  const index = argv.indexOf(name);
  return index === -1 ? null : argv[index + 1] ?? null;
};
const base = option('--base');
const notebook = option('--notebook');
const json = argv.includes('--json');
if (!base) {
  console.error('usage: node scripts/test/second-host-kernel-probe.mjs --base <url> [--notebook <id>] [--json]');
  process.exit(2);
}

const post = async (path, body) => {
  const response = await fetch(`${base.replace(/\/$/, '')}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const text = await response.text();
  let parsed = null;
  try {
    parsed = text.length === 0 ? null : JSON.parse(text);
  } catch {
    parsed = null;
  }
  return { status: response.status, text, parsed };
};

const checks = [];
const record = (id, ok, detail) => checks.push({ id, ok, detail });

const version = await post('/api/system/version', {});
record('version', version.status === 200 && version.parsed?.code === 0, {
  status: version.status,
  version: version.parsed?.data ?? null,
});

// The plugin distinguishes "file missing" (202 + code 404) from "file present".
const missing = await post('/api/file/getFile', { path: '/data/storage/petal/typst-probe/never-written.json' });
record('private-getFile-missing', missing.status === 202 && missing.parsed?.code === 404, {
  status: missing.status,
  code: missing.parsed?.code ?? null,
});

if (notebook) {
  const markdown = '$$\n\\t{a^2 + b^2 = c^2}\n$$\n';
  const created = await post('/api/filetree/createDocWithMd', {
    notebook,
    path: `/kernel-probe-${Date.now()}`,
    markdown,
  });
  const docId = created.parsed?.data ?? null;
  record('create-document', created.parsed?.code === 0 && typeof docId === 'string', { docId });
  if (docId !== null) {
    const read = await post('/api/block/getBlockKramdown', { id: docId });
    const kramdown = read.parsed?.data?.kramdown ?? '';
    record('read-back-contains-formula', kramdown.includes('a^2 + b^2 = c^2'), { bytes: kramdown.length });
  }
}

const passed = checks.every((check) => check.ok === true);
if (json) {
  console.log(JSON.stringify({ schema: 'typst-second-host-kernel-probe/1', base, passed, checks }, null, 2));
} else {
  for (const check of checks) console.log(`${check.ok ? 'ok  ' : 'FAIL'} ${check.id} ${JSON.stringify(check.detail)}`);
  console.log(`\n${passed ? 'probe passed' : 'probe failed'} (${checks.length} checks; rendering and export are browser-side)`);
}
process.exit(passed ? 0 : 1);
