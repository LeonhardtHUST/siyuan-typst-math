import assert from "node:assert/strict";
import test from "node:test";
import {
  mountSanitizedSvg,
  secureExistingSvg,
  serializePresentedSvg,
  SvgPresentationError,
  svgPresentationMarkerAttribute,
  svgPresentationPolicyVersion,
  validatePresentedSvgGeometry,
} from "../../src/renderer/svg-presentation.ts";

// Chrome exercises native parsing, import, theming and cache replay in
// presentation.browser-verify.mjs. Keep injected adapter failures deterministic.
function root(attributes = {}) {
  const attrs = new Map(Object.entries({
    "data-width": "29.", "data-height": "1.1e1", viewBox: "-5 -2.5 29 11", ...attributes,
  }));
  return {
    tagName: "svg", namespaceURI: "http://www.w3.org/2000/svg",
    getAttribute: key => attrs.get(key) ?? null,
    setAttribute: (key, value) => attrs.set(key, value),
  };
}

function rejects(run, reason, detail) {
  assert.throws(run, error => error instanceof SvgPresentationError &&
    error.reason === reason && (detail === undefined || detail === error.detail));
}

const throws = () => { throw Error("adapter failed"); };
const sanitizer = () => ({ ok: true, element: root() });

test("adapter failures never replace the last trusted preview", () => {
  const previous = root({ [svgPresentationMarkerAttribute]: svgPresentationPolicyVersion });
  const target = {
    firstElementChild: previous,
    ownerDocument: { importNode: node => node },
    replaceChildren(node) { this.firstElementChild = node; },
    set innerHTML(_) { assert.fail("unexpected string mount"); },
  };
  for (const source of ["", null, 123]) {
    rejects(() => mountSanitizedSvg(target, source, { sanitizer }), "sanitize-failed", "empty-svg");
  }
  rejects(() => mountSanitizedSvg(target, "<svg/>"), "sanitize-failed", "dom-parser-unavailable");
  for (const [adapter, reason] of [
    [throws, "sanitize-failed"],
    [() => ({ ok: false, reason: "parse-failed" }), "sanitize-failed"],
    [() => ({ ok: true }), "missing-native-element"],
    [() => ({ ok: true, element: { tagName: "div" } }), "invalid-root"],
    [() => ({ ok: true, element: { ...root(), namespaceURI: null } }), "invalid-root"],
  ]) rejects(() => mountSanitizedSvg(target, "<svg/>", { sanitizer: adapter }), reason);
  rejects(() => mountSanitizedSvg({ ...target, ownerDocument: { importNode: throws } }, "<svg/>", { sanitizer }),
    "import-failed", "adapter failed");
  rejects(() => mountSanitizedSvg({ ...target, replaceChildren: throws }, "<svg/>", { sanitizer }),
    "mount-failed", "adapter failed");
  assert.equal(target.firstElementChild, previous);
  assert.equal(secureExistingSvg(target, { sanitizer: throws }), "trusted");
  mountSanitizedSvg(target, "<svg/>", { sanitizer, policyVersion: "custom-policy" });
  assert.equal(target.firstElementChild.getAttribute(svgPresentationMarkerAttribute), "custom-policy");
  assert.equal(secureExistingSvg(target, { sanitizer: throws }), "cleared");
  assert.equal(target.firstElementChild, undefined);
});

test("cache serialization rejects non-SVG, missing XMLSerializer and broken adapters", () => {
  const node = root();
  rejects(() => serializePresentedSvg({ tagName: "div" }), "invalid-root");
  rejects(() => serializePresentedSvg(node), "dom-unavailable", "XMLSerializer");
  for (const serializeToString of [throws, () => ""]) {
    rejects(() => serializePresentedSvg(node, { serializer: { serializeToString } }), "serialize-failed");
  }
  assert.equal(serializePresentedSvg(node, { serializer: { serializeToString: value => value === node ? "<svg/>" : "" } }), "<svg/>");
});

const invalidPresentationGeometry = [
  ["missing data-width", { "data-width": null }],
  ["non-numeric data-width", { "data-width": "1bad" }],
  ["NaN data-width", { "data-width": "NaN" }],
  ["infinite data-height", { "data-height": "Infinity" }],
  ["zero data-width", { "data-width": "0" }],
  ["negative data-height", { "data-height": "-10" }],
  ["underflowing em size", { "data-width": "1e-323" }],
  ["missing viewBox", { viewBox: null }],
  ["three-component viewBox", { viewBox: "0 0 10" }],
  ["non-numeric viewBox", { viewBox: "0 0 ten 10" }],
  ["zero-width viewBox", { viewBox: "0 0 0 10" }],
  ["negative-height viewBox", { viewBox: "0 0 10 -1" }],
  ["overflowing viewBox right edge", { viewBox: "1e308 0 1e308 10" }],
  ["overflowing viewBox bottom edge", { viewBox: "0 1e308 10 1e308" }],
];

test("invalid imported geometry cannot displace a previously trusted preview", () => {
  const previous = root({ [svgPresentationMarkerAttribute]: svgPresentationPolicyVersion });
  validatePresentedSvgGeometry(previous);
  for (const [label, attrs] of invalidPresentationGeometry) {
    const invalid = root(attrs);
    const target = { firstElementChild: previous, ownerDocument: { importNode: () => invalid },
      replaceChildren() { assert.fail(label); } };
    rejects(() => mountSanitizedSvg(target, "<svg/>", { sanitizer }), "invalid-geometry");
    assert.equal(invalid.getAttribute(svgPresentationMarkerAttribute), svgPresentationPolicyVersion, label);
    assert.equal(secureExistingSvg(target), "trusted", label);
  }
});
