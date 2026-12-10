import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  checkAbi,
  extractGlueKeys,
  mainGlueRelativePath,
  parseArguments,
  resolveGlueBundle,
  usage,
  wasmFileNames,
  workerGlueRelativePath,
} from "../../scripts/check-abi.mjs";

const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const readRepositoryText = (relativePath) => fs.readFileSync(path.join(repositoryRoot, relativePath), "utf8");
const temporaryPrefix = "typst-worker-build-";

function encodeUnsigned(value) {
  const bytes = [];
  let remaining = value;
  do {
    let byte = remaining & 0x7f;
    remaining >>>= 7;
    if (remaining !== 0) byte |= 0x80;
    bytes.push(byte);
  } while (remaining !== 0);
  return bytes;
}

function wasmSection(sectionId, payload) {
  return [sectionId, ...encodeUnsigned(payload.length), ...payload];
}

function createMinimalWasm(importNames) {
  const typePayload = [0x01, 0x60, 0x00, 0x01, 0x7f];
  const importPayload = [...encodeUnsigned(importNames.length)];
  for (const importName of importNames) {
    const moduleBytes = Buffer.from("wbg", "utf8");
    const nameBytes = Buffer.from(importName, "utf8");
    importPayload.push(
      ...encodeUnsigned(moduleBytes.length),
      ...moduleBytes,
      ...encodeUnsigned(nameBytes.length),
      ...nameBytes,
      0x00,
      0x00,
    );
  }
  return Buffer.from([
    0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00,
    ...wasmSection(1, typePayload),
    ...wasmSection(2, importPayload),
  ]);
}

function writeFixtureFile(root, relativePath, bytes) {
  const targetPath = path.join(root, relativePath);
  fs.mkdirSync(path.dirname(targetPath), { recursive: true });
  fs.writeFileSync(targetPath, bytes);
}

function createAbiFixture(options = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), temporaryPrefix));
  const wasmKeys = options.wasmKeys ?? ["__wbg_fixture_compile"];
  for (const wasmFileName of wasmFileNames) {
    writeFixtureFile(root, path.join("public", "wasm", wasmFileName), createMinimalWasm(wasmKeys));
  }
  if (options.workerGlue !== null) {
    writeFixtureFile(root, workerGlueRelativePath, Buffer.from(options.workerGlue ?? "", "utf8"));
  }
  if (options.mainGlue !== null) {
    writeFixtureFile(root, mainGlueRelativePath, Buffer.from(options.mainGlue ?? "", "utf8"));
  }
  return root;
}

function removeAbiFixture(root) {
  const resolvedRoot = path.resolve(root);
  const temporaryRoot = path.resolve(os.tmpdir()) + path.sep;
  if (!resolvedRoot.startsWith(temporaryRoot) || !path.basename(resolvedRoot).startsWith(temporaryPrefix)) {
    throw new Error(`refusing to remove unexpected path: ${resolvedRoot}`);
  }
  fs.rmSync(resolvedRoot, { recursive: true, force: true });
}

test("check-abi exports helpers without executing the CLI", async () => {
  assert.equal(typeof checkAbi, "function");
  assert.equal(typeof resolveGlueBundle, "function");
  assert.match(usage, /--glue <file>/);
  const emptyRoot = fs.mkdtempSync(path.join(os.tmpdir(), temporaryPrefix));
  try {
    const result = await checkAbi({ root: emptyRoot });
    assert.equal(result.ok, false);
    assert.equal(result.gluePath, null);
    assert.match(result.errors[0], /读取构建产物失败/);
  } finally {
    removeAbiFixture(emptyRoot);
  }
});

test("glue key extraction is unique and matches wasm-bindgen symbols", () => {
  const keys = extractGlueKeys("__wbg_one_1 __wbindgen_two __wbg_one_1 __other_symbol");
  assert.deepEqual([...keys], ["__wbg_one_1", "__wbindgen_two"]);
  assert.equal(extractGlueKeys("no glue here").size, 0);
});

test("CLI parsing keeps the old no-argument behavior and adds --glue", () => {
  assert.deepEqual(parseArguments([]), { help: false, gluePath: null });
  assert.deepEqual(parseArguments(["--help"]), { help: true, gluePath: null });
  assert.deepEqual(parseArguments(["-h"]), { help: true, gluePath: null });
  assert.deepEqual(parseArguments(["--glue", "dist/custom.mjs"]), { help: false, gluePath: "dist/custom.mjs" });
  assert.throws(() => parseArguments(["--glue"]), /requires a file path/);
  assert.throws(() => parseArguments(["--glue", "--help"]), /requires a file path/);
  assert.throws(() => parseArguments(["--unknown"]), /unknown argument/);
});

test("the ESM worker glue is preferred and checked against both wasm binaries", async () => {
  const root = createAbiFixture({
    workerGlue: "const glue = '__wbg_fixture_compile';\n",
    mainGlue: "",
  });
  try {
    const result = await checkAbi({ root });
    assert.equal(result.ok, true);
    assert.match(result.gluePath, /typst-worker\.mjs$/);
    assert.equal(result.glueKeyCount, 1);
    assert.equal(result.wasm.length, 2);
    for (const wasmResult of result.wasm) {
      assert.equal(wasmResult.ok, true);
      assert.equal(wasmResult.requiredImports, 1);
    }
  } finally {
    removeAbiFixture(root);
  }
});

test("a main-only glue bundle remains a transitional fallback", async () => {
  const root = createAbiFixture({
    workerGlue: null,
    mainGlue: "const glue = '__wbg_fixture_compile';\n",
  });
  try {
    const result = await checkAbi({ root });
    assert.equal(result.ok, true);
    assert.match(result.gluePath, /index\.js$/);
  } finally {
    removeAbiFixture(root);
  }
});

test("an existing worker without glue fails instead of falling back to main", async () => {
  const root = createAbiFixture({
    workerGlue: "",
    mainGlue: "const glue = '__wbg_fixture_compile';\n",
  });
  try {
    const result = await checkAbi({ root });
    assert.equal(result.ok, false);
    assert.match(result.gluePath, /typst-worker\.mjs$/);
    assert.equal(result.glueKeyCount, 0);
    assert.match(result.errors[0], /没有任何 wasm-bindgen 符号/);
  } finally {
    removeAbiFixture(root);
  }
});

test("glue/wasm import mismatches fail with the missing keys", async () => {
  const root = createAbiFixture({
    workerGlue: "const glue = '__wbg_other_hash';\n",
    mainGlue: null,
    wasmKeys: ["__wbg_fixture_compile"],
  });
  try {
    const result = await checkAbi({ root });
    assert.equal(result.ok, false);
    assert.equal(result.wasm.length, 0);
    assert.match(result.errors[0], /缺失 1 个 import key/);
    assert.match(result.errors[0], /__wbg_fixture_compile/);
  } finally {
    removeAbiFixture(root);
  }
});

test("--glue selects an explicit bundle and missing explicit paths fail closed", async () => {
  const root = createAbiFixture({
    workerGlue: "const glue = '__wbg_fixture_compile';\n",
    mainGlue: "const glue = '__wbg_fixture_compile';\n",
  });
  try {
    const explicitMain = await checkAbi({ root, gluePath: path.join(root, mainGlueRelativePath) });
    assert.equal(explicitMain.ok, true);
    assert.match(explicitMain.gluePath, /index\.js$/);
    const missing = await checkAbi({ root, gluePath: "dist/missing-worker.mjs" });
    assert.equal(missing.ok, false);
    assert.match(missing.errors[0], /读取胶水产物失败/);
  } finally {
    removeAbiFixture(root);
  }
});

test("resolveGlueBundle reads plain text and never imports the worker module", async () => {
  const root = createAbiFixture({
    workerGlue: "export const marker = '__wbg_fixture_compile';\nthrow new Error('must not execute');\n",
    mainGlue: null,
  });
  try {
    const bundle = await resolveGlueBundle({ root });
    assert.match(bundle.path, /typst-worker\.mjs$/);
    assert.equal(bundle.glueKeys.has("__wbg_fixture_compile"), true);
  } finally {
    removeAbiFixture(root);
  }
});

test("an explicit output directory replaces repository dist discovery", async () => {
  const root = createAbiFixture({
    workerGlue: "const glue = '__wbg_fixture_compile';\n",
    mainGlue: null,
  });
  try {
    const result = await checkAbi({ root, outputDirectory: path.join(root, "dist") });
    assert.equal(result.ok, true);
    assert.match(result.gluePath, /typst-worker\.mjs$/);
  } finally {
    removeAbiFixture(root);
  }
});

test("Vite config emits a single fixed ESM worker while the main entry stays CJS", () => {
  const viteConfig = readRepositoryText("vite.config.ts");
  assert.match(viteConfig, /formats:\s*\["cjs"\]/);
  assert.match(viteConfig, /worker:\s*\{[\s\S]*?format:\s*"es"/);
  assert.match(viteConfig, /entryFileNames:\s*"typst-worker\.mjs"/);
  assert.match(viteConfig, /inlineDynamicImports:\s*true/);
  assert.ok(viteConfig.includes("TYPST_OUTPUT_DIR"));
  assert.match(
    viteConfig,
    /deterministicReleaseZip\(outputDir,\s*resolve\(packageOutputDir,\s*"package\.zip"\),\s*\{/,
  );
  assert.match(viteConfig, /prepare:\s*async/);
  assert.equal(viteConfig.includes("worker-entry.ts?worker&url"), false);
});

test("worker URL module uses the side build and never CJS import.meta.url", () => {
  const workerUrlSource = readRepositoryText("src/typst/worker-url.ts");
  assert.ok(workerUrlSource.includes('from "./worker-entry.ts?worker&url"'));
  assert.ok(workerUrlSource.includes("export function getTypstWorkerUrl(assetBaseUrl: string): string"));
  assert.ok(workerUrlSource.includes('"typst-worker.mjs"'));
  assert.equal(workerUrlSource.includes("import.meta.url"), false);
  assert.equal(workerUrlSource.includes("/assets/"), false);
  assert.match(workerUrlSource, /parsedUrl\.protocol !== "http:"/);
  assert.match(workerUrlSource, /pluginBasePathPattern/);
});

test("fixture and ABI sources expose only the fixed worker artifact", () => {
  const fixtureSource = readRepositoryText("scripts/test/plugin-fixture-server.mjs");
  assert.ok(fixtureSource.includes('WORKER_BUNDLE_NAME = "typst-worker.mjs"'));
  assert.ok(fixtureSource.includes("export function loadWorkerBundle"));
  assert.ok(fixtureSource.includes("text/javascript; charset=utf-8"));
  assert.ok(fixtureSource.includes("worker-src 'self'"));
  assert.ok(fixtureSource.includes("TYPST_OUTPUT_DIR"));
  assert.equal(fixtureSource.includes("readdir"), false);
  const abiSource = readRepositoryText("scripts/check-abi.mjs");
  assert.ok(abiSource.includes('workerGlueRelativePath = "dist/typst-worker.mjs"'));
  assert.ok(abiSource.includes("TYPST_OUTPUT_DIR"));
  assert.equal(abiSource.includes("worker-entry"), false);
  assert.equal(abiSource.includes("node:http"), false);
});
