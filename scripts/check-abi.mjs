#!/usr/bin/env node
/**
 * ABI 链接自检：验证构建产物中内联的 wasm-bindgen 胶水
 * 与 public/wasm/ 下随插件分发的 wasm 二进制来自同一次构建。
 *
 * 背景：wasm-bindgen 的符号（__wbindgen_closure_wrapper<N>、__wbg_<fn>_<hash>）
 * 每次构建都会变化；胶水与 wasm 跨版本组合会在运行时抛
 * LinkError: Import #N "wbg" "..." 且静默回退 KaTeX。
 * 详见 docs/compatibility/siyuan-v3.8.8.md 链路 A。
 *
 * 用法：node scripts/check-abi.mjs [--glue <file>] （需先完成 npm run build）
 * 原理：优先检查 ESM Worker 产物 dist/typst-worker.mjs；主入口仍内联胶水时回退 dist/index.js。
 * 从产物文本提取胶水提供的 import key 集合，用其构造桩 import 对象，
 * 在 Node 中实例化真实 wasm——缺 key 即抛出与浏览器一致的 LinkError。
 * 只做文本扫描与 wasm 实例化，不执行 ESM Worker 产物，不联网。
 */
import { readFile, stat } from "node:fs/promises";
import { dirname, isAbsolute, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const scriptDir = dirname(fileURLToPath(import.meta.url));
const repositoryRoot = join(scriptDir, "..");
const defaultWasmDirectory = join(repositoryRoot, "public", "wasm");
const configuredOutputDirectory = process.env.TYPST_OUTPUT_DIR ? resolve(process.env.TYPST_OUTPUT_DIR) : null;

const GLUE_KEY_RE = /(__wbg_[A-Za-z0-9_]+|__wbindgen_[A-Za-z0-9_]+)/g;
const maximumGlueBytes = 64 * 1024 * 1024;

export const workerGlueRelativePath = "dist/typst-worker.mjs";
export const mainGlueRelativePath = "dist/index.js";
export const wasmFileNames = ["typst_ts_web_compiler_bg.wasm", "typst_ts_renderer_bg.wasm"];

export const usage = [
  "usage: node scripts/check-abi.mjs [--glue <file>] [--help]",
  "  auto-discovers typst-worker.mjs, then index.js in dist or TYPST_OUTPUT_DIR;",
  "  --glue reads an explicit built glue bundle instead.",
  "  reads local bytes only; never imports the worker, never builds, downloads or instantiates the plugin.",
].join("\n");

function defaultOutputDirectory() {
  return configuredOutputDirectory ?? join(repositoryRoot, "dist");
}

function outputDirectoryFor(options) {
  if (typeof options.outputDirectory === "string" && options.outputDirectory.length > 0) {
    return resolve(options.outputDirectory);
  }
  if (options.root !== undefined) return join(resolve(options.root), "dist");
  return defaultOutputDirectory();
}

export function extractGlueKeys(source) {
  return new Set([...source.matchAll(GLUE_KEY_RE)].map((match) => match[1]));
}

export function parseArguments(argv) {
  const options = { help: false, gluePath: null };
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];
    if (argument === "--help" || argument === "-h") {
      options.help = true;
      continue;
    }
    if (argument === "--glue") {
      const value = argv[index + 1];
      if (value === undefined || value.length === 0 || value.startsWith("--")) {
        throw new Error("--glue requires a file path");
      }
      options.gluePath = value;
      index += 1;
      continue;
    }
    throw new Error(`unknown argument: ${argument}`);
  }
  return options;
}

async function readTextBundle(bundlePath, required) {
  let info;
  try {
    info = await stat(bundlePath);
  } catch (error) {
    if (required || (error.code !== "ENOENT" && error.code !== "ENOTDIR")) {
      throw new Error(`读取胶水产物失败: ${bundlePath} (${error.code ?? error.message})`);
    }
    return null;
  }
  if (!info.isFile()) {
    if (required) throw new Error(`胶水产物不是普通文件: ${bundlePath}`);
    return null;
  }
  if (info.size > maximumGlueBytes) {
    throw new Error(`胶水产物超过 ${maximumGlueBytes} 字节: ${bundlePath}`);
  }
  const source = await readFile(bundlePath, "utf8");
  return { path: bundlePath, glueKeys: extractGlueKeys(source) };
}

export async function resolveGlueBundle(options = {}) {
  const outputDirectory = outputDirectoryFor(options);
  if (typeof options.gluePath === "string" && options.gluePath.length > 0) {
    const bundlePath = isAbsolute(options.gluePath) ? options.gluePath : resolve(options.gluePath);
    return readTextBundle(bundlePath, true);
  }
  for (const fileName of ["typst-worker.mjs", "index.js"]) {
    const bundle = await readTextBundle(join(outputDirectory, fileName), false);
    if (bundle !== null) return bundle;
  }
  return null;
}

export async function checkAbi(options = {}) {
  const wasmDefault = options.root !== undefined ? join(resolve(options.root), "public", "wasm") : defaultWasmDirectory;
  const wasmDirectory = resolve(options.wasmDirectory ?? wasmDefault);
  const result = { ok: false, gluePath: null, glueKeyCount: 0, wasm: [], errors: [] };
  let bundle;
  try {
    bundle = await resolveGlueBundle({
      root: options.root,
      outputDirectory: options.outputDirectory,
      gluePath: options.gluePath,
    });
  } catch (error) {
    result.errors.push(error.message);
    return result;
  }
  if (bundle === null) {
    const outputDirectory = outputDirectoryFor(options);
    result.errors.push("读取构建产物失败（请先 npm run build）: " +
      `${join(outputDirectory, "typst-worker.mjs")} 与 ${join(outputDirectory, "index.js")} 均不存在`);
    return result;
  }
  result.gluePath = bundle.path;
  result.glueKeyCount = bundle.glueKeys.size;
  if (bundle.glueKeys.size === 0) {
    result.errors.push("产物中没有任何 wasm-bindgen 符号：胶水未被打包！" +
      `（检查 @myriaddreamin/typst-ts-web-compiler / typst-ts-renderer 是否已安装且未被 external 化: ${bundle.path}）`);
    return result;
  }
  const imports = { wbg: Object.fromEntries([...bundle.glueKeys].map((key) => [key, () => 0])) };
  for (const fileName of wasmFileNames) {
    const wasmPath = join(wasmDirectory, fileName);
    let bytes;
    try {
      bytes = await readFile(wasmPath);
    } catch (error) {
      result.errors.push(`${fileName}: 读取失败 (${error.code ?? error.message})`);
      continue;
    }
    let module;
    try {
      module = new WebAssembly.Module(bytes);
    } catch (error) {
      result.errors.push(`${fileName}: wasm 无法编译 ${error.message}`);
      continue;
    }
    const requiredImports = [...new Set(WebAssembly.Module.imports(module).map((entry) => entry.name))];
    const missing = requiredImports.filter((name) => !bundle.glueKeys.has(name));
    if (missing.length > 0) {
      result.errors.push(`${fileName}: 缺失 ${missing.length} 个 import key（前 5 个: ${missing.slice(0, 5).join(" ")}）` +
        " => 胶水与 wasm 版本失配，发布必然产生 LinkError 并静默回退 KaTeX");
      continue;
    }
    try {
      new WebAssembly.Instance(module, imports);
      result.wasm.push({ file: fileName, requiredImports: requiredImports.length, ok: true });
    } catch (error) {
      result.errors.push(`${fileName}: 链接失败 ${error.message}`);
    }
  }
  result.ok = result.errors.length === 0 && result.wasm.length === wasmFileNames.length;
  return result;
}

export async function runCli(argv) {
  let options;
  try {
    options = parseArguments(argv);
  } catch (error) {
    console.error(`${error.message}\n${usage}`);
    return 2;
  }
  if (options.help) {
    console.log(usage);
    return 0;
  }
  const result = await checkAbi({ gluePath: options.gluePath });
  if (result.gluePath !== null) console.log(`胶水产物: ${result.gluePath}`);
  console.log(`胶水提供的 import key: ${result.glueKeyCount} 个`);
  for (const entry of result.wasm) {
    console.log(`${entry.file}: 链接成功（需要 ${entry.requiredImports} 个 import，全部由胶水提供）`);
  }
  if (!result.ok) {
    for (const error of result.errors) console.error(error);
    console.error("\nABI 自检未通过。");
    return 1;
  }
  console.log("\nABI 自检通过：胶水与 public/wasm 二进制同构建。");
  return 0;
}

const invokedPath = process.argv[1] === undefined ? "" : resolve(process.argv[1]);
if (invokedPath.length > 0 && invokedPath === resolve(fileURLToPath(import.meta.url))) {
  runCli(process.argv.slice(2)).then(
    (exitCode) => {
      process.exitCode = exitCode;
    },
    (error) => {
      console.error(error instanceof Error ? error.message : String(error));
      process.exitCode = 2;
    },
  );
}
