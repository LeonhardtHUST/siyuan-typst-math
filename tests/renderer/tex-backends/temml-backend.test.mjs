/**
 * TEM-01 · `createTemmlBackend` 三态 / 宏 / displayMode / 异常收敛，以及真实 Temml 的
 * conformance 一组（分式、矩阵、多行 aligned、\ce、CJK、非法源、宏）。
 *
 * 真实臂用 `TYPST_TEX_TEMML` 指定包路径（相对仓库根或绝对路径均可）；未设置时退回
 * `import("temml")`；两者都不可用则 skip 并打印原因——绝不因为"没装依赖"而假通过。
 *
 * 本文件只读依赖：`tmp/opt-research/unpacked/temml-0.14.0/package`（只引用，不复制进仓库）。
 */

import assert from "node:assert/strict";
import { stat } from "node:fs/promises";
import { isAbsolute, resolve } from "node:path";
import test from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createTemmlBackend } from "../../../src/renderer/tex-backends/temml-backend.ts";

const REPO_ROOT = fileURLToPath(new URL("../../../", import.meta.url));

/** 一个可断言"引擎收到了什么"的 Temml 替身。 */
function createStub({ markup = "<math><mfrac><mi>a</mi><mi>b</mi></mfrac></math>", version = "9.9.9-stub", render } = {}) {
  const calls = [];
  const stub = {
    version,
    renderToString(expression, options) {
      calls.push({ expression, options });
      if (typeof render === "function") return render(expression, options, calls);
      // mhchem 能力探测：加载时探一次 `\ce{H2O}`。
      if (expression === "\\ce{H2O}") return "<math><mi>H</mi><mn>2</mn><mi>O</mi></math>";
      return markup;
    },
  };
  return { stub, calls };
}

const parseError = (message, position) => {
  const error = new Error(message);
  error.name = "ParseError";
  if (position !== undefined) error.position = position;
  return error;
};

/** 解析真实 Temml 包路径；返回 `{ module }` 或 `{ unavailable }`（原因文本）。 */
async function resolveRealTemml() {
  const env = process.env.TYPST_TEX_TEMML;
  if (env !== undefined && env.length > 0) {
    const base = isAbsolute(env) ? env : resolve(REPO_ROOT, env);
    const tried = [];
    for (const candidate of [base, resolve(base, "dist/temml.mjs")]) {
      tried.push(candidate);
      try {
        if (!(await stat(candidate)).isFile()) continue;
        return { module: await import(pathToFileURL(candidate).href), source: candidate };
      } catch (error) {
        return { unavailable: `无法从 ${candidate} 加载：${error.message}` };
      }
    }
    return { unavailable: `TYPST_TEX_TEMML 下没有可用的 temml 模块（试过：${tried.join(" , ")}）` };
  }
  try {
    return { module: await import("temml"), source: "import(\"temml\")" };
  } catch (error) {
    return {
      unavailable:
        `未设置 TYPST_TEX_TEMML，且 import("temml") 失败：${error.message}` +
        "（仓库未装 temml，属预期；真实 conformance 需显式指定包路径）",
    };
  }
}

test("rendered：注入 stub 时产出 MathML markup，并把 displayMode/宏/安全选项传给引擎", async () => {
  const { stub, calls } = createStub();
  // 用 `{ default: … }` 命名空间包装，顺带验证 ESM 互操作。
  const backend = createTemmlBackend({ load: async () => ({ default: stub }) });

  const state = await backend.load();
  assert.equal(state.kind, "loaded");
  assert.equal(state.backend, "temml");
  assert.equal(state.version, "9.9.9-stub");
  assert.deepEqual(state.mhchem, { available: true, source: "bundled" });

  const outcome = backend.render("\\frac{a}{b}", {
    displayMode: true,
    macros: { "\\RR": "\\mathbb{R}" },
    strict: true,
  });
  assert.equal(outcome.kind, "rendered");
  assert.equal(outcome.backend, "temml");
  assert.equal(outcome.output, "mathml");
  assert.equal(outcome.version, "9.9.9-stub");
  assert.equal(outcome.markup, "<math><mfrac><mi>a</mi><mi>b</mi></mfrac></math>");
  assert.deepEqual(outcome.diagnostics, []);

  const last = calls.at(-1);
  assert.equal(last.expression, "\\frac{a}{b}");
  assert.equal(last.options.displayMode, true);
  assert.equal(last.options.strict, true);
  assert.equal(last.options.macros["\\RR"], "\\mathbb{R}");
  // 安全默认值：调用方无法从 TexRenderOptions 打开 trust / 关掉 throwOnError。
  assert.equal(last.options.trust, false);
  assert.equal(last.options.throwOnError, true);
  assert.equal(last.options.annotate, false);
  assert.equal(last.options.xml, false);
  assert.equal(last.options.leqno, false);
  assert.equal(last.options.wrap, "none");
  assert.equal(last.options.colorIsTextColor, false);
  assert.equal(last.options.maxExpand, 1000);
  assert.deepEqual(last.options.maxSize, [20, 1440]);
  // 透传给引擎的宏对象必须是 null 原型的副本，不能是调用方那个对象。
  assert.equal(Object.getPrototypeOf(last.options.macros), null);
});

test("invalid：ParseError 保留起点区间，异常不逃逸", async () => {
  const { stub } = createStub({
    render: (expression) => {
      if (expression === "\\ce{H2O}") return "<math><mi>H</mi></math>";
      throw parseError("Unexpected end of input in a macro argument, expected '}'", 8);
    },
  });
  const backend = createTemmlBackend({ load: async () => stub });
  await backend.load();

  let outcome;
  assert.doesNotThrow(() => {
    outcome = backend.render("\\frac{1}", { displayMode: false });
  });
  assert.equal(outcome.kind, "invalid");
  assert.match(outcome.detail, /^temml-parse: /);
  assert.equal(outcome.diagnostics.length, 1);
  assert.equal(outcome.diagnostics[0].severity, "error");
  assert.match(outcome.diagnostics[0].message, /Unexpected end of input/);
  // 源文长度 8，引擎只给起点 8（EOF）→ 零宽区间，不编造终点。
  assert.deepEqual(outcome.diagnostics[0].range, { start: 8, end: 8 });
  // invalid 分支不带 markup/version/backend（三态不混淆）。
  assert.equal("markup" in outcome, false);
  assert.equal("version" in outcome, false);
  assert.equal("backend" in outcome, false);
});

test("invalid：无 position 的异常给 range: null；非 Error 抛出物同样收敛", async () => {
  const noPosition = createStub({
    render: (expression) => {
      if (expression === "\\ce{H2O}") return "<math><mi>H</mi></math>";
      throw parseError("plain parse failure");
    },
  });
  const first = createTemmlBackend({ load: async () => noPosition.stub });
  await first.load();
  const withoutRange = first.render("x", { displayMode: false });
  assert.equal(withoutRange.kind, "invalid");
  assert.equal(withoutRange.diagnostics[0].range, null);

  const throwsString = createStub({
    render: (expression) => {
      if (expression === "\\ce{H2O}") return "<math><mi>H</mi></math>";
      throw ["MhchemBugT", "mhchem bug T. Please report."];
    },
  });
  const second = createTemmlBackend({ load: async () => throwsString.stub });
  await second.load();
  let outcome;
  assert.doesNotThrow(() => {
    outcome = second.render("\\ce{x}", { displayMode: false });
  });
  assert.equal(outcome.kind, "invalid");
  assert.match(outcome.detail, /^temml-runtime: /);
  assert.match(outcome.detail, /MhchemBugT/);
  assert.equal(outcome.diagnostics[0].range, null);
  // 探测到 mhchem 可用后，`\ce` 不再被 mhchem 闸门拦下，会真的进引擎然后失败。
  assert.equal(outcome.diagnostics.length, 1);
});

test("unavailable：未 load 前 render 即 unavailable；load 失败也永不 reject", async () => {
  const notLoaded = createTemmlBackend({ load: async () => ({}) });
  const before = notLoaded.render("x", { displayMode: false });
  assert.equal(before.kind, "unavailable");
  assert.equal(before.backend, "temml");
  assert.match(before.detail, /^temml-not-loaded: /);
  assert.equal("markup" in before, false);
  assert.equal("diagnostics" in before, false);

  const backend = createTemmlBackend({
    load: async () => {
      throw new Error("Cannot find module 'temml'");
    },
  });
  let state;
  await assert.doesNotReject(async () => {
    state = await backend.load();
  });
  assert.equal(state.kind, "unavailable");
  assert.match(state.detail, /^temml-load-failed: /);
  assert.match(state.detail, /Cannot find module/);

  const after = backend.render("x", { displayMode: false });
  assert.equal(after.kind, "unavailable");
  assert.match(after.detail, /^temml-unavailable: temml-load-failed/);

  // 幂等：第二次 load 不再重新尝试，直接返回同一失败态。
  const again = await backend.load();
  assert.deepEqual(again, state);
});

test("unavailable：模块形状非法（没有 renderToString）时不猜入口", async () => {
  for (const module of [{}, { render: () => "x" }, { default: { version: "0.0.0" } }, null]) {
    const backend = createTemmlBackend({ load: async () => module });
    const state = await backend.load();
    assert.equal(state.kind, "unavailable");
    assert.match(state.detail, /^temml-shape-invalid: /);
  }
});

test("invalid：请求 output:\"html\" 被拒绝，且不把 MathML 冒充成 HTML", async () => {
  const { stub, calls } = createStub();
  const backend = createTemmlBackend({ load: async () => stub });
  await backend.load();
  const engineCallsAfterLoad = calls.length;

  const outcome = backend.render("\\frac{a}{b}", { displayMode: true, output: "html" });
  assert.equal(outcome.kind, "invalid");
  assert.match(outcome.detail, /^temml-output-mismatch: /);
  assert.equal(outcome.diagnostics[0].range, null);
  assert.equal(calls.length, engineCallsAfterLoad, "能力不符的请求不得进引擎");

  const mathml = backend.render("\\frac{a}{b}", { displayMode: true, output: "mathml" });
  assert.equal(mathml.kind, "rendered");
  assert.equal(mathml.output, "mathml");
});

test("macros：复制后交给引擎，调用方对象不被改脏；非法条目降级为 warning 诊断", async () => {
  const { stub, calls } = createStub();
  const callerMacros = Object.freeze({
    "\\RR": "\\mathbb{R}",
    constructor: "should-not-pass",
    "\\BIG": "x".repeat(9000),
  });
  const backend = createTemmlBackend({ load: async () => stub });
  await backend.load();

  const outcome = backend.render("\\RR", { displayMode: false, macros: callerMacros });
  assert.equal(outcome.kind, "rendered");
  const passed = calls.at(-1).options.macros;
  assert.notEqual(passed, callerMacros);
  assert.equal(Object.getPrototypeOf(passed), null);
  assert.deepEqual(Object.keys(passed), ["\\RR"]);
  // 冻结对象能通过（说明我们没有对入参做 setPrototypeOf/delete）。
  assert.equal(Object.getPrototypeOf(callerMacros), Object.prototype);
  assert.deepEqual(Object.keys(callerMacros), ["\\RR", "constructor", "\\BIG"]);

  const warnings = outcome.diagnostics.filter((diagnostic) => diagnostic.severity === "warning");
  assert.equal(warnings.length, 2);
  assert.ok(warnings.some((diagnostic) => /constructor/.test(diagnostic.message)));
  assert.ok(warnings.some((diagnostic) => /值超长/.test(diagnostic.message)));
  assert.ok(warnings.every((diagnostic) => diagnostic.range === null));
});

test("invalid：源文超预算即拒绝，不静默截断", async () => {
  const { stub } = createStub();
  const backend = createTemmlBackend({ load: async () => stub, maxSourceLength: 8 });
  await backend.load();
  const outcome = backend.render("123456789", { displayMode: false });
  assert.equal(outcome.kind, "invalid");
  assert.match(outcome.detail, /^temml-source-too-large: /);

  const ok = backend.render("12345678", { displayMode: false });
  assert.equal(ok.kind, "rendered");
});

test("mhchem：探测不到时不假装支持——\\ce 走 unavailable，其它公式照常渲染", async () => {
  const { stub } = createStub({
    render: (expression) => {
      if (expression === "\\ce{H2O}") throw parseError("Unsupported function name: \\ce");
      return "<math><mi>x</mi></math>";
    },
  });
  const backend = createTemmlBackend({ load: async () => stub });
  const state = await backend.load();
  assert.equal(state.kind, "loaded");
  assert.equal(state.mhchem.available, false);
  assert.match(state.mhchem.reason, /^temml-mhchem-unavailable: /);

  const chemical = backend.render("\\ce{CO2 + C -> 2 CO}", { displayMode: true });
  assert.equal(chemical.kind, "unavailable");
  assert.match(chemical.detail, /^temml-mhchem-unavailable: /);

  const plain = backend.render("x^2", { displayMode: false });
  assert.equal(plain.kind, "rendered");
});

test("mhchem：contrib 加载成功则记为 source:\"contrib\" 并放行 \\ce", async () => {
  let contribLoaded = false;
  const { stub } = createStub({
    render: (expression) => {
      if (expression === "\\ce{H2O}") {
        if (!contribLoaded) throw parseError("Unsupported function name: \\ce");
        return "<math><mi>H</mi></math>";
      }
      return "<math><mi>x</mi></math>";
    },
  });
  let loads = 0;
  const backend = createTemmlBackend({
    load: async () => stub,
    loadMhchem: async () => {
      loads += 1;
      contribLoaded = true;
    },
  });
  const state = await backend.load();
  assert.equal(loads, 1);
  assert.deepEqual(state.mhchem, { available: true, source: "contrib" });
  assert.equal(backend.render("\\ce{H2O}", { displayMode: false }).kind, "rendered");
});

test("mhchem：contrib 加载失败如实记录原因，不外抛", async () => {
  const { stub } = createStub({
    render: (expression) => {
      if (expression === "\\ce{H2O}") throw parseError("Unsupported function name: \\ce");
      return "<math><mi>x</mi></math>";
    },
  });
  const backend = createTemmlBackend({
    load: async () => stub,
    loadMhchem: async () => {
      throw new ReferenceError("temml is not defined");
    },
  });
  const state = await backend.load();
  assert.equal(state.kind, "loaded");
  assert.equal(state.mhchem.available, false);
  assert.match(state.mhchem.reason, /^temml-mhchem-contrib-failed: /);
  assert.match(state.mhchem.reason, /temml is not defined/);
});

test("T-1：渲染不依赖也不创建任何宿主全局（window.katex / temml / Temml）", async () => {
  const { stub } = createStub();
  const backend = createTemmlBackend({ load: async () => stub });
  await backend.load();
  backend.render("\\frac{a}{b}", { displayMode: true, macros: { "\\RR": "\\mathbb{R}" } });

  assert.equal("katex" in globalThis, false);
  assert.equal("temml" in globalThis, false);
  assert.equal("Temml" in globalThis, false);
  assert.equal(typeof globalThis.window, "undefined");
  assert.equal(typeof globalThis.document, "undefined");
});

// ---------------------------------------------------------------------------
// 真实 Temml conformance（依赖外部路径；缺依赖就 skip 并打印原因）
// ---------------------------------------------------------------------------

test("conformance（真实 Temml）：分式/矩阵/多行/\\ce/CJK/非法源/宏", async (t) => {
  const resolved = await resolveRealTemml();
  if (resolved.module === undefined) {
    t.diagnostic(resolved.unavailable);
    t.skip(resolved.unavailable);
    return;
  }
  t.diagnostic(`真实 Temml 来源：${resolved.source}`);

  const backend = createTemmlBackend({ load: async () => resolved.module });
  const state = await backend.load();
  assert.equal(state.kind, "loaded", `加载真实 Temml 失败：${state.detail ?? ""}`);
  const mhchem = state.mhchem;
  t.diagnostic(`mhchem 能力：${JSON.stringify(mhchem)}`);

  const render = (source, options = { displayMode: true }) => backend.render(source, options);

  await t.test("分式 \\frac{a}{b} → mfrac", () => {
    const outcome = render("\\frac{a}{b}");
    assert.equal(outcome.kind, "rendered");
    assert.match(outcome.markup, /^<math[\s>]/);
    assert.match(outcome.markup, /<mfrac>/);
    assert.match(outcome.markup, /<mi>a<\/mi>/);
    assert.equal(outcome.output, "mathml");
    // Temml 默认 annotate:false：不带 TeX 注解（与 KaTeX output:"mathml" 不同）。
    assert.doesNotMatch(outcome.markup, /<annotation/);
  });

  await t.test("矩阵 pmatrix → mtable 且两行两列", () => {
    const outcome = render("\\begin{pmatrix}a&b\\\\c&d\\end{pmatrix}");
    assert.equal(outcome.kind, "rendered");
    assert.match(outcome.markup, /<mtable>/);
    assert.equal((outcome.markup.match(/<mtr>/g) ?? []).length, 2);
    assert.equal((outcome.markup.match(/<mtd[\s>]/g) ?? []).length, 4);
  });

  await t.test("多行 aligned → 单个 mtable、两行", () => {
    const outcome = render("\\begin{aligned}a&=b\\\\c&=d\\end{aligned}");
    assert.equal(outcome.kind, "rendered");
    assert.equal((outcome.markup.match(/<mtable[\s>]/g) ?? []).length, 1);
    assert.equal((outcome.markup.match(/<mtr>/g) ?? []).length, 2);
  });

  await t.test("\\ce{...}：mhchem 可用则渲染，不可用必须 unavailable（不得假装支持）", () => {
    const source = "\\ce{CO2 + C -> 2 CO}";
    const outcome = render(source);
    if (mhchem.available === true) {
      assert.equal(outcome.kind, "rendered");
      assert.match(outcome.markup, /<math[\s>]/);
      assert.match(outcome.markup, /CO/);
      assert.doesNotMatch(outcome.markup, /temml-error/);
    } else {
      assert.equal(outcome.kind, "unavailable");
      assert.match(outcome.detail, /^temml-mhchem-unavailable: /);
    }
  });

  await t.test("CJK 文本节点 \\text{质能方程} → mtext 保留原文", () => {
    const outcome = render("\\text{质能方程}E=mc^2");
    assert.equal(outcome.kind, "rendered");
    assert.match(outcome.markup, /<mtext>质能方程<\/mtext>/);
  });

  await t.test("非法源 \\frac{1} → invalid，range 起点保留", () => {
    const outcome = render("\\frac{1}");
    assert.equal(outcome.kind, "invalid");
    assert.match(outcome.detail, /^temml-parse: /);
    const range = outcome.diagnostics[0].range;
    assert.notEqual(range, null);
    assert.equal(range.start, 8);
    assert.equal(range.end, 8);
  });

  await t.test("宏 \\RR 经 macros 传入后生效", () => {
    const outcome = backend.render("\\RR", { displayMode: false, macros: { "\\RR": "\\mathbb{R}" } });
    assert.equal(outcome.kind, "rendered");
    assert.match(outcome.markup, /ℝ/);
  });

  await t.test("displayMode 行内/块级传递", () => {
    const block = backend.render("x", { displayMode: true });
    const inline = backend.render("x", { displayMode: false });
    assert.equal(block.kind, "rendered");
    assert.equal(inline.kind, "rendered");
    assert.match(block.markup, /^<math display="block"/);
    assert.doesNotMatch(inline.markup, /display="block"/);
  });

  await t.test("trust 默认关闭：\\includegraphics 不得输出原始 <img>", () => {
    const outcome = render("\\includegraphics{a.png}");
    assert.equal(outcome.kind, "invalid");
    assert.doesNotMatch(JSON.stringify(outcome), /<img/);
  });

  await t.test("\\tag 受支持（tml-tag），与 KaTeX 的 \\tag 同语义", () => {
    const outcome = render("x=1\\tag{7}");
    assert.equal(outcome.kind, "rendered");
    assert.match(outcome.markup, /\(7\)/);
  });

  await t.test("真实 Temml 渲染后仍无全局副作用", () => {
    assert.equal("temml" in globalThis, false);
    assert.equal("Temml" in globalThis, false);
    assert.equal("katex" in globalThis, false);
  });
});
