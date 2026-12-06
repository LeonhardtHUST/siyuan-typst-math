import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { lstat, readFile, readdir, realpath } from "node:fs/promises";
import { dirname, isAbsolute, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const LOCK_SCHEMA_VERSION = 1;
export const LOCK_SOURCE_OBSERVATION = "local-snapshot";
export const MAX_ASSET_COUNT = 512;
export const MAX_ASSET_BYTES = 64 * 1024 * 1024;
export const MAX_TOTAL_BYTES = 512 * 1024 * 1024;

const sha256Pattern = /^[0-9a-f]{64}$/;
const scriptDirectory = dirname(fileURLToPath(import.meta.url));
const repositoryRoot = resolve(scriptDirectory, "..");

export const DEFAULT_ROOT = join(repositoryRoot, "public");
export const DEFAULT_MANIFEST = join(scriptDirectory, "assets-lock.json");

export class ManifestError extends Error {
  constructor(message, details = []) {
    super(message);
    this.name = "ManifestError";
    this.details = details;
  }
}

export function describeAssetPathProblem(assetPath) {
  if (typeof assetPath !== "string") return "path must be a string";
  if (assetPath.length === 0) return "path must not be empty";
  if (assetPath.includes("\0")) return "path must not contain a NUL byte";
  if (assetPath.includes("\\")) return "path must use forward slashes only";
  if (isAbsolute(assetPath)) return "path must be relative to the asset root";
  if (/^[A-Za-z]:/.test(assetPath)) return "path must not carry a Windows drive prefix";
  if (assetPath.endsWith("/")) return "path must not end with a slash";
  const segments = assetPath.split("/");
  if (segments.some((segment) => segment.length === 0)) return "path must not contain empty segments";
  if (segments.some((segment) => segment === "." || segment === "..")) {
    return "path must not contain '.' or '..' segments";
  }
  return null;
}

export function validateManifest(manifest) {
  if (manifest === null || typeof manifest !== "object" || Array.isArray(manifest)) {
    throw new ManifestError("manifest must be a JSON object");
  }
  if (manifest.schemaVersion !== LOCK_SCHEMA_VERSION) {
    throw new ManifestError(`manifest schemaVersion must be ${LOCK_SCHEMA_VERSION}`);
  }
  if (manifest.sourceObservation !== LOCK_SOURCE_OBSERVATION) {
    throw new ManifestError(`manifest sourceObservation must be "${LOCK_SOURCE_OBSERVATION}"`);
  }
  if (!Array.isArray(manifest.assets)) {
    throw new ManifestError("manifest assets must be an array");
  }
  if (manifest.assets.length === 0) {
    throw new ManifestError("manifest assets must not be empty");
  }
  if (manifest.assets.length > MAX_ASSET_COUNT) {
    throw new ManifestError(`manifest assets must not exceed ${MAX_ASSET_COUNT} entries`);
  }
  const knownPaths = new Set();
  const foldedPaths = new Map();
  let declaredTotal = 0;
  const assets = manifest.assets.map((asset, index) => {
    const label = `assets[${index}]`;
    if (asset === null || typeof asset !== "object" || Array.isArray(asset)) {
      throw new ManifestError(`${label} must be an object`);
    }
    const pathProblem = describeAssetPathProblem(asset.path);
    if (pathProblem !== null) {
      throw new ManifestError(`${label} path is unsafe: ${pathProblem}`, [String(asset.path)]);
    }
    if (knownPaths.has(asset.path)) {
      throw new ManifestError(`${label} path is duplicated: ${asset.path}`, [asset.path]);
    }
    const folded = asset.path.toLowerCase();
    if (foldedPaths.has(folded)) {
      throw new ManifestError(
        `${label} path collides with ${foldedPaths.get(folded)} ignoring case: ${asset.path}`,
        [foldedPaths.get(folded), asset.path],
      );
    }
    knownPaths.add(asset.path);
    foldedPaths.set(folded, asset.path);
    if (!Number.isSafeInteger(asset.size) || asset.size < 0) {
      throw new ManifestError(`${label} size must be a non-negative safe integer`, [String(asset.size)]);
    }
    if (asset.size > MAX_ASSET_BYTES) {
      throw new ManifestError(`${label} size ${asset.size} exceeds the per-asset budget ${MAX_ASSET_BYTES}`);
    }
    if (typeof asset.sha256 !== "string" || !sha256Pattern.test(asset.sha256)) {
      throw new ManifestError(`${label} sha256 must be 64 lowercase hex characters`, [String(asset.sha256)]);
    }
    declaredTotal += asset.size;
    if (declaredTotal > MAX_TOTAL_BYTES) {
      throw new ManifestError(`declared total size exceeds the budget ${MAX_TOTAL_BYTES}`);
    }
    return { path: asset.path, size: asset.size, sha256: asset.sha256 };
  });
  if (manifest.totalBytes !== undefined && manifest.totalBytes !== declaredTotal) {
    throw new ManifestError(
      `manifest totalBytes ${String(manifest.totalBytes)} does not match the asset sum ${declaredTotal}`,
    );
  }
  return {
    schemaVersion: LOCK_SCHEMA_VERSION,
    sourceObservation: LOCK_SOURCE_OBSERVATION,
    assets,
    declaredTotal,
  };
}

export async function loadManifest(manifestPath = DEFAULT_MANIFEST) {
  const absolutePath = resolve(manifestPath);
  let sourceText = null;
  try {
    sourceText = await readFile(absolutePath, "utf8");
  } catch (cause) {
    throw new ManifestError(`cannot read manifest ${absolutePath}: ${cause.code ?? cause.message}`);
  }
  let parsed = null;
  try {
    parsed = JSON.parse(sourceText);
  } catch (cause) {
    throw new ManifestError(`manifest ${absolutePath} is not valid JSON: ${cause.message}`);
  }
  return validateManifest(parsed);
}

function isInside(rootDirectory, targetPath) {
  const relativePath = relative(rootDirectory, targetPath);
  return relativePath.length > 0 && !relativePath.startsWith("..") && !isAbsolute(relativePath) ? relativePath : null;
}

function resolveRootDirectory(rootDirectory) {
  try {
    return resolve(rootDirectory);
  } catch (cause) {
    throw new ManifestError(`invalid asset root: ${cause.message}`);
  }
}

async function hashFile(filePath) {
  const digest = createHash("sha256");
  let bytesRead = 0;
  for await (const chunk of createReadStream(filePath)) {
    bytesRead += chunk.length;
    digest.update(chunk);
  }
  return { sha256: digest.digest("hex"), bytesRead };
}

export async function verifyAsset(rootRealPath, asset) {
  const segments = asset.path.split("/");
  const candidate = join(rootRealPath, ...segments);
  if (isInside(rootRealPath, candidate) === null) {
    return { path: asset.path, status: "escape" };
  }
  let entryInfo = null;
  try {
    entryInfo = await lstat(candidate);
  } catch (cause) {
    if (cause.code === "ENOENT" || cause.code === "ENOTDIR") {
      return { path: asset.path, status: "missing" };
    }
    return { path: asset.path, status: "stat-error", detail: cause.code ?? cause.message };
  }
  if (entryInfo.isSymbolicLink()) {
    return { path: asset.path, status: "symlink" };
  }
  let resolvedPath = null;
  try {
    resolvedPath = await realpath(candidate);
  } catch (cause) {
    return { path: asset.path, status: "stat-error", detail: cause.code ?? cause.message };
  }
  if (isInside(rootRealPath, resolvedPath) === null) {
    return { path: asset.path, status: "escape", detail: resolvedPath };
  }
  if (!entryInfo.isFile()) {
    return { path: asset.path, status: "not-file" };
  }
  if (entryInfo.size > MAX_ASSET_BYTES) {
    return { path: asset.path, status: "size-budget", actualSize: entryInfo.size };
  }
  if (entryInfo.size !== asset.size) {
    return {
      path: asset.path,
      status: "size-mismatch",
      expectedSize: asset.size,
      actualSize: entryInfo.size,
    };
  }
  let observed = null;
  try {
    observed = await hashFile(candidate);
  } catch (cause) {
    return { path: asset.path, status: "read-error", detail: cause.code ?? cause.message };
  }
  if (observed.bytesRead !== asset.size) {
    return {
      path: asset.path,
      status: "size-mismatch",
      expectedSize: asset.size,
      actualSize: observed.bytesRead,
    };
  }
  if (observed.sha256 !== asset.sha256) {
    return {
      path: asset.path,
      status: "hash-mismatch",
      expectedSha256: asset.sha256,
      actualSha256: observed.sha256,
    };
  }
  return { path: asset.path, status: "ok", size: observed.bytesRead, sha256: observed.sha256 };
}

/**
 * @param {string} rootRealPath
 * @param {readonly {path: string}[]} assets
 * @returns {Promise<{ path: string, status: "unexpected" }[]>}
 */
async function findUnexpectedFiles(rootRealPath, assets) {
  const declared = new Set(assets.map((asset) => asset.path));
  const directories = new Set(
    assets.map((asset) => asset.path.split("/")[0]).filter((directory) => assets.some((asset) => asset.path.startsWith(`${directory}/`))),
  );
  const found = [];
  for (const directory of directories) {
    const visit = async (absolute, prefix) => {
      let entries;
      try {
        entries = await readdir(absolute, { withFileTypes: true });
      } catch (cause) {
        if (cause.code === "ENOENT") return;
        throw cause;
      }
      entries.sort((left, right) => left.name.localeCompare(right.name));
      for (const entry of entries) {
        const relative = `${prefix}/${entry.name}`;
        const child = join(absolute, entry.name);
        if (entry.isDirectory()) {
          await visit(child, relative);
          continue;
        }
        if (!declared.has(relative)) found.push({ path: relative, status: "unexpected" });
      }
    };
    await visit(join(rootRealPath, directory), directory);
  }
  return found;
}

export async function verifyAssets({ root = DEFAULT_ROOT, manifest } = {}) {
  if (manifest === undefined || manifest === null) {
    throw new ManifestError("verifyAssets needs a validated manifest");
  }
  const validated = validateManifest({
    schemaVersion: manifest.schemaVersion,
    sourceObservation: manifest.sourceObservation,
    assets: manifest.assets,
    totalBytes: manifest.totalBytes,
  });
  const requestedRoot = resolveRootDirectory(root);
  let rootRealPath = null;
  try {
    rootRealPath = await realpath(requestedRoot);
  } catch (cause) {
    throw new ManifestError(`cannot access asset root ${requestedRoot}: ${cause.code ?? cause.message}`);
  }
  const rootInfo = await lstat(rootRealPath);
  if (!rootInfo.isDirectory()) {
    throw new ManifestError(`asset root is not a directory: ${rootRealPath}`);
  }
  const results = [];
  for (const asset of validated.assets) {
    results.push(await verifyAsset(rootRealPath, asset));
  }
  // A crashed download leaves a hidden temporary file next to its target, and the
  // build copies and ships whatever sits in a locked directory. Every file under a
  // directory that the lock covers must therefore be a declared asset.
  for (const unexpected of await findUnexpectedFiles(rootRealPath, validated.assets)) {
    results.push(unexpected);
  }
  const failures = results.filter((result) => result.status !== "ok");
  return {
    ok: failures.length === 0,
    root: rootRealPath,
    manifestSchemaVersion: validated.schemaVersion,
    sourceObservation: validated.sourceObservation,
    checked: results.length,
    passed: results.length - failures.length,
    failed: failures.length,
    declaredTotal: validated.declaredTotal,
    results,
    failures,
  };
}

const usage = [
  "usage: node scripts/verify-assets.mjs [--root <dir>] [--manifest <file>] [--json]",
  "  reads local asset bytes only; never downloads, repairs or executes assets",
].join("\n");

export function parseArguments(argv) {
  const options = { root: DEFAULT_ROOT, manifest: DEFAULT_MANIFEST, json: false, help: false };
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];
    if (argument === "--json") {
      options.json = true;
    } else if (argument === "--root" || argument === "--manifest") {
      const value = argv[index + 1];
      if (value === undefined || value.length === 0 || value.startsWith("--")) {
        throw new ManifestError(`${argument} requires a value`);
      }
      if (argument === "--root") options.root = value;
      else options.manifest = value;
      index += 1;
    } else if (argument === "--help" || argument === "-h") {
      options.help = true;
    } else {
      throw new ManifestError(`unknown argument: ${argument}`);
    }
  }
  return options;
}

export function formatReport(report) {
  const lines = [`checked ${report.checked} assets under ${report.root}`];
  for (const result of report.results) {
    if (result.status === "ok") {
      lines.push(`ok       ${result.path} (${result.size} bytes)`);
      continue;
    }
    const detail = result.detail === undefined ? "" : ` ${result.detail}`;
    const sizes =
      result.expectedSize === undefined
        ? ""
        : ` expected ${result.expectedSize} actual ${result.actualSize}`;
    lines.push(`failed   ${result.status} ${result.path}${sizes}${detail}`);
  }
  lines.push(
    report.ok
      ? `passed ${report.passed}/${report.checked} assets`
      : `failed ${report.failed}/${report.checked} assets`,
  );
  return lines.join("\n");
}

async function runCli(argv) {
  let options = null;
  try {
    options = parseArguments(argv);
  } catch (error) {
    console.error(error.message);
    console.error(usage);
    return 2;
  }
  if (options.help) {
    console.log(usage);
    return 0;
  }
  let manifest = null;
  try {
    manifest = await loadManifest(options.manifest);
  } catch (error) {
    if (!(error instanceof ManifestError)) throw error;
    console.error(error.message);
    for (const detail of error.details) console.error(`  ${detail}`);
    return 2;
  }
  let report = null;
  try {
    report = await verifyAssets({ root: options.root, manifest });
  } catch (error) {
    if (!(error instanceof ManifestError)) throw error;
    console.error(error.message);
    return 2;
  }
  if (options.json) console.log(JSON.stringify(report, null, 2));
  else console.log(formatReport(report));
  return report.ok ? 0 : 1;
}

const invokedPath = process.argv[1] === undefined ? "" : resolve(process.argv[1]);
if (invokedPath.length > 0 && invokedPath === resolve(fileURLToPath(import.meta.url))) {
  runCli(process.argv.slice(2)).then(
    (exitCode) => process.exit(exitCode),
    (error) => {
      console.error(error instanceof Error ? error.message : String(error));
      process.exit(2);
    },
  );
}
