// OPT-FP-01 · Typlet 轻量后端单测（契约 A / F-1、F-2、F-6）。
//
// 分两段：
// 1. **stub 段**：注入假模块，钉死四分类映射、warnings 不丢、load 失败、render 不抛；
// 2. **conformance 段**：用真实 Typlet 模块跑黄金公式。真实模块可用性由
//    `TYPST_FASTPATH_TYPLET`（指向解包后的包根目录）或 `import("typlet/mathml")`
//    决定；都不可用时**明确打印 skip 原因**并跳过，绝不伪造。
import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";
import path from "node:path";
import test from "node:test";

import {
  assertMathMlSafeText,
  mathMlAllowedAttributes,
  mathMlAllowedElements,
  createLightMathBackend,
  createTypletBackend,
  describeFastPathIdentity,
  TYPLET_DECLARED_VERSION,
} from "../../../src/renderer/fastpath/index.ts";
import { classifySource } from "../../../src/renderer/fastpath/classify.ts";

const CLEAN_MARKUP =
  '<span class="typlet"><math><semantics><msup><mi>𝑥</mi><mn>2</mn></msup>' +
  '<annotation encoding="application/x-typst">x^2</annotation></semantics></math></span>';

function typletError(kind, message, diagnostics = []) {
  const error = new Error(message);
  error.name = "TypletError";
  error.kind = kind;
  error.diagnostics = diagnostics;
  error.source = "x^2";
  return error;
}

/** 可记录的假 Typlet 模块。 */
function createStub(behaviour = {}) {
  const calls = { renderToResult: [], renderToString: [], load: 0 };
  const module = {
    version: "9.9.9",
    typstVersion: "0.15.1",
    renderToResult(source, options) {
      calls.renderToResult.push({ source, options });
      if (behaviour.error) throw behaviour.error;
      return {
        markup: behaviour.markup ?? CLEAN_MARKUP,
        warnings: behaviour.warnings ?? [],
        drawnAs: "mathml",
        number: null,
      };
    },
    renderToString(source, options) {
      calls.renderToString.push({ source, options });
      if (behaviour.error) throw behaviour.error;
      return behaviour.markup ?? CLEAN_MARKUP;
    },
  };
  if (behaviour.omitRenderToString) delete module.renderToString;
  if (behaviour.omitRenderToResult) delete module.renderToResult;
  if (behaviour.omitVersion) delete module.version;
  return { module, calls };
}

async function loadedBackend(behaviour) {
  const { module, calls } = createStub(behaviour);
  const backend = createTypletBackend({ load: async () => module });
  const preload = await backend.preload();
  assert.equal(preload.ok, true, `stub 预加载应成功：${JSON.stringify(preload)}`);
  return { backend, calls, module };
}

test("rendered · 成功映射到 rendered，并带 backend/version/outputKind", async () => {
  const { backend, calls } = await loadedBackend();
  const outcome = backend.render("x^2", { displayMode: false });
  assert.equal(outcome.kind, "rendered");
  assert.equal(outcome.backend, "typlet");
  assert.equal(outcome.outputKind, "mathml");
  assert.equal(outcome.version, "9.9.9", "有运行时版本时用模块自报版本");
  assert.equal(outcome.markup, CLEAN_MARKUP);
  assert.deepEqual(outcome.warnings, []);
  assert.equal(calls.renderToResult.length, 1, "优先走 renderToResult（唯一能拿到 warnings 的入口）");
  const passedOptions = calls.renderToResult[0].options;
  assert.equal(passedOptions.output, "mathml");
  assert.equal(passedOptions.displayMode, false);
  assert.equal(passedOptions.strict, false, "strict:false ≡ 保留 warnings、不抛、不打日志");
  assert.equal(passedOptions.throwOnError, true);
  assert.equal(passedOptions.trust, false);
});

test("rendered · displayMode 透传", async () => {
  const { backend, calls } = await loadedBackend();
  backend.render("x^2", { displayMode: true });
  assert.equal(calls.renderToResult[0].options.displayMode, true);
});

test("rendered · warnings 不丢，kind 映射到契约三值并保留原始 kind", async () => {
  const warnings = [
    { kind: "approximation", severity: "warning", message: "cjk approximation", span: { start: 0, end: 2 } },
    { kind: "fallback", severity: "warning", message: "html fell back", span: null },
    { kind: "deprecation", severity: "warning", message: "renamed symbol" },
    { kind: "other", severity: "warning", message: "left out a link" },
    { kind: "brand-new-kind", severity: "warning", message: "unknown kind" },
    { severity: "warning" },
  ];
  const { backend } = await loadedBackend({ warnings });
  const outcome = backend.render("x^2", { displayMode: false });
  assert.equal(outcome.kind, "rendered");
  assert.equal(outcome.warnings.length, 6, "每条 warning 都必须收敛成一条告警，不能吞");
  assert.deepEqual(
    outcome.warnings.map((warning) => warning.kind),
    ["approximation", "mathml-fallback", "unsupported-symbol", "mathml-fallback", "mathml-fallback", "mathml-fallback"],
  );
  assert.match(outcome.warnings[0].message, /\[typlet:approximation\]/);
  assert.match(outcome.warnings[2].message, /\[typlet:deprecation\]/, "原始 kind 必须保留在 message 里");
  assert.match(outcome.warnings[5].message, /\[typlet:unknown\]/);
});

test("needs-full-compiler · unsupported 错误映射（附 Typlet 诊断区间）", async () => {
  const diagnostics = [
    {
      severity: "error",
      message: "Typlet does not support loops",
      hints: [],
      span: { start: 1, end: 23 },
      in: "formula",
    },
  ];
  const { backend } = await loadedBackend({
    error: typletError("unsupported", "Typlet does not support loops", diagnostics),
  });
  const outcome = backend.render("#for i in range(3) [#i]", { displayMode: false });
  assert.equal(outcome.kind, "needs-full-compiler");
  assert.equal(outcome.reason, "unsupported");
  assert.match(outcome.detail, /does not support loops/);
  assert.equal(outcome.diagnostics.length, 1);
  assert.deepEqual(outcome.diagnostics[0].range, { start: 1, end: 23 });
  assert.equal(outcome.diagnostics[0].severity, "error");
});

test("needs-full-compiler · syntax → invalid，eval → uncertain，limit → unsupported", async () => {
  const cases = [
    ["syntax", "invalid", "expected expression"],
    ["eval", "uncertain", "unknown variable: cjk"],
    ["limit", "unsupported", "too many calls"],
  ];
  for (const [typletKind, expectedReason, message] of cases) {
    const { backend } = await loadedBackend({ error: typletError(typletKind, message) });
    const outcome = backend.render("x", { displayMode: false });
    assert.equal(outcome.kind, "needs-full-compiler", `${typletKind} 必须走完整编译器`);
    assert.equal(outcome.reason, expectedReason, `${typletKind} → ${expectedReason}`);
    assert.match(outcome.detail, new RegExp(message.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
  }
});

test("failed · 未知异常（非 TypletError）→ failed/runtime", async () => {
  const { backend } = await loadedBackend({ error: new TypeError("boom") });
  const outcome = backend.render("x", { displayMode: false });
  assert.equal(outcome.kind, "failed");
  assert.equal(outcome.reason, "runtime");
  assert.match(outcome.detail, /TypeError: boom/);
});

test("failed · 抛非 Error（字符串）也收敛为 failed/runtime", async () => {
  const { backend } = await loadedBackend({ error: "plain string thrown" });
  const outcome = backend.render("x", { displayMode: false });
  assert.equal(outcome.kind, "failed");
  assert.equal(outcome.reason, "runtime");
  assert.match(outcome.detail, /plain string thrown/);
});

test("render 绝不抛异常：对敌意模块也不抛", async () => {
  const hostile = {
    version: "0.0.0",
    renderToResult() {
      const error = new Error("hostile");
      error.kind = Symbol("weird");
      throw error;
    },
  };
  const backend = createTypletBackend({ load: async () => hostile });
  await backend.preload();
  assert.doesNotThrow(() => {
    const outcome = backend.render("x", { displayMode: false });
    assert.equal(outcome.kind, "failed");
  });
});

test("render 绝不抛异常：模块返回非对象/空 markup", async () => {
  for (const module of [
    { version: "0.0.0", renderToResult: () => null },
    { version: "0.0.0", renderToResult: () => ({ markup: 42 }) },
    { version: "0.0.0", renderToResult: () => ({ markup: "" }) },
  ]) {
    const backend = createTypletBackend({ load: async () => module });
    await backend.preload();
    const outcome = backend.render("x", { displayMode: false });
    assert.equal(outcome.kind, "failed", `应判 failed，实际 ${JSON.stringify(outcome)}`);
    assert.equal(outcome.reason, "runtime");
  }
});

test("needs-full-compiler/unavailable · load 失败不抛出，render 同步收敛", async () => {
  const backend = createTypletBackend({
    load: async () => {
      throw new Error("Cannot find package 'typlet'");
    },
  });
  assert.equal(backend.loadState, "idle");
  const beforeLoad = backend.render("x^2", { displayMode: false });
  assert.equal(beforeLoad.kind, "needs-full-compiler");
  assert.equal(beforeLoad.reason, "unavailable");
  const preload = await backend.preload();
  assert.equal(preload.ok, false);
  assert.equal(backend.loadState, "failed");
  const afterLoad = backend.render("x^2", { displayMode: false });
  assert.equal(afterLoad.kind, "needs-full-compiler");
  assert.equal(afterLoad.reason, "unavailable");
  assert.match(afterLoad.detail, /Cannot find package/);
  // 重复 preload 不重复加载（失败也是终态）。
  const again = await backend.preload();
  assert.equal(again.ok, false);
  assert.equal(again.detail, preload.detail);
});

test("needs-full-compiler/unavailable · 模块没有任何渲染入口", async () => {
  const backend = createTypletBackend({ load: async () => ({ version: "0.0.0" }) });
  const preload = await backend.preload();
  assert.equal(preload.ok, false);
  assert.match(preload.detail, /neither renderToResult nor renderToString/);
  const outcome = backend.render("x", { displayMode: false });
  assert.equal(outcome.reason, "unavailable");
});

test("preload 只调用一次 loader，且 loadState 反映真实状态", async () => {
  const { module, calls } = createStub();
  const backend = createTypletBackend({
    load: async () => {
      calls.load += 1;
      return module;
    },
  });
  const [first, second, third] = await Promise.all([backend.preload(), backend.preload(), backend.preload()]);
  assert.equal(calls.load, 1, "并发 preload 只应加载一次");
  assert.equal(first.ok, true);
  assert.equal(second.ok, true);
  assert.equal(third.ok, true);
  assert.equal(backend.loadState, "ready");
});

test("version · 无运行时版本时回落到声明常量 0.2.0", async () => {
  const { backend } = await loadedBackend({ omitVersion: true });
  assert.equal(backend.version, TYPLET_DECLARED_VERSION);
  const outcome = backend.render("x^2", { displayMode: false });
  assert.equal(outcome.version, TYPLET_DECLARED_VERSION);
});

test("renderToString-only 模块：退到 renderToString，warnings 为空但成功", async () => {
  const { backend, calls } = await loadedBackend({ omitRenderToResult: true });
  const outcome = backend.render("x^2", { displayMode: false });
  assert.equal(outcome.kind, "rendered");
  assert.deepEqual(outcome.warnings, []);
  assert.equal(calls.renderToString.length, 1);
});

test("signal 已中止 → failed/runtime（不产出结果）", async () => {
  const { backend, calls } = await loadedBackend();
  const controller = new AbortController();
  controller.abort();
  const outcome = backend.render("x^2", { displayMode: false, signal: controller.signal });
  assert.equal(outcome.kind, "failed");
  assert.equal(outcome.reason, "runtime");
  assert.match(outcome.detail, /abort/i);
  assert.equal(calls.renderToResult.length, 0, "中止后不得调用后端");
});

test("非字符串 source → needs-full-compiler/invalid（不抛）", async () => {
  const { backend } = await loadedBackend();
  const outcome = backend.render(null, { displayMode: false });
  assert.equal(outcome.kind, "needs-full-compiler");
  assert.equal(outcome.reason, "invalid");
});

test("createLightMathBackend 工厂与身份描述是纯数据", async () => {
  const backend = createLightMathBackend({ load: async () => createStub().module });
  assert.equal(backend.id, "typlet");
  assert.deepEqual([...backend.outputKinds], ["mathml"]);
  const identity = describeFastPathIdentity();
  assert.deepEqual(identity, {
    id: "typlet",
    version: "0.2.0",
    outputKind: "mathml",
    transferBytesEstimate: 70427,
  });
  // 纯数据：再次调用得到等值对象（供缓存键身份使用，不随加载状态变化）。
  assert.deepEqual(describeFastPathIdentity(), identity);
});

// F-01 回归（独立审查发现）：后端抛出的**错误值本身**可能是 Proxy 或带抛异常 getter
// 的对象；此时"检查错误对象"这一步会再次抛出。render() 必须连这种情况也不抛。
test("render 绝不抛异常：错误值本身是 Proxy / 抛异常 getter 时也收敛（F-01 回归）", async () => {
  const hostileErrors = [
    new Proxy({}, { get() { throw new Error("getter bomb"); }, has() { throw new Error("has bomb"); } }),
    { get kind() { throw new Error("kind getter"); }, get name() { throw new Error("name getter"); } },
    { name: "TypletError", get kind() { throw new Error("kind getter"); } },
  ];
  for (const error of hostileErrors) {
    const backend = createTypletBackend({ load: async () => createStub({ error }).module });
    await backend.preload();
    let outcome;
    assert.doesNotThrow(() => {
      outcome = backend.render("x^2", { displayMode: true });
    });
    assert.equal(outcome.kind, "failed", "无法检查的错误值必须收敛为 failed");
    assert.equal(outcome.reason, "runtime");
  }
});

// ---------------------------------------------------------------------------
// 真实模块 conformance 段
// ---------------------------------------------------------------------------

async function tryLoadRealTyplet() {
  const attempts = [];
  const override = process.env.TYPST_FASTPATH_TYPLET;
  if (typeof override === "string" && override.length > 0) {
    const file = pathToFileURL(path.join(path.resolve(override), "dist", "mathml.js")).href;
    try {
      return { module: await import(file), origin: `env:TYPST_FASTPATH_TYPLET → ${file}` };
    } catch (error) {
      attempts.push(`env path ${file} failed: ${error.message}`);
    }
  }
  try {
    return { module: await import("typlet/mathml"), origin: 'import("typlet/mathml")' };
  } catch (error) {
    attempts.push(`import("typlet/mathml") failed: ${error.message}`);
  }
  return { module: null, origin: null, attempts };
}

const real = await tryLoadRealTyplet();
const realSkip = real.module === null ? `real typlet not vendored: ${real.attempts.join(" | ")}` : false;
if (real.module === null) {
  console.log(`[typlet conformance] skip — ${realSkip}`);
} else {
  console.log(`[typlet conformance] real module loaded via ${real.origin}, version=${real.module.version}`);
}

const cleanFormulaConversations = [
  "x^2",
  "(a+b)/2",
  "mat(1,2;3,4)",
  "sum_(i=1)^n i",
  "integral_0^infinity e^(-x^2) dif x = sqrt(pi)/2",
];

test("conformance · 真实 Typlet 渲染黄金公式（rendered + 无告警）", { skip: realSkip }, async () => {
  const backend = createTypletBackend({ load: async () => real.module });
  const preload = await backend.preload();
  assert.equal(preload.ok, true, JSON.stringify(preload));
  for (const source of cleanFormulaConversations) {
    const outcome = backend.render(source, { displayMode: false });
    assert.equal(outcome.kind, "rendered", `${JSON.stringify(source)} → ${JSON.stringify(outcome)}`);
    assert.equal(outcome.backend, "typlet");
    assert.equal(outcome.outputKind, "mathml");
    assert.match(outcome.markup, /<math[\s>]/, "必须是 MathML 输出");
    assert.deepEqual(outcome.warnings, [], `${JSON.stringify(source)} 不应有告警`);
    assert.ok(outcome.markup.length > 0 && outcome.markup.length < 4096);
  }
});

test("conformance · 真实 Typlet 的 markup 与 renderToString 逐字节一致", { skip: realSkip }, () => {
  const backend = createTypletBackend({ load: async () => real.module });
  return backend.preload().then(() => {
    for (const source of cleanFormulaConversations) {
      const fromBackend = backend.render(source, { displayMode: false });
      assert.equal(fromBackend.kind, "rendered");
      const direct = real.module.renderToString(source, {
        displayMode: false,
        output: "mathml",
        strict: false,
        throwOnError: true,
      });
      assert.equal(fromBackend.markup, direct, "renderToResult(...).markup 必须等于 renderToString 的结果");
    }
  });
});

test("conformance · displayMode 影响 display 属性（真实模块）", { skip: realSkip }, async () => {
  const backend = createTypletBackend({ load: async () => real.module });
  await backend.preload();
  const inline = backend.render("x^2", { displayMode: false });
  const display = backend.render("x^2", { displayMode: true });
  assert.match(display.markup, /display="block"/);
  assert.doesNotMatch(inline.markup, /display="block"/);
});

test("conformance · 真实 Typlet 的 #for 落到完整编译器（unsupported）", { skip: realSkip }, async () => {
  const backend = createTypletBackend({ load: async () => real.module });
  await backend.preload();
  const outcome = backend.render("#for i in range(3) [#i]", { displayMode: false });
  assert.equal(outcome.kind, "needs-full-compiler");
  assert.equal(outcome.reason, "unsupported");
  assert.match(outcome.detail, /loops/);
});

test("conformance · 真实 Typlet 的语法错误落到 invalid", { skip: realSkip }, async () => {
  const backend = createTypletBackend({ load: async () => real.module });
  await backend.preload();
  const outcome = backend.render("x^", { displayMode: false });
  assert.equal(outcome.kind, "needs-full-compiler");
  assert.equal(outcome.reason, "invalid");
});

test("conformance · 真实告警（链接被 Typlet 丢弃）不丢", { skip: realSkip }, async () => {
  const backend = createTypletBackend({ load: async () => real.module });
  await backend.preload();
  const outcome = backend.render('#link("https://example.com")[a]', { displayMode: false });
  assert.equal(outcome.kind, "rendered");
  assert.equal(outcome.warnings.length, 1, "Typlet 的 trust=false 降级必须作为告警保留");
  assert.equal(outcome.warnings[0].kind, "mathml-fallback");
  assert.match(outcome.warnings[0].message, /left out a link/);
  assert.match(outcome.warnings[0].message, /\[typlet:other\]/, "原始 kind 必须保留");
});

test("conformance · 真实 Typlet 输出通过无 DOM 预检，且元素/属性全在白名单内", { skip: realSkip }, async () => {
  const backend = createTypletBackend({ load: async () => real.module });
  await backend.preload();
  const allowedElements = new Set(mathMlAllowedElements);
  const allowedAttributes = new Set(mathMlAllowedAttributes);
  for (const source of cleanFormulaConversations) {
    const outcome = backend.render(source, { displayMode: false });
    assert.equal(outcome.kind, "rendered");
    assert.doesNotThrow(() => assertMathMlSafeText(outcome.markup), `${JSON.stringify(source)} 的输出应通过预检`);
    for (const match of outcome.markup.matchAll(/<\s*([A-Za-z][A-Za-z0-9:_-]*)((?:"[^"]*"|'[^']*'|[^>"'])*)>/g)) {
      const tag = match[1].toLowerCase();
      if (tag === "span") continue; // Typlet 的 HTML 外层包装，净化时整块丢弃
      assert.ok(allowedElements.has(tag), `元素 <${tag}> 必须落在 MathML 白名单内`);
      for (const attributeMatch of (match[2] ?? "").matchAll(/([A-Za-z:_][A-Za-z0-9:_.-]*)\s*=/g)) {
        const attributeName = attributeMatch[1].toLowerCase();
        if (attributeName === "class") continue; // 只出现在包装 span 上
        assert.ok(
          allowedAttributes.has(attributeName) || attributeName === "encoding" || attributeName === "xmlns",
          `属性 ${attributeName} 必须落在白名单内（否则净化会静默丢弃）`,
        );
      }
    }
  }
});

test("conformance · profile 边界：overbrace 带 style（拒绝）、underbrace 不带（通过）", { skip: realSkip }, async () => {
  const backend = createTypletBackend({ load: async () => real.module });
  await backend.preload();
  const outcome = backend.render("overbrace(x)", { displayMode: false });
  assert.equal(outcome.kind, "rendered");
  assert.match(outcome.markup, /style="/, "该构造的 Typlet 输出带内联 style（已实测）");
  assert.throws(
    () => assertMathMlSafeText(outcome.markup),
    (error) => error.name === "MathMlSanitizeError" && error.code === "active-content-forbidden",
    "profile 禁止内联 style：这类输出必须落到完整编译器，而不是被静默「清洗后显示」",
  );
  // 对照实测：underbrace 走 munder accentunder，不含 style，可以通过 profile。
  const under = backend.render("underbrace(x)", { displayMode: false });
  assert.equal(under.kind, "rendered");
  assert.doesNotMatch(under.markup, /style="/);
  assert.doesNotThrow(() => assertMathMlSafeText(under.markup));
});

test("conformance · 空串被 Typlet 接受为空公式（记录行为，接线时应显式拒绝）", { skip: realSkip }, async () => {
  const backend = createTypletBackend({ load: async () => real.module });
  await backend.preload();
  const outcome = backend.render("", { displayMode: false });
  assert.equal(outcome.kind, "rendered");
  assert.match(outcome.markup, /<math[\s>]/);
  assert.deepEqual(outcome.warnings, []);
});

test("conformance · 版本偏斜钉死：scr(L)/cal(L) 必须 uncertain，普通式子是 plain", { skip: realSkip }, async () => {
  const backend = createTypletBackend({ load: async () => real.module });
  await backend.preload();
  // Typlet 自己能渲染 scr(L)/cal(L)（实测），但生产核心 0.13.1 编译失败：
  // 静态预筛必须先把它拦成 uncertain，绝不能走 rendered。
  for (const source of ["scr(L)", "cal(L)"]) {
    const classification = classifySource(source);
    assert.equal(classification.kind, "uncertain", `${source} 必须判 uncertain，实际 ${classification.kind}`);
    const outcome = backend.render(source, { displayMode: false });
    assert.equal(outcome.kind, "rendered", "后端本身仍会渲染成功 —— 这正是需要静态预筛的原因");
  }
  const plain = classifySource("x^2 + y^2 = z^2");
  assert.equal(plain.kind, "plain");
  const outcome = backend.render("x^2 + y^2 = z^2", { displayMode: false });
  assert.equal(outcome.kind, "rendered");
});
