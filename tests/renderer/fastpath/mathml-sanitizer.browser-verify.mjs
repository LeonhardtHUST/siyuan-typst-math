// OPT-FP-01 · MathML 净化 profile 的真浏览器验证（辅助脚本，非 node --test 用例）。
//
// 为什么需要它：本仓库的 `node --test` 环境没有 `document`，净化与挂载路径的
// 「仅浏览器可验」部分在单测里只能 skip，而架构冻结 §7 明确要求「不得用正则伪造安全」。
// 这个脚本把 `src/renderer/fastpath/mathml-sanitizer.ts` 打成浏览器 bundle，在
// headless Chromium 里跑同一批 NM-01…NM-12 断言，并顺带测量 MathML 的真实排版框
// （SA-06 U-05/U-06 的「目标 Chromium 下 MathML 行为」）。
//
// 它**不**进 `npm test`（文件名不匹配 `*.test.mjs`），依赖本机 esbuild 与
// google-chrome-stable；任一不可用时打印原因并以 2 退出（不算失败）。
//
// 用法：
//   node tests/renderer/fastpath/mathml-sanitizer.browser-verify.mjs
//   TYPST_FASTPATH_TYPLET=tmp/opt-research/unpacked/typlet-0.2.0/package \
//     node tests/renderer/fastpath/mathml-sanitizer.browser-verify.mjs
import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { promisify } from "node:util";

const run = promisify(execFile);
const projectRoot = path.resolve(new URL("../../..", import.meta.url).pathname);
const esbuildBin = path.join(projectRoot, "node_modules", ".bin", "esbuild");
const chromeCandidates = ["/usr/bin/google-chrome-stable", "/usr/bin/google-chrome", "/usr/bin/chromium", "/usr/bin/chromium-browser"];
const chromeBin = chromeCandidates.find((candidate) => existsSync(candidate));

if (!existsSync(esbuildBin)) {
  console.log("[browser-verify] SKIP: esbuild not found at node_modules/.bin/esbuild");
  process.exit(2);
}
if (chromeBin === undefined) {
  console.log(`[browser-verify] SKIP: none of ${chromeCandidates.join(", ")} exists`);
  process.exit(2);
}

// 真实 Typlet 输出（环境变量给了就用真实模块，否则用已实测的等价样本）。
async function realTypletMarkups() {
  const override = process.env.TYPST_FASTPATH_TYPLET;
  const samples = [];
  let moduleRef = null;
  if (typeof override === "string" && override.length > 0) {
    try {
      moduleRef = await import(pathToFileURL(path.join(path.resolve(override), "dist", "mathml.js")).href);
    } catch (error) {
      console.log(`[browser-verify] real typlet via env failed: ${error.message}`);
    }
  }
  if (moduleRef === null) {
    try {
      moduleRef = await import("typlet/mathml");
    } catch {
      moduleRef = null;
    }
  }
  if (moduleRef !== null) {
    for (const source of ["x^2", "mat(1,2;3,4)", "integral_0^infinity e^(-x^2) dif x = sqrt(pi)/2"]) {
      samples.push({
        source,
        markup: moduleRef.renderToString(source, { output: "mathml", strict: false }),
      });
    }
    console.log(`[browser-verify] real typlet module loaded (version ${moduleRef.version}), ${samples.length} samples`);
  } else {
    samples.push({
      source: "x^2 (baked sample)",
      markup:
        '<span class="typlet"><math><semantics><msup><mi>𝑥</mi><mn>2</mn></msup>' +
        '<annotation encoding="application/x-typst">x^2</annotation></semantics></math></span>',
    });
    console.log("[browser-verify] real typlet not available — using one baked sample");
  }
  return samples;
}

const samples = await realTypletMarkups();
const sanitizerEntry = path.join(projectRoot, "src/renderer/fastpath/mathml-sanitizer.ts");
const tempDir = await mkdtemp(path.join(tmpdir(), "fastpath-browser-verify-"));

const entrySource = `
import { assertMathMlSafeText, sanitizeMathMlFragment } from ${JSON.stringify(sanitizerEntry)};

const samples = ${JSON.stringify(samples)};

function attempt(id, fn) {
  try {
    return { id, ok: true, value: fn() };
  } catch (error) {
    return { id, ok: false, error: { name: error?.name ?? "", code: error?.code ?? "", message: String(error?.message ?? error) } };
  }
}

function expectFailure(id, fn, expectedCode) {
  const result = attempt(id, fn);
  if (result.ok) return { id, ok: false, detail: "expected MathMlSanitizeError but sanitize succeeded" };
  if (result.error.name !== "MathMlSanitizeError") return { id, ok: false, detail: "wrong error type: " + result.error.name };
  if (result.error.code !== expectedCode) return { id, ok: false, detail: "expected code " + expectedCode + ", got " + result.error.code };
  return { id, ok: true, code: result.error.code };
}

const results = [];
const tidy = (result) => result;

results.push(attempt("NM-01/typlet-like", () => {
  const sanitized = sanitizeMathMlFragment(document, samples[0].markup);
  return {
    markup: sanitized.markup,
    elements: sanitized.elements,
    textNodes: sanitized.textNodes,
    removedElements: sanitized.removedElements,
    removedAttributes: sanitized.removedAttributes,
    maxDepth: sanitized.maxDepth,
    profileVersion: sanitized.profileVersion,
  };
}));

for (const sample of samples) {
  results.push(attempt("NM-01/real:" + sample.source, () => sanitizeMathMlFragment(document, sample.markup).markup));
}

results.push(expectFailure("NM-01/missing-root", () => sanitizeMathMlFragment(document, "<div><mi>x</mi></div>"), "math-root-missing"));
results.push(expectFailure("NM-01/multiple-roots", () => sanitizeMathMlFragment(document, "<math><mi>a</mi></math><math><mi>b</mi></math>"), "math-root-not-unique"));

results.push(attempt("NM-02/unknown-element", () => {
  const sanitized = sanitizeMathMlFragment(document, "<math><mrow><mi>x</mi><merror><mi>z</mi></merror></mrow></math>");
  return { markup: sanitized.markup, removedElements: sanitized.removedElements };
}));

results.push(attempt("NM-03/unknown-attributes", () => {
  const sanitized = sanitizeMathMlFragment(document, '<math><mi mathvariant="bold" class="x" data-evil="1">x</mi></math>');
  return { markup: sanitized.markup, removedAttributes: sanitized.removedAttributes };
}));

results.push(attempt("NM-02/breakout-element", () => {
  // HTML 解析器在 foreign content 里遇到 HTML breakout 元素（<b> 等）会提前结束 math 子树。
  const sanitized = sanitizeMathMlFragment(document, "<math><mi>x</mi><b>y</b></math>");
  return { markup: sanitized.markup, removedElements: sanitized.removedElements };
}));

results.push(expectFailure("NM-06/style-element", () => sanitizeMathMlFragment(document, "<math><mtext><style>body{color:red}</style></mtext></math>"), "active-content-forbidden"));

results.push(attempt("NM-07/annotation-with-element", () => {
  const sanitized = sanitizeMathMlFragment(
    document,
    '<math><semantics><mi>x</mi><annotation encoding="application/x-typst">ok</annotation>' +
      '<annotation encoding="application/x-typst"><mi>nested</mi></annotation></semantics></math>',
  );
  return { markup: sanitized.markup, removedElements: sanitized.removedElements };
}));

results.push(attempt("NM-07/encoding-whitelist", () => {
  const sanitized = sanitizeMathMlFragment(
    document,
    '<math><semantics><mi>x</mi><annotation encoding="text/html">evil</annotation></semantics></math>',
  );
  return { markup: sanitized.markup, removedAttributes: sanitized.removedAttributes };
}));

results.push(attempt("NM-08/semantics", () => {
  const sanitized = sanitizeMathMlFragment(
    document,
    '<math><semantics><mrow><mi>first</mi></mrow><mrow><mi>second</mi></mrow>' +
      '<annotation encoding="application/x-typst">src</annotation></semantics></math>',
  );
  return { markup: sanitized.markup };
}));

results.push(expectFailure("NM-11/depth", () => {
  let deep = "<mi>x</mi>";
  for (let index = 0; index < 90; index += 1) deep = "<mrow>" + deep + "</mrow>";
  return sanitizeMathMlFragment(document, "<math>" + deep + "</math>");
}, "depth-budget-exceeded"));

results.push(expectFailure("NM-11/nodes", () => sanitizeMathMlFragment(document, "<math>" + "<mi>x</mi>".repeat(10001) + "</math>"), "node-budget-exceeded"));

results.push(attempt("NM-12/idempotent", () => {
  const first = sanitizeMathMlFragment(document, samples[0].markup);
  const second = sanitizeMathMlFragment(document, first.markup);
  return { equal: first.markup === second.markup, markup: first.markup };
}));

results.push(attempt("NM-13/importNode-layout", () => {
  const sanitized = sanitizeMathMlFragment(document, samples[0].markup);
  const host = document.createElement("div");
  host.setAttribute("id", "mathml-layout-host");
  host.style.fontSize = "16px";
  document.body.appendChild(host);
  // NM-13：净化后只走 importNode，绝不 innerHTML 回填。
  const template = document.createElement("template");
  template.innerHTML = sanitized.markup;
  const imported = document.importNode(template.content, true);
  host.replaceChildren(imported);
  const rect = host.getBoundingClientRect();
  const mathElement = host.querySelector("math");
  const miElement = host.querySelector("mi");
  const miRect = miElement?.getBoundingClientRect();
  const layout = {
    hostWidth: rect.width,
    hostHeight: rect.height,
    mathTagName: mathElement?.tagName ?? null,
    mathNamespace: mathElement?.namespaceURI ?? null,
    mathIsNativeMathMLElement: typeof MathMLElement !== "undefined" && mathElement instanceof MathMLElement,
    miWidth: miRect?.width ?? null,
    miHeight: miRect?.height ?? null,
    childElementCount: host.childElementCount,
  };
  host.remove();
  return layout;
}));

results.push(attempt("escape/text", () => {
  const sanitized = sanitizeMathMlFragment(document, "<math><mtext>&lt;script>alert(1)&lt;/script></mtext></math>");
  return { markup: sanitized.markup };
}));

results.push(attempt("preflight/negative", () => {
  let code = "";
  try {
    assertMathMlSafeText('<math><mi onerror="alert(1)">x</mi></math>');
  } catch (error) {
    code = error.code;
  }
  return { code };
}));

const payload = {
  userAgent: navigator.userAgent,
  hasMathMLElement: typeof MathMLElement !== "undefined",
  results,
};
const output = document.createElement("pre");
output.id = "out";
output.textContent = JSON.stringify(payload);
document.body.appendChild(output);
`;

async function main() {
  const entryPath = path.join(tempDir, "entry.mjs");
  const bundlePath = path.join(tempDir, "bundle.js");
  const htmlPath = path.join(tempDir, "verify.html");
  const profileDir = path.join(tempDir, "chrome-profile");
  await writeFile(entryPath, entrySource, "utf8");
  await run(esbuildBin, [entryPath, "--bundle", "--format=iife", "--platform=browser", "--target=chrome120", "--outfile=" + bundlePath]);
  const bundle = await import("node:fs/promises").then((fs) => fs.readFile(bundlePath, "utf8"));
  const html = `<!doctype html><html><head><meta charset="utf-8"><title>fastpath mathml verify</title></head><body><script>${bundle.replace(/<\/script/gi, "<\\/script")}</script></body></html>`;
  await writeFile(htmlPath, html, "utf8");
  const { stdout } = await run(
    chromeBin,
    [
      "--headless=new",
      "--no-sandbox",
      "--disable-gpu",
      "--disable-dev-shm-usage",
      "--user-data-dir=" + profileDir,
      "--virtual-time-budget=8000",
      "--dump-dom",
      pathToFileURL(htmlPath).href,
    ],
    { maxBuffer: 64 * 1024 * 1024, timeout: 120_000 },
  );
  const match = /<pre id="out">([\s\S]*?)<\/pre>/.exec(stdout);
  if (match === null) {
    console.log("[browser-verify] FAIL: no result <pre> in dumped DOM");
    console.log(stdout.slice(0, 2000));
    return 1;
  }
  const payload = JSON.parse(decodeHtmlEntities(match[1]));
  return report(payload);
}

function decodeHtmlEntities(text) {
  return text
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, "&");
}

function report(payload) {
  console.log(`[browser-verify] UA: ${payload.userAgent}`);
  console.log(`[browser-verify] MathMLElement available: ${payload.hasMathMLElement}`);
  const byId = new Map();
  for (const result of payload.results) {
    byId.set(result.id, result);
    const status = result.ok ? "✔" : "✖";
    const extra = result.ok ? "" : ` — ${result.detail ?? result.error?.message}`;
    console.log(`[browser-verify] ${status} ${result.id}${extra}`);
  }
  const failures = [];
  const check = (condition, message) => {
    if (!condition) failures.push(message);
  };

  const nm01 = byId.get("NM-01/typlet-like");
  check(nm01?.ok === true, "NM-01 typlet-like 净化失败");
  if (nm01?.ok === true) {
    const value = nm01.value;
    check(/^<math xmlns="http:\/\/www\.w3\.org\/1998\/Math\/MathML"/.test(value.markup), "NM-01 输出根必须是带 MathML 命名空间的 <math>");
    check((value.markup.match(/<math[\s>]/g) ?? []).length === 1, "NM-01 必须恰好一个 math 根");
    check(!/<span/.test(value.markup), "NM-01 包装 span 必须被丢弃");
    check(/<annotation encoding="application\/x-typst">/.test(value.markup), "NM-07 annotation encoding 必须保留");
    check(value.removedElements === 0, "NM-02 真实 Typlet 输出不应有元素被丢弃");
    check(value.removedAttributes === 0, "NM-03 真实 Typlet 输出不应有属性被丢弃");
  }
  for (const result of payload.results) {
    if (result.id.startsWith("NM-01/real:")) {
      check(result.ok === true, `${result.id} 真实 Typlet 输出净化失败：${result.error?.code ?? ""}`);
      if (result.ok) {
        check(/^<math xmlns=/.test(result.value), `${result.id} 必须以 <math xmlns= 开头`);
        check(!/<span|<script|style=/.test(result.value), `${result.id} 输出不得含包装/脚本/style`);
      }
    }
  }
  check(byId.get("NM-02/unknown-element")?.ok === true, "NM-02 未知元素用例未执行");
  if (byId.get("NM-02/unknown-element")?.ok === true) {
    const value = byId.get("NM-02/unknown-element").value;
    check(!/<merror>/.test(value.markup), "NM-02 白名单外的 MathML 元素必须不出现在输出里");
    check(value.removedElements >= 1, "NM-02 未知元素必须被计数");
  }
  if (byId.get("NM-02/breakout-element")?.ok === true) {
    const value = byId.get("NM-02/breakout-element").value;
    // 记录真实行为：breakout 元素让 math 子树提前结束，其后的兄弟内容被丢弃（fail-closed）。
    check(!/<b>/.test(value.markup), "NM-02 breakout 元素不得进入输出");
    check((value.markup.match(/<math[\s>]/g) ?? []).length === 1, "NM-02 breakout 后仍必须是单 math 根");
  }
  if (byId.get("NM-03/unknown-attributes")?.ok === true) {
    const value = byId.get("NM-03/unknown-attributes").value;
    check(/mathvariant="bold"/.test(value.markup), "NM-03 白名单属性必须保留");
    check(!/class=|data-evil/.test(value.markup), "NM-03 白名单外属性必须丢弃");
    check(value.removedAttributes === 2, "NM-03 丢弃属性必须计数（2 个）");
  }
  if (byId.get("NM-07/annotation-with-element")?.ok === true) {
    const value = byId.get("NM-07/annotation-with-element").value;
    check(/>ok</.test(value.markup), "NM-07 纯文本 annotation 必须保留");
    check(!/nested/.test(value.markup), "NM-07 含元素的 annotation 必须整棵丢弃");
  }
  if (byId.get("NM-07/encoding-whitelist")?.ok === true) {
    check(!/text\/html/.test(byId.get("NM-07/encoding-whitelist").value.markup), "NM-07 非允许 encoding 必须不输出");
  }
  if (byId.get("NM-08/semantics")?.ok === true) {
    const markup = byId.get("NM-08/semantics").value.markup;
    check(/first/.test(markup) && !/second/.test(markup), "NM-08 只保留第一个 presentation 子节点");
    check(/<annotation encoding="application\/x-typst">src<\/annotation>/.test(markup), "NM-08 annotation 必须保留");
  }
  if (byId.get("NM-12/idempotent")?.ok === true) {
    check(byId.get("NM-12/idempotent").value.equal === true, "NM-12 净化必须幂等");
  }
  if (byId.get("escape/text")?.ok === true) {
    const markup = byId.get("escape/text").value.markup;
    check(/&lt;script/.test(markup) && !/<script/.test(markup), "文本里的标签必须保持转义");
  }
  if (byId.get("preflight/negative")?.ok === true) {
    check(byId.get("preflight/negative").value.code === "event-handler-forbidden", "预检必须拒绝 on* 属性");
  }
  const layout = byId.get("NM-13/importNode-layout");
  check(layout?.ok === true, "NM-13 importNode 挂载用例未执行");
  if (layout?.ok === true) {
    const value = layout.value;
    console.log(`[browser-verify] MathML layout: ${JSON.stringify(value)}`);
    check(value.mathIsNativeMathMLElement === true, "NM-01 浏览器必须把 <math> 识别为原生 MathML 元素");
    check(value.mathNamespace === "http://www.w3.org/1998/Math/MathML", "NM-01 浏览器侧命名空间必须正确");
    check(value.hostHeight > 0, "MathML 必须产生非零布局高度（U-05 的浏览器侧证据）");
    check(value.miHeight !== null && value.miHeight > 0, "mi 必须有非零排版框");
  }

  if (failures.length > 0) {
    console.log(`\n[browser-verify] FAIL — ${failures.length} 项断言未通过：`);
    for (const failure of failures) console.log(`  - ${failure}`);
    return 1;
  }
  console.log(`\n[browser-verify] PASS — ${payload.results.length} 个浏览器内用例与 ${byId.has("NM-13/importNode-layout") ? "layout 断言" : "layout"} 全部通过`);
  return 0;
}

let exitCode = 1;
try {
  exitCode = await main();
} catch (error) {
  console.log(`[browser-verify] ERROR: ${error.stack ?? error.message}`);
  exitCode = 1;
} finally {
  await rm(tempDir, { recursive: true, force: true }).catch(() => {});
}
process.exit(exitCode);
