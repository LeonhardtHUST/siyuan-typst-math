import assert from "node:assert/strict";
import test from "node:test";
import { beautifyMath, checkMath, installCorrection, isMathText } from "../src/editor/correction.ts";

function fixture(value, start, end = start) {
  const box = Object.assign(new EventTarget(), {
    ownerDocument: {},
    value, selectionStart: start, selectionEnd: end, selectionDirection: "backward",
    setSelectionRange(a, b, direction = "none") {
      this.selectionStart = a;
      this.selectionEnd = b;
      this.selectionDirection = direction;
    },
    setRangeText(text, a, b) {
      this.value = this.value.slice(0, a) + text + this.value.slice(b);
      this.setSelectionRange(a + text.length, a + text.length);
    },
  });
  const settings = { autoCorrect: true, repeatUndo: true };
  const dispose = installCorrection(box, () => settings);
  const dispatch = (type, init = {}, cancelable = false) =>
    box.dispatchEvent(Object.assign(new Event(type, { cancelable }), init));
  const type = (data, inputType = "insertText", cancelable = true) => {
    const props = { inputType, data };
    if (dispatch("beforeinput", props, cancelable)) {
      box.setRangeText(data, box.selectionStart, box.selectionEnd);
      dispatch("input", props);
    }
  };
  return { box, settings, dispatch, type, dispose };
}

test("full-width keys use the original selection and a single undoable insertion", () => {
  const { box, type } = fixture("x+y=z", 0, 3);
  const edits = [];
  box.ownerDocument.activeElement = box;
  box.ownerDocument.execCommand = (command, _, text) => {
    assert.equal(command, "insertText");
    edits.push(text);
    type(text);
    return true;
  };
  type("（");
  assert.equal(box.value, "(x+y)=z");
  assert.deepEqual([box.selectionStart, box.selectionEnd, box.selectionDirection], [1, 4, "backward"]);
  type("（");
  assert.equal(box.value, "（x+y）=z");
  assert.deepEqual(edits, ["(x+y)", "（x+y）"]);
});

test("repeat only reverts the same symbol at the same location", () => {
  const { box, type, settings, dispose } = fixture("x", 1);
  type("，");
  type("，");
  assert.equal(box.value, "x，");
  type("。");
  box.setSelectionRange(0, 0);
  type("。");
  assert.equal(box.value, ".x，.");
  settings.repeatUndo = false;
  type("＋");
  type("＋");
  assert.equal(box.value, ".++x，.");
  settings.autoCorrect = false;
  type("，");
  settings.autoCorrect = true;
  type("！", "insertFromPaste");
  type("新词。");
  dispose();
  type("；");
  assert.equal(box.value, ".++，！新词。；x，.");
});

test("composition commits are checked against the pre-composition selection", () => {
  const { box, dispatch, type } = fixture("x+𝛼", 2, 4);
  const commit = () => {
    dispatch("compositionstart");
    type("【", "insertCompositionText", false);
    assert.ok(box.value.includes("【"));
    dispatch("compositionend", { data: "【" });
  };
  commit();
  assert.equal(box.value, "x+[𝛼]");
  commit();
  assert.equal(box.value, "x+【𝛼】");
  dispatch("compositionstart");
  box.value = "external changes！";
  dispatch("compositionend", { data: "！" });
  assert.equal(box.value, "external changes！");
});

test("non-cancellable text input is corrected before the original input bubbles", () => {
  const { box, type } = fixture("ab", 0, 2);
  const observed = [];
  box.addEventListener("input", () => observed.push(box.value));
  type("（", "insertText", false);
  type("（", "insertText", false);
  assert.deepEqual(observed, ["(ab)", "（ab）"]);
});

test("quoted text, markup, comments, code and escapes stay literal in all helpers", () => {
  for (const source of [
    '"a+（b"', '"a\\"+（b"', '"unfinished（', '#text[甲乙（丙]',
    '#text(fill: rgb("a+b"))[（x+y [z+1]]', '#text[abc（', '#[（]',
    '// a+b（', '/* /* text */ a+b（ */', '\\（', '`x+y（`',
  ]) {
    const at = source.indexOf("（");
    assert.equal(isMathText(source, at), true, source);
    const { box, type } = fixture(source, at);
    type("，");
    assert.equal(box.value, source.slice(0, at) + "，" + source.slice(at), source);
    assert.equal(checkMath(source).some(issue => issue.fix === "("), false, source);
    assert.equal(beautifyMath(source, { spaces: true, lines: true }), source);
  }
  assert.equal(isMathText('"a"+x', 3), false);
  assert.equal(isMathText("#text[内容]+x", 9), false);
  const { box, type } = fixture('"abc"', 1, 4);
  type("（");
  assert.equal(box.value, '"（"');
});

test("diagnostic fixes use UTF-16 offsets, respect escapes, and report three levels", () => {
  const source = "𝛼+（x+\\infty+{y)";
  assert.deepEqual(checkMath(source).map(({ start, end, severity, fix }) =>
    [source.slice(start, end), severity, fix]), [
    ["（", "info", "("], ["\\infty", "warning", "infinity"], [")", "error", "}"],
  ]);
  assert.equal(checkMath("x^")[0].fix, "");
  assert.equal(checkMath('x+"abc')[0].fix, '"abc"');
  assert.deepEqual(checkMath('mat(1,2;3,4) + \\( + "}" // [\n'), []);
  assert.equal(checkMath("(".repeat(500)).length, 100);
});

test("formatting is idempotent and rules operate independently", () => {
  const source = 'mat(x+y, -y;1,2) \\  z<=2+foo(a\\,b) // 1+2';
  const spaced = 'mat(x + y, -y; 1, 2) \\  z <= 2 + foo(a\\,b) // 1+2';
  for (const spaces of [false, true]) for (const lines of [false, true]) {
    const result = beautifyMath(source, { spaces, lines });
    const expected = spaces ? spaced : source;
    assert.equal(result, lines ? expected.replace("\\  ", "\\\n") : expected);
    assert.equal(beautifyMath(result, { spaces, lines }), result);
  }
});

test("formatting keeps exponents, explicit line breaks and alignment points intact", () => {
  assert.equal(beautifyMath('x&=1e-3 \\ , y&=2', { lines: false, spaces: true }), 'x&= 1e-3 \\ , y&= 2');
  const source = '#text[#text("]") 1+2（]';
  assert.equal(isMathText(source, source.indexOf("（")), true);
  assert.equal(beautifyMath(source, { lines: true, spaces: true }), source);
});

test("opening a text literal through correction still permits repeat-to-revert", () => {
  const { box, type } = fixture("", 0);
  type("“");
  assert.equal(box.value, '"');
  type("“");
  assert.equal(box.value, "“");
});

test("Chromium may deliver insertText from execCommand after beforeinput returns", () => {
  const { box, type, dispatch } = fixture("xy", 0, 2);
  box.ownerDocument.activeElement = box;
  box.ownerDocument.execCommand = (_, __, text) => {
    box.setRangeText(text, box.selectionStart, box.selectionEnd);
    return true;
  };
  type("（");
  dispatch("input", { inputType: "insertText", data: "(xy)" });
  type("（");
  assert.equal(box.value, "（xy）");
});
