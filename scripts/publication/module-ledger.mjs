// @ts-check
// E6-02: turn a Rollup `chunk.modules` map into a privacy-safe module ledger.
//
// Output carries package names, versions, lock integrity strings and byte
// counts only. It never carries absolute paths, raw module IDs, sourcemap
// references or free-form compiler text, so the ledger can be published as part
// of a build receipt without leaking local layout.
//
// This is a rendered-contribution ledger, not an SBOM: `renderedLength` is the
// module's contributed output size, not the bytes it occupies after minification,
// and a package listed here is not thereby license-reviewed.

const NODE_MODULES = '/node_modules/';

/**
 * @param {string} id Rollup module id.
 * @returns {{ kind: 'package', name: string } | { kind: 'workspace' } | { kind: 'generated' }}
 */
export function classifyModuleId(id) {
  if (typeof id !== 'string' || id.length === 0) return { kind: 'generated' };
  // Virtual modules are prefixed with \0 by Rollup and by Vite plugins.
  if (id.startsWith('\0')) return { kind: 'generated' };
  const at = id.lastIndexOf(NODE_MODULES);
  if (at === -1) return id.includes('\0') ? { kind: 'generated' } : { kind: 'workspace' };
  const rest = id.slice(at + NODE_MODULES.length);
  const segments = rest.split('/');
  if (segments.length === 0 || segments[0].length === 0) return { kind: 'workspace' };
  // Nested node_modules (pnpm / duplicated installs) belong to the innermost package.
  const inner = rest.includes(NODE_MODULES.slice(1)) ? rest.slice(rest.lastIndexOf(NODE_MODULES.slice(1)) + NODE_MODULES.length - 1) : rest;
  const innerSegments = inner.split('/');
  const name = innerSegments[0].startsWith('@') ? innerSegments.slice(0, 2).join('/') : innerSegments[0];
  return name.length === 0 || name.endsWith('/') ? { kind: 'workspace' } : { kind: 'package', name };
}

/**
 * @param {string} lockText Raw `bun.lock` bytes decoded as UTF-8 (bun's own format, not strict JSON).
 * @returns {Map<string, { name: string, version: string, integrity: string | null, resolved: string }>} Keyed by `name@version`.
 */
export function parseLockPackages(lockText) {
  /** @type {Map<string, { name: string, version: string, integrity: string | null, resolved: string }>} */
  const rows = new Map();
  // `bun.lock` is not strict JSON (it uses trailing commas inside its own
  // array/object literals), so read the `packages` table line by line instead of
  // pretending a permissive JSON parse is authoritative.
  const start = lockText.indexOf('"packages"');
  if (start === -1) return rows;
  // Each package entry is one line: `"<key>": ["<name>@<version>", …, "<integrity>"],`.
  // Parse the line, not the bracket tree: dependency objects contain nested `]`.
  for (const line of lockText.slice(start).split('\n')) {
    const head = /^\s*"((?:[^"\\]|\\.)+)":\s*\[\s*"((?:[^"\\]|\\.)+)"/.exec(line);
    if (head === null) continue;
    const resolved = head[2];
    const split = resolved.lastIndexOf('@');
    if (split <= 0) continue;
    const name = resolved.slice(0, split);
    const version = resolved.slice(split + 1);
    if (!/^[0-9A-Za-z.+-]+$/.test(version)) continue;
    const integrity = /"(sha(?:512|384|256|1)-[^"]+)"/.exec(line);
    rows.set(`${name}@${version}`, {
      name,
      version,
      integrity: integrity === null ? null : integrity[1],
      resolved: head[1],
    });
  }
  return rows;
}

/**
 * @param {Record<string, { renderedLength?: number, code?: string | null }>} modules Rollup `chunk.modules`.
 * @param {{ versions?: Map<string, string> }} [options] Optional `name → version` hints (from installed package manifests).
 */
export function summarizeModules(modules, options = {}) {
  const versions = options.versions ?? new Map();
  /** @type {Map<string, { name: string, version: string | null, modules: number, renderedBytes: number }>} */
  const packages = new Map();
  let workspaceModules = 0;
  let workspaceBytes = 0;
  let generatedModules = 0;
  let generatedBytes = 0;
  for (const [id, info] of Object.entries(modules ?? {})) {
    const bytes = typeof info?.renderedLength === 'number' && Number.isFinite(info.renderedLength) ? info.renderedLength : 0;
    const kind = classifyModuleId(id);
    if (kind.kind === 'workspace') {
      workspaceModules += 1;
      workspaceBytes += bytes;
      continue;
    }
    if (kind.kind === 'generated') {
      generatedModules += 1;
      generatedBytes += bytes;
      continue;
    }
    const version = versions.get(kind.name) ?? null;
    const row = packages.get(kind.name) ?? { name: kind.name, version, modules: 0, renderedBytes: 0 };
    row.modules += 1;
    row.renderedBytes += bytes;
    packages.set(kind.name, row);
  }
  const sorted = [...packages.values()].sort((left, right) => (left.name < right.name ? -1 : left.name > right.name ? 1 : 0));
  return {
    workspace: { modules: workspaceModules, renderedBytes: workspaceBytes },
    generated: { modules: generatedModules, renderedBytes: generatedBytes },
    packages: sorted,
  };
}
