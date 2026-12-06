// @ts-check
// E6-02: assemble an SPDX-shaped package inventory from a captured module ledger.
//
// Input is the local build capture (`<capture>.modules.json`) plus the lock rows
// it resolves against and the installed manifest licenses. Output is a
// deterministic, path-free document: registered packages only, sorted by
// `name@version`, with the exact lock integrity string and the stages whose
// rendered code came from that package.
//
// This is an inventory, not a legal opinion: a package appearing here is not
// thereby license-reviewed, and `licenseDeclared` is copied from the package's
// own manifest field rather than audited.

/**
 * @param {{ ledger: { bunLock: string, stages: Record<string, any>, packages: Array<{ name: string, version: string | null, integrity: string | null, inLock: boolean }> },
 *   manifests?: Record<string, { license?: string, version?: string }>, documentName?: string }} input
 */
export function assembleSbom(input) {
  const { ledger } = input;
  const manifests = input.manifests ?? {};
  const documentName = input.documentName ?? 'typst-math-build-inventory';
  if (ledger === null || typeof ledger !== 'object') throw new TypeError('ledger must be an object');
  if (!Array.isArray(ledger.packages)) throw new TypeError('ledger.packages must be an array');

  const stageByPackage = new Map();
  for (const [stage, summary] of Object.entries(ledger.stages ?? {})) {
    for (const row of summary?.packages ?? []) {
      const entry = stageByPackage.get(row.name) ?? [];
      entry.push({ stage, renderedBytes: row.renderedBytes, modules: row.modules });
      stageByPackage.set(row.name, entry);
    }
  }

  const packages = ledger.packages
    .map((row) => {
      const manifest = manifests[row.name] ?? {};
      const version = row.version ?? manifest.version ?? null;
      return {
        name: row.name,
        version,
        licenseDeclared: typeof manifest.license === 'string' && manifest.license.length > 0 ? manifest.license : null,
        integrity: row.integrity,
        inLock: row.inLock === true,
        stages: (stageByPackage.get(row.name) ?? []).sort((left, right) => (left.stage < right.stage ? -1 : left.stage > right.stage ? 1 : 0)),
      };
    })
    .sort((left, right) => {
      const l = `${left.name}@${left.version ?? ''}`;
      const r = `${right.name}@${right.version ?? ''}`;
      return l < r ? -1 : l > r ? 1 : 0;
    });

  const unresolved = packages.filter((row) => row.version === null || row.integrity === null || row.inLock === false);
  return {
    spdxVersion: 'SPDX-2.3',
    name: documentName,
    dataLicense: 'CC0-1.0',
    documentDescribes: packages.map((row) => `npm:${row.name}@${row.version ?? 'unknown'}`),
    lockDigest: ledger.bunLock,
    packages: packages.map((row) => ({
      SPDXID: `SPDXRef-Package-npm-${row.name.replace(/[^A-Za-z0-9.-]/g, '-')}-${row.version ?? 'unknown'}`,
      name: row.name,
      versionInfo: row.version,
      licenseDeclared: row.licenseDeclared ?? 'NOASSERTION',
      externalRefs: row.integrity === null ? [] : [{ referenceCategory: 'PACKAGE-MANAGER', referenceType: 'purl', referenceLocator: `pkg:npm/${row.name}@${row.version}?checksum=${row.integrity}` }],
      comment: `rendered stages: ${row.stages.map((row) => row.stage).join(', ') || 'none'}`,
    })),
    unresolved,
    notes: [
      'Inventory derived from one local build capture; it is not a release SBOM and grants no clearance.',
      'licenseDeclared is the package manifest field, not an audited conclusion.',
      'Only packages whose rendered code entered a captured chunk are listed.',
    ],
  };
}

// CLI: turn a capture module ledger into an SPDX document. Licences are read from
// each package's own package.json so nothing is asserted from memory.
//
//   node scripts/publication/sbom.mjs --capture <capture.json.modules.json> --out <file>
if (import.meta.main) {
  const { readFileSync, writeFileSync } = await import('node:fs');
  const { join, dirname } = await import('node:path');
  const { fileURLToPath } = await import('node:url');
  const repo = fileURLToPath(new URL('../../', import.meta.url));
  const argv = process.argv.slice(2);
  const option = (name) => {
    const index = argv.indexOf(name);
    return index === -1 ? null : argv[index + 1] ?? null;
  };
  const capture = option('--capture');
  const out = option('--out');
  if (!capture || !out) {
    console.error('usage: node scripts/publication/sbom.mjs --capture <capture.json.modules.json> --out <file>');
    process.exit(2);
  }
  const ledger = JSON.parse(readFileSync(capture, 'utf8'));
  const manifests = {};
  for (const row of ledger.packages ?? []) {
    try { manifests[row.name] = JSON.parse(readFileSync(join(repo, 'node_modules', row.name, 'package.json'), 'utf8')); }
    catch { /* not installed, e.g. transitive-only */ }
  }
  const sbom = assembleSbom({ ledger, manifests, documentName: option('--name') ?? 'siyuan-typst-math build inventory' });
  writeFileSync(out, `${JSON.stringify(sbom, null, 2)}\n`);
  console.log(JSON.stringify({ out, packages: sbom.packages.length, withoutLicence: sbom.packages.filter((row) => row.licenseDeclared === null).map((row) => row.name) }));
}
