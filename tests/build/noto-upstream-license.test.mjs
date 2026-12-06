import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import test from "node:test";

// E0-04 OBL-01：上游 notofonts/noto-cjk 固定 commit 的 Serif/LICENSE 原文件，按字节随附。
const pinned = {
  path: "public/licenses/noto-cjk/upstream/LICENSE",
  bytes: 4301,
  sha256: "6a73f9541c2de74158c0e7cf6b0a58ef774f5a780bf191f2d7ec9cc53efe2bf2",
  gitBlobSha1: "d952d62c065f3f35fb83a173496e90b21525aef3",
  commit: "f8d157532fbfaeda587e826d4cd5b21a49186f7c",
};

function repositoryFile(relativePath) {
  return fileURLToPath(new URL(`../../${relativePath}`, import.meta.url));
}

function sha256Of(contents) {
  return createHash("sha256").update(contents).digest("hex");
}

function gitBlobSha1(contents) {
  return createHash("sha1").update(`blob ${contents.length}\0`).update(contents).digest("hex");
}

const normalize = (text) => text.replace(/\s+/g, " ").trim();

test("stored upstream Noto license is the pinned original file", async () => {
  const bytes = await readFile(repositoryFile(pinned.path));
  assert.equal(bytes.length, pinned.bytes);
  assert.equal(sha256Of(bytes), pinned.sha256);
  assert.equal(gitBlobSha1(bytes), pinned.gitBlobSha1);
  const text = bytes.toString("utf8");
  assert.equal(text.includes("\r"), false);
  assert.match(text, /^This Font Software is licensed under the SIL Open Font License,\nVersion 1\.1\./);
  assert.match(text, /SIL OPEN FONT LICENSE Version 1\.1 - 26 February 2007/);
});

test("upstream and generic Noto texts carry the same OFL 1.1 terms", async () => {
  const [upstream, generic] = await Promise.all([
    readFile(repositoryFile(pinned.path), "utf8"),
    readFile(repositoryFile("public/licenses/noto-cjk/LICENSE"), "utf8"),
  ]);
  const ruleIndex = upstream.indexOf("-----------------------------------------------------------");
  assert.ok(ruleIndex > 0);
  assert.equal(normalize(upstream.slice(ruleIndex)), normalize(generic));
});

test("Noto SOURCE.json records the upstream original without rewriting the generic entry", async () => {
  const document = JSON.parse(await readFile(repositoryFile("public/licenses/noto-cjk/SOURCE.json"), "utf8"));
  const entry = document.upstreamOriginalLicenseFile;
  assert.equal(entry.path, pinned.path);
  assert.equal(entry.bytes, pinned.bytes);
  assert.equal(entry.sha256, pinned.sha256);
  assert.equal(entry.repository, "notofonts/noto-cjk");
  assert.equal(entry.commit, pinned.commit);
  assert.equal(entry.upstreamPath, "Serif/LICENSE");
  assert.equal(entry.copyIsByteIdentical, true);
  assert.equal(document.upstreamUnverifiedNotoOriginalLicenseFile, true, "flag still describes the generic file");
  assert.equal(document.licenseTextOrigin.isNotoOriginalLicenseFile, false);
});
