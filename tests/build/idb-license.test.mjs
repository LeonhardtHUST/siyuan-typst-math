import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import test from "node:test";

// E0-04 GAP-01：idb（ISC）被打进 typst-worker.mjs，ISC 要求版权与许可声明随所有副本分发。
const pinned = {
  licensePath: "public/licenses/idb/LICENSE",
  sourceJsonPath: "public/licenses/idb/SOURCE.json",
  bytes: 776,
  sha256: "873a2f333fda393ec3464f4579209b019d98e97c3bf498b10e85f630162fd708",
  version: "7.1.1",
};

function repositoryFile(relativePath) {
  return fileURLToPath(new URL(`../../${relativePath}`, import.meta.url));
}

function sha256Of(contents) {
  return createHash("sha256").update(contents).digest("hex");
}

const installedLicensePath = repositoryFile("node_modules/idb/LICENSE");
const installedPresent = existsSync(installedLicensePath);

test("stored idb notice is the pinned verbatim ISC text", async () => {
  const bytes = await readFile(repositoryFile(pinned.licensePath));
  assert.equal(bytes.length, pinned.bytes);
  assert.equal(sha256Of(bytes), pinned.sha256);
  const text = bytes.toString("utf8");
  assert.equal(text.includes("\r"), false, "LF line endings must be preserved");
  assert.match(text, /^ISC License \(ISC\)\n/);
  assert.match(text, /Copyright \(c\) 2016, Jake Archibald/);
  assert.match(text, /provided that the above copyright notice and this permission notice appear in all copies\./);
});

test("idb SOURCE.json records the same identity as the stored file", async () => {
  const metadata = JSON.parse(await readFile(repositoryFile(pinned.sourceJsonPath), "utf8"));
  assert.equal(metadata.component, "idb");
  assert.equal(metadata.version, pinned.version);
  assert.equal(metadata.declaredSpdxLicense, "ISC");
  const stored = metadata.storedFiles.license;
  assert.equal(stored.path, pinned.licensePath);
  assert.equal(stored.bytes, pinned.bytes);
  assert.equal(stored.sha256, pinned.sha256);
  assert.equal(stored.copiedFrom, "node_modules/idb/LICENSE");
  assert.equal(stored.copyIsByteIdentical, true);
});

test(
  "stored idb notice is byte-identical to the installed package text",
  { skip: installedPresent ? false : "node_modules/idb is not installed; pinned checks above still run" },
  async () => {
    const [stored, installed, manifest] = await Promise.all([
      readFile(repositoryFile(pinned.licensePath)),
      readFile(installedLicensePath),
      readFile(repositoryFile("node_modules/idb/package.json"), "utf8"),
    ]);
    assert.ok(stored.equals(installed));
    const parsed = JSON.parse(manifest);
    assert.equal(parsed.version, pinned.version);
    assert.equal(parsed.license, "ISC");
  },
);
