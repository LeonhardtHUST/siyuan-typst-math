import assert from "node:assert/strict";
import test from "node:test";
import {
  diagnosticAttribute,
  inlineDiagnosticMarkerText,
  inlineErrorDiagnosticValue,
  inlineErrorMarkerStyle,
  inlineWarningDiagnosticValue,
  inlineWarningMarkerStyle,
  maxInlineDiagnosticEntries,
  maxInlineDiagnosticTextLength,
  presentCompileDiagnostic,
  presentCompileWarnings,
  stalePreviewDiagnosticValue,
  warningDiagnosticValue,
} from "../../src/renderer/diagnostic-view.ts";
import { classifyCompileOutcome } from "../../src/renderer/compile-outcome.ts";

// 行内公式的 shadow root 必须保持行内格式化上下文（PLAN-20261208-FORMULA-EDITOR-UX §2.1）。
// block 分支是既有行为：这里用同一套替身固定「默认 = block 且结构不变」；
// inline 分支只允许追加一个 span，不允许出现任何块级元素。

class FakeElement {
  constructor(documentRef, tagName) {
    this.ownerDocument = documentRef;
    this.tagName = tagName.toUpperCase();
    this.children = [];
    this.attributes = new Map();
    this.text = "";
  }

  get firstElementChild() {
    return this.children[0] ?? null;
  }

  get textContent() {
    return this.text + this.children.map((child) => child.textContent).join("");
  }

  set textContent(value) {
    this.text = String(value ?? "");
    this.children = [];
  }

  append(...nodes) {
    this.children.push(...nodes);
  }

  replaceChildren(...nodes) {
    this.children = [];
    this.append(...nodes);
  }

  setAttribute(name, value) {
    this.attributes.set(name, String(value));
  }

  getAttribute(name) {
    return this.attributes.has(name) ? this.attributes.get(name) : null;
  }

  removeAttribute(name) {
    this.attributes.delete(name);
  }
}

class FakeDocument {
  constructor() {
    this.createdTags = [];
  }

  createElement(tagName) {
    this.createdTags.push(tagName);
    return new FakeElement(this, tagName);
  }
}

class FakeShadowRoot extends FakeElement {
  constructor(documentRef) {
    super(documentRef, "#shadow-root");
  }
}

function createTarget() {
  const documentRef = new FakeDocument();
  return { documentRef, target: new FakeShadowRoot(documentRef) };
}

function createSvg(documentRef) {
  const svg = documentRef.createElement("svg");
  svg.setAttribute("data-width", "138");
  svg.setAttribute("data-height", "13");
  svg.setAttribute("width", "12.545em");
  svg.setAttribute("height", "1.182em");
  documentRef.createdTags.length = 0;
  return svg;
}

function errorOutcome(messages = ["bad math"]) {
  return classifyCompileOutcome({
    result: Uint8Array.from([1, 2, 3]),
    diagnostics: messages.map((message) => ({
      severity: "error",
      message,
      package: "pkg",
      path: "main.typ",
      range: "1:1-1:2",
    })),
  });
}

function warningOutcome(messages = ["unused variable"]) {
  return classifyCompileOutcome({
    result: Uint8Array.from([1]),
    diagnostics: messages.map((message) => ({
      severity: "warning",
      message,
      package: "pkg",
      path: "main.typ",
    })),
  });
}

function attributesOf(element) {
  return Object.fromEntries(element.attributes);
}

function structuralSnapshot(target) {
  return target.children.map((child) => ({
    tag: child.tagName,
    attributes: attributesOf(child),
    text: child.text,
    children: child.children.map((line) => ({
      tag: line.tagName,
      attributes: attributesOf(line),
      text: line.text,
    })),
  }));
}

function markerOf(target) {
  return target.children.at(-1);
}

function assertInlineOnly(target, documentRef, marker, value) {
  assert.equal(marker.tagName, "SPAN");
  assert.equal(marker.getAttribute(diagnosticAttribute), value);
  assert.equal(marker.getAttribute("role"), "img");
  assert.equal(marker.getAttribute("class"), null, "inline marker must not need a stylesheet class");
  assert.equal(marker.children.length, 0, "inline marker must stay a leaf");
  assert.equal(documentRef.createdTags.includes("div"), false, "inline path must never create a div");
  assert.equal(target.children.some((child) => child.tagName === "DIV"), false);
  const style = marker.getAttribute("style");
  assert.equal(
    style,
    value === inlineErrorDiagnosticValue ? inlineErrorMarkerStyle : inlineWarningMarkerStyle,
  );
  assert.match(style, /display:inline/);
  assert.match(style, /font-size:\.85em/);
  assert.match(style, /line-height:1/);
  assert.match(style, /vertical-align:baseline/);
  assert.match(style, /cursor:help/);
  assert.doesNotMatch(style, /display:\s*(?:block|flex|grid|list-item)/);
  assert.doesNotMatch(style, /white-space/);
  assert.equal(marker.textContent, inlineDiagnosticMarkerText);
}

test("block stays the default and an explicit block option is byte-identical", () => {
  const defaultRun = createTarget();
  const explicitRun = createTarget();
  const defaultSvg = createSvg(defaultRun.documentRef);
  const explicitSvg = createSvg(explicitRun.documentRef);
  defaultRun.target.replaceChildren(defaultSvg);
  explicitRun.target.replaceChildren(explicitSvg);
  const outcome = errorOutcome(["first error", "second error"]);

  const defaultView = presentCompileDiagnostic(defaultRun.target, outcome);
  const explicitView = presentCompileDiagnostic(explicitRun.target, outcome, {
    display: "block",
  });

  assert.deepEqual(structuralSnapshot(explicitRun.target), structuralSnapshot(defaultRun.target));
  assert.deepEqual(explicitView, defaultView);
  assert.equal(defaultView.stalePreview, true);
  assert.equal(defaultView.entryCount, 2);
  const panel = defaultRun.target.children[1];
  assert.equal(panel.tagName, "DIV");
  assert.equal(panel.getAttribute(diagnosticAttribute), "compile-error");
  assert.equal(
    panel.getAttribute("style"),
    "color: var(--typst-math-error, var(--b3-theme-error, #d32f2f)); white-space: pre-wrap;",
  );
  assert.equal(defaultSvg.getAttribute(diagnosticAttribute), stalePreviewDiagnosticValue);
  assert.deepEqual(defaultRun.documentRef.createdTags, ["div", "div", "div", "div", "div"]);
  assert.match(panel.textContent, /Math Rendering Error/);
  assert.equal((panel.textContent.match(/\[error\]/g) ?? []).length, 2, "each diagnostic keeps its [error] line");
  assert.doesNotMatch(panel.textContent, /Typst 编译失败/);
  assert.match(panel.textContent, /预览已过期/);
});

test("inline diagnostics keep the svg and append a single inline span marker", () => {
  const { documentRef, target } = createTarget();
  const svg = createSvg(documentRef);
  target.replaceChildren(svg);
  const view = presentCompileDiagnostic(target, errorOutcome(["unknown variable: x"]), {
    display: "inline",
  });

  assert.equal(view.stalePreview, true);
  assert.equal(view.entryCount, 1);
  assert.equal(target.children.length, 2);
  assert.equal(target.firstElementChild, svg);
  assert.equal(svg.getAttribute("data-width"), "138");
  assert.equal(svg.getAttribute("width"), "12.545em");
  // 与 block 分支一致：last-good 预览仍标记为过期，只是不再显示块级面板。
  assert.equal(svg.getAttribute(diagnosticAttribute), stalePreviewDiagnosticValue);

  const marker = markerOf(target);
  assertInlineOnly(target, documentRef, marker, inlineErrorDiagnosticValue);
  assert.deepEqual(documentRef.createdTags, ["span"]);
  assert.equal(marker.getAttribute("title"), marker.getAttribute("aria-label"));
  assert.doesNotMatch(marker.getAttribute("title"), /Typst 编译失败|编译基础设施错误/);
  assert.match(marker.getAttribute("title"), /^\[typst\] \[error\] <pkg, main\.typ, 1:1-1:2>: unknown variable: x/);
  assert.equal(view.textLength, marker.getAttribute("title").length);
  assert.ok(view.textLength <= maxInlineDiagnosticTextLength);
});

test("inline diagnostics without a previous svg leave only the marker", () => {
  const { documentRef, target } = createTarget();
  const view = presentCompileDiagnostic(target, errorOutcome(), { display: "inline" });
  assert.equal(view.stalePreview, false);
  assert.equal(target.children.length, 1);
  const marker = target.firstElementChild;
  assertInlineOnly(target, documentRef, marker, inlineErrorDiagnosticValue);
  assert.deepEqual(documentRef.createdTags, ["span"]);
});

test("inline marker text is bounded to two diagnostics and 500 characters", () => {
  const { target } = createTarget();
  presentCompileDiagnostic(
    target,
    errorOutcome(["first error", "second error", "third error", "fourth error"]),
    { display: "inline" },
  );
  const marker = target.firstElementChild;
  const title = marker.getAttribute("title");
  assert.equal(title, marker.getAttribute("aria-label"));
  assert.ok(title.length <= maxInlineDiagnosticTextLength);
  assert.match(title, /first error/);
  assert.match(title, /second error/);
  assert.doesNotMatch(title, /third error/);
  assert.doesNotMatch(title, /fourth error/);
  assert.equal(title.split("\n").length, maxInlineDiagnosticEntries, "no separate header line for compile errors");
});

test("inline marker truncates oversized diagnostics at a code point boundary", () => {
  const { target } = createTarget();
  const longMessage = `y${"x".repeat(6000)}`;
  const emojiOutcome = classifyCompileOutcome({
    result: Uint8Array.from([1]),
    diagnostics: [
      { severity: "error", message: longMessage, package: "pkg", path: "main.typ" },
      { severity: "error", message: "second error", package: "pkg", path: "main.typ" },
    ],
  });
  const view = presentCompileDiagnostic(target, emojiOutcome, { display: "inline" });
  const title = target.firstElementChild.getAttribute("title");
  assert.ok(title.length <= maxInlineDiagnosticTextLength);
  assert.match(title, /\[error\]/);
  assert.match(title, /x{50}/);
  assert.doesNotMatch(title, /second error/, "long first diagnostic must consume the 500 character budget");
  assert.ok(view.entryCount <= maxInlineDiagnosticEntries);

  const surrogateTarget = createTarget();
  presentCompileDiagnostic(
    surrogateTarget.target,
    classifyCompileOutcome({
      result: Uint8Array.from([1]),
      diagnostics: [
        { severity: "error", message: "😀".repeat(3000), package: "pkg", path: "main.typ" },
      ],
    }),
    { display: "inline" },
  );
  const surrogateTitle = surrogateTarget.target.firstElementChild.getAttribute("title");
  assert.ok(surrogateTitle.length <= maxInlineDiagnosticTextLength);
  assert.doesNotMatch(surrogateTitle, /[\uD800-\uDBFF]$/, "must not cut a surrogate pair in half");
});

test("inline diagnostics replace an older marker without duplicating nodes", () => {
  const { documentRef, target } = createTarget();
  presentCompileDiagnostic(target, errorOutcome(["first"]), { display: "inline" });
  presentCompileDiagnostic(target, errorOutcome(["second"]), { display: "inline" });
  assert.equal(target.children.length, 1);
  assert.equal(target.children[0].tagName, "SPAN");
  assert.match(target.children[0].getAttribute("title"), /second/);
  assert.doesNotMatch(target.children[0].getAttribute("title"), /first/);
  assert.equal(documentRef.createdTags.includes("div"), false);
});

test("inline warnings append a warning marker instead of a block panel", () => {
  const { documentRef, target } = createTarget();
  const svg = createSvg(documentRef);
  target.replaceChildren(svg);
  presentCompileWarnings(target, warningOutcome(["literal <img> warning"]).diagnostics, {
    display: "inline",
  });
  assert.equal(target.children.length, 2);
  assert.equal(target.firstElementChild, svg);
  assert.equal(
    svg.getAttribute(diagnosticAttribute),
    null,
    "a successful warning must not mark the SVG stale",
  );
  const marker = markerOf(target);
  assertInlineOnly(target, documentRef, marker, inlineWarningDiagnosticValue);
  assert.deepEqual(documentRef.createdTags, ["span"]);
  const title = marker.getAttribute("title");
  assert.match(title, /编译提示/);
  assert.match(title, /literal <img> warning/);
  assert.ok(title.length <= maxInlineDiagnosticTextLength);
});

test("inline warnings with no candidates leave the shadow root untouched", () => {
  const { documentRef, target } = createTarget();
  const svg = createSvg(documentRef);
  target.replaceChildren(svg);
  presentCompileWarnings(target, [], { display: "inline" });
  assert.deepEqual(target.children, [svg]);
  assert.deepEqual(documentRef.createdTags, []);
});

test("block warnings keep the div panel and still require a mounted svg", () => {
  const warnings = warningOutcome(["unused variable"]).diagnostics;
  const empty = createTarget();
  presentCompileWarnings(empty.target, warnings);
  assert.equal(empty.target.children.length, 0);
  assert.deepEqual(empty.documentRef.createdTags, []);

  const { documentRef, target } = createTarget();
  const svg = createSvg(documentRef);
  target.replaceChildren(svg);
  presentCompileWarnings(target, warnings);
  assert.equal(target.children.length, 2);
  assert.equal(target.firstElementChild, svg);
  const panel = target.children[1];
  assert.equal(panel.tagName, "DIV");
  assert.equal(panel.getAttribute(diagnosticAttribute), warningDiagnosticValue);
  assert.equal(
    panel.getAttribute("style"),
    "color: var(--typst-math-warning, var(--b3-theme-warning, #9a6700)); white-space: pre-wrap;",
  );
  assert.deepEqual(documentRef.createdTags, ["div", "div", "div"]);
  assert.match(panel.textContent, /\[warning\] <pkg, main\.typ>: unused variable/);
});

test("inline markers cover infrastructure and missing-result outcomes", () => {
  for (const outcome of [
    classifyCompileOutcome({ result: "not bytes" }),
    classifyCompileOutcome({ diagnostics: [{ severity: "warning", message: "unused" }] }),
  ]) {
    const { documentRef, target } = createTarget();
    const view = presentCompileDiagnostic(target, outcome, { display: "inline" });
    const marker = target.firstElementChild;
    assertInlineOnly(target, documentRef, marker, inlineErrorDiagnosticValue);
    assert.equal(view.stalePreview, false);
    assert.ok(marker.getAttribute("title").length > 0);
    assert.ok(marker.getAttribute("title").length <= maxInlineDiagnosticTextLength);
  }
});
