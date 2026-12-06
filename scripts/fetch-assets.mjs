#!/usr/bin/env node
import { createHash, randomBytes } from "node:crypto";
import { createReadStream } from "node:fs";
import { lstat, mkdir, realpath, rename, unlink, writeFile } from "node:fs/promises";
import { Readable } from "node:stream";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { ASSET_SOURCES, SourceTableError, validateSourceTable } from "./asset-sources.mjs";
import { DEFAULT_MANIFEST, DEFAULT_ROOT, ManifestError, loadManifest, validateManifest, verifyAsset } from "./verify-assets.mjs";

export const DEFAULT_TIMEOUT_MS = 120_000;

const TEMPORARY_ATTEMPTS = 3;
const REPLACEABLE_STATUSES = new Set(["missing", "size-mismatch", "hash-mismatch"]);

export class FetchError extends Error {
  constructor(message) {
    super(message);
    this.name = "FetchError";
  }
}

const isInside = (rootPath, targetPath) => {
  const relativePath = relative(rootPath, targetPath);
  if (relativePath.length === 0 || relativePath === "..") return false;
  if (relativePath.startsWith(`..${sep}`) || isAbsolute(relativePath)) return false;
  return true;
};

async function resolveAssetRoot(root) {
  const requestedPath = resolve(root);
  let rootInfo = null;
  try {
    rootInfo = await lstat(requestedPath);
  } catch (cause) {
    throw new FetchError(`cannot access asset root ${requestedPath}: ${cause.code ?? cause.message}`);
  }
  if (rootInfo.isSymbolicLink()) throw new FetchError(`asset root must not be a symbolic link: ${requestedPath}`);
  if (!rootInfo.isDirectory()) throw new FetchError(`asset root is not a directory: ${requestedPath}`);
  return realpath(requestedPath);
}

async function ensureDirectory(rootPath, segments) {
  let currentPath = rootPath;
  for (const segment of segments) {
    currentPath = join(currentPath, segment);
    let entryInfo = null;
    try {
      entryInfo = await lstat(currentPath);
    } catch (cause) {
      if (cause.code !== "ENOENT") {
        throw new FetchError(`cannot inspect ${currentPath}: ${cause.code ?? cause.message}`);
      }
      try {
        await mkdir(currentPath);
      } catch (mkdirCause) {
        if (mkdirCause.code !== "EEXIST") {
          throw new FetchError(`cannot create ${currentPath}: ${mkdirCause.code ?? mkdirCause.message}`);
        }
      }
      entryInfo = await lstat(currentPath);
    }
    if (entryInfo.isSymbolicLink()) throw new FetchError(`refusing to write through symbolic link ${currentPath}`);
    if (!entryInfo.isDirectory()) throw new FetchError(`asset directory is not a directory: ${currentPath}`);
    const resolvedPath = await realpath(currentPath);
    if (!isInside(rootPath, resolvedPath)) throw new FetchError(`asset directory escapes the root: ${resolvedPath}`);
  }
  return currentPath;
}

async function prepareTarget(rootPath, assetPath) {
  const segments = assetPath.split("/");
  const directoryPath = await ensureDirectory(rootPath, segments.slice(0, -1));
  const targetPath = join(directoryPath, segments[segments.length - 1]);
  let targetInfo = null;
  try {
    targetInfo = await lstat(targetPath);
  } catch (cause) {
    if (cause.code !== "ENOENT" && cause.code !== "ENOTDIR") {
      throw new FetchError(`cannot inspect ${targetPath}: ${cause.code ?? cause.message}`);
    }
  }
  if (targetInfo !== null && targetInfo.isSymbolicLink()) throw new FetchError(`refusing to replace symbolic link ${targetPath}`);
  if (targetInfo !== null && !targetInfo.isFile()) throw new FetchError(`asset target is not a regular file: ${targetPath}`);
  return targetPath;
}

function abortable(operation, signal) {
  if (signal.aborted) return Promise.reject(new FetchError("download timed out"));
  return new Promise((resolveOperation, rejectOperation) => {
    const onAbort = () => rejectOperation(new FetchError("download timed out"));
    signal.addEventListener("abort", onAbort, { once: true });
    Promise.resolve(operation).then(
      (value) => { signal.removeEventListener("abort", onAbort); resolveOperation(value); },
      (error) => { signal.removeEventListener("abort", onAbort); rejectOperation(error); },
    );
  });
}

async function readResponse(response, asset, signal, budget) {
  const digest = createHash("sha256");
  const chunks = [];
  let totalBytes = 0;
  const collect = (chunk) => {
    totalBytes += chunk.length;
    if (totalBytes > asset.size) {
      throw new FetchError(`stream exceeds the locked size ${asset.size} for ${asset.path}`);
    }
    if (totalBytes > budget.remaining) throw new FetchError(`download budget exhausted at ${asset.path}`);
    digest.update(chunk);
    chunks.push(chunk);
  };
  if (response.body !== null && response.body !== undefined && typeof response.body.getReader === "function") {
    const reader = response.body.getReader();
    try {
      for (;;) {
        const { done, value } = await abortable(reader.read(), signal);
        if (done) break;
        collect(Buffer.from(value.buffer, value.byteOffset, value.byteLength));
      }
    } finally {
      try {
        const cancellation = reader.cancel();
        if (cancellation !== undefined && typeof cancellation.catch === "function") cancellation.catch(() => {});
      } catch {}
    }
  } else if (typeof response.arrayBuffer === "function") {
    collect(Buffer.from(await abortable(response.arrayBuffer(), signal)));
  } else {
    throw new FetchError(`response body is not readable for ${asset.path}`);
  }
  budget.remaining -= totalBytes;
  if (totalBytes !== asset.size) {
    throw new FetchError(`size mismatch for ${asset.path}: expected ${asset.size} actual ${totalBytes}`);
  }
  const actualSha256 = digest.digest("hex");
  if (actualSha256 !== asset.sha256) {
    throw new FetchError(`sha256 mismatch for ${asset.path}: expected ${asset.sha256} actual ${actualSha256}`);
  }
  return Buffer.concat(chunks, totalBytes);
}

async function writeAtomically(targetPath, bytes) {
  for (let attempt = 0; attempt < TEMPORARY_ATTEMPTS; attempt += 1) {
    const temporaryPath = join(
      dirname(targetPath),
      `.${basename(targetPath)}.${process.pid}.${randomBytes(8).toString("hex")}.tmp`,
    );
    try {
      await writeFile(temporaryPath, bytes, { flag: "wx" });
    } catch (cause) {
      if (cause.code === "EEXIST") continue;
      await unlink(temporaryPath).catch(() => {});
      throw new FetchError(`cannot create a temporary asset file: ${cause.code ?? cause.message}`);
    }
    try {
      await rename(temporaryPath, targetPath);
      return;
    } catch (cause) {
      await unlink(temporaryPath).catch(() => {});
      throw new FetchError(`cannot atomically replace ${targetPath}: ${cause.code ?? cause.message}`);
    }
  }
  throw new FetchError(`cannot create a unique temporary file for ${targetPath}`);
}

async function readCheckedInCompiler(signal) {
  const repository = await realpath(fileURLToPath(new URL("../", import.meta.url)));
  const input = fileURLToPath(new URL("../vendor/typst-compiler-rc3-warning/typst_ts_web_compiler_bg.wasm", import.meta.url));
  const realInput = await realpath(input);
  const info = await lstat(input);
  if (!isInside(repository, realInput) || !info.isFile() || info.isSymbolicLink()) {
    throw new FetchError("checked-in compiler must be a regular file in this checkout");
  }
  return { ok: true, body: Readable.toWeb(createReadStream(realInput, { signal })) };
}

async function downloadAsset(context, asset, url) {
  const targetPath = await prepareTarget(context.rootPath, asset.path);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), context.timeoutMs);
  try {
    const response = await abortable(
      Promise.resolve().then(() => url === null ? readCheckedInCompiler(controller.signal)
        : context.fetchImpl(url, { signal: controller.signal, redirect: "error" })),
      controller.signal,
    );
    if (response === null || typeof response !== "object") throw new FetchError(`download failed with no response`);
    if (response.ok !== true) throw new FetchError(`download failed with HTTP ${String(response.status)}`);
    const bytes = await readResponse(response, asset, controller.signal, context.budget);
    await writeAtomically(targetPath, bytes);
    return bytes.length;
  } finally {
    clearTimeout(timer);
  }
}

export async function fetchAssets({
  root = DEFAULT_ROOT,
  manifest,
  sources = ASSET_SOURCES,
  offline = false,
  fetchImpl = globalThis.fetch,
  timeoutMs = DEFAULT_TIMEOUT_MS,
} = {}) {
  if (manifest === undefined || manifest === null) {
    throw new ManifestError("fetchAssets needs a validated manifest");
  }
  const validated = validateManifest({
    schemaVersion: manifest.schemaVersion,
    sourceObservation: manifest.sourceObservation,
    assets: manifest.assets,
    totalBytes: manifest.totalBytes,
  });
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs <= 0) {
    throw new ManifestError("timeoutMs must be a positive safe integer");
  }
  if (!offline && typeof fetchImpl !== "function") throw new FetchError("fetch implementation is unavailable");
  const sourceEntries = offline ? [] : validateSourceTable(validated.assets, sources);
  const rootPath = await resolveAssetRoot(root);
  const budget = { remaining: validated.declaredTotal };
  const results = [];
  for (const asset of validated.assets) {
    const local = await verifyAsset(rootPath, asset);
    if (local.status === "ok") {
      results.push({ path: asset.path, status: "reused", size: local.size });
      continue;
    }
    if (offline || !REPLACEABLE_STATUSES.has(local.status)) {
      results.push({
        path: asset.path,
        status: "failed",
        localStatus: local.status,
        detail: offline ? "offline mode never downloads" : (local.detail ?? "local asset is not safely replaceable"),
      });
      continue;
    }
    const source = sourceEntries.find((entry) => entry.path === asset.path);
    try {
      const size = await downloadAsset({ rootPath, fetchImpl, timeoutMs, budget }, asset, source.url);
      results.push({ path: asset.path, status: "downloaded", size, localStatus: local.status,
        ...(source.url === null ? { source: "checked-in" } : {}) });
    } catch (error) {
      results.push({
        path: asset.path,
        status: "failed",
        localStatus: local.status,
        detail: error instanceof Error ? error.message : String(error),
      });
    }
  }
  const failures = results.filter((result) => result.status !== "reused" && result.status !== "downloaded");
  return {
    ok: failures.length === 0,
    offline,
    root: rootPath,
    checked: results.length,
    reused: results.filter((result) => result.status === "reused").length,
    downloaded: results.filter((result) => result.status === "downloaded").length,
    failed: failures.length,
    declaredTotal: validated.declaredTotal,
    results,
    failures,
  };
}

export function formatReport(report) {
  const lines = [`${report.offline ? "offline " : ""}checked ${report.checked} assets under ${report.root}`];
  for (const result of report.results) {
    if (result.status === "reused") lines.push(`reused     ${result.path} (${result.size} bytes)`);
    else if (result.status === "downloaded") lines.push(`${result.source === "checked-in" ? "restored  " : "downloaded"} ${result.path} (${result.size} bytes)`);
    else {
      const detail = result.detail === undefined ? "" : `: ${result.detail}`;
      lines.push(`failed     ${result.localStatus} ${result.path}${detail}`);
    }
  }
  lines.push(
    report.ok ? `passed ${report.checked}/${report.checked} assets` : `failed ${report.failed}/${report.checked} assets`,
  );
  return lines.join("\n");
}

const usage = [
  "usage: node scripts/fetch-assets.mjs [--offline] [--root <dir>] [--manifest <file>]",
  "  default: reuse verified local assets, download only missing or corrupt ones",
  "  --offline: never download; verify the local snapshot and exit non-zero on any gap",
].join("\n");

export function parseArguments(argv) {
  const options = { root: DEFAULT_ROOT, manifest: DEFAULT_MANIFEST, offline: false, help: false };
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];
    if (argument === "--offline") options.offline = true;
    else if (argument === "--root" || argument === "--manifest") {
      const value = argv[index + 1];
      if (value === undefined || value.length === 0 || value.startsWith("--")) {
        throw new ManifestError(`${argument} requires a value`);
      }
      if (argument === "--root") options.root = value;
      else options.manifest = value;
      index += 1;
    } else if (argument === "--help" || argument === "-h") options.help = true;
    else throw new ManifestError(`unknown argument: ${argument}`);
  }
  return options;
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
    report = await fetchAssets({ root: options.root, manifest, offline: options.offline });
  } catch (error) {
    if (error instanceof ManifestError || error instanceof SourceTableError || error instanceof FetchError) {
      console.error(error.message);
      return 2;
    }
    throw error;
  }
  console.log(formatReport(report));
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
