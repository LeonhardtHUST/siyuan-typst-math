// Node checks preflight and budgets. Chrome covers DOM rebuilding in mathml-sanitizer.browser-verify.mjs.
import assert from "node:assert/strict";
import test from "node:test";

import {
  assertMathMlSafeText,
  MATHML_MAX_ATTRIBUTE_VALUE_CHARS,
  MATHML_MAX_ATTRIBUTES_PER_ELEMENT,
  MATHML_MAX_DEPTH,
  MATHML_MAX_INPUT_CHARS,
  MATHML_MAX_NODES,
  MathMlSanitizeError,
  mathMlAllowedAnnotationEncodings,
  mathMlAllowedAttributes,
  mathMlAllowedElements,
  mathMlSanitizeMarkerAttribute,
  mathMlSanitizeProfileVersion,
  sanitizeMathMlFragment,
} from "../../../src/renderer/fastpath/mathml-sanitizer.ts";

const MATH = '<math xmlns="http://www.w3.org/1998/Math/MathML"><mrow><mi>x</mi><mo>+</mo><mn>2</mn></mrow></math>';

// Typlet 的真实输出形状：HTML 外层包装 + 唯一 math 根 + annotation 内嵌源文。
const TYPLET_LIKE =
  '<span class="typlet"><math><semantics><msup><mi>𝑥</mi><mn>2</mn></msup>' +
  '<annotation encoding="application/x-typst">x^2</annotation></semantics></math></span>';

function expectSafe(markup) {
  assert.doesNotThrow(() => assertMathMlSafeText(markup), `应通过预检：${markup.slice(0, 120)}`);
}

function expectUnsafe(markup, expectedCode) {
  assert.throws(
    () => assertMathMlSafeText(markup),
    (error) => {
      assert.ok(error instanceof MathMlSanitizeError, `应抛 MathMlSanitizeError，实际 ${error?.name}`);
      assert.equal(error.code, expectedCode, `错误码：期望 ${expectedCode}，实际 ${error.code}（${error.detail}）`);
      assert.match(error.message, new RegExp(`mathml-sanitize:${expectedCode}`));
      return true;
    },
  );
}

// ---------------------------------------------------------------------------
// 无 DOM 段
// ---------------------------------------------------------------------------

test("常量 · profile 版本、标记、预算与架构冻结 §7 一致", () => {
  assert.equal(mathMlSanitizeProfileVersion, "fastpath-mathml-v1");
  assert.equal(MATHML_MAX_INPUT_CHARS, 256_000);
  assert.equal(MATHML_MAX_NODES, 10_000);
  assert.equal(MATHML_MAX_DEPTH, 80);
  assert.equal(MATHML_MAX_ATTRIBUTES_PER_ELEMENT, 32);
  assert.equal(MATHML_MAX_ATTRIBUTE_VALUE_CHARS, 256);
  // NM-14：MathML 必须用独立标记，不得复用 SVG 的 data-typst-sanitized。
  assert.equal(mathMlSanitizeMarkerAttribute, "data-typst-mathml-sanitize");
  assert.notEqual(mathMlSanitizeMarkerAttribute, "data-typst-sanitized");
});

test("白名单 · 元素闭集与 §7 逐项一致（23 个 presentation 元素 + math/semantics/annotation）", () => {
  const expected =
    "math semantics annotation mrow mi mn mo mtext mspace mfrac msqrt mroot mstyle menclose " +
    "mover munder munderover msup msub msubsup mmultiscripts mprescripts none mtable mtr mtd " +
    "mpadded mphantom";
  assert.deepEqual([...mathMlAllowedElements], expected.split(" "));
  for (const forbidden of ["script", "style", "foreignObject", "annotation-xml", "maction", "svg", "iframe"]) {
    assert.ok(!mathMlAllowedElements.includes(forbidden), `${forbidden} 不得在白名单内`);
  }
});

test("白名单 · 属性闭集不含 href/style/id/name/on*（NM-03/NM-04）", () => {
  for (const forbidden of ["href", "style", "id", "name", "class", "src", "xlink:href", "onclick"]) {
    assert.ok(!mathMlAllowedAttributes.includes(forbidden), `${forbidden} 不得在属性白名单内`);
  }
  for (const allowed of ["display", "mathvariant", "lspace", "rspace", "notation", "stretchy", "width", "columnalign"]) {
    assert.ok(mathMlAllowedAttributes.includes(allowed), `${allowed} 应在属性白名单内`);
  }
  // encoding 不是通配属性：只允许 annotation 上的两个值（NM-07）。
  assert.deepEqual([...mathMlAllowedAnnotationEncodings], ["application/x-typst", "application/x-tex"]);
});

test("正例 · 普通 MathML 片段通过预检", () => {
  expectSafe(MATH);
  expectSafe(TYPLET_LIKE);
  expectSafe('<math><mspace width="0.1667em"/></math>');
  expectSafe('<math display="block"><mfrac linethickness="0.5pt"><mi>a</mi><mi>b</mi></mfrac></math>');
  expectSafe('<math><mo stretchy="false" form="infix" lspace="0em" rspace="0em">+</mo></math>');
  expectSafe('<math><semantics><mi>x</mi><annotation encoding="application/x-tex">x</annotation></semantics></math>');
  expectSafe('<math><menclose notation="updiagonalstrike downdiagonalstrike"><mi>x</mi></menclose></math>');
});

test("正例 · 转义后的文本不误判（<script>/onerror/href 只作为文本出现）", () => {
  // Typlet 实测会把文本里的 `<` 转义成 `&lt;`，文本中的 `onerror=`/`href=` 是纯文本。
  expectSafe('<math><mtext>&lt;script>alert(1)&lt;/script></mtext></math>');
  expectSafe('<math><mtext>onerror=alert(1)</mtext></math>');
  expectSafe('<math><annotation encoding="application/x-typst">x_"href=y"</annotation></math>');
  expectSafe('<math><mtext>url(x)</mtext></math>');
});

test("负例 NM-04 · on* 事件属性在解析前即整份拒绝（大小写不敏感）", () => {
  expectUnsafe('<math><mi onerror="alert(1)">x</mi></math>', "event-handler-forbidden");
  expectUnsafe('<math><mi OnClick="alert(1)">x</mi></math>', "event-handler-forbidden");
  expectUnsafe('<math><mtext onmouseover="x">y</mtext></math>', "event-handler-forbidden");
});

test("负例 NM-05 · DTD / 实体 / PI / CDATA 一律拒绝", () => {
  expectUnsafe('<!DOCTYPE math SYSTEM "x">', "markup-declaration-forbidden");
  expectUnsafe("<!ENTITY lol \"lol\">", "markup-declaration-forbidden");
  expectUnsafe('<?xml-stylesheet href="x"?><math/>', "processing-instruction-forbidden");
  expectUnsafe('<math><![CDATA[<script>]]></math>', "markup-declaration-forbidden");
});

test("负例 · 活动内容元素整份拒绝（script/style/iframe/foreignObject/svg）", () => {
  expectUnsafe("<math><script>alert(1)</script></math>", "active-content-forbidden");
  expectUnsafe('<math><mtext><style>body{}</style></mtext></math>', "active-content-forbidden");
  expectUnsafe('<math><iframe src="x"></iframe></math>', "active-content-forbidden");
  expectUnsafe("<math><foreignObject><body>x</body></foreignObject></math>", "active-content-forbidden");
  expectUnsafe("<math><svg><script>1</script></svg></math>", "active-content-forbidden");
});

test("负例 AC-09 · annotation-xml 显式拒绝（不是「未知元素」）", () => {
  expectUnsafe('<math><semantics><annotation-xml encoding="text/html"><img onerror="x"/></annotation-xml></semantics></math>', "annotation-xml-forbidden");
  expectUnsafe('<math><annotation-xml encoding="application/xhtml+xml"/></math>', "annotation-xml-forbidden");
});

test("负例 NM-09 · href / xlink:* 等 URL 属性", () => {
  expectUnsafe('<math><mi href="https://example.com">x</mi></math>', "url-attribute-forbidden");
  expectUnsafe('<math><mi xlink:href="#x">x</mi></math>', "url-attribute-forbidden");
  expectUnsafe('<math><mi src="x">x</mi></math>', "url-attribute-forbidden");
  expectUnsafe('<math><mi formaction="x">x</mi></math>', "url-attribute-forbidden");
});

test("负例 NM-10 · 内联 style 属性与 javascript:/url(/var( 值", () => {
  expectUnsafe('<math><mi style="color:red">x</mi></math>', "active-content-forbidden");
  expectUnsafe('<math><mi mathcolor="url(https://example.com/x)">x</mi></math>', "url-attribute-forbidden");
  expectUnsafe('<math><mi mathcolor="var(--siyuan-color)">x</mi></math>', "url-attribute-forbidden");
  // javascript: 走更早的全局拒绝（活动内容），两种拒绝都是 fail-closed。
  expectUnsafe('<math><mi mathcolor="javascript:alert(1)">x</mi></math>', "active-content-forbidden");
  expectUnsafe('<math><mtext>javascript:alert(1)</mtext></math>', "active-content-forbidden");
});

test("负例 · id/name（DOM clobbering）与预算", () => {
  expectUnsafe('<math id="x"><mi>x</mi></math>', "dom-clobbering-forbidden");
  expectUnsafe('<math><mi name="x">x</mi></math>', "dom-clobbering-forbidden");
  const tooManyAttributes = `<math ${Array.from({ length: 33 }, (_, index) => `data-a${index}="1"`).join(" ")}></math>`;
  expectUnsafe(tooManyAttributes, "attribute-budget-exceeded");
  const longValue = `<math><mi mathcolor="${"a".repeat(257)}">x</mi></math>`;
  expectUnsafe(longValue, "attribute-budget-exceeded");
});

test("负例 · 输入上限与畸形标记 fail-closed", () => {
  expectUnsafe("a".repeat(MATHML_MAX_INPUT_CHARS + 1), "input-too-large");
  expectUnsafe("", "malformed-markup");
  expectUnsafe(123, "malformed-markup");
  expectUnsafe("<math", "malformed-markup");
  expectUnsafe('<math><mi mathcolor="unterminated></mi></math>', "malformed-markup");
  expectUnsafe("<math><mi>x</></math>", "malformed-markup");
});

test("错误对象形状：name/code/detail/message 都可机读", () => {
  try {
    assertMathMlSafeText("<math><mi onerror=\"x\">y</mi></math>");
    assert.fail("应当抛错");
  } catch (error) {
    assert.ok(error instanceof MathMlSanitizeError);
    assert.ok(error instanceof Error);
    assert.equal(error.name, "MathMlSanitizeError");
    assert.equal(error.code, "event-handler-forbidden");
    assert.match(error.detail, /onerror/);
  }
});

test("无 DOM · 预检先于 DOM：不安全输入即使没有 document 也报安全错误码", () => {
  assert.throws(
    () => sanitizeMathMlFragment(null, '<!DOCTYPE math><math/>'),
    (error) => error instanceof MathMlSanitizeError && error.code === "markup-declaration-forbidden",
  );
  // 安全输入 + 无 document → 明确报 no-document（而不是凭正则「假装净化成功」）。
  assert.throws(
    () => sanitizeMathMlFragment(null, MATH),
    (error) => error instanceof MathMlSanitizeError && error.code === "no-document",
  );
  assert.throws(
    () => sanitizeMathMlFragment({}, MATH),
    (error) => error instanceof MathMlSanitizeError && error.code === "no-document",
  );
});

test("无 DOM · 真实 Typlet 输出形状（含包装 span）通过预检", () => {
  // 这是 conformance 段会在真实模块下再次验证的同一不变式。
  expectSafe(TYPLET_LIKE);
  assert.ok(TYPLET_LIKE.includes('class="typlet"'), "class 允许出现在预检（重建时会丢弃包装）");
});
