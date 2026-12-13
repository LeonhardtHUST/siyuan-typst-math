import assert from "node:assert/strict";
import test from "node:test";
import { planIndentedNewline } from "../../src/features/editor-indent/newline.ts";
import {
  applyShiftTab,
  applyTab,
  defaultIndentOptions,
  indentColumnsOf,
  indentUnit,
  nextTabStop,
  normalizeIndentOptions,
} from "../../src/features/editor-indent/indent-policy.ts";
import { commitIndentEdit } from "../../src/features/editor-indent/textarea-indent.ts";

const tab = { mode: "tab", width: 4 };
const spaces = (width) => ({ mode: "spaces", width });

/** 把编辑应用到源码，并返回新选区处的文本，方便断言。 */
const applyEdit = (source, edit) => {
  assert.ok(edit, "expected an edit");
  const next = `${source.slice(0, edit.from)}${edit.insert}${source.slice(edit.to)}`;
  assert.ok(edit.selectionFrom >= 0 && edit.selectionTo <= next.length);
  return { next, selected: next.slice(edit.selectionFrom, edit.selectionTo) };
};

test("indent options fall back field by field and clamp the width to 1-8", () => {
  assert.deepEqual(normalizeIndentOptions(undefined), { mode: "tab", width: 4 });
  assert.deepEqual(defaultIndentOptions, { mode: "tab", width: 4 });
  assert.deepEqual(normalizeIndentOptions({ mode: "tabs", width: 2 }), { mode: "tab", width: 2 });
  assert.deepEqual(normalizeIndentOptions({ mode: "spaces" }), { mode: "spaces", width: 4 });
  assert.deepEqual(normalizeIndentOptions({ mode: "spaces", width: 0 }), { mode: "spaces", width: 1 });
  assert.deepEqual(normalizeIndentOptions({ mode: "spaces", width: 99 }), { mode: "spaces", width: 8 });
  assert.deepEqual(normalizeIndentOptions({ mode: "spaces", width: 2.9 }), { mode: "spaces", width: 2 });
  assert.equal(indentUnit(tab), "\t");
  assert.equal(indentUnit(spaces(2)), "  ");
  assert.equal(nextTabStop(0, 4), 4);
  assert.equal(nextTabStop(3, 4), 4);
  assert.equal(nextTabStop(4, 4), 8);
});

test("indentColumnsOf expands tabs to tab stops and stops at the first non-blank character", () => {
  assert.equal(indentColumnsOf("alpha", tab), 0);
  assert.equal(indentColumnsOf("  alpha", tab), 2);
  assert.equal(indentColumnsOf("\talpha", tab), 4);
  assert.equal(indentColumnsOf("\talpha", spaces(2)), 2);
  assert.equal(indentColumnsOf("\t  alpha", tab), 6);
  assert.equal(indentColumnsOf("  \talpha", tab), 4);
  assert.equal(indentColumnsOf("alpha\t", tab), 0);
  assert.equal(indentColumnsOf("\t\t", tab), 8);
});

test("Tab at a caret inserts one indent level and moves the caret after it", () => {
  assert.deepEqual(applyTab("alpha", 5, 5, tab), {
    from: 5, to: 5, insert: "\t", selectionFrom: 6, selectionTo: 6,
  });
  assert.deepEqual(applyTab("alpha", 5, 5, spaces(2)), {
    from: 5, to: 5, insert: "  ", selectionFrom: 7, selectionTo: 7,
  });
  const middle = applyTab("ab\ncd", 3, 3, tab);
  assert.deepEqual(applyEdit("ab\ncd", middle), { next: "ab\n\tcd", selected: "" });
});

test("Tab with a single-line selection replaces the selection like the native tab key", () => {
  const edit = applyTab("x + y", 0, 3, spaces(4));
  assert.deepEqual(edit, { from: 0, to: 3, insert: "    ", selectionFrom: 4, selectionTo: 4 });
  assert.deepEqual(applyEdit("x + y", edit), { next: "     y", selected: "" });
});

test("Tab with a multi-line selection indents every selected line except blank ones", () => {
  const source = "a\n  b\n\nc";
  const edit = applyTab(source, 0, source.length, tab);
  assert.ok(edit);
  assert.deepEqual(applyEdit(source, edit), { next: "\ta\n\t  b\n\n\tc", selected: "\ta\n\t  b\n\n\tc" });
  assert.deepEqual([edit.from, edit.to], [0, source.length]);
  const spacesEdit = applyTab(source, 2, source.length, spaces(2));
  assert.ok(spacesEdit);
  assert.deepEqual(
    [spacesEdit.from, applyEdit(source, spacesEdit).next, spacesEdit.selectionFrom, spacesEdit.selectionTo],
    [2, "a\n    b\n\n  c", 2, 2 + "    b\n\n  c".length],
  );
});

test("a selection ending exactly at the next line start leaves that line alone", () => {
  const edit = applyTab("a\nb\nc", 0, 3, tab);
  assert.ok(edit);
  assert.deepEqual(applyEdit("a\nb\nc", edit), { next: "\ta\n\tb\nc", selected: "\ta\n\tb" });
});

test("Shift+Tab aligns the caret line to the previous indent stop", () => {
  const cases = [
    ["\talpha", "alpha", tab, 0],
    ["    alpha", "alpha", tab, 0],
    ["      alpha", "    alpha", spaces(4), 0],
    ["\t  alpha", "\talpha", tab, 0],
    ["  \talpha", "alpha", tab, 0],
    ["\t\talpha", "\talpha", tab, 0],
    ["  alpha", "alpha", spaces(4), 0],
    ["alpha", null, tab, 0],
    ["", null, tab, 0],
  ];
  for (const [source, expected, options, caret] of cases) {
    const edit = applyShiftTab(source, caret, caret, options);
    if (expected === null) {
      assert.equal(edit, null, source);
      continue;
    }
    const { next, selected } = applyEdit(source, edit);
    assert.equal(next, expected, JSON.stringify(source));
    assert.equal(selected, "", "caret stays collapsed");
  }
});

test("Shift+Tab moves a caret inside the removed indentation to the new indent end", () => {
  const source = "      alpha";
  const edit = applyShiftTab(source, 1, 1, spaces(4));
  assert.deepEqual(applyEdit(source, edit), { next: "    alpha", selected: "" });
  assert.deepEqual([edit.selectionFrom, edit.selectionTo], [1, 1]);
  const inside = applyShiftTab(source, 5, 5, spaces(4));
  assert.deepEqual([inside.selectionFrom, inside.selectionTo], [4, 4]);
  const after = applyShiftTab(source, 7, 7, spaces(4));
  assert.deepEqual([after.selectionFrom, after.selectionTo], [5, 5]);
});

test("Shift+Tab keeps a single-line selection on the same text shifted by the removed indent", () => {
  const edit = applyShiftTab("\t  alpha", 3, 8, tab);
  assert.deepEqual(applyEdit("\t  alpha", edit), { next: "\talpha", selected: "alpha" });
  assert.deepEqual([edit.selectionFrom, edit.selectionTo], [1, 6]);
});

test("Shift+Tab with a multi-line selection dedents every selected line that has indentation", () => {
  const source = "\ta\n\t\tb\n\nc\n    d";
  const edit = applyShiftTab(source, 0, source.length, tab);
  assert.ok(edit);
  const { next, selected } = applyEdit(source, edit);
  assert.equal(next, "a\n\tb\n\nc\nd");
  assert.equal(selected, next);
  const untouched = applyShiftTab("a\nb", 0, 3, tab);
  assert.equal(untouched, null);
  const partial = applyShiftTab("a\n\tb", 0, 3, tab);
  assert.ok(partial);
  assert.equal(applyEdit("a\n\tb", partial).next, "a\nb");
});

test("out-of-range, reversed and non-numeric selections never produce out-of-bounds edits", () => {
  const source = "a\n\tb";
  for (const [from, to] of [[-5, 99], [99, -5], [NaN, 1], [1, Infinity], [undefined, null], [3.9, 1.2]]) {
    for (const apply of [applyTab, applyShiftTab]) {
      const edit = apply(source, from, to, tab);
      if (edit === null) continue;
      assert.ok(edit.from >= 0 && edit.from <= edit.to && edit.to <= source.length);
      assert.ok(edit.selectionFrom >= 0 && edit.selectionFrom <= edit.selectionTo);
      applyEdit(source, edit);
    }
  }
  assert.equal(applyTab(42, 0, 0, tab), null);
  assert.equal(applyShiftTab(null, 0, 0, tab), null);
  assert.equal(applyTab("a", 0, 0, null).insert, "\t");
});

test("randomized Tab / Shift+Tab round trips keep offsets inside the result", () => {
  let seed = 20261208;
  const random = () => {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff;
    return seed / 0x7fffffff;
  };
  const options = [tab, spaces(2), spaces(4), spaces(8)];
  for (let round = 0; round < 400; round += 1) {
    const lines = [];
    const count = 1 + Math.floor(random() * 4);
    for (let line = 0; line < count; line += 1) {
      const indent = "\t ".repeat(Math.floor(random() * 3));
      lines.push(`${indent}${random() < 0.2 ? "" : "x"}`);
    }
    const source = lines.join("\n");
    const from = Math.floor(random() * (source.length + 1));
    const to = Math.floor(random() * (source.length + 1));
    const pick = options[Math.floor(random() * options.length)];
    const tabbed = applyTab(source, from, to, pick);
    if (tabbed !== null) {
      // A single-line selection is replaced by the unit; multi-line edits never shrink.
      const { next } = applyEdit(source, tabbed);
      if (/\n./.test(source.slice(tabbed.from, tabbed.to))) {
        assert.ok(next.length >= source.length);
      }
      const back = applyShiftTab(next, tabbed.selectionFrom, tabbed.selectionTo, pick);
      if (back !== null) applyEdit(next, back);
    }
    const dedented = applyShiftTab(source, from, to, pick);
    if (dedented !== null) {
      const { next } = applyEdit(source, dedented);
      assert.ok(next.length <= source.length);
    }
  }
});

test("commitIndentEdit writes the value, selection, focus and one bubbling input event", () => {
  const events = [];
  let dispatched = 0;
  class FakeEvent {
    constructor(type, init) {
      this.type = type;
      this.bubbles = init?.bubbles ?? false;
    }
  }
  const doc = { defaultView: { Event: FakeEvent }, listeners: [] };
  const textarea = {
    ownerDocument: doc,
    value: "alpha",
    selectionStart: 5,
    selectionEnd: 5,
    focusCalls: 0,
    focus() {
      this.focusCalls += 1;
    },
    setSelectionRange(from, to) {
      this.selectionStart = from;
      this.selectionEnd = to;
    },
    dispatchEvent(event) {
      dispatched += 1;
      events.push(event);
    },
  };
  assert.equal(commitIndentEdit(textarea, { from: 5, to: 5, insert: "  ", selectionFrom: 7, selectionTo: 7 }), true);
  assert.equal(textarea.value, "alpha  ");
  assert.deepEqual([textarea.selectionStart, textarea.selectionEnd, textarea.focusCalls], [7, 7, 1]);
  assert.equal(dispatched, 1);
  assert.equal(events[0].type, "input");
  assert.equal(events[0].bubbles, true);
  assert.equal(commitIndentEdit(textarea, { from: 99, to: 100, insert: "", selectionFrom: 0, selectionTo: 0 }), false);
  assert.equal(textarea.value, "alpha  ");
});

test("换行保留原有缩进，在左括号后按设定加深一级，匹配的右括号独占一行", () => {
  for (const [before, after, options, expected, dialect = "typst"] of [
    ["a\n \tx", "y", spaces(2), "\n \t|"],
    ["    ", "x", tab, "\n    |"],
    ["\tmat(", ")", spaces(2), "\n\t  |\n\t"],
    ["\\t{", "}", tab, "\n\t|\n"],
    ["  [", "x]", tab, "\n  \t|"],
    ["#let x = {", "", spaces(3), "\n   |"],
    ["  // (", ")", tab, "\n  |"],
    ['  "(', ')"', tab, "\n  |"],
    ["  \\{", "}", tab, "\n  |"],
    ["  % (", ")", tab, "\n  |", "katex"],
  ]) {
    const source = before + "old" + after;
    const edit = planIndentedNewline(source, before.length, before.length + 3, options, dialect);
    assert.equal(applyEdit(source, edit).next, before + expected.replace("|", "") + after);
    assert.equal(edit.selectionFrom, before.length + expected.indexOf("|"));
    assert.equal(edit.selectionTo, edit.selectionFrom);
  }
  assert.equal(planIndentedNewline("x", 1, 1, tab, "typst"), null);
  assert.equal(planIndentedNewline("  x", 0, 0, tab, "typst"), null);
});
