#!/usr/bin/env node
/**
 * ADR-012 发布门禁：验证 jsDelivr 上**精确版本**的 npm 包资产与内置
 * `scripts/assets-lock.json` 逐字节一致。
 *
 * 运行时（`src/typst/asset-source.ts` + `worker-client.ts`）只信任内置锁：
 * CDN 返回的清单/版本号不参与信任，任何 size/SHA-256 不符都会回退 direct。
 * 本脚本是发布侧门禁：npm 版本落后、资产缺失或内容漂移时，不允许宣称 CDN 可用。
 *
 * 用法：
 *   node scripts/verify-cdn-assets.mjs [--version X.Y.Z] [--origin https://cdn.jsdelivr.net]
 * 退出码 0 = 全部一致；1 = 任一缺失/不一致；2 = 参数或环境错误。
 */
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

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
const base = `${origin}/npm/${name}@${version}/`;
const assets = Array.isArray(lock.assets) ? lock.assets : [];
if (assets.length === 0) {
  console.error("[verify-cdn-assets] assets-lock.json has no assets");
  process.exit(2);
}
const failures = [];
let checked = 0;
for (const asset of assets) {
  if (typeof asset.path !== "string" || !/^(fonts|wasm)\/[A-Za-z0-9._-]+$/.test(asset.path)) {
    failures.push(`${String(asset.path)}: invalid locked path`);
    continue;
  }
  const url = `${base}${asset.path}`;
  try {
    const response = await fetch(url, { redirect: "error", credentials: "same-origin", mode: "cors" });
    if (!response.ok) {
      failures.push(`${asset.path}: HTTP ${response.status}`);
      continue;
    }
    const bytes = new Uint8Array(await response.arrayBuffer());
    if (bytes.byteLength !== asset.size) {
      failures.push(`${asset.path}: size ${bytes.byteLength} != locked ${asset.size}`);
      continue;
    }
    const sha256 = createHash("sha256").update(bytes).digest("hex");
    if (sha256 !== asset.sha256) {
      failures.push(`${asset.path}: sha256 ${sha256} != locked ${asset.sha256}`);
      continue;
    }
    checked += 1;
  } catch (error) {
    failures.push(`${asset.path}: ${error instanceof Error ? error.message : String(error)}`);
  }
}
console.log(`[verify-cdn-assets] ${name}@${version} -> ${base}`);
console.log(`[verify-cdn-assets] ${checked}/${assets.length} assets match scripts/assets-lock.json`);
for (const failure of failures.slice(0, 20)) console.error(`[verify-cdn-assets] FAIL ${failure}`);
if (failures.length > 0) process.exit(1);
