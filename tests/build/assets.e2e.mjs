import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { fetchAssets } from "../../scripts/fetch-assets.mjs";
import { makeLock, sourcesFor, withSandbox, writeContents } from "./asset-fixture.mjs";

test("offline build checks the same snapshot through fetch and verify, then detects local drift", async () => {
  await withSandbox(async root => {
    const contents = { "fonts/alpha.otf": "alpha-bytes", "wasm/beta.wasm": "beta-bytes" };
    const manifest = makeLock(contents);
    const lock = join(root, "lock.json");
    const run = (name, status, ...args) => {
      const script = fileURLToPath(new URL("../../scripts/" + name + ".mjs", import.meta.url));
      const result = spawnSync(process.execPath, [script, "--root", root, "--manifest", lock, ...args], { encoding: "utf8" });
      assert.equal(result.status, status, name + ": " + result.stderr);
      return result;
    };
    await writeFile(lock, JSON.stringify(manifest));
    const missing = run("fetch-assets", 1, "--offline");
    assert.match(missing.stdout, /failed/);
    assert.match(missing.stdout, /missing fonts\/alpha\.otf/);
    assert.equal(existsSync(join(root, "fonts")), false);

    await writeContents(root, contents);
    for (const options of [{ offline: true, sources: [] }, { sources: sourcesFor(manifest) }]) {
      let requests = 0;
      const report = await fetchAssets({ root, manifest, ...options, fetchImpl() { requests++; throw Error("unexpected fetch"); } });
      assert.equal(requests, 0);
      assert.equal(report.ok, true);
      assert.equal(report.offline, !!options.offline);
      assert.equal(report.checked, 2);
      assert.equal(report.reused, 2);
      assert.equal(report.downloaded, 0);
      assert.equal(report.failed, 0);
      assert.deepEqual(report.results.map(item => item.status), ["reused", "reused"]);
    }
    const fetched = run("fetch-assets", 0, "--offline");
    assert.match(fetched.stdout, /passed 2\/2 assets/);
    assert.match(fetched.stdout, /reused/);
    assert.equal(await readFile(join(root, "fonts/alpha.otf"), "utf8"), contents["fonts/alpha.otf"]);
    const verified = JSON.parse(run("verify-assets", 0, "--json").stdout);
    assert.equal(verified.ok, true);
    assert.equal(verified.checked, 2);
    assert.deepEqual(verified.results.map(item => item.status), ["ok", "ok"]);

    await writeFile(join(root, "wasm/beta.wasm"), "beta-BYTES");
    const damaged = run("verify-assets", 1);
    assert.match(damaged.stdout, /hash-mismatch wasm\/beta\.wasm/);
    assert.match(damaged.stdout, /failed 1\/2 assets/);
    const report = JSON.parse(run("verify-assets", 1, "--json").stdout);
    assert.equal(report.ok, false);
    assert.equal(report.failed, 1);

    manifest.assets[0].path = "../escape.otf";
    await writeFile(lock, JSON.stringify(manifest));
    assert.match(run("verify-assets", 2).stderr, /path is unsafe/);
    await rm(lock);
    assert.match(run("verify-assets", 2).stderr, /cannot read manifest/);
  });
});
