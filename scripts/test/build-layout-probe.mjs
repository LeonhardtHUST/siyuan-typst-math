#!/usr/bin/env node
/**
 * 生成离线 synthetic SVG 浏览器布局探针页面（task-35）。
 *
 * 目的：把本仓受信的 src/renderer/svg-geometry.ts 与 src/renderer/svg-layout.ts，
 * 用 Node 内置 node:module 的 stripTypeScriptTypes(mode:"strip") 去掉类型，内联进一个
 * 零依赖的合成 HTML 页面；页面用 document.createElementNS 造 SVG fixture，调用真实的
 * layoutBlockMathSvg，并在浏览器里实测 getBBox / getBoundingClientRect。
 *
 * 边界（全部 fail closed：任何一条不满足就报错退出，不猜测、不换途径绕过）：
 * - svg-layout.ts 只接受顶部那一条已知 geometry import，出现任何其他 import 形式即拒绝；
 * - 只接受 export function / export const 两种 export 形式，其余形式即拒绝；
 * - 内联脚本里出现 </script 或 <!-- 即拒绝（避免提前闭合 script 元素）；
 * - 不执行源码：strip 后的代码只用 vm.Script 语法编译（不运行），页面也不 eval 任何内容；
 * - 不联网、不启服务、不读真实笔记、不加载 Typst/WASM/字体。
 *
 * 用法：
 *   node scripts/test/build-layout-probe.mjs                        # 帮助
 *   node scripts/test/build-layout-probe.mjs --stdout               # HTML 输出到 stdout
 *   node scripts/test/build-layout-probe.mjs --out tmp/x.html       # 写入 <repo>/tmp 下的新文件
 *
 * 重要：生成成功 ≠ 浏览器通过。浏览器结论只来自页面里的 window.__layoutProbe 与
 * body[data-probe-status]（pass/fail）。本工具不宣称 getBBox 比对等于公式修复。
 */
import { createHash } from "node:crypto";
import { existsSync, lstatSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import { dirname, isAbsolute, join, normalize, relative, resolve, sep } from "node:path";
import vm from "node:vm";
import { fileURLToPath, pathToFileURL } from "node:url";

const TOOL = "build-layout-probe";
const PROBE_KIND = "synthetic-svg-browser-layout";
const PROBE_VERSION = 1;

const NOT_CLAIMS = Object.freeze([
  "typst-compile",
  "original-screenshot",
  "remote-host",
  "stroke-marker-filter",
]);

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const TMP_ROOT = join(REPO_ROOT, "tmp");

const GEOMETRY_SOURCE = "src/renderer/svg-geometry.ts";
const LAYOUT_SOURCE = "src/renderer/svg-layout.ts";

/** svg-layout.ts 里唯一允许的 import：任何偏差都直接拒绝，不去猜别的依赖形式。 */
const LAYOUT_KNOWN_IMPORT =
  'import { expandViewBoxToInk, type SvgViewBox } from "./svg-geometry.ts";';
const LAYOUT_IMPORT_MODULE = "./svg-geometry.ts";

const REQUIRED_EXPORTS = Object.freeze({
  [GEOMETRY_SOURCE]: Object.freeze(["expandViewBoxToInk"]),
  [LAYOUT_SOURCE]: Object.freeze(["layoutBlockMathSvg", "defaultSvgLayoutUnitsPerEm"]),
});

/** 内联进页面的 helper 代码只做纯计算；出现这些 token 就拒绝（不静默带进页面）。 */
const HELPER_FORBIDDEN_TOKENS = Object.freeze([
  "document.",
  "window.",
  "globalThis.",
  "navigator.",
  "localStorage",
  "sessionStorage",
  "fetch(",
  "XMLHttpRequest",
  "WebSocket",
  "importScripts",
  "eval(",
  "new Function",
  "require(",
  "process.",
]);

const MAX_SOURCE_BYTES = 256 * 1024;
const MAX_HELPER_BYTES = 512 * 1024;

// node:module 的 stripTypeScriptTypes 目前仍是 experimental，Node 默认会把它打到 stderr。
// 这个一次性 CLI 只吞掉这一条（先摘掉 Node 自带的默认打印机，再把其他警告转发到 stderr），
// 避免把“实验特性”噪声混进生成结果里。
process.removeAllListeners("warning");
process.on("warning", (warning) => {
  const message = String(warning && warning.message);
  if (warning && warning.name === "ExperimentalWarning" && message.includes("stripTypeScriptTypes")) {
    return;
  }
  process.stderr.write(`[${TOOL}] node warning: ${message}\n`);
});

function fail(message) {
  throw new Error(message);
}

function sha256(value) {
  return createHash("sha256").update(value).digest("hex");
}

function printHelp() {
  const lines = [
    `${TOOL} — offline synthetic SVG browser-layout probe generator`,
    "",
    "Usage:",
    "  node scripts/test/build-layout-probe.mjs --out <repo/tmp/NEW.html>",
    "  node scripts/test/build-layout-probe.mjs --stdout",
    "  node scripts/test/build-layout-probe.mjs [--help]",
    "",
    "Options:",
    "  --out <path>   write a NEW .html file inside <repo>/tmp",
    "                 (relative paths resolve from the repo root; refuses overwrite,",
    "                 path traversal and symlinked parent directories)",
    "  --stdout       write the HTML document to stdout only (no file)",
    "  --help         show this help (also the default with no arguments)",
    "",
    "Embedded sources (read-only; types stripped with node:module stripTypeScriptTypes):",
    `  ${GEOMETRY_SOURCE}`,
    `  ${LAYOUT_SOURCE}`,
    "",
    "Guarantees:",
    "  - no runtime dependency, no network, no server, no Typst/WASM/font/ABI, no real notes",
    "  - helper code is only parsed (vm.Script) in Node and never executed there",
    "  - unknown import/export forms, stray module tokens, </script and <!-- are refused",
    "",
    "What a pass proves: DOM measurements of synthetic SVG fixtures inside the browser,",
    "  exposed as window.__layoutProbe plus <body data-probe-status=\"pass|fail\">.",
    "It is NOT a Typst compile, NOT an original screenshot, NOT a remote-host run and",
    "NOT a stroke/marker/filter extent check; getBBox agreement is not a formula fix.",
    "",
    "Next step: open the printed file URL, then read window.__layoutProbe (or",
    "  document.body.getAttribute('data-probe-status')). Generation success alone is not",
    "  browser acceptance.",
  ];
  process.stdout.write(`${lines.join("\n")}\n`);
}

function parseArgs(argv) {
  const options = { mode: "help", out: null };
  let index = 0;
  while (index < argv.length) {
    const token = argv[index];
    if (token === "--help" || token === "-h") {
      options.mode = "help";
      index += 1;
      continue;
    }
    if (token === "--stdout") {
      if (options.out !== null) {
        fail("--stdout cannot be combined with --out");
      }
      options.mode = "stdout";
      index += 1;
      continue;
    }
    if (token === "--out") {
      if (options.mode === "stdout") {
        fail("--out cannot be combined with --stdout");
      }
      const value = argv[index + 1];
      if (typeof value !== "string" || value.length === 0 || value.startsWith("--")) {
        fail("--out requires a path");
      }
      if (options.out !== null) {
        fail("--out may only be given once");
      }
      options.out = value;
      options.mode = "out";
      index += 2;
      continue;
    }
    fail(`unknown argument ${JSON.stringify(token)} (use --help)`);
  }
  return options;
}

function readSource(relativePath) {
  const absolutePath = join(REPO_ROOT, relativePath);
  let bytes;
  try {
    bytes = readFileSync(absolutePath);
  } catch (error) {
    fail(`cannot read ${relativePath}: ${error.message}`);
  }
  if (bytes.length === 0) {
    fail(`${relativePath} is empty`);
  }
  if (bytes.length > MAX_SOURCE_BYTES) {
    fail(`${relativePath} is unexpectedly large (${bytes.length} bytes)`);
  }
  // 统一换行，保证生成结果可复现；不改动仓库里的源文件。
  const text = bytes.toString("utf8").replace(/\r\n?/g, "\n");
  if (text.trim().length === 0) {
    fail(`${relativePath} has no code`);
  }
  return { relativePath, absolutePath, text, bytes: bytes.length, sha256: sha256(bytes) };
}

function assertNoForbiddenModuleSyntax(text, label) {
  const forbidden = [
    [/(^|[^A-Za-z0-9_$])import\s*\(/, "dynamic import()"],
    [/(^|[^A-Za-z0-9_$])require\s*\(/, "require()"],
    [/(^|[^A-Za-z0-9_$])import\.meta\b/, "import.meta"],
    [/\bexport\s+\*\s+from\b/, "export * from"],
    [/\bexport\s+\{[^}]*\}\s*from\b/, "export {...} from"],
    [/\bexport\s+default\b/, "export default"],
    [/\bnew\s+Function\b/, "new Function"],
    [/(^|[^A-Za-z0-9_$])eval\s*\(/, "eval()"],
  ];
  for (const [pattern, what] of forbidden) {
    if (pattern.test(text)) {
      fail(`${label}: refusing unsupported syntax ${what}`);
    }
  }
}

/** svg-geometry.ts 不允许有任何 import / 模块说明符。 */
function assertNoImportStatements(text, label) {
  const importLines = text
    .split("\n")
    .filter((line) => /^\s*import\b/.test(line))
    .map((line) => line.trim());
  if (importLines.length > 0) {
    fail(`${label}: unexpected import statement, refusing to guess: ${importLines[0]}`);
  }
  const moduleSpecifiers = [...text.matchAll(/\bfrom\s+["']([^"']+)["']/g)].map((match) => match[1]);
  if (moduleSpecifiers.length > 0) {
    fail(`${label}: unexpected module specifier(s) ${JSON.stringify(moduleSpecifiers)}`);
  }
  assertNoForbiddenModuleSyntax(text, label);
}

/** 精确校验并剥离 svg-layout.ts 顶部那条唯一的 geometry import。 */
function stripKnownLayoutImport(text) {
  const importLines = text
    .split("\n")
    .map((line, lineIndex) => ({ lineIndex: lineIndex + 1, trimmed: line.trim() }))
    .filter((entry) => /^import\b/.test(entry.trimmed));
  if (importLines.length !== 1) {
    fail(
      `${LAYOUT_SOURCE}: expected exactly one import statement, found ${importLines.length} ` +
        `(${importLines.map((entry) => entry.trimmed).join(" | ")})`,
    );
  }
  const declaration = importLines[0];
  if (declaration.trimmed !== LAYOUT_KNOWN_IMPORT) {
    fail(
      `${LAYOUT_SOURCE}:${declaration.lineIndex}: unsupported import statement, refusing to guess: ` +
        declaration.trimmed,
    );
  }
  const moduleSpecifiers = [...text.matchAll(/\bfrom\s+["']([^"']+)["']/g)].map((match) => match[1]);
  if (moduleSpecifiers.length !== 1 || moduleSpecifiers[0] !== LAYOUT_IMPORT_MODULE) {
    fail(
      `${LAYOUT_SOURCE}: expected exactly one module specifier ${LAYOUT_IMPORT_MODULE}, ` +
        `found ${JSON.stringify(moduleSpecifiers)}`,
    );
  }
  assertNoForbiddenModuleSyntax(text, LAYOUT_SOURCE);

  const firstIndex = text.indexOf(LAYOUT_KNOWN_IMPORT);
  if (firstIndex < 0) {
    fail(`${LAYOUT_SOURCE}: known import statement not found verbatim`);
  }
  if (firstIndex !== text.lastIndexOf(LAYOUT_KNOWN_IMPORT)) {
    fail(`${LAYOUT_SOURCE}: the known import statement appears more than once`);
  }
  return text.slice(0, firstIndex) + text.slice(firstIndex + LAYOUT_KNOWN_IMPORT.length);
}

function stripTypes(text, label) {
  let stripped;
  try {
    stripped = stripTypeScriptTypes(text, { mode: "strip" });
  } catch (error) {
    fail(`${label}: stripTypeScriptTypes failed: ${error.message}`);
  }
  if (typeof stripped !== "string" || stripped.trim().length === 0) {
    fail(`${label}: stripTypeScriptTypes produced no code`);
  }
  return stripped;
}

/**
 * 只接受 `export function NAME` / `export const NAME` 两种形式，并校验导出符号集合
 * 与预期完全一致；其余 export 形式一律拒绝，避免“猜”语义。
 */
function removeExportModifiers(stripped, label, requiredExports) {
  const lines = stripped.split("\n");
  const removed = [];
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];
    const match = /^(\s*)export\s+(function|const)\s+([A-Za-z_$][A-Za-z0-9_$]*)/.exec(line);
    if (match !== null) {
      const name = match[3];
      if (!requiredExports.includes(name)) {
        fail(
          `${label}:${index + 1}: unsupported export ${name} ` +
            `(allowed: ${requiredExports.join(", ")})`,
        );
      }
      if (removed.some((entry) => entry.name === name)) {
        fail(`${label}:${index + 1}: duplicate export ${name}`);
      }
      lines[index] = line.replace(/^(\s*)export\s+/, "$1");
      removed.push({ name, form: match[2], line: index + 1 });
      continue;
    }
    if (/^\s*export\b/.test(line)) {
      fail(`${label}:${index + 1}: unsupported export form, refusing to guess: ${line.trim()}`);
    }
  }

  const code = lines.join("\n");
  const strayModuleToken = /(^|[^A-Za-z0-9_$.])(import|export)(?![A-Za-z0-9_$])/.exec(code);
  if (strayModuleToken !== null) {
    fail(
      `${label}: stray ${strayModuleToken[2]} token remains after stripping ` +
        `(offset ${strayModuleToken.index}); refusing to emit ambient module syntax`,
    );
  }

  const removedNames = removed.map((entry) => entry.name).sort();
  const expectedNames = [...requiredExports].sort();
  if (JSON.stringify(removedNames) !== JSON.stringify(expectedNames)) {
    fail(
      `${label}: exported symbols changed; expected ${JSON.stringify(expectedNames)}, ` +
        `saw ${JSON.stringify(removedNames)}`,
    );
  }
  return { code, removed };
}

/** 收集顶格（column 0）声明名：两个模块的 helper 会同处一个 IIFE 作用域，重名必须拒绝。 */
function collectColumnZeroDeclarations(code) {
  const names = [];
  const pattern =
    /^(?:async\s+function\s+([A-Za-z_$][A-Za-z0-9_$]*)\s*\(|function\s+([A-Za-z_$][A-Za-z0-9_$]*)\s*\(|(?:const|let|var)\s+([A-Za-z_$][A-Za-z0-9_$]*)\s*=)/;
  for (const line of code.split("\n")) {
    const match = pattern.exec(line);
    if (match !== null) {
      const name = match[1] ?? match[2] ?? match[3];
      if (typeof name === "string" && name.length > 0) {
        names.push(name);
      }
    }
  }
  return names;
}

function assertNoDeclarationCollisions(modules) {
  const owners = new Map();
  for (const moduleEntry of modules) {
    for (const name of collectColumnZeroDeclarations(moduleEntry.code)) {
      if (owners.has(name)) {
        fail(
          `top-level declaration ${name} appears in both ${owners.get(name)} and ` +
            `${moduleEntry.label}; refusing to inline colliding helpers`,
        );
      }
      owners.set(name, moduleEntry.label);
    }
  }
  const required = [...REQUIRED_EXPORTS[GEOMETRY_SOURCE], ...REQUIRED_EXPORTS[LAYOUT_SOURCE]];
  for (const name of required) {
    if (!owners.has(name)) {
      fail(`required helper ${name} was not found as a top-level declaration after stripping`);
    }
  }
}

function assertHelperSafety(code) {
  if (Buffer.byteLength(code, "utf8") > MAX_HELPER_BYTES) {
    fail(`embedded helper code is unexpectedly large (${Buffer.byteLength(code, "utf8")} bytes)`);
  }
  if (/<\/script/i.test(code)) {
    fail("embedded helper code contains </script; it would close the inline script early");
  }
  for (const token of HELPER_FORBIDDEN_TOKENS) {
    if (code.includes(token)) {
      fail(
        `embedded helper code contains forbidden token ${JSON.stringify(token)}; refusing to ` +
          "inline code that could touch the DOM, the network or evaluation",
      );
    }
  }
}

const PROBE_BODY = String.raw`
/* ===================== synthetic SVG layout probe harness ===================== */
var SVG_NS = "http://www.w3.org/2000/svg";
var TOLERANCE_USER_UNITS = 1e-4;
var RELATIVE_TOLERANCE = 1e-6;
var CSS_SCALE_TOLERANCE = 1e-3;
var FONT_PX = 16;
var UNITS_PER_EM = 16;
var PROBE_KIND = "synthetic-svg-browser-layout";
var FONT_FACE_RULE_TYPE = 5;

var stage = document.getElementById("probe-stage");
var outputElement = document.getElementById("probe-output");

var result = {
  ok: false,
  status: "fail",
  kind: PROBE_KIND,
  cases: [],
  failures: [],
  notClaims: PROBE_META.notClaims.slice(),
  limitations: [
    "synthetic SVG fixtures only: no Typst compile, no original screenshot, no host container",
    "getBBox measures fill geometry only; stroke, marker and filter paint extents stay unverified",
    "feeding getBBox back into the viewBox and comparing rectangles is not proof that a real formula rendering was repaired",
    "root svg getBBox behaviour is browser-specific and is recorded as observed, never as computed",
    "units stay separate: geometry in SVG user units, CSS client rectangles in px; px is never compared with pt",
    "unitsPerEm: most cases pass 16 with an initial px width, so the em rewrite keeps the CSS px-per-user-unit scale; the production-default case passes no unitsPerEm (helper default 11) with an initial width of data-width/11 em, where the scale stays 16/11 - the earlier wording that the default 11 changes the scale by 16/11 only holds for an initial px width (1 px per user unit)",
    "no network, no server, no bundled or remote font: native text measurement uses a generic system font family"
  ],
  environment: null,
  sources: PROBE_META.sources,
  helpers: PROBE_META.helpers,
  units: { geometry: "svg-user-unit", css: "px", mixedWithPt: false },
  tolerances: { userUnits: TOLERANCE_USER_UNITS, relative: RELATIVE_TOLERANCE, cssScale: CSS_SCALE_TOLERANCE },
  unitsPerEm: UNITS_PER_EM,
  fontPx: FONT_PX,
  caseCount: 0,
  assertionCount: 0,
  failureCount: 0,
  startedAt: new Date().toISOString(),
  finishedAt: null
};

function describeError(error) {
  if (error instanceof Error) {
    return error.name + ": " + error.message;
  }
  return String(error);
}

function isFiniteNumber(value) {
  return typeof value === "number" && isFinite(value);
}

function near(actual, expected, tolerance) {
  if (!isFiniteNumber(actual) || !isFiniteNumber(expected)) {
    return false;
  }
  return Math.abs(actual - expected) <= tolerance;
}

function nearRatio(actual, expected, relativeTolerance) {
  if (!isFiniteNumber(actual) || !isFiniteNumber(expected) || expected === 0) {
    return false;
  }
  return Math.abs(actual - expected) / Math.abs(expected) <= relativeTolerance;
}

function fmtRect(rect) {
  if (rect === null || rect === undefined) {
    return "null";
  }
  return "{" + rect.x + "," + rect.y + "," + rect.width + "," + rect.height + "}";
}

function parseViewBoxText(text) {
  if (typeof text !== "string") {
    return null;
  }
  var parts = text.trim().split(/[\s,]+/);
  if (parts.length !== 4) {
    return null;
  }
  var numbers = [];
  for (var index = 0; index < 4; index += 1) {
    var value = Number(parts[index]);
    if (!isFiniteNumber(value)) {
      return null;
    }
    numbers.push(value);
  }
  if (numbers[2] <= 0 || numbers[3] <= 0) {
    return null;
  }
  return { x: numbers[0], y: numbers[1], width: numbers[2], height: numbers[3] };
}

function unionRect(left, right) {
  var unionLeft = Math.min(left.x, right.x);
  var unionTop = Math.min(left.y, right.y);
  var unionRight = Math.max(left.x + left.width, right.x + right.width);
  var unionBottom = Math.max(left.y + left.height, right.y + right.height);
  return {
    x: unionLeft,
    y: unionTop,
    width: unionRight - unionLeft,
    height: unionBottom - unionTop
  };
}

function containsRect(outer, inner, tolerance) {
  if (outer === null || inner === null || outer === undefined || inner === undefined) {
    return false;
  }
  return (
    inner.x >= outer.x - tolerance &&
    inner.y >= outer.y - tolerance &&
    inner.x + inner.width <= outer.x + outer.width + tolerance &&
    inner.y + inner.height <= outer.y + outer.height + tolerance
  );
}

function rectsNear(left, right, tolerance) {
  if (left === null || right === null || left === undefined || right === undefined) {
    return false;
  }
  return (
    near(left.x, right.x, tolerance) &&
    near(left.y, right.y, tolerance) &&
    near(left.width, right.width, tolerance) &&
    near(left.height, right.height, tolerance)
  );
}

function snapshotAttributes(svg) {
  var names = ["viewBox", "data-width", "data-height", "width", "height"];
  var snapshot = {};
  for (var index = 0; index < names.length; index += 1) {
    snapshot[names[index]] = svg.getAttribute(names[index]);
  }
  return snapshot;
}

function attributesEqual(left, right) {
  return JSON.stringify(left) === JSON.stringify(right);
}

function describeAttributes(snapshot) {
  return (
    "viewBox=" + JSON.stringify(snapshot.viewBox) +
    " data-width=" + JSON.stringify(snapshot["data-width"]) +
    " data-height=" + JSON.stringify(snapshot["data-height"]) +
    " width=" + JSON.stringify(snapshot.width) +
    " height=" + JSON.stringify(snapshot.height)
  );
}

function measureSvg(svg) {
  var viewBox = parseViewBoxText(svg.getAttribute("viewBox"));
  var clientRect = svg.getBoundingClientRect();
  var inkBox = null;
  var inkBoxError = null;
  try {
    var rawBox = svg.getBBox();
    inkBox = { x: rawBox.x, y: rawBox.y, width: rawBox.width, height: rawBox.height };
  } catch (error) {
    inkBoxError = describeError(error);
  }
  var cssScaleX = viewBox !== null ? clientRect.width / viewBox.width : null;
  var cssScaleY = viewBox !== null ? clientRect.height / viewBox.height : null;
  return {
    viewBoxAttr: svg.getAttribute("viewBox"),
    viewBox: viewBox,
    inkBox: inkBox,
    inkBoxError: inkBoxError,
    clientRect: {
      x: clientRect.x,
      y: clientRect.y,
      width: clientRect.width,
      height: clientRect.height
    },
    cssScaleX: cssScaleX,
    cssScaleY: cssScaleY,
    attributes: snapshotAttributes(svg)
  };
}

function summarizeHelper(helperResult) {
  var metrics = helperResult === null || helperResult === undefined ? null : helperResult.metrics;
  return {
    status: helperResult === null || helperResult === undefined ? null : helperResult.status,
    changed: helperResult === null || helperResult === undefined ? null : helperResult.changed,
    reason: helperResult === null || helperResult === undefined ? null : helperResult.reason,
    originalViewBox: metrics === null || metrics === undefined ? null : metrics.originalViewBox,
    targetViewBox: metrics === null || metrics === undefined ? null : metrics.targetViewBox,
    inkBounds: metrics === null || metrics === undefined ? null : metrics.inkBounds,
    originalDataWidth: metrics === null || metrics === undefined ? null : metrics.originalDataWidth,
    originalDataHeight: metrics === null || metrics === undefined ? null : metrics.originalDataHeight,
    effectiveDataWidth: metrics === null || metrics === undefined ? null : metrics.effectiveDataWidth,
    effectiveDataHeight: metrics === null || metrics === undefined ? null : metrics.effectiveDataHeight,
    scaleX: metrics === null || metrics === undefined ? null : metrics.scaleX,
    scaleY: metrics === null || metrics === undefined ? null : metrics.scaleY,
    widthEm: metrics === null || metrics === undefined ? null : metrics.widthEm,
    heightEm: metrics === null || metrics === undefined ? null : metrics.heightEm,
    unitsPerEm: metrics === null || metrics === undefined ? null : metrics.unitsPerEm,
    limitations: helperResult === null || helperResult === undefined ? [] : helperResult.limitations
  };
}

function recordCheck(record, label, passed, detail) {
  var ok = passed === true;
  var assertion = { label: label, ok: ok };
  if (detail !== undefined && detail !== null) {
    assertion.detail = String(detail);
  }
  record.assertions.push(assertion);
  if (!ok) {
    result.failures.push(record.name + ": " + label);
  }
  return ok;
}

function runCase(name, description, body) {
  var record = {
    name: name,
    description: description,
    ok: false,
    assertions: [],
    error: null,
    observations: {}
  };
  try {
    body(record);
  } catch (error) {
    record.error = describeError(error);
    result.failures.push(name + ": threw " + record.error);
  }
  var failedAssertions = 0;
  for (var index = 0; index < record.assertions.length; index += 1) {
    if (record.assertions[index].ok !== true) {
      failedAssertions += 1;
    }
  }
  record.assertionCount = record.assertions.length;
  record.failedAssertions = failedAssertions;
  record.ok = record.error === null && record.assertions.length > 0 && failedAssertions === 0;
  result.cases.push(record);
}

function createHost() {
  var host = document.createElement("div");
  host.className = "probe-host";
  host.style.display = "block";
  host.style.overflow = "hidden";
  host.style.width = "480px";
  host.style.fontSize = FONT_PX + "px";
  stage.appendChild(host);
  return host;
}

function createFixtureSvg(host, spec) {
  var svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("viewBox", spec.viewBox);
  svg.setAttribute("data-width", String(spec.dataWidth));
  svg.setAttribute("data-height", String(spec.dataHeight));
  svg.setAttribute(
    "width",
    spec.widthAttr === undefined ? String(spec.dataWidth) + "px" : spec.widthAttr
  );
  svg.setAttribute(
    "height",
    spec.heightAttr === undefined ? String(spec.dataHeight) + "px" : spec.heightAttr
  );
  svg.style.display = "block";
  svg.style.overflow = "hidden";
  svg.style.fontSize = FONT_PX + "px";
  host.appendChild(svg);
  return svg;
}

function appendRect(svg, x, y, width, height) {
  var rect = document.createElementNS(SVG_NS, "rect");
  rect.setAttribute("x", String(x));
  rect.setAttribute("y", String(y));
  rect.setAttribute("width", String(width));
  rect.setAttribute("height", String(height));
  rect.setAttribute("fill", "#102030");
  svg.appendChild(rect);
  return rect;
}

function appendPath(svg, pathData) {
  var path = document.createElementNS(SVG_NS, "path");
  path.setAttribute("d", pathData);
  path.setAttribute("fill", "#203040");
  svg.appendChild(path);
  return path;
}

function assertControlledStyles(record, svg) {
  var computed = window.getComputedStyle(svg);
  recordCheck(record, "svg keeps display:block", computed.display === "block", computed.display);
  recordCheck(record, "svg keeps overflow:hidden", computed.overflow === "hidden", computed.overflow);
  recordCheck(record, "svg keeps font-size:16px", computed.fontSize === "16px", computed.fontSize);
}

function assertNoPtUnits(record, svg) {
  var names = ["viewBox", "data-width", "data-height", "width", "height"];
  var mixed = [];
  for (var index = 0; index < names.length; index += 1) {
    var value = svg.getAttribute(names[index]);
    if (value !== null && /pt/i.test(value)) {
      mixed.push(names[index] + "=" + value);
    }
  }
  recordCheck(
    record,
    "no pt unit is mixed into the geometry attributes",
    mixed.length === 0,
    mixed.length === 0 ? null : mixed.join(" ")
  );
}

/* Shared assertions after a successful expansion: geometry, units, styles, CSS scale. */
function assertExpansion(record, fixture) {
  var spec = fixture.spec;
  var before = fixture.before;
  var after = fixture.after;
  var helperSummary = summarizeHelper(fixture.helperResult);

  record.observations.fixture = {
    viewBox: spec.viewBox,
    dataWidth: spec.dataWidth,
    dataHeight: spec.dataHeight,
    expectedInk: spec.expectedInk,
    unitsPerEm: UNITS_PER_EM
  };
  record.observations.before = before;
  record.observations.after = after;
  record.observations.helper = helperSummary;

  recordCheck(
    record,
    "helper applied a new frame",
    helperSummary.status === "applied" && helperSummary.changed === true,
    "status=" + helperSummary.status + " changed=" + String(helperSummary.changed)
  );
  recordCheck(record, "getBBox produced fill ink", before.inkBox !== null, before.inkBoxError);
  var ink = before.inkBox;
  if (ink === null) {
    return;
  }

  recordCheck(
    record,
    "measured ink matches the fixture geometry",
    near(ink.x, spec.expectedInk.x, RELATIVE_TOLERANCE) &&
      near(ink.y, spec.expectedInk.y, RELATIVE_TOLERANCE) &&
      near(ink.width, spec.expectedInk.width, RELATIVE_TOLERANCE) &&
      near(ink.height, spec.expectedInk.height, RELATIVE_TOLERANCE),
    fmtRect(ink) + " vs expected " + fmtRect(spec.expectedInk)
  );
  if (spec.expectedInk.y < -TOLERANCE_USER_UNITS) {
    recordCheck(
      record,
      "measured ink starts above y=0 (negative-y evidence)",
      ink.y < -TOLERANCE_USER_UNITS,
      "ink.y=" + String(ink.y)
    );
  }
  if (spec.expectedInk.y >= 0) {
    recordCheck(
      record,
      "measured ink stays below y=0 in this fixture (no negative-y claim)",
      ink.y >= -TOLERANCE_USER_UNITS,
      "ink.y=" + String(ink.y)
    );
  }

  var expectedUnion = unionRect(before.viewBox, ink);
  recordCheck(
    record,
    "written viewBox equals union(original viewBox, measured ink)",
    rectsNear(after.viewBox, expectedUnion, TOLERANCE_USER_UNITS),
    "written " + fmtRect(after.viewBox) + " vs union " + fmtRect(expectedUnion)
  );
  recordCheck(
    record,
    "helper metrics.targetViewBox equals the written viewBox",
    rectsNear(helperSummary.targetViewBox, after.viewBox, TOLERANCE_USER_UNITS),
    fmtRect(helperSummary.targetViewBox)
  );
  recordCheck(
    record,
    "helper metrics.inkBounds equals the measured ink",
    rectsNear(helperSummary.inkBounds, ink, TOLERANCE_USER_UNITS),
    fmtRect(helperSummary.inkBounds)
  );
  recordCheck(
    record,
    "viewport contains the measured ink",
    containsRect(after.viewBox, ink, TOLERANCE_USER_UNITS)
  );
  recordCheck(
    record,
    "viewport still contains the original viewBox range",
    containsRect(after.viewBox, before.viewBox, TOLERANCE_USER_UNITS)
  );
  recordCheck(
    record,
    "post-layout getBBox equals the pre-layout getBBox",
    rectsNear(after.inkBox, ink, TOLERANCE_USER_UNITS),
    fmtRect(after.inkBox)
  );

  var scaleX = after.viewBox.width / before.viewBox.width;
  var scaleY = after.viewBox.height / before.viewBox.height;
  var dataWidthNumber = Number(spec.dataWidth);
  var dataHeightNumber = Number(spec.dataHeight);
  recordCheck(
    record,
    "data-width was scaled with the viewBox",
    nearRatio(parseFloat(after.attributes["data-width"]), dataWidthNumber * scaleX, RELATIVE_TOLERANCE),
    JSON.stringify(after.attributes["data-width"]) + " vs " + String(dataWidthNumber * scaleX)
  );
  recordCheck(
    record,
    "data-height was scaled with the viewBox",
    nearRatio(parseFloat(after.attributes["data-height"]), dataHeightNumber * scaleY, RELATIVE_TOLERANCE),
    JSON.stringify(after.attributes["data-height"]) + " vs " + String(dataHeightNumber * scaleY)
  );
  var expectedWidthEm = (dataWidthNumber * scaleX) / UNITS_PER_EM;
  var expectedHeightEm = (dataHeightNumber * scaleY) / UNITS_PER_EM;
  recordCheck(
    record,
    "width attribute is written in em",
    /^[0-9.eE+-]+em$/.test(String(after.attributes.width)),
    JSON.stringify(after.attributes.width)
  );
  recordCheck(
    record,
    "height attribute is written in em",
    /^[0-9.eE+-]+em$/.test(String(after.attributes.height)),
    JSON.stringify(after.attributes.height)
  );
  recordCheck(
    record,
    "width em equals effective width / unitsPerEm",
    nearRatio(parseFloat(after.attributes.width), expectedWidthEm, RELATIVE_TOLERANCE),
    JSON.stringify(after.attributes.width) + " vs " + String(expectedWidthEm) + "em"
  );
  recordCheck(
    record,
    "height em equals effective height / unitsPerEm",
    nearRatio(parseFloat(after.attributes.height), expectedHeightEm, RELATIVE_TOLERANCE),
    JSON.stringify(after.attributes.height) + " vs " + String(expectedHeightEm) + "em"
  );

  recordCheck(
    record,
    "CSS px-per-user-unit scale in x is preserved",
    nearRatio(after.cssScaleX, before.cssScaleX, CSS_SCALE_TOLERANCE),
    String(before.cssScaleX) + " -> " + String(after.cssScaleX)
  );
  recordCheck(
    record,
    "CSS px-per-user-unit scale in y is preserved",
    nearRatio(after.cssScaleY, before.cssScaleY, CSS_SCALE_TOLERANCE),
    String(before.cssScaleY) + " -> " + String(after.cssScaleY)
  );

  assertControlledStyles(record, fixture.svg);
  assertNoPtUnits(record, fixture.svg);
}

function captureEnvironment() {
  var entries = performance.getEntriesByType("resource");
  var remoteCount = 0;
  var names = [];
  for (var index = 0; index < entries.length; index += 1) {
    var name = String(entries[index].name);
    if (name.slice(0, 4) === "http") {
      remoteCount += 1;
      names.push(name);
    }
  }
  return {
    href: String(location.href),
    protocol: String(location.protocol),
    userAgent: String(navigator.userAgent),
    innerWidth: window.innerWidth,
    innerHeight: window.innerHeight,
    devicePixelRatio: window.devicePixelRatio,
    resourceEntryCount: entries.length,
    remoteResourceCount: remoteCount,
    remoteResourceNames: names
  };
}

function runAllCases() {
  if (stage === null || stage === undefined) {
    throw new Error("probe-stage element is missing");
  }
  if (outputElement === null || outputElement === undefined) {
    throw new Error("probe-output element is missing");
  }
  result.environment = captureEnvironment();

  runCase(
    "page-isolation-and-units",
    "local document, no network, no font face, helpers present, units declared",
    function (record) {
      var protocol = String(location.protocol);
      recordCheck(
        record,
        "page is a local document (no HTTP server involved)",
        protocol === "file:" || protocol === "data:" || protocol === "blob:",
        protocol
      );
      recordCheck(
        record,
        "no remote resource was requested",
        result.environment.remoteResourceCount === 0,
        result.environment.remoteResourceNames.join(" ")
      );
      var externalRefs = document.querySelectorAll("[src], [href]");
      recordCheck(
        record,
        "no element loads an external src/href",
        externalRefs.length === 0,
        String(externalRefs.length) + " element(s)"
      );

      var fontFaceRules = 0;
      var unreadableSheets = 0;
      for (var sheetIndex = 0; sheetIndex < document.styleSheets.length; sheetIndex += 1) {
        var rules = null;
        try {
          rules = document.styleSheets[sheetIndex].cssRules;
        } catch (error) {
          rules = null;
        }
        if (rules === null) {
          unreadableSheets += 1;
          continue;
        }
        for (var ruleIndex = 0; ruleIndex < rules.length; ruleIndex += 1) {
          if (rules[ruleIndex].type === FONT_FACE_RULE_TYPE) {
            fontFaceRules += 1;
          }
        }
      }
      recordCheck(
        record,
        "page declares no @font-face rule",
        fontFaceRules === 0,
        "font-face rules=" + String(fontFaceRules) + " unreadable sheets=" + String(unreadableSheets)
      );
      recordCheck(
        record,
        "no FontFace object is registered",
        typeof document.fonts === "undefined" || document.fonts.size === 0,
        typeof document.fonts === "undefined" ? "FontFaceSet unavailable" : String(document.fonts.size)
      );
      recordCheck(
        record,
        "embedded helper layoutBlockMathSvg is callable",
        typeof layoutBlockMathSvg === "function"
      );
      recordCheck(
        record,
        "embedded helper expandViewBoxToInk is callable",
        typeof expandViewBoxToInk === "function"
      );
      recordCheck(
        record,
        "embedded default unitsPerEm is still 11",
        defaultSvgLayoutUnitsPerEm === 11,
        String(defaultSvgLayoutUnitsPerEm)
      );
      recordCheck(
        record,
        "geometry and CSS units are declared and not mixed",
        result.units.geometry === "svg-user-unit" &&
          result.units.css === "px" &&
          result.units.mixedWithPt === false
      );
      recordCheck(
        record,
        "probe reports its not-claims",
        Array.isArray(result.notClaims) && result.notClaims.length === 4,
        result.notClaims.join(",")
      );
    }
  );

  runCase(
    "negative-y-rect-ink",
    "rect ink above the frame; viewBox expands to negative y and the CSS scale is kept",
    function (record) {
      var spec = {
        viewBox: "0 0 100 80",
        dataWidth: 200,
        dataHeight: 160,
        expectedInk: { x: -20, y: -15, width: 160, height: 100 }
      };
      var host = createHost();
      var svg = createFixtureSvg(host, spec);
      appendRect(svg, -20, -15, 160, 100);
      var before = measureSvg(svg);
      var helperResult = layoutBlockMathSvg(svg, { unitsPerEm: UNITS_PER_EM });
      var after = measureSvg(svg);
      assertExpansion(record, {
        svg: svg,
        spec: spec,
        before: before,
        after: after,
        helperResult: helperResult
      });

      var repeatResult = layoutBlockMathSvg(svg, { unitsPerEm: UNITS_PER_EM });
      var repeatAfter = measureSvg(svg);
      record.observations.repeat = summarizeHelper(repeatResult);
      recordCheck(
        record,
        "re-running the helper is idempotent (unchanged, zero writes)",
        repeatResult.status === "unchanged" && repeatResult.changed === false,
        repeatResult.status
      );
      recordCheck(
        record,
        "idempotent re-run writes no attributes",
        attributesEqual(after.attributes, repeatAfter.attributes),
        describeAttributes(repeatAfter.attributes)
      );
    }
  );

  runCase(
    "negative-y-path-ink",
    "path ink above the frame; viewBox expands to negative y from measured path geometry",
    function (record) {
      var spec = {
        viewBox: "0 0 120 90",
        dataWidth: 240,
        dataHeight: 180,
        expectedInk: { x: 10, y: -30, width: 200, height: 110 }
      };
      var host = createHost();
      var svg = createFixtureSvg(host, spec);
      appendPath(svg, "M 10 -30 L 210 -30 L 210 80 L 10 80 Z");
      var before = measureSvg(svg);
      var helperResult = layoutBlockMathSvg(svg, { unitsPerEm: UNITS_PER_EM });
      var after = measureSvg(svg);
      assertExpansion(record, {
        svg: svg,
        spec: spec,
        before: before,
        after: after,
        helperResult: helperResult
      });
    }
  );

  runCase(
    "nonzero-origin-viewbox",
    "viewBox with a non-zero origin must expand around that origin, not around 0 0",
    function (record) {
      var spec = {
        viewBox: "40 30 100 80",
        dataWidth: 200,
        dataHeight: 160,
        expectedInk: { x: 30, y: 20, width: 160, height: 100 }
      };
      var host = createHost();
      var svg = createFixtureSvg(host, spec);
      appendRect(svg, 30, 20, 160, 100);
      var before = measureSvg(svg);
      var helperResult = layoutBlockMathSvg(svg, { unitsPerEm: UNITS_PER_EM });
      var after = measureSvg(svg);
      assertExpansion(record, {
        svg: svg,
        spec: spec,
        before: before,
        after: after,
        helperResult: helperResult
      });
      recordCheck(
        record,
        "fixture uses a non-zero viewBox origin",
        before.viewBox !== null && before.viewBox.x !== 0 && before.viewBox.y !== 0,
        before.viewBoxAttr
      );
      recordCheck(
        record,
        "written viewBox keeps a non-zero origin",
        after.viewBox !== null && after.viewBox.x !== 0 && after.viewBox.y !== 0,
        after.viewBoxAttr
      );
    }
  );

  runCase(
    "raw-keeps-deliberate-crop",
    "raw output keeps the original frame and may deliberately exclude ink",
    function (record) {
      var host = createHost();
      var svg = createFixtureSvg(host, { viewBox: "0 0 100 80", dataWidth: 200, dataHeight: 160 });
      appendRect(svg, -30, -25, 160, 120);
      var before = measureSvg(svg);
      var helperResult = layoutBlockMathSvg(svg, { raw: true });
      var after = measureSvg(svg);
      record.observations.before = before;
      record.observations.after = after;
      record.observations.helper = summarizeHelper(helperResult);

      recordCheck(record, "raw output is skipped", helperResult.status === "skipped", helperResult.status);
      recordCheck(record, "raw output reports no change", helperResult.changed === false);
      recordCheck(
        record,
        "raw output names the deliberate crop reason",
        /deliberate crop/.test(String(helperResult.reason)),
        helperResult.reason
      );
      recordCheck(
        record,
        "raw output writes zero attributes",
        attributesEqual(before.attributes, after.attributes),
        describeAttributes(after.attributes)
      );
      recordCheck(
        record,
        "raw output performs no layout arithmetic",
        helperResult.metrics.scaleX === null && helperResult.metrics.widthEm === null,
        "scaleX=" + String(helperResult.metrics.scaleX) + " widthEm=" + String(helperResult.metrics.widthEm)
      );
      recordCheck(
        record,
        "raw fixture really carries negative-y ink",
        before.inkBox !== null && before.inkBox.y < -TOLERANCE_USER_UNITS,
        fmtRect(before.inkBox)
      );
      var inkInsideOriginal = containsRect(before.viewBox, before.inkBox, TOLERANCE_USER_UNITS);
      record.observations.inkInsideOriginalViewBox = inkInsideOriginal;
      recordCheck(
        record,
        "raw crop excludes ink on purpose (allowed by design)",
        inkInsideOriginal === false,
        "ink " + fmtRect(before.inkBox) + " vs frame " + fmtRect(before.viewBox)
      );
      recordCheck(
        record,
        "raw output leaves no opt-out attribute behind",
        svg.hasAttribute("data-raw") === false
      );
    }
  );

  runCase(
    "same-svg-remeasure-not-cached",
    "same svg element, mutated rect ink: the helper must re-measure instead of caching",
    function (record) {
      var host = createHost();
      var svg = createFixtureSvg(host, { viewBox: "0 0 100 80", dataWidth: 200, dataHeight: 160 });
      var rect = appendRect(svg, 10, 10, 20, 20);

      var firstBefore = measureSvg(svg);
      var firstResult = layoutBlockMathSvg(svg, { unitsPerEm: UNITS_PER_EM });
      var firstAfter = measureSvg(svg);
      record.observations.first = {
        before: firstBefore,
        after: firstAfter,
        helper: summarizeHelper(firstResult)
      };
      recordCheck(
        record,
        "first call sees ink inside the original viewBox",
        firstResult.status === "unchanged",
        firstResult.status
      );
      recordCheck(
        record,
        "first call writes zero attributes",
        attributesEqual(firstBefore.attributes, firstAfter.attributes),
        describeAttributes(firstAfter.attributes)
      );

      rect.setAttribute("x", "-30");
      rect.setAttribute("y", "-25");
      rect.setAttribute("width", "120");
      rect.setAttribute("height", "90");
      var secondBefore = measureSvg(svg);
      var secondResult = layoutBlockMathSvg(svg, { unitsPerEm: UNITS_PER_EM });
      var secondAfter = measureSvg(svg);
      record.observations.second = {
        before: secondBefore,
        after: secondAfter,
        helper: summarizeHelper(secondResult)
      };
      recordCheck(
        record,
        "second call re-measures the expanded ink",
        secondResult.status === "applied" && secondResult.changed === true,
        secondResult.status
      );
      recordCheck(
        record,
        "second measurement sees negative-y ink",
        secondBefore.inkBox !== null && secondBefore.inkBox.y < -TOLERANCE_USER_UNITS,
        fmtRect(secondBefore.inkBox)
      );
      recordCheck(
        record,
        "second call expands to the new ink union",
        rectsNear(secondAfter.viewBox, unionRect(secondBefore.viewBox, secondBefore.inkBox), TOLERANCE_USER_UNITS),
        fmtRect(secondAfter.viewBox)
      );
      recordCheck(
        record,
        "second frame differs from the first frame (no cached viewBox)",
        !rectsNear(secondAfter.viewBox, firstAfter.viewBox, TOLERANCE_USER_UNITS),
        fmtRect(firstAfter.viewBox) + " -> " + fmtRect(secondAfter.viewBox)
      );

      rect.setAttribute("y", "-60");
      rect.setAttribute("height", "140");
      var thirdBefore = measureSvg(svg);
      var thirdResult = layoutBlockMathSvg(svg, { unitsPerEm: UNITS_PER_EM });
      var thirdAfter = measureSvg(svg);
      record.observations.third = {
        before: thirdBefore,
        after: thirdAfter,
        helper: summarizeHelper(thirdResult)
      };
      recordCheck(
        record,
        "third call applies again after another mutation (no cached frame)",
        thirdResult.status === "applied",
        thirdResult.status
      );
      recordCheck(
        record,
        "third frame follows the newly mutated ink",
        thirdAfter.viewBox !== null && near(thirdAfter.viewBox.y, -60, TOLERANCE_USER_UNITS),
        fmtRect(thirdAfter.viewBox)
      );
    }
  );

  runCase(
    "getbbox-throws-zero-writes",
    "a throwing getBBox must be reported as unmeasured and leave zero attribute writes",
    function (record) {
      var host = createHost();
      var svg = createFixtureSvg(host, { viewBox: "0 0 100 80", dataWidth: 200, dataHeight: 160 });
      appendRect(svg, -20, -15, 160, 100);
      var thrown = 0;
      svg.getBBox = function () {
        thrown += 1;
        throw new Error("synthetic getBBox failure");
      };
      var before = measureSvg(svg);
      recordCheck(record, "fixture getBBox override is reachable", thrown === 1, "throws=" + String(thrown));
      recordCheck(record, "the override makes the measurement fail", before.inkBox === null, before.inkBoxError);

      var helperResult = layoutBlockMathSvg(svg, { unitsPerEm: UNITS_PER_EM });
      var after = measureSvg(svg);
      record.observations.before = before;
      record.observations.after = after;
      record.observations.helper = summarizeHelper(helperResult);

      recordCheck(record, "helper reports unmeasured", helperResult.status === "unmeasured", helperResult.status);
      recordCheck(record, "helper reports no change", helperResult.changed === false);
      recordCheck(
        record,
        "helper says getBBox threw before any attribute was written",
        /getBBox threw/.test(String(helperResult.reason)),
        helperResult.reason
      );
      recordCheck(
        record,
        "zero attributes were written",
        attributesEqual(before.attributes, after.attributes),
        describeAttributes(after.attributes)
      );
      recordCheck(record, "metrics keep inkBounds null", helperResult.metrics.inkBounds === null);
      recordCheck(
        record,
        "metrics keep the original viewBox for diagnosis",
        rectsNear(helperResult.metrics.originalViewBox, before.viewBox, TOLERANCE_USER_UNITS),
        fmtRect(helperResult.metrics.originalViewBox)
      );
      recordCheck(
        record,
        "limitation records the getBBox coverage gap",
        helperResult.limitations.some(function (item) {
          return /getBBox covers fill geometry only/.test(String(item));
        })
      );
    }
  );

  runCase(
    "zero-area-ink-zero-writes",
    "getBBox returning zero area must be unmeasured, with zero attribute writes",
    function (record) {
      var host = createHost();
      var svg = createFixtureSvg(host, { viewBox: "0 0 100 80", dataWidth: 200, dataHeight: 160 });
      appendRect(svg, -20, -15, 160, 100);
      svg.getBBox = function () {
        return { x: 0, y: 0, width: 0, height: 0 };
      };
      var before = measureSvg(svg);
      recordCheck(
        record,
        "fixture reports zero-area ink",
        before.inkBox !== null && before.inkBox.width === 0 && before.inkBox.height === 0,
        fmtRect(before.inkBox)
      );

      var helperResult = layoutBlockMathSvg(svg, { unitsPerEm: UNITS_PER_EM });
      var after = measureSvg(svg);
      record.observations.before = before;
      record.observations.after = after;
      record.observations.helper = summarizeHelper(helperResult);

      recordCheck(record, "helper reports unmeasured", helperResult.status === "unmeasured", helperResult.status);
      recordCheck(
        record,
        "helper says no positive-area ink was measured",
        /positive-area ink/.test(String(helperResult.reason)),
        helperResult.reason
      );
      recordCheck(
        record,
        "zero attributes were written",
        attributesEqual(before.attributes, after.attributes),
        describeAttributes(after.attributes)
      );
      recordCheck(record, "metrics keep inkBounds null", helperResult.metrics.inkBounds === null);
    }
  );

  runCase(
    "positive-data-underflow-invalid-no-writes",
    "finite positive data-width that underflows at the em conversion must be invalid and unwritten",
    function (record) {
      var host = createHost();
      var svg = createFixtureSvg(host, {
        viewBox: "0 0 100 80",
        dataWidth: String(Number.MIN_VALUE),
        dataHeight: 160,
        widthAttr: "200px",
        heightAttr: "160px"
      });
      appendRect(svg, -20, -15, 160, 100);
      var before = measureSvg(svg);
      recordCheck(
        record,
        "fixture data-width is finite and positive",
        before.attributes["data-width"] === String(Number.MIN_VALUE) &&
          Number(before.attributes["data-width"]) > 0,
        String(before.attributes["data-width"])
      );
      recordCheck(
        record,
        "fixture ink still needs an expansion",
        before.inkBox !== null && before.inkBox.y < -TOLERANCE_USER_UNITS,
        fmtRect(before.inkBox)
      );

      var helperResult = layoutBlockMathSvg(svg, { unitsPerEm: UNITS_PER_EM });
      var after = measureSvg(svg);
      record.observations.before = before;
      record.observations.after = after;
      record.observations.helper = summarizeHelper(helperResult);

      recordCheck(record, "underflow is rejected as invalid", helperResult.status === "invalid", helperResult.status);
      recordCheck(record, "underflow reports no change", helperResult.changed === false);
      recordCheck(
        record,
        "underflow happens at the em conversion, after a positive effective width",
        helperResult.metrics.widthEm === 0 && helperResult.metrics.effectiveDataWidth > 0,
        "effectiveDataWidth=" + String(helperResult.metrics.effectiveDataWidth) +
          " widthEm=" + String(helperResult.metrics.widthEm)
      );
      recordCheck(
        record,
        "invalid metrics are reported instead of written",
        /computed layout metrics must be finite and positive/.test(String(helperResult.reason)),
        helperResult.reason
      );
      recordCheck(
        record,
        "zero attributes were written",
        attributesEqual(before.attributes, after.attributes),
        describeAttributes(after.attributes)
      );
      recordCheck(
        record,
        "targetViewBox was computed before the rejection",
        helperResult.metrics.targetViewBox !== null,
        fmtRect(helperResult.metrics.targetViewBox)
      );
    }
  );

  runCase(
    "native-text-generic-font",
    "native text measurement through a generic system font, no bundled or remote font",
    function (record) {
      var host = createHost();
      var svg = createFixtureSvg(host, { viewBox: "0 0 200 100", dataWidth: 200, dataHeight: 100 });
      var text = document.createElementNS(SVG_NS, "text");
      text.setAttribute("x", "150");
      text.setAttribute("y", "24");
      text.setAttribute("font-size", "48");
      text.setAttribute("font-family", "monospace");
      text.setAttribute("fill", "#102030");
      text.textContent = "WWWWWWWWWWWWWW";
      svg.appendChild(text);

      var before = measureSvg(svg);
      var helperResult = layoutBlockMathSvg(svg, { unitsPerEm: UNITS_PER_EM });
      var after = measureSvg(svg);
      record.observations.before = before;
      record.observations.after = after;
      record.observations.helper = summarizeHelper(helperResult);
      record.observations.textAttributes = {
        fontSize: text.getAttribute("font-size"),
        fontFamily: text.getAttribute("font-family"),
        length: text.textContent.length
      };

      recordCheck(
        record,
        "native text measurement produced finite ink",
        before.inkBox !== null &&
          isFiniteNumber(before.inkBox.width) &&
          isFiniteNumber(before.inkBox.height),
        fmtRect(before.inkBox)
      );
      recordCheck(
        record,
        "measured text ink is wider than a single glyph",
        before.inkBox !== null && before.inkBox.width > 30,
        fmtRect(before.inkBox)
      );
      recordCheck(
        record,
        "the font is a generic family, not a bundled font",
        text.getAttribute("font-family") === "monospace",
        String(text.getAttribute("font-family"))
      );
      recordCheck(
        record,
        "no FontFace object is registered for this measurement",
        typeof document.fonts === "undefined" || document.fonts.size === 0,
        typeof document.fonts === "undefined" ? "FontFaceSet unavailable" : String(document.fonts.size)
      );
      recordCheck(
        record,
        "text ink overflows the original frame, so an expansion is expected",
        before.inkBox !== null &&
          (before.inkBox.y < -TOLERANCE_USER_UNITS ||
            before.inkBox.x + before.inkBox.width > before.viewBox.x + before.viewBox.width + TOLERANCE_USER_UNITS),
        fmtRect(before.inkBox) + " vs " + fmtRect(before.viewBox)
      );
      recordCheck(
        record,
        "helper applied the text frame",
        helperResult.status === "applied" && helperResult.changed === true,
        helperResult.status
      );
      recordCheck(
        record,
        "written viewBox covers the measured text ink",
        containsRect(after.viewBox, before.inkBox, TOLERANCE_USER_UNITS),
        fmtRect(after.viewBox) + " vs ink " + fmtRect(before.inkBox)
      );
      recordCheck(
        record,
        "written viewBox equals union(original frame, text ink)",
        rectsNear(after.viewBox, unionRect(before.viewBox, before.inkBox), TOLERANCE_USER_UNITS),
        fmtRect(after.viewBox)
      );
      recordCheck(
        record,
        "CSS px-per-user-unit scale survives the text expansion",
        nearRatio(after.cssScaleX, before.cssScaleX, CSS_SCALE_TOLERANCE) &&
          nearRatio(after.cssScaleY, before.cssScaleY, CSS_SCALE_TOLERANCE),
        String(before.cssScaleX) + "/" + String(before.cssScaleY) + " -> " +
          String(after.cssScaleX) + "/" + String(after.cssScaleY)
      );
      assertControlledStyles(record, svg);
      assertNoPtUnits(record, svg);
    }
  );

  runCase(
    "production-default-units11",
    "no unitsPerEm option: the helper default 11 keeps an em-sized frame at 16/11 px per user unit",
    function (record) {
      var host = createHost();
      var spec = {
        viewBox: "0 0 138 13",
        dataWidth: 138,
        dataHeight: 13,
        widthAttr: String(138 / 11) + "em",
        heightAttr: String(13 / 11) + "em",
        expectedInk: { x: -6, y: -2.5, width: 150, height: 18 }
      };
      var svg = createFixtureSvg(host, spec);
      svg.setAttribute("preserveAspectRatio", "xMidYMid meet");
      appendRect(svg, -6, -2.5, 150, 18);
      var aspectBefore = svg.getAttribute("preserveAspectRatio");
      var before = measureSvg(svg);
      var helperResult = layoutBlockMathSvg(svg);
      var after = measureSvg(svg);
      var aspectAfter = svg.getAttribute("preserveAspectRatio");
      record.units = { geometry: "svg-user-unit", css: "px", unitsPerEm: 11 };
      record.observations.fixture = spec;
      record.observations.before = before;
      record.observations.after = after;
      record.observations.helper = summarizeHelper(helperResult);
      record.observations.aspectBefore = aspectBefore;
      record.observations.aspectAfter = aspectAfter;

      recordCheck(record, "helper applied a new frame", helperResult.status === "applied" && helperResult.changed === true, helperResult.status);
      recordCheck(record, "helper metrics.unitsPerEm stays at the default 11", helperResult.metrics.unitsPerEm === 11, String(helperResult.metrics.unitsPerEm));
      recordCheck(record, "getBBox produced fill ink", before.inkBox !== null, before.inkBoxError);
      var ink = before.inkBox;
      if (ink === null) {
        return;
      }
      recordCheck(record, "measured ink matches the fixture geometry",
        near(ink.x, spec.expectedInk.x, RELATIVE_TOLERANCE) && near(ink.y, spec.expectedInk.y, RELATIVE_TOLERANCE) &&
          near(ink.width, spec.expectedInk.width, RELATIVE_TOLERANCE) && near(ink.height, spec.expectedInk.height, RELATIVE_TOLERANCE),
        fmtRect(ink) + " vs expected " + fmtRect(spec.expectedInk));
      recordCheck(record, "measured ink starts above y=0 (negative-y evidence)", ink.y < -TOLERANCE_USER_UNITS, "ink.y=" + String(ink.y));
      var expectedUnion = unionRect(before.viewBox, ink);
      recordCheck(record, "written viewBox equals union(original viewBox, measured ink)",
        rectsNear(after.viewBox, expectedUnion, TOLERANCE_USER_UNITS), fmtRect(after.viewBox) + " vs union " + fmtRect(expectedUnion));
      recordCheck(record, "viewport contains the measured ink", containsRect(after.viewBox, ink, TOLERANCE_USER_UNITS));
      recordCheck(record, "viewport still contains the original viewBox range", containsRect(after.viewBox, before.viewBox, TOLERANCE_USER_UNITS));
      recordCheck(record, "post-layout getBBox equals the pre-layout getBBox", rectsNear(after.inkBox, ink, TOLERANCE_USER_UNITS), fmtRect(after.inkBox));
      recordCheck(record, "initial CSS scale is 16/11 px per user unit",
        nearRatio(before.cssScaleX, 16 / 11, CSS_SCALE_TOLERANCE) && nearRatio(before.cssScaleY, 16 / 11, CSS_SCALE_TOLERANCE),
        String(before.cssScaleX) + "/" + String(before.cssScaleY));
      recordCheck(record, "CSS px-per-user-unit scale stays 16/11 after the rewrite",
        nearRatio(after.cssScaleX, before.cssScaleX, CSS_SCALE_TOLERANCE) && nearRatio(after.cssScaleY, before.cssScaleY, CSS_SCALE_TOLERANCE),
        String(after.cssScaleX) + "/" + String(after.cssScaleY));
      recordCheck(record, "width and height are rewritten in em",
        /^[0-9.eE+-]+em$/.test(String(after.attributes.width)) && /^[0-9.eE+-]+em$/.test(String(after.attributes.height)),
        String(after.attributes.width) + "/" + String(after.attributes.height));
      recordCheck(record, "em values equal the new viewBox extents divided by 11",
        nearRatio(parseFloat(after.attributes.width), expectedUnion.width / 11, RELATIVE_TOLERANCE) &&
          nearRatio(parseFloat(after.attributes.height), expectedUnion.height / 11, RELATIVE_TOLERANCE),
        String(after.attributes.width) + "/" + String(after.attributes.height));
      recordCheck(record, "data-width and data-height follow the viewBox extents",
        nearRatio(parseFloat(after.attributes["data-width"]), expectedUnion.width, RELATIVE_TOLERANCE) &&
          nearRatio(parseFloat(after.attributes["data-height"]), expectedUnion.height, RELATIVE_TOLERANCE),
        String(after.attributes["data-width"]) + "/" + String(after.attributes["data-height"]));
      recordCheck(record, "preserveAspectRatio is untouched", aspectAfter === aspectBefore && aspectAfter === "xMidYMid meet", String(aspectAfter));
      assertControlledStyles(record, svg);
      assertNoPtUnits(record, svg);
    }
  );
}

function markStatus(status) {
  document.body.setAttribute("data-probe-status", status);
  document.documentElement.setAttribute("data-probe-status", status);
  result.status = status;
}

function finalizeProbe() {
  result.finishedAt = new Date().toISOString();
  var failedCases = [];
  var assertionCount = 0;
  for (var index = 0; index < result.cases.length; index += 1) {
    var caseEntry = result.cases[index];
    assertionCount += caseEntry.assertions.length;
    if (caseEntry.ok !== true) {
      failedCases.push(caseEntry.name);
    }
  }
  result.assertionCount = assertionCount;
  result.caseCount = result.cases.length;
  if (result.cases.length < 6) {
    result.failures.push(
      "probe must register at least 6 synthetic cases, found " + String(result.cases.length)
    );
  }
  if (failedCases.length > 0) {
    result.failures.push(
      String(failedCases.length) + " case(s) failed: " + failedCases.join(", ")
    );
  }
  result.failureCount = result.failures.length;
  result.ok = result.failures.length === 0;
  var status = result.ok ? "pass" : "fail";
  result.status = status;
  window.__layoutProbe = result;

  try {
    outputElement.textContent = JSON.stringify(result, null, 2);
  } catch (error) {
    result.failures.push("serialising the probe result failed: " + describeError(error));
    result.failureCount = result.failures.length;
    result.ok = false;
    status = "fail";
    window.__layoutProbe = result;
    try {
      outputElement.textContent =
        "serialising the probe result failed: " + describeError(error);
    } catch (ignored) {
      /* keep whatever is already in the pre element */
    }
  }
  markStatus(status);
}

try {
  runAllCases();
} catch (error) {
  result.failures.push("probe harness threw before completing: " + describeError(error));
  result.cases.push({
    name: "harness",
    description: "global harness failure",
    ok: false,
    assertions: [],
    error: describeError(error),
    observations: {}
  });
}

try {
  finalizeProbe();
} catch (error) {
  try {
    markStatus("fail");
  } catch (ignored) {
    /* the status marker is best effort here */
  }
  try {
    document.body.setAttribute("data-probe-error", describeError(error));
  } catch (ignored) {
    /* nothing else can be done without a DOM */
  }
}
`;

const PROBE_STYLE = String.raw`
html {
  margin: 0;
  padding: 0;
}
body {
  margin: 0;
  padding: 0;
  display: block;
  overflow-x: hidden;
  background: #ffffff;
  color: #111111;
  font-family: system-ui, sans-serif;
  font-size: 16px;
  line-height: 1.4;
}
h1 {
  margin: 8px;
  font-size: 16px;
}
p {
  margin: 8px;
  font-size: 16px;
}
#probe-stage {
  display: block;
  width: 480px;
  overflow: hidden;
}
.probe-host {
  display: block;
  width: 480px;
  overflow: hidden;
  font-size: 16px;
}
#probe-output {
  display: block;
  margin: 8px;
  font-family: monospace;
  font-size: 12px;
  white-space: pre-wrap;
  word-break: break-word;
}
`;

function buildScriptSource(helperCode, meta) {
  return [
    "(function () {",
    '"use strict";',
    `/* ==== embedded ${GEOMETRY_SOURCE} (types stripped, export modifiers removed) ==== */`,
    helperCode.geometry,
    "",
    `/* ==== embedded ${LAYOUT_SOURCE} (known geometry import inlined above, types stripped, ` +
      "export modifiers removed) ==== */",
    helperCode.layout,
    "",
    `var PROBE_META = ${JSON.stringify(meta, null, 2)};`,
    PROBE_BODY,
    "})();",
  ].join("\n");
}

function assertInlineScriptSafe(scriptSource) {
  if (/<\/script/i.test(scriptSource)) {
    fail("inline script contains </script and would close the script element early");
  }
  if (/<!--/i.test(scriptSource)) {
    fail("inline script contains <!-- which browsers may treat as a comment start");
  }
  try {
    // 只做语法编译，不执行：vm.Script 构造器不会运行脚本。
    new vm.Script(scriptSource, { filename: "layout-probe.inline.js" });
  } catch (error) {
    fail(`generated inline script does not parse: ${error.message}`);
  }
}

function buildDocument(scriptSource, meta) {
  const lines = [
    "<!DOCTYPE html>",
    '<html lang="en">',
    "<head>",
    '<meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    `<meta name="probe-kind" content="${PROBE_KIND}">`,
    `<meta name="probe-tool" content="scripts/test/build-layout-probe.mjs">`,
    "<title>synthetic SVG browser-layout probe</title>",
    "<style>",
    PROBE_STYLE.trimEnd(),
    "</style>",
    "</head>",
    '<body data-probe-status="pending">',
    "<h1>synthetic SVG browser-layout probe</h1>",
    "<p>",
    "Synthetic SVG fixtures built with document.createElementNS. Every number is measured",
    "in this page; no network, no server, no Typst/WASM, no bundled or remote font, and no",
    "real note is touched. A pass is DOM geometry evidence only, not a Typst compile and not",
    "an original screenshot. The probe writes window.__layoutProbe and",
    "data-probe-status=pass|fail.",
    "</p>",
    '<div id="probe-stage"></div>',
    '<pre id="probe-output">pending: the probe has not completed yet</pre>',
    `<script>`,
    scriptSource,
    "</script>",
    "</body>",
    "</html>",
    "",
  ];
  if (meta.kind !== PROBE_KIND) {
    fail("probe metadata kind is inconsistent");
  }
  return lines.join("\n");
}

function assertNoSymlinkedAncestors(targetPath) {
  const relativeDirectory = relative(REPO_ROOT, dirname(targetPath));
  if (relativeDirectory.startsWith("..") || isAbsolute(relativeDirectory)) {
    fail("refusing an output path outside the repository");
  }
  let current = REPO_ROOT;
  const segments = relativeDirectory.split(sep).filter((segment) => segment.length > 0);
  for (const segment of segments) {
    current = join(current, segment);
    if (!existsSync(current)) {
      return; // 缺失的父目录稍后创建，且仍然位于 <repo>/tmp 之内
    }
    const stats = lstatSync(current);
    if (stats.isSymbolicLink()) {
      fail(`refusing to write through a symlinked parent directory: ${current}`);
    }
    if (!stats.isDirectory()) {
      fail(`parent path component is not a directory: ${current}`);
    }
  }
}

function resolveOutputPath(rawOut) {
  const candidate = isAbsolute(rawOut) ? normalize(rawOut) : resolve(REPO_ROOT, rawOut);
  const relativeFromTmp = relative(TMP_ROOT, candidate);
  if (
    relativeFromTmp.length === 0 ||
    relativeFromTmp.startsWith("..") ||
    isAbsolute(relativeFromTmp)
  ) {
    fail(`--out must point at a new file inside ${TMP_ROOT} (got ${candidate})`);
  }
  if (!candidate.toLowerCase().endsWith(".html")) {
    fail("--out must end with .html");
  }
  assertNoSymlinkedAncestors(candidate);
  if (existsSync(candidate)) {
    fail(`refusing to overwrite an existing path: ${candidate}`);
  }
  return candidate;
}

function reportSummary(summary, stream = process.stdout) {
  const lines = [
    `[${TOOL}] kind: ${PROBE_KIND}`,
    `[${TOOL}] mode: ${summary.mode}`,
    `[${TOOL}] bytes: ${summary.bytes}`,
    `[${TOOL}] sha256: ${summary.sha256}`,
  ];
  if (summary.path !== null) {
    lines.push(`[${TOOL}] path: ${summary.path}`);
    lines.push(`[${TOOL}] file-url: ${summary.fileUrl}`);
  }
  lines.push(
    `[${TOOL}] embedded: ${GEOMETRY_SOURCE} sha256=${summary.sources[0].sha256}, ` +
      `${LAYOUT_SOURCE} sha256=${summary.sources[1].sha256}`,
  );
  lines.push(
    `[${TOOL}] browser check: open the file URL, then read window.__layoutProbe.ok and ` +
      "document.body.getAttribute('data-probe-status')",
  );
  lines.push(
    `[${TOOL}] note: generation success is NOT browser acceptance; data-probe-status must be "pass"`,
  );
  stream.write(`${lines.join("\n")}\n`);
}

function buildProbeArtifacts() {
  const geometry = readSource(GEOMETRY_SOURCE);
  assertNoImportStatements(geometry.text, GEOMETRY_SOURCE);
  const geometryStripped = stripTypes(geometry.text, GEOMETRY_SOURCE);
  const geometryModule = removeExportModifiers(
    geometryStripped,
    GEOMETRY_SOURCE,
    REQUIRED_EXPORTS[GEOMETRY_SOURCE],
  );

  const layout = readSource(LAYOUT_SOURCE);
  const layoutWithoutImport = stripKnownLayoutImport(layout.text);
  const layoutStripped = stripTypes(layoutWithoutImport, LAYOUT_SOURCE);
  const layoutModule = removeExportModifiers(
    layoutStripped,
    LAYOUT_SOURCE,
    REQUIRED_EXPORTS[LAYOUT_SOURCE],
  );

  assertNoDeclarationCollisions([
    { label: GEOMETRY_SOURCE, code: geometryModule.code },
    { label: LAYOUT_SOURCE, code: layoutModule.code },
  ]);

  const helperCode = { geometry: geometryModule.code, layout: layoutModule.code };
  assertHelperSafety(`${helperCode.geometry}\n${helperCode.layout}`);

  const meta = {
    tool: "scripts/test/build-layout-probe.mjs",
    probeVersion: PROBE_VERSION,
    kind: PROBE_KIND,
    notClaims: [...NOT_CLAIMS],
    notClaimsNote:
      "synthetic SVG DOM geometry only; not a Typst compile, not an original screenshot, " +
      "not a remote host and not a stroke/marker/filter extent measurement",
    sources: [
      {
        path: GEOMETRY_SOURCE,
        sha256: geometry.sha256,
        bytes: geometry.bytes,
        transform:
          "node:module.stripTypeScriptTypes(mode=strip); export modifiers removed; inlined in the same IIFE",
        exports: [...REQUIRED_EXPORTS[GEOMETRY_SOURCE]],
      },
      {
        path: LAYOUT_SOURCE,
        sha256: layout.sha256,
        bytes: layout.bytes,
        transform:
          "known geometry import removed (verbatim match only); " +
          "node:module.stripTypeScriptTypes(mode=strip); export modifiers removed; inlined after geometry",
        exports: [...REQUIRED_EXPORTS[LAYOUT_SOURCE]],
      },
    ],
    helpers: {
      expandViewBoxToInk: GEOMETRY_SOURCE,
      layoutBlockMathSvg: LAYOUT_SOURCE,
      defaultSvgLayoutUnitsPerEm: LAYOUT_SOURCE,
    },
    unitsPerEm: 16,
    fontPx: 16,
    toleranceUserUnits: 1e-4,
    nodeVersion: process.version,
  };

  const scriptSource = buildScriptSource(helperCode, meta);
  assertInlineScriptSafe(scriptSource);
  const html = buildDocument(scriptSource, meta);
  return { html, meta, geometry, layout };
}

function main() {
  const options = parseArgs(process.argv.slice(2));
  if (options.mode === "help") {
    printHelp();
    return;
  }

  const { html, geometry, layout } = buildProbeArtifacts();
  const bytes = Buffer.byteLength(html, "utf8");
  const digest = sha256(html);
  const sources = [{ sha256: geometry.sha256 }, { sha256: layout.sha256 }];

  if (options.mode === "stdout") {
    process.stdout.write(html);
    // 摘要走 stderr，stdout 只放 HTML，方便重定向/比对哈希。
    reportSummary({ mode: "stdout", bytes, sha256: digest, path: null, fileUrl: null, sources }, process.stderr);
    return;
  }

  const outPath = resolveOutputPath(options.out);
  mkdirSync(dirname(outPath), { recursive: true });
  try {
    writeFileSync(outPath, html, { encoding: "utf8", flag: "wx" });
  } catch (error) {
    fail(`cannot write ${outPath}: ${error.message}`);
  }
  reportSummary({
    mode: "file",
    bytes,
    sha256: digest,
    path: outPath,
    fileUrl: pathToFileURL(outPath).href,
    sources,
  });
}

try {
  main();
} catch (error) {
  process.stderr.write(`[${TOOL}] error: ${error.message}\n`);
  process.exitCode = 1;
}
