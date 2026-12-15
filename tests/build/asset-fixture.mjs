import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, isAbsolute, join, resolve } from "node:path";
import { LOCK_SCHEMA_VERSION } from "../../scripts/verify-assets.mjs";

const temporaryPrefix = join(resolve(tmpdir()), "siyuan-typst-assets-");

export function digestOf(content) {
  return createHash("sha256").update(content).digest("hex");
}

export function comparePaths(left, right) {
  if (left < right) return -1;
  if (left > right) return 1;
  return 0;
}

export function makeLock(contents) {
  const assets = Object.entries(contents)
    .map(([assetPath, content]) => ({ path: assetPath, size: Buffer.byteLength(content), sha256: digestOf(content) }))
    .sort((left, right) => comparePaths(left.path, right.path));
  return {
    schemaVersion: LOCK_SCHEMA_VERSION,
    sourceObservation: "local-snapshot",
    totalBytes: assets.reduce((sum, asset) => sum + asset.size, 0),
    assets,
  };
}

export function sourcesFor(lock) {
  return lock.assets.map((asset) => ({ path: asset.path, url: `https://example.test/${asset.path}` }));
}

export async function writeContents(rootDirectory, contents) {
  for (const [assetPath, content] of Object.entries(contents)) {
    const destination = join(rootDirectory, ...assetPath.split("/"));
    await mkdir(dirname(destination), { recursive: true });
    await writeFile(destination, content);
  }
}

function assertTemporaryPath(directory) {
  assert.equal(isAbsolute(directory), true, `temporary path must be absolute: ${directory}`);
  assert.equal(
    directory.startsWith(temporaryPrefix),
    true,
    `temporary path must stay under ${temporaryPrefix}: ${directory}`,
  );
}

export async function createTemporaryDirectory() {
  const directory = resolve(await mkdtemp(temporaryPrefix));
  assertTemporaryPath(directory);
  return directory;
}

export async function removeTemporaryDirectory(directory) {
  assertTemporaryPath(directory);
  await rm(directory, { recursive: true, force: true });
  assert.equal(existsSync(directory), false, `temporary path must be removed: ${directory}`);
}

export async function withSandbox(run) {
  const sandbox = await createTemporaryDirectory();
  try {
    return await run(sandbox);
  } finally {
    await removeTemporaryDirectory(sandbox);
  }
}

export async function createFileLink(targetFile, linkPath) {
  try {
    await symlink(targetFile, linkPath, "file");
    return true;
  } catch (error) {
    if (["EPERM", "EACCES", "EINVAL", "ENOSYS", "UNKNOWN"].includes(error.code)) return false;
    throw error;
  }
}

export async function createDirectoryLink(targetDirectory, linkPath) {
  try {
    await symlink(targetDirectory, linkPath, process.platform === "win32" ? "junction" : "dir");
    return true;
  } catch (error) {
    if (["EPERM", "EACCES", "EINVAL", "ENOSYS", "UNKNOWN"].includes(error.code)) return false;
    throw error;
  }
}
