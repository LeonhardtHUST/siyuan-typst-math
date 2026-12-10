import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";

const repo = fileURLToPath(new URL("../../", import.meta.url));
const licenseDir = join(repo, "public/licenses/brotli-dec-wasm");
const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");

test("brotli decoder license texts match the vendored npm package byte for byte", async () => {
  for (const name of ["LICENSE-MIT.txt", "LICENSE-Apache.txt"]) {
    const shipped = await readFile(join(licenseDir, name));
    const upstream = await readFile(join(repo, "node_modules/brotli-dec-wasm", name));
    assert.equal(sha256(shipped), sha256(upstream), `${name} drifted from node_modules`);
    assert.ok(shipped.length > 500, `${name} is implausibly small`);
  }
});

test("brotli decoder source metadata records the pinned version and runtime binary", async () => {
  const source = JSON.parse(await readFile(join(licenseDir, "SOURCE.json"), "utf8"));
  const text = JSON.stringify(source);
  assert.match(text, /2\.3\.2/);
  assert.match(text, /MIT OR Apache-2\.0/);
  assert.match(text, /brotli_dec_wasm_bg\.wasm/);
  assert.match(text, /79b29cb1/);
  assert.match(text, /packed-assets|vendor\/brotli-dec\.wasm/);
});
