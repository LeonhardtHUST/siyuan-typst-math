import assert from "node:assert/strict";
import test from "node:test";
import {
  clearGhost,
  decideCompileFailure,
  ghostAttribute,
  isGhost,
  markGhost,
  normalizeRenderFailurePolicy,
  renderFailurePolicies,
} from "../../src/renderer/failure-policy.ts";

test("immediate always presents the error, editing or not", () => {
  for (const editing of [false, true]) {
    for (const hasLastGood of [false, true]) {
      assert.deepEqual(decideCompileFailure({ policy: "immediate", editing, hasLastGood }), { action: "immediate" });
    }
  }
});

test("fallback always requests KaTeX, even for explicit Typst", () => {
  for (const editing of [false, true]) {
    assert.deepEqual(decideCompileFailure({ policy: "fallback", editing, hasLastGood: false }), { action: "fallback" });
  }
});

test("ghost keeps the last good rendering only while editing with a real last-good", () => {
  assert.deepEqual(decideCompileFailure({ policy: "ghost", editing: true, hasLastGood: true }), { action: "ghost" });
  assert.deepEqual(decideCompileFailure({ policy: "ghost", editing: true, hasLastGood: false }), { action: "immediate" });
  assert.deepEqual(decideCompileFailure({ policy: "ghost", editing: false, hasLastGood: true }), { action: "immediate" });
  assert.deepEqual(decideCompileFailure({ policy: "ghost", editing: false, hasLastGood: false }), { action: "immediate" });
});

test("unknown policy values fail visible as immediate", () => {
  for (const value of [undefined, null, "", "katex", 1, {}]) {
    assert.equal(normalizeRenderFailurePolicy(value), "immediate");
  }
  for (const policy of renderFailurePolicies) {
    assert.equal(normalizeRenderFailurePolicy(policy), policy);
  }
});

test("ghost attribute helpers are idempotent and null-safe", () => {
  const attributes = new Map();
  const element = {
    setAttribute(name, value) { attributes.set(name, String(value)); },
    getAttribute(name) { return attributes.get(name) ?? null; },
    removeAttribute(name) { attributes.delete(name); },
  };
  markGhost(element);
  markGhost(element);
  assert.equal(isGhost(element), true);
  assert.equal(attributes.get(ghostAttribute), "1");
  clearGhost(element);
  assert.equal(isGhost(element), false);
  markGhost(null);
  clearGhost(undefined);
  assert.equal(isGhost(null), false);
});
