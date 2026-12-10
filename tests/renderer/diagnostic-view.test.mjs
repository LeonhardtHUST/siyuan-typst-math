import assert from "node:assert/strict";
import test from "node:test";
import {
  diagnosticAttribute,
  maxDiagnosticEntries,
  maxDiagnosticTextLength,
  presentCompileDiagnostic,
  presentCompileWarnings,
  stalePreviewDiagnosticValue,
  warningDiagnosticValue,
} from "../../src/renderer/diagnostic-view.ts";
import { classifyCompileOutcome } from "../../src/renderer/compile-outcome.ts";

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

  get innerHTML() {
    return this.text;
  }

  set innerHTML(value) {
    this.ownerDocument.innerHTMLWrites += 1;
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
    this.innerHTMLWrites = 0;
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
  const svg = new FakeElement(documentRef, "svg");
  svg.setAttribute("data-width", "138");
  svg.setAttribute("data-height", "13");
  svg.setAttribute("width", "12.545em");
  svg.setAttribute("height", "1.182em");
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

test("E1-05: non-fatal diagnostic text coexists with the same current SVG", () => {
  const { documentRef, target } = createTarget();
  const svg = createSvg(documentRef);
  const literal = '<img src="e105-placeholder">';
  target.replaceChildren(svg);
  const warning = classifyCompileOutcome({ result: Uint8Array.of(1), diagnostics: [
    { severity: "warning", message: literal, path: "main.typ", package: "", range: "6:18-6:43" },
  ] }).diagnostics[0];
  presentCompileWarnings(target, [{ ...warning, origin: "user", userRange: "1:17-1:42" }, ...errorOutcome().diagnostics]);
  assert.equal(target.firstElementChild, svg);
  assert.equal(svg.getAttribute(diagnosticAttribute), null, "a successful warning must not mark the SVG stale");
  const [, panel] = target.children;
  assert.equal(panel.getAttribute(diagnosticAttribute), warningDiagnosticValue);
  assert.match(panel.textContent, /\[warning\] <1:17-1:42>/);
  assert.ok(panel.textContent.includes(literal));
  assert.ok(!panel.textContent.includes("[error]"));
  assert.equal(documentRef.innerHTMLWrites, 0);
  assert.deepEqual(documentRef.createdTags, ["div", "div", "div"]);
  assert.ok(panel.children.every((line) => line.children.length === 0));
});

function warningOnlyOutcome() {
  return classifyCompileOutcome({
    diagnostics: [{ severity: "warning", message: "unused variable" }],
  });
}

test("compile error diagnostics become plain text without creating html elements", () => {
  const { documentRef, target } = createTarget();
  const outcome = errorOutcome([
    '<img src=x onerror="alert(1)"><script>alert(2)</script>',
  ]);
  const view = presentCompileDiagnostic(target, outcome);
  assert.equal(view.stalePreview, false);
  assert.equal(view.entryCount, 1);
  assert.equal(documentRef.createdTags.every((tagName) => tagName === "div"), true);
  assert.equal(documentRef.createdTags.includes("img"), false);
  assert.equal(documentRef.createdTags.includes("svg"), false);
  assert.equal(documentRef.createdTags.includes("script"), false);
  assert.equal(documentRef.innerHTMLWrites, 0);
  assert.match(target.textContent, /<img src=x onerror="alert\(1\)"><script>alert\(2\)<\/script>/);
});

test('missing exact Universe package offers an offline recovery action without hiding the compiler diagnostic',()=>{
  const {target,documentRef}=createTarget();
  const message='package not found (searched for @preview/oxifmt:0.2.1)';
  const view=presentCompileDiagnostic(target,errorOutcome([message]));
  assert.equal(view.entryCount,1);
  assert.match(target.textContent,/安装本地归档后重新加载/);
  assert.ok(target.textContent.includes(message));
  assert.equal(documentRef.innerHTMLWrites,0);
  for(const noise of [message+' extra content','package not found (searched for @local/oxifmt:0.2.1)',
    'package not found (searched for @preview/oxifmt:0.*)','file not found (searched for @preview/oxifmt:0.2.1)']){
    presentCompileDiagnostic(target,errorOutcome([noise]));
    assert.doesNotMatch(target.textContent,/安装本地归档/);
  }
});

test("diagnostic panel exposes the outcome status and diagnostic entry count", () => {
  const { target } = createTarget();
  const outcome = errorOutcome(["first error", "second error"]);
  const view = presentCompileDiagnostic(target, outcome);
  const panel = target.firstElementChild;
  assert.equal(panel.getAttribute(diagnosticAttribute), "compile-error");
  assert.equal(view.entryCount, 2);
  assert.equal((panel.textContent.match(/\[error\]/g) ?? []).length, 2, "no count prefix, each error keeps [error]");
  assert.doesNotMatch(panel.textContent, /编译失败/);
  assert.match(panel.textContent, /first error/);
  assert.match(panel.textContent, /second error/);
});

test("a previous root svg is retained and marked as a stale preview", () => {
  const { documentRef, target } = createTarget();
  const svg = createSvg(documentRef);
  target.replaceChildren(svg);
  const view = presentCompileDiagnostic(target, errorOutcome());
  assert.equal(view.stalePreview, true);
  assert.equal(target.firstElementChild, svg);
  assert.equal(svg.getAttribute(diagnosticAttribute), stalePreviewDiagnosticValue);
  assert.equal(svg.getAttribute("data-width"), "138");
  assert.equal(svg.getAttribute("width"), "12.545em");
  assert.equal(target.children.length, 2);
  assert.match(target.textContent, /预览已过期/);
});

test("without a previous svg the diagnostic panel replaces all shadow content", () => {
  const { documentRef, target } = createTarget();
  const previousPanel = new FakeElement(documentRef, "div");
  previousPanel.setAttribute(diagnosticAttribute, "missing-result");
  target.replaceChildren(previousPanel);
  const view = presentCompileDiagnostic(target, errorOutcome());
  assert.equal(view.stalePreview, false);
  assert.equal(target.children.length, 1);
  assert.notEqual(target.firstElementChild, previousPanel);
  assert.equal(target.firstElementChild.getAttribute(diagnosticAttribute), "compile-error");
});

test("repeated compile errors replace the previous panel without duplicate panels", () => {
  const { documentRef, target } = createTarget();
  const svg = createSvg(documentRef);
  target.replaceChildren(svg);
  presentCompileDiagnostic(target, errorOutcome(["first"]));
  presentCompileDiagnostic(target, errorOutcome(["second"]));
  assert.equal(target.children.length, 2);
  const panels = target.children.filter(
    (child) => child.getAttribute(diagnosticAttribute) === "compile-error",
  );
  assert.equal(panels.length, 1);
  assert.match(target.textContent, /second/);
  assert.doesNotMatch(target.textContent, /first/);
});

test("diagnostic text length is bounded across many oversized diagnostics", () => {
  const { target } = createTarget();
  const messages = Array.from({ length: 40 }, (_, index) =>
    `${index}:${"x".repeat(5000)}`,
  );
  const outcome = errorOutcome(messages);
  const view = presentCompileDiagnostic(target, outcome);
  assert.equal(target.textContent.length <= maxDiagnosticTextLength + 64, true, "bounded diagnostics plus the fixed error heading");
  assert.equal(view.textLength <= maxDiagnosticTextLength, true);
  assert.equal(view.entryCount <= maxDiagnosticEntries, true);
});

test("diagnostic panel renders at most the bounded number of diagnostic entries", () => {
  const { target } = createTarget();
  const outcome = errorOutcome(
    Array.from({ length: 12 }, (_, index) => `error ${index}`),
  );
  const view = presentCompileDiagnostic(target, outcome);
  assert.equal(view.entryCount, maxDiagnosticEntries);
  assert.equal(target.firstElementChild.children.length, maxDiagnosticEntries + 1, "one Math Rendering Error heading plus bounded entries");
});

test("infrastructure outcomes display their message as plain text", () => {
  const { target } = createTarget();
  const outcome = classifyCompileOutcome({ result: "not bytes" });
  assert.equal(outcome.status, "infrastructure-error");
  const view = presentCompileDiagnostic(target, outcome);
  const panel = target.firstElementChild;
  assert.equal(view.stalePreview, false);
  assert.equal(panel.getAttribute(diagnosticAttribute), "infrastructure-error");
  assert.match(panel.textContent, /compile result bytes must be a Uint8Array/);
});

test("missing result outcomes display warning diagnostics as plain text", () => {
  const { target } = createTarget();
  const outcome = warningOnlyOutcome();
  assert.equal(outcome.status, "missing-result");
  const view = presentCompileDiagnostic(target, outcome);
  const panel = target.firstElementChild;
  assert.equal(panel.getAttribute(diagnosticAttribute), "missing-result");
  assert.equal(view.entryCount, 1);
  assert.match(panel.textContent, /\[warning\] unused variable/);
});

test("diagnostic headings and entries are built only from div elements", () => {
  const { documentRef, target } = createTarget();
  presentCompileDiagnostic(target, errorOutcome(["one", "two", "three"]));
  assert.equal(documentRef.createdTags.length > 0, true);
  assert.equal(documentRef.createdTags.every((tagName) => tagName === "div"), true);
});

test("fresh svg replacement removes stale markers and diagnostic panels", () => {
  const { documentRef, target } = createTarget();
  const staleSvg = createSvg(documentRef);
  target.replaceChildren(staleSvg);
  presentCompileDiagnostic(target, errorOutcome());
  const freshSvg = new FakeElement(documentRef, "svg");
  target.replaceChildren(freshSvg);
  assert.equal(target.children.length, 1);
  assert.equal(target.firstElementChild, freshSvg);
  assert.equal(freshSvg.getAttribute(diagnosticAttribute), null);
  assert.doesNotMatch(target.textContent, /过期/);
});

test("successful warning render does not create a diagnostic node", () => {
  const { documentRef, target } = createTarget();
  const outcome = classifyCompileOutcome({
    result: Uint8Array.from([1]),
    diagnostics: [{ severity: "warning", message: "kept" }],
  });
  assert.equal(outcome.status, "success");
  const svg = createSvg(documentRef);
  target.replaceChildren(svg);
  assert.equal(target.children.length, 1);
  assert.equal(svg.getAttribute(diagnosticAttribute), null);
  assert.doesNotMatch(target.textContent, /Typst 编译失败/);
});

test("stale svg keeps its layout attributes and the panel reports the status", () => {
  const { documentRef, target } = createTarget();
  const svg = createSvg(documentRef);
  target.replaceChildren(svg);
  const view = presentCompileDiagnostic(target, warningOnlyOutcome());
  assert.equal(view.stalePreview, true);
  assert.equal(target.firstElementChild.getAttribute("data-height"), "13");
  assert.equal(target.firstElementChild.getAttribute("height"), "1.182em");
  assert.equal(target.children[1].getAttribute(diagnosticAttribute), "missing-result");
});

function locatedOutcome(origin, userRange) {
  const outcome = errorOutcome(["user formula error"]);
  return {
    ...outcome,
    diagnostics: outcome.diagnostics.map((diagnostic) => ({
      ...diagnostic,
      origin,
      userRange,
    })),
  };
}

test("user origin diagnostics show the formula-relative position instead of the virtual path", () => {
  const { target } = createTarget();
  const view = presentCompileDiagnostic(target, locatedOutcome("user", "2:3-2:4"));
  assert.equal(view.entryCount, 1);
  assert.match(target.textContent, /\[error\] <2:3-2:4>: user formula error/);
  assert.doesNotMatch(target.textContent, /main\.typ/);
  assert.doesNotMatch(target.textContent, /1:1-1:2/);
});

test("template and unknown origins keep the original virtual path and raw range", () => {
  for (const located of [
    locatedOutcome("template", null),
    locatedOutcome("unknown", null),
    // 防御：origin=user 但没有 userRange 时同样回退到原显示。
    locatedOutcome("user", null),
  ]) {
    const { target } = createTarget();
    presentCompileDiagnostic(target, located);
    assert.match(target.textContent, /<pkg, main\.typ, 1:1-1:2>/);
    assert.doesNotMatch(target.textContent, /用户公式/);
  }
});

