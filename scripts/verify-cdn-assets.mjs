#!/usr/bin/env node
/**
 * ADR-012 发布门禁：验证 jsDelivr 上**精确版本**的 npm 包资产与内置
 * `scripts/assets-lock.json` 逐字节一致。
 *
 * 运行时（`src/typst/asset-source.ts` + `worker-client.ts`）只信任内置锁：
 * CDN 返回的清单/版本号不参与信任，任何 size/SHA-256 不符都会回退 direct。
 * 本脚本是发布侧门禁：npm 版本落后、资产缺失或内容漂移时，不允许宣称 CDN 可用。
 *
 * 生产包可能使用 packed 布局（`asset-storage.json` + `packed-assets/*.gz.bin`），
 * 也可能仍是旧的原始 `fonts/**`、`wasm/**` 布局。这里先取清单：
 *   - 200 且通过锁校验 → 按清单取 transport、gunzip 后比对锁定字节；
 *   - 404 → 回退旧的原始路径校验（兼容旧 npm 版本）；
 *   - 其他状态/网络/解析错误 → 失败（不能把未知状态当成 raw）。
 *
 * 用法：
 *   node scripts/verify-cdn-assets.mjs [--version X.Y.Z] [--origin https://cdn.jsdelivr.net]
 * 退出码 0 = 全部一致；1 = 任一缺失/不一致；2 = 参数或环境错误。
 */
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { brotliDecompressSync, gunzipSync } from "node:zlib";

import { ASSET_STORAGE_FILE, validateAssetStorage } from "../src/typst/asset-storage.ts";
import { ManifestError, validateManifest } from "./verify-assets.mjs";

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const packageJson = JSON.parse(readFileSync(resolve(REPO, "package.json"), "utf8"));
const pluginJson = JSON.parse(readFileSync(resolve(REPO, "plugin.json"), "utf8"));
if (pluginJson.version !== packageJson.version) {
  console.error(`[verify-cdn-assets] version lockstep failed: package.json ${packageJson.version} != plugin.json ${pluginJson.version}`);
  process.exit(2);
}
const lock = JSON.parse(readFileSync(resolve(REPO, "scripts", "assets-lock.json"), "utf8"));
const args = process.argv.slice(2);
const readArg = (name, fallback) => {
  const index = args.indexOf(`--${name}`);
  return index >= 0 && typeof args[index + 1] === "string" ? args[index + 1] : fallback;
};
const version = readArg("version", packageJson.version);
const origin = readArg("origin", "https://cdn.jsdelivr.net");
const exactVersion = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;
if (!exactVersion.test(version)) {
  console.error(`[verify-cdn-assets] refusing non-exact version ${JSON.stringify(version)}; CDN must be pinned to X.Y.Z`);
  process.exit(2);
}
const name = packageJson.name;
if (typeof name !== "string" || !/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(name)) {
  console.error("[verify-cdn-assets] package.json name is not a canonical npm package name");
  process.exit(2);
}
let manifest;
try {
  manifest = validateManifest(lock);
} catch (error) {
  if (!(error instanceof ManifestError)) throw error;
  console.error(`[verify-cdn-assets] assets-lock.json is invalid: ${error.message}`);
  process.exit(2);
}
const base = `${origin}/npm/${name}@${version}/`;
const assets = manifest.assets;
const fetchBytes = async (url) => {
  const response = await fetch(url, { redirect: "error", credentials: "same-origin", mode: "cors" });
  if (!response.ok) return { status: response.status, bytes: null };
  return { status: response.status, bytes: new Uint8Array(await response.arrayBuffer()) };
};
const digest = (bytes) => createHash("sha256").update(bytes).digest("hex");

// The transport manifest decides the layout. Only a 404 falls back to the raw
// tree: a 5xx, a redirect or a malformed 200 says nothing about what is deployed
// and must fail closed.
const storageUrl = `${base}${ASSET_STORAGE_FILE}`;
let storage = null;
let storageMode = "raw";
try {
  const manifestResponse = await fetchBytes(storageUrl);
  if (manifestResponse.status === 404) {
    console.log(`[verify-cdn-assets] ${ASSET_STORAGE_FILE} is absent; verifying the raw asset layout`);
  } else if (manifestResponse.bytes === null) {
    console.error(`[verify-cdn-assets] FAIL ${ASSET_STORAGE_FILE}: HTTP ${manifestResponse.status}`);
    process.exit(1);
  } else {
    let parsed;
    try {
      parsed = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(manifestResponse.bytes));
    } catch (error) {
      console.error(`[verify-cdn-assets] FAIL ${ASSET_STORAGE_FILE}: not valid UTF-8 JSON (${error instanceof Error ? error.message : String(error)})`);
      process.exit(1);
    }
    try {
      storage = validateAssetStorage(parsed, assets);
    } catch (error) {
      console.error(`[verify-cdn-assets] FAIL ${ASSET_STORAGE_FILE}: ${error instanceof Error ? error.message : String(error)}`);
      process.exit(1);
    }
    storageMode = "packed";
  }
} catch (error) {
  console.error(`[verify-cdn-assets] FAIL ${ASSET_STORAGE_FILE}: ${error instanceof Error ? error.message : String(error)}`);
  process.exit(1);
}

const failures = [];
let checked = 0;
const verifyRawAsset = async (asset) => {
  const url = `${base}${asset.path}`;
  const response = await fetchBytes(url);
  if (response.bytes === null) {
    failures.push(`${asset.path}: HTTP ${response.status}`);
    return false;
  }
  const bytes = response.bytes;
  if (bytes.byteLength !== asset.size) {
    failures.push(`${asset.path}: size ${bytes.byteLength} != locked ${asset.size}`);
    return false;
  }
  const sha256 = digest(bytes);
  if (sha256 !== asset.sha256) {
    failures.push(`${asset.path}: sha256 ${sha256} != locked ${asset.sha256}`);
    return false;
  }
  return true;
};
const verifyPackedAsset = async (asset) => {
  const entry = storage === null ? undefined : storage.assets.find((candidate) => candidate.path === asset.path);
  if (entry === undefined) {
    failures.push(`${asset.path}: not declared in ${ASSET_STORAGE_FILE}`);
    return false;
  }
  const transportUrl = `${base}${entry.transport.path}`;
  const response = await fetchBytes(transportUrl);
  if (response.bytes === null) {
    failures.push(`${asset.path}: transport HTTP ${response.status} (${entry.transport.path})`);
    return false;
  }
  const transport = response.bytes;
  if (transport.byteLength !== entry.transport.size) {
    failures.push(`${asset.path}: transport size ${transport.byteLength} != declared ${entry.transport.size}`);
    return false;
  }
  const transportSha = digest(transport);
  if (transportSha !== entry.transport.sha256) {
    failures.push(`${asset.path}: transport sha256 ${transportSha} != declared ${entry.transport.sha256}`);
    return false;
  }
  let decoded;
  try {
    decoded = entry.transport.codec === "br"
      ? brotliDecompressSync(transport, { maxOutputLength: entry.rawSize })
      : gunzipSync(transport, { maxOutputLength: entry.rawSize });
  } catch (error) {
    failures.push(`${asset.path}: transport decode failed (${error instanceof Error ? error.message : String(error)})`);
    return false;
  }
  if (decoded.byteLength !== asset.size) {
    failures.push(`${asset.path}: decoded size ${decoded.byteLength} != locked ${asset.size}`);
    return false;
  }
  const decodedSha = digest(decoded);
  if (decodedSha !== asset.sha256) {
    failures.push(`${asset.path}: decoded sha256 ${decodedSha} != locked ${asset.sha256}`);
    return false;
  }
  return true;
};

for (const asset of assets) {
  if (typeof asset.path !== "string" || !/^(fonts|wasm)\/[A-Za-z0-9._-]+$/.test(asset.path)) {
    failures.push(`${String(asset.path)}: invalid locked path`);
    continue;
  }
  try {
    const ok = storageMode === "packed" ? await verifyPackedAsset(asset) : await verifyRawAsset(asset);
    if (ok) checked += 1;
  } catch (error) {
    failures.push(`${asset.path}: ${error instanceof Error ? error.message : String(error)}`);
  }
}
console.log(`[verify-cdn-assets] ${name}@${version} -> ${base}`);
console.log(`[verify-cdn-assets] ${checked}/${assets.length} assets match scripts/assets-lock.json (${storageMode})`);
for (const failure of failures.slice(0, 20)) console.error(`[verify-cdn-assets] FAIL ${failure}`);
if (failures.length > 0) process.exit(1);
