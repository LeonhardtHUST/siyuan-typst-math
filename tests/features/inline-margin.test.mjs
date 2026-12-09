import assert from "node:assert/strict";
import test from "node:test";
import {
  defaultInlineMarginSettings,
  maxInlineMarginPx,
  minInlineMarginPx,
  normalizeInlineMarginSettings,
  resolveInlineMarginPlan,
} from "../../src/features/inline-margin.ts";
import {
  defaultEditorSettings,
  parseEditorSettings,
} from "../../src/features/settings/editor-settings.ts";

/** 设置文件里的一组字段；默认与关闭状态一致。 */
const settings = (overrides = {}) => ({
  inlineMarginEnabled: false,
  inlineMarginLeft: 0,
  inlineMarginRight: 0,
  inlineMarginMode: "adjacent",
  ...overrides,
});

const both = { leftText: true, rightText: true };
const none = { leftText: false, rightText: false };

test("defaults are off with zero margins and the documented 0..64 px bounds", () => {
  assert.deepEqual(defaultInlineMarginSettings, {
    enabled: false,
    left: 0,
    right: 0,
    mode: "adjacent",
  });
  assert.equal(minInlineMarginPx, 0);
  assert.equal(maxInlineMarginPx, 64);
  for (const junk of [undefined, null, "editor", 42, [], { editor: {} }]) {
    assert.deepEqual(normalizeInlineMarginSettings(junk), defaultInlineMarginSettings, `${JSON.stringify(junk)} must normalize to the defaults`);
  }
});

test("enabled only accepts a real boolean true; everything else stays disabled", () => {
  assert.deepEqual(normalizeInlineMarginSettings(settings({ inlineMarginEnabled: true })), {
    enabled: true,
    left: 0,
    right: 0,
    mode: "adjacent",
  });
  for (const junk of ["true", 1, 0, {}, [], null, undefined]) {
    assert.equal(normalizeInlineMarginSettings(settings({ inlineMarginEnabled: junk })).enabled, false, `${String(junk)} must not enable`);
  }
});

test("margin values are truncated into 0..64 and never become NaN/Infinity", () => {
  const left = (value) => normalizeInlineMarginSettings(settings({ inlineMarginLeft: value })).left;
  const right = (value) => normalizeInlineMarginSettings(settings({ inlineMarginRight: value })).right;
  assert.equal(left(0), 0);
  assert.equal(left(1), 1);
  assert.equal(left(64), 64);
  assert.equal(left(65), 64, "above the documented range clamps down");
  assert.equal(left(4096), maxInlineMarginPx);
  assert.equal(left(-1), 0, "negative margins clamp to 0");
  assert.equal(left(-0.5), 0);
  assert.equal(left(12.9), 12, "fractional px truncate to whole pixels");
  assert.equal(left(64.9), 64);
  for (const junk of [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, "12", "8px", true, false, {}, [], null, undefined]) {
    assert.equal(left(junk), 0, `${String(junk)} must fall back to 0`);
    assert.equal(right(junk), 0, `${String(junk)} must fall back to 0`);
  }
  assert.equal(right(32), 32);
});

test("mode falls back to adjacent for anything but the exact 'always' string", () => {
  assert.equal(normalizeInlineMarginSettings(settings({ inlineMarginMode: "always" })).mode, "always");
  assert.equal(normalizeInlineMarginSettings(settings({ inlineMarginMode: "adjacent" })).mode, "adjacent");
  for (const junk of ["ALWAYS", "always ", "both", "", true, 1, {}, undefined, null]) {
    assert.equal(normalizeInlineMarginSettings(settings({ inlineMarginMode: junk })).mode, "adjacent", `${String(junk)} must fall back`);
  }
});

test("normalized output is accepted as input again (normalize is idempotent)", () => {
  const normalized = normalizeInlineMarginSettings(settings({
    inlineMarginEnabled: true,
    inlineMarginLeft: 8,
    inlineMarginRight: 4,
    inlineMarginMode: "always",
  }));
  assert.deepEqual(normalizeInlineMarginSettings(normalized), normalized);
  // 设置字段优先于同名的归一字段，避免两个来源互相覆盖。
  assert.deepEqual(
    normalizeInlineMarginSettings({ ...normalized, inlineMarginLeft: 2 }),
    { ...normalized, left: 2 },
  );
});

test("EditorSettings defaults and parsed values feed the pure logic directly", () => {
  assert.deepEqual(normalizeInlineMarginSettings(defaultEditorSettings), defaultInlineMarginSettings);
  const parsed = parseEditorSettings({
    inlineMarginEnabled: true,
    inlineMarginLeft: 99,
    inlineMarginRight: 4,
    inlineMarginMode: "always",
  }, () => {});
  assert.deepEqual(normalizeInlineMarginSettings(parsed), {
    enabled: true,
    left: 64,
    right: 4,
    mode: "always",
  });
});

test("disabled means no margin on either side, even with configured values and adjacent text", () => {
  assert.deepEqual(resolveInlineMarginPlan(defaultInlineMarginSettings, both), { applyLeft: false, applyRight: false });
  assert.deepEqual(
    resolveInlineMarginPlan(settings({ inlineMarginLeft: 12, inlineMarginRight: 8 }), both),
    { applyLeft: false, applyRight: false },
    "the default disabled flag wins over stored values",
  );
});

test("zero on a side means no margin on that side even when enabled", () => {
  assert.deepEqual(
    resolveInlineMarginPlan(settings({ inlineMarginEnabled: true }), both),
    { applyLeft: false, applyRight: false },
  );
  assert.deepEqual(
    resolveInlineMarginPlan(settings({ inlineMarginEnabled: true, inlineMarginLeft: 8, inlineMarginRight: 0 }), both),
    { applyLeft: true, applyRight: false },
  );
  assert.deepEqual(
    resolveInlineMarginPlan(settings({ inlineMarginEnabled: true, inlineMarginLeft: 0, inlineMarginRight: 8 }), both),
    { applyLeft: false, applyRight: true },
  );
});

test("adjacent applies only to the side that actually touches text, judged independently", () => {
  const adjacent = settings({ inlineMarginEnabled: true, inlineMarginLeft: 8, inlineMarginRight: 6 });
  assert.equal(adjacent.inlineMarginMode, "adjacent");
  assert.deepEqual(resolveInlineMarginPlan(adjacent, both), { applyLeft: true, applyRight: true });
  assert.deepEqual(resolveInlineMarginPlan(adjacent, { leftText: true, rightText: false }), { applyLeft: true, applyRight: false });
  assert.deepEqual(resolveInlineMarginPlan(adjacent, { leftText: false, rightText: true }), { applyLeft: false, applyRight: true });
  assert.deepEqual(resolveInlineMarginPlan(adjacent, none), { applyLeft: false, applyRight: false });
  assert.deepEqual(resolveInlineMarginPlan(adjacent), { applyLeft: false, applyRight: false }, "missing context has no adjacent text");
  assert.deepEqual(resolveInlineMarginPlan(adjacent, null), { applyLeft: false, applyRight: false });
  assert.deepEqual(
    resolveInlineMarginPlan(adjacent, { leftText: 1, rightText: "yes" }),
    { applyLeft: false, applyRight: false },
    "only boolean true counts as adjacent text",
  );
});

test("always applies every side that has a value, ignoring adjacent text", () => {
  const always = settings({
    inlineMarginEnabled: true,
    inlineMarginLeft: 8,
    inlineMarginRight: 6,
    inlineMarginMode: "always",
  });
  assert.deepEqual(resolveInlineMarginPlan(always, none), { applyLeft: true, applyRight: true });
  assert.deepEqual(resolveInlineMarginPlan(always), { applyLeft: true, applyRight: true });
  assert.deepEqual(
    resolveInlineMarginPlan({ ...always, inlineMarginRight: 0 }),
    { applyLeft: true, applyRight: false },
    "the zero side stays untouched",
  );
  assert.deepEqual(
    resolveInlineMarginPlan({ ...always, inlineMarginLeft: 0 }),
    { applyLeft: false, applyRight: true },
  );
  assert.deepEqual(
    resolveInlineMarginPlan({ ...always, inlineMarginEnabled: false }),
    { applyLeft: false, applyRight: false },
    "always still respects the master switch",
  );
});

test("an invalid mode falls back to adjacent instead of silently acting like always", () => {
  const invalid = settings({
    inlineMarginEnabled: true,
    inlineMarginLeft: 8,
    inlineMarginRight: 8,
    inlineMarginMode: "sometimes",
  });
  assert.deepEqual(resolveInlineMarginPlan(invalid, { leftText: true, rightText: false }), { applyLeft: true, applyRight: false });
  assert.deepEqual(resolveInlineMarginPlan(invalid, none), { applyLeft: false, applyRight: false });
});

test("plans accept normalized settings and never mutate frozen inputs", () => {
  const normalized = Object.freeze(normalizeInlineMarginSettings(settings({
    inlineMarginEnabled: true,
    inlineMarginLeft: 8,
    inlineMarginRight: 6,
    inlineMarginMode: "always",
  })));
  assert.deepEqual(resolveInlineMarginPlan(normalized, Object.freeze(none)), { applyLeft: true, applyRight: true });
  assert.deepEqual(normalized, { enabled: true, left: 8, right: 6, mode: "always" });
});

import {
  fullwidthPunctuationBlankSide,
  fullwidthPunctuationBlankSides,
  punctuationAdjacentToFormulaBlank,
} from "../../src/features/inline-margin.ts";

test("fullwidth punctuation table classifies visual blank direction and never inverts it", () => {
  const rightBlank = "，。、；：！？）》」』】";
  const leftBlank = "（《「『【";
  for (const char of rightBlank) {
    assert.equal(fullwidthPunctuationBlankSide(char), "right", `${char} should leave blank on the right`);
    assert.equal(punctuationAdjacentToFormulaBlank(char, "left"), true, `${char} before formula leaves a left gap`);
    assert.equal(punctuationAdjacentToFormulaBlank(char, "right"), false, `${char} after formula must not count as right blank`);
  }
  for (const char of leftBlank) {
    assert.equal(fullwidthPunctuationBlankSide(char), "left", `${char} should leave blank on the left`);
    assert.equal(punctuationAdjacentToFormulaBlank(char, "right"), true, `${char} after formula leaves a right gap`);
    assert.equal(punctuationAdjacentToFormulaBlank(char, "left"), false, `${char} before formula must not count as left blank`);
  }
  for (const char of ["", " ", "\t", "a", "1", "。"]) {
    if (char === "。") continue;
    assert.equal(fullwidthPunctuationBlankSide(char), null);
    assert.equal(punctuationAdjacentToFormulaBlank(char, "left"), false);
    assert.equal(punctuationAdjacentToFormulaBlank(char, "right"), false);
  }
  for (const char of "，。】") assert.equal(fullwidthPunctuationBlankSides.right.includes(char), true);
  for (const char of "（《【") assert.equal(fullwidthPunctuationBlankSides.left.includes(char), true);
});
