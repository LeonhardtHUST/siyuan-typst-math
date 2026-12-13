// OPT-WIRE-01 · 轻量数学呈现层的**无 DOM**契约测试。
//
// 这里不伪造 DOM 解析：真正的净化/挂载需要 `document`（由 headless Chromium 侧验证，
// 见 tests/renderer/fastpath/mathml-sanitizer.browser-verify.mjs 与
// docs/engineering/OPT/bench/FIDELITY-AB.md）。本文件钉死三件事：
//   1. 渲染键必须带引擎身份，绝不与 SVG 的键相同；
//   2. 幂等判定只认"本模块写的标记 + 真有子树"；
//   3. 失败一律 fail-closed：净化失败时**不得**改动目标节点。
import assert from "node:assert/strict";
import test from "node:test";

import {
  clearLightMathMarkers,
  lightMathFontSize,
  lightMathEngineAttribute,
  lightMathEngineValue,
  lightMathLayoutState,
  lightMathRenderKey,
  lightMathRenderKeySuffix,
  markLightMathEngine,
  mountLightMathMl,
  shouldSkipLightMath,
} from "../../src/renderer/light-math-presentation.ts";
import { blockPresentationRenderKeyAttribute, blockPresentationStateAttribute } from "../../src/renderer/block-presentation.ts";

function fakeElement(attributes = {}) {
  const store = new Map(Object.entries(attributes));
  const classes = new Set();
  return {
    getAttribute: (name) => (store.has(name) ? store.get(name) : null),
    setAttribute: (name, value) => store.set(name, value),
    removeAttribute: (name) => store.delete(name),
    get firstElementChild() {
      return null;
    },
    classList: {
      contains: (token) => classes.has(token),
      add: (token) => classes.add(token),
      remove: (token) => classes.delete(token),
    },
    _store: store,
  };
}

test("渲染键带引擎身份：与同一 base key 的 SVG 结果绝不同键", () => {
  const base = "typst-compile-context/v1:{}";
  const light = lightMathRenderKey(base);
  assert.equal(light, `${base}${lightMathRenderKeySuffix}`);
  assert.notEqual(light, base);
  assert.match(light, /typlet@0\.2\.0/);
  assert.match(light, /mathml/);
  // 幂等：同 base 永远得到同键（缓存不会因为重复调用而漂移）。
  assert.equal(lightMathRenderKey(base), light);
});

test("幂等判定：只有本模块标记齐全且确有子树时才跳过", () => {
  const key = lightMathRenderKey("k");
  const root = { firstElementChild: { tagName: "math" } };

  const fresh = fakeElement();
  assert.equal(shouldSkipLightMath(fresh, key, root), false, "没有标记不得跳过");

  const rendered = fakeElement({
    [blockPresentationRenderKeyAttribute]: key,
    [lightMathEngineAttribute]: lightMathEngineValue,
  });
  assert.equal(shouldSkipLightMath(rendered, key, root), true);
  assert.equal(shouldSkipLightMath(rendered, key, { firstElementChild: { tagName: "svg" } }), false);
  assert.equal(shouldSkipLightMath(rendered, lightMathRenderKey("other"), root), false, "换键必须重渲染");
  assert.equal(shouldSkipLightMath(rendered, key, { firstElementChild: null }), false, "空子树必须重渲染");
  assert.equal(shouldSkipLightMath(rendered, key, null), false, "没有 shadow root 必须重渲染");
});

test("清理只删本模块的标记，不动物主的其它属性与内容", () => {
  const element = fakeElement({
    [lightMathEngineAttribute]: lightMathEngineValue,
    [blockPresentationStateAttribute]: lightMathLayoutState,
    [blockPresentationRenderKeyAttribute]: "light-key",
    "data-content": "x^2",
  });
  clearLightMathMarkers(element);
  assert.equal(element.getAttribute(lightMathEngineAttribute), null);
  assert.equal(element.getAttribute(blockPresentationStateAttribute), null);
  assert.equal(element.getAttribute(blockPresentationRenderKeyAttribute), null);
  assert.equal(element.getAttribute("data-content"), "x^2", "源文属性必须保留");

  // 换成 SVGo 状态时也不该被当成"轻量状态"清掉。
  const svgState = fakeElement({
    [lightMathEngineAttribute]: "katex",
    [blockPresentationStateAttribute]: "measured",
  });
  clearLightMathMarkers(svgState);
  assert.equal(svgState.getAttribute(lightMathEngineAttribute), "katex");
  assert.equal(svgState.getAttribute(blockPresentationStateAttribute), "measured");
});

test("引擎标记写的是固定值，不来自源文", () => {
  const element = fakeElement();
  markLightMathEngine(element);
  assert.equal(element.getAttribute(lightMathEngineAttribute), "typlet");
});

test("净化失败必须 fail-closed：目标节点一个字节都不许动", () => {
  let replaced = 0;
  const root = {
    ownerDocument: {
      // 假 document 无法解析/重建 MathML：净化必然抛错，正是要测的路径。
      createElement: () => ({ innerHTML: "", content: { querySelector: () => null } }),
      importNode: (node) => node,
    },
    firstElementChild: null,
    replaceChildren: () => {
      replaced += 1;
    },
  };
  const result = mountLightMathMl(root, "<span><math><mi>x</mi></math></span>");
  assert.equal(result.kind, "failed");
  assert.equal(result.reason, "sanitize-failed");
  assert.equal(replaced, 0, "失败时不得替换子节点");

  // 明显越界的输入（DTD/实体）应在预检阶段就被拒绝。
  const dtd = mountLightMathMl(root, '<!DOCTYPE math><math><mi>x</mi></math>');
  assert.equal(dtd.kind, "failed");
  assert.equal(replaced, 0);
});

// 回归钉死：轻量输出的 em 基准必须是 13px（不是 13pt）。
// 生产 SVG 的 1 user unit = 1pt 且按 1 unit = 1 CSS px 呈现 → 实际 em 基准 13px；
// 写成 13pt 会让轻量输出整体大约 33%（OPT-FID-02 实测）。
test("em 基准锚定 13px（不是 13pt）", () => {
  assert.equal(lightMathFontSize, "13px");
});
