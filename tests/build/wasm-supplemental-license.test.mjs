import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import test from "node:test";

// E0-04 B-1：发布的 crate 源码里缺失、从上游补取的 WASM 第三方声明。
const directory = "public/licenses/wasm-third-party/supplemental";

function repositoryFile(relativePath) {
  return fileURLToPath(new URL(`../../${relativePath}`, import.meta.url));
}

function sha256Of(contents) {
  return createHash("sha256").update(contents).digest("hex");
}

async function metadata() {
  return JSON.parse(await readFile(repositoryFile(`${directory}/SOURCE.json`), "utf8"));
}

test("every supplemental notice matches the bytes recorded in its SOURCE.json", async () => {
  const document = await metadata();
  assert.deepEqual(
    document.files.map((entry) => entry.path).sort(),
    ["hypher-0.1.5-pattern-notices.txt", "numerals-0.1.4-LICENCE", "qcms-0.3.0-COPYING"],
  );
  for (const entry of document.files) {
    const bytes = await readFile(repositoryFile(`${directory}/${entry.path}`));
    assert.equal(bytes.length, entry.bytes, entry.path);
    assert.equal(sha256Of(bytes), entry.sha256, entry.path);
    assert.equal(bytes.includes(13), false, `${entry.path} must keep LF line endings`);
  }
});

test("copied upstream notices keep their copyright lines", async () => {
  const qcms = await readFile(repositoryFile(`${directory}/qcms-0.3.0-COPYING`), "utf8");
  assert.match(qcms, /Copyright \(C\) 2009-2024 Mozilla Corporation/);
  assert.match(qcms, /Copyright \(C\) 1998-2007 Marti Maria/);
  const numerals = await readFile(repositoryFile(`${directory}/numerals-0.1.4-LICENCE`), "utf8");
  assert.match(numerals, /^MIT License\n\nCopyright \(c\) 2018 Benjamin Sago/);
});

test("hypher notices cover all 35 embedded pattern files with a leading comment block", async () => {
  const document = await metadata();
  const hypher = document.files.find((entry) => entry.crate === "hypher");
  assert.equal(hypher.patternFiles.length, 35);
  const text = await readFile(repositoryFile(`${directory}/${hypher.path}`), "utf8");
  for (const pattern of hypher.patternFiles) {
    assert.ok(text.includes(` ${pattern.file} (leading comment block, verbatim) ====\n%`), pattern.file);
    assert.ok(pattern.headerLines > 0, pattern.file);
  }
  // 斯洛伐克语模式按 GPL-2.0-or-later 授权，并被编入编译器 WASM；它的声明必须随附。
  assert.match(text, /Hyphenation patterns for Slovak[\s\S]*?name: GPL\n%     version: 2\n%     or_later: true/);
});

test("the one unresolved crate notice is recorded rather than hidden", async () => {
  const document = await metadata();
  assert.deepEqual(document.unresolved.map((entry) => entry.crate), ["seahash"]);
});
