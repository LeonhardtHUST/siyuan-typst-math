import assert from "node:assert/strict";
import test from "node:test";
import {
  createFormulaEditorModel,
  editDraft,
  setComposing,
} from "../../src/features/formula-editor/editor.ts";
import { createFormulaEditorDialog } from "../../src/features/formula-editor/dialog.ts";
import { createSnippetPreferenceStore, defaultSnippetPreferences } from "../../src/features/snippets/preferences.ts";
import { t } from "../../src/i18n/index.ts";

/** 极简 DOM 替身：够测结构、事件与状态文案。 */
const createFakeDocument = () => {
  const createElement = (tag) => {
    const element = {
      tagName: tag.toUpperCase(),
      attributes: new Map(),
      listeners: [],
      children: [],
      textContent: "",
      value: "",
      disabled: false,
      parentNode: null,
      setAttribute(name, value) { this.attributes.set(name, String(value)); },
      getAttribute(name) { return this.attributes.get(name) ?? null; },
      removeAttribute(name) { this.attributes.delete(name); },
      append(...nodes) { for (const node of nodes) { node.parentNode = this; this.children.push(node); } },
      removeChild(node) { this.children = this.children.filter((child) => child !== node); node.parentNode = null; return node; },
      focusCalls: 0,
      focus() { this.focusCalls += 1; },
      addEventListener(type, listener) { this.listeners.push({ type, listener }); },
      fire(type, event = {}) { for (const entry of this.listeners) if (entry.type === type) entry.listener(event); },
    };
    return element;
  };
  const body = createElement("body");
  return { document: { createElement, body }, body };
};

const findIn = (root, predicate) => {
  const out = [];
  const visit = (node) => {
    if (node === null || typeof node !== "object") return;
    if (predicate(node)) out.push(node);
    for (const child of node.children ?? []) visit(child);
  };
  visit(root);
  return out;
};

const target = { id: "b1", source: "x + 1", dialect: "typst", display: "block" };

test("对话框结构：标题、输入框、三个按钮都按行内/块级区分", () => {
  const { document } = createFakeDocument();
  const model = createFormulaEditorModel(target);
  const dialog = createFormulaEditorDialog(document, model, {
    onInput() {}, onSave() {}, onCancel() {}, onCopy() {}, onComposition() {},
  });
  dialog.update(model);

  const titles = findIn(dialog.element, (node) => node.getAttribute?.("class") === "typst-formula-editor__title");
  assert.equal(titles[0].textContent, t("dialog.formula.title.block"));
  const input = findIn(dialog.element, (node) => node.getAttribute?.("class") === "typst-formula-editor__input")[0];
  assert.equal(input.value, "x + 1");
  const footer = findIn(dialog.element, (node) => node.getAttribute?.("class") === "typst-formula-editor__footer")[0];
  const labels = findIn(footer, (node) => node.tagName === "BUTTON").map((node) => node.textContent);
  assert.deepEqual(labels, [t("dialog.formula.copy"), t("common.cancel"), t("common.save")]);
});

test("事件：输入、组合、保存、取消、复制都转给回调", () => {
  const { document } = createFakeDocument();
  const calls = [];
  const dialog = createFormulaEditorDialog(document, createFormulaEditorModel(target), {
    onInput: (value) => calls.push(["input", value]),
    onSave: () => calls.push(["save"]),
    onCancel: () => calls.push(["cancel"]),
    onCopy: () => calls.push(["copy"]),
    onComposition: (flag) => calls.push(["composition", flag]),
  });
  const input = findIn(dialog.element, (node) => node.getAttribute?.("class") === "typst-formula-editor__input")[0];
  input.value = "x + 2";
  input.fire("input");
  input.fire("compositionstart");
  input.fire("compositionend");

  const footer = findIn(dialog.element, (node) => node.getAttribute?.("class") === "typst-formula-editor__footer")[0];
  const buttons = findIn(footer, (node) => node.tagName === "BUTTON");
  dialog.update(editDraft(createFormulaEditorModel(target), "x + 2"));
  buttons[2].fire("click");
  buttons[1].fire("click");
  buttons[0].fire("click");

  assert.deepEqual(calls, [
    ["input", "x + 2"],
    ["composition", true],
    ["composition", false],
    ["input", "x + 2"],
    ["save"],
    ["cancel"],
    ["copy"],
  ]);
});

test("状态文案：未修改/已修改/不可保存/提示/保存中/已保存/冲突", () => {
  const { document } = createFakeDocument();
  const dialog = createFormulaEditorDialog(document, createFormulaEditorModel(target), {
    onInput() {}, onSave() {}, onCancel() {}, onCopy() {}, onComposition() {},
  });
  const status = () => findIn(dialog.element, (node) => node.getAttribute?.("class") === "typst-formula-editor__status")[0];

  const model = createFormulaEditorModel(target);
  dialog.update(model);
  assert.equal(status().textContent, t("dialog.formula.status.unchanged"));

  dialog.update(editDraft(model, "x + 2"));
  assert.equal(status().textContent, t("dialog.formula.status.modified"));

  dialog.update({ ...editDraft(model, "x +"), validation: { ok: false, issues: [{ severity: "error", message: "unexpected end" }] } });
  assert.equal(status().textContent, t("dialog.formula.status.cannotSave", { message: "unexpected end" }));

  dialog.update({ ...editDraft(model, "x + 2"), validation: { ok: true, issues: [{ severity: "warning", message: "unused" }] } });
  assert.equal(status().textContent, t("dialog.formula.status.savableWarning", { message: "unused" }));

  dialog.update({ ...editDraft(model, "x + 2"), status: "saving" });
  assert.equal(status().textContent, t("common.saving"));

  dialog.update({ ...editDraft(model, "x + 2"), status: "saved" });
  assert.equal(status().textContent, t("common.saved"));

  dialog.update({ ...editDraft(model, "x + 2"), status: "stale", message: "源已被外部修改" });
  assert.equal(status().textContent, "源已被外部修改", "自定义状态消息原样显示，不再拼接英文");
});

test("按钮禁用态完全来自 buttonState：保存中禁用取消、未修改禁用保存", () => {
  const { document } = createFakeDocument();
  const dialog = createFormulaEditorDialog(document, createFormulaEditorModel(target), {
    onInput() {}, onSave() {}, onCancel() {}, onCopy() {}, onComposition() {},
  });
  const buttons = () => findIn(
    findIn(dialog.element, (node) => node.getAttribute?.("class") === "typst-formula-editor__footer")[0],
    (node) => node.tagName === "BUTTON",
  );
  const [copy, cancel, save] = buttons();

  dialog.update(createFormulaEditorModel(target));
  assert.equal(save.disabled, true, "未修改不可保存");
  assert.equal(cancel.disabled, false);

  dialog.update(editDraft(createFormulaEditorModel(target), "x + 2"));
  assert.equal(save.disabled, false);
  assert.equal(copy.disabled, false);

  dialog.update({ ...editDraft(createFormulaEditorModel(target), "x + 2"), status: "saving" });
  assert.equal(cancel.disabled, true, "保存中不允许取消");
});

test("组合期间状态显示输入中，且不显示为不可保存", () => {
  const { document } = createFakeDocument();
  const dialog = createFormulaEditorDialog(document, createFormulaEditorModel(target), {
    onInput() {}, onSave() {}, onCancel() {}, onCopy() {}, onComposition() {},
  });
  const status = () => findIn(dialog.element, (node) => node.getAttribute?.("class") === "typst-formula-editor__status")[0];
  const composing = setComposing(editDraft(createFormulaEditorModel(target), "中文"), true);
  dialog.update(composing);
  assert.equal(status().textContent, t("dialog.formula.status.composing"));
});

test("destroy 会把对话框从 body 移除", () => {
  const { document, body } = createFakeDocument();
  const dialog = createFormulaEditorDialog(document, createFormulaEditorModel(target), {
    onInput() {}, onSave() {}, onCancel() {}, onCopy() {}, onComposition() {},
  });
  assert.equal(body.children.length, 1);
  dialog.destroy();
  assert.equal(body.children.length, 0);
});

test("键盘：Ctrl/Cmd+Enter 与 Ctrl/Cmd+S 保存，Esc 取消，保存中忽略 Esc", () => {
  const { document } = createFakeDocument();
  const calls = [];
  const dialog = createFormulaEditorDialog(document, createFormulaEditorModel(target), {
    onInput() {},
    onSave: () => calls.push("save"),
    onCancel: () => calls.push("cancel"),
    onCopy() {},
    onComposition() {},
  });
  const input = () => findIn(dialog.element, (node) => node.getAttribute?.("class") === "typst-formula-editor__input")[0];
  const fire = (key, extra = {}) => {
    let prevented = false;
    input().fire("keydown", {
      key,
      ctrlKey: extra.ctrlKey === true,
      metaKey: extra.metaKey === true,
      preventDefault: () => { prevented = true; },
      stopPropagation: () => {},
    });
    return prevented;
  };

  // 未改动时 Ctrl+S 不触发保存（按钮本来就是禁用的）
  dialog.update(createFormulaEditorModel(target));
  assert.equal(fire("s", { ctrlKey: true }), true, "仍应拦截浏览器默认保存");
  assert.deepEqual(calls, [], "未改动不应触发保存");

  // 改动后 Ctrl+S / Cmd+Enter 都触发保存
  dialog.update(editDraft(createFormulaEditorModel(target), "x + 2"));
  fire("s", { ctrlKey: true });
  fire("Enter", { metaKey: true });
  assert.deepEqual(calls, ["save", "save"]);

  // Esc 取消
  fire("Escape");
  assert.deepEqual(calls, ["save", "save", "cancel"]);

  // 保存中：Esc 被忽略
  dialog.update({ ...editDraft(createFormulaEditorModel(target), "x + 2"), status: "saving" });
  fire("Escape");
  assert.deepEqual(calls, ["save", "save", "cancel"], "保存中不应响应取消");
});

test("符号建议：输入前缀出现候选，方向键切换，Enter 按方言插入且只改 token", () => {
  const { document } = createFakeDocument();
  const dialog = createFormulaEditorDialog(document, createFormulaEditorModel({ ...target, dialect: "typst" }), {
    onInput() {}, onSave() {}, onCancel() {}, onCopy() {}, onComposition() {},
  });
  const input = findIn(dialog.element, (node) => node.getAttribute?.("class") === "typst-formula-editor__input")[0];
  const list = () => findIn(dialog.element, (node) => node.getAttribute?.("class") === "typst-formula-editor__suggestions")[0];

  // 输入 "x + alph" → 出现候选
  input.value = "x + alph";
  input.selectionStart = 8;
  input.fire("input");
  assert.ok(dialog.suggestions().length > 0, "应出现候选");
  assert.equal(list().getAttribute("data-suggestions"), String(dialog.suggestions().length));
  assert.equal(dialog.suggestions()[0].entry.id, "symbol:alpha", "alpha 应排第一");

  // Enter 插入
  input.fire("keydown", { key: "Enter", ctrlKey: false, metaKey: false, preventDefault: () => {}, stopPropagation: () => {} });
  assert.equal(input.value, "x + alpha", "只替换 token，前缀保留");
  assert.deepEqual(dialog.suggestions(), [], "插入后候选清空");

  // 输入法组合期间 Enter 不生效
  input.value = "y + beta";
  input.selectionStart = 10;
  input.fire("input");
  const before = input.value;
  input.fire("keydown", { key: "Enter", ctrlKey: false, metaKey: false, isComposing: true, preventDefault: () => {}, stopPropagation: () => {} });
  assert.equal(input.value, before, "组合期间不应插入");
});

test("符号建议：katex 方言插入 LaTeX 文本", () => {
  const { document } = createFakeDocument();
  const dialog = createFormulaEditorDialog(document, createFormulaEditorModel({ ...target, dialect: "katex" }), {
    onInput() {}, onSave() {}, onCancel() {}, onCopy() {}, onComposition() {},
  });
  const input = findIn(dialog.element, (node) => node.getAttribute?.("class") === "typst-formula-editor__input")[0];
  input.value = "\\fr";
  input.selectionStart = 3;
  input.fire("input");
  assert.equal(dialog.suggestions()[0].entry.id, "function:frac");
  input.fire("keydown", { key: "Enter", ctrlKey: false, metaKey: false, preventDefault: () => {}, stopPropagation: () => {} });
  assert.equal(input.value, "\\frac{");
});

test("片段：按钮插入 mat 并选中首个占位符", () => {
  const { document } = createFakeDocument();
  const inserted = [];
  const dialog = createFormulaEditorDialog(document, createFormulaEditorModel({ ...target, dialect: "typst" }), {
    onInput: (value) => inserted.push(value), onSave() {}, onCancel() {}, onCopy() {}, onComposition() {},
  });
  const buttons = findIn(dialog.element, (node) => node.getAttribute?.("data-snippet") !== null && node.getAttribute?.("data-snippet") !== undefined);
  assert.equal(buttons.length, 4, "四个片段按钮");
  assert.deepEqual(buttons.map((b) => b.getAttribute("data-snippet")), ["mat", "casesn", "aligned", "vector"]);

  const input = findIn(dialog.element, (node) => node.getAttribute?.("class") === "typst-formula-editor__input")[0];
  input.value = "x + ";
  input.selectionStart = 4;
  input.selectionEnd = 4;
  buttons[0].fire("click");
  assert.match(input.value, /^x \+ mat\(/, "片段插在光标处");
  assert.equal(inserted.at(-1), input.value, "应通知调用方新内容");
  assert.ok(input.selectionEnd > input.selectionStart, "应选中首个占位符");
});

test("片段：Alt+数字插入对应片段，组合期忽略", () => {
  const { document } = createFakeDocument();
  const dialog = createFormulaEditorDialog(document, createFormulaEditorModel({ ...target, dialect: "katex" }), {
    onInput() {}, onSave() {}, onCancel() {}, onCopy() {}, onComposition() {},
  });
  const input = findIn(dialog.element, (node) => node.getAttribute?.("class") === "typst-formula-editor__input")[0];
  input.value = "";
  input.selectionStart = 0;
  const fire = (extra) => input.fire("keydown", {
    key: "2", ctrlKey: false, metaKey: false, altKey: true,
    preventDefault: () => {}, stopPropagation: () => {}, ...extra,
  });

  fire({});
  assert.match(input.value, /^\\begin\{cases\}/, "Alt+2 → casesn（katex 方言）");
  input.value = "";
  input.selectionStart = input.selectionEnd = 0;
  fire({ key: "™", code: "Digit2", isComposing: true });
  assert.equal(input.value, "", "组合期间不插入");
  fire({ key: "™", code: "Digit2", ctrlKey: true });
  assert.equal(input.value, "", "Ctrl+Alt 不冒充 Option 片段键");
  fire({ key: "™", code: "Digit2" });
  assert.match(input.value, /^\\begin\{cases\}/, "Option+2 may report a non-ASCII key");
});

test("预览诊断：展示消息，点击把选区移到对应区间", () => {
  const { document } = createFakeDocument();
  const dialog = createFormulaEditorDialog(document, createFormulaEditorModel(target), {
    onInput() {}, onSave() {}, onCancel() {}, onCopy() {}, onComposition() {},
  });
  const input = findIn(dialog.element, (node) => node.getAttribute?.("class") === "typst-formula-editor__input")[0];
  input.value = "x + 1";
  input.selectionStart = 0;
  input.selectionEnd = 0;

  dialog.setPreviewDiagnostics([
    { message: "[错误] unknown variable（1:5-1:6）", from: 4, to: 5 },
    { message: "[错误] 第二条", from: 0, to: 1 },
  ]);
  const preview = dialog.preview();
  assert.equal(preview.getAttribute("data-preview-state"), "diagnostics");
  const rows = findIn(preview, (node) => node.getAttribute?.("class") === "typst-formula-editor__diagnostic");
  assert.deepEqual(rows.map((row) => row.textContent), ["[错误] unknown variable（1:5-1:6）", "[错误] 第二条"]);

  rows[0].fire("click");
  assert.deepEqual([input.selectionStart, input.selectionEnd], [4, 5], "点击诊断应选中对应区间");

  dialog.setPreviewDiagnostics([]);
  assert.equal(preview.getAttribute("data-preview-state"), "idle");
  assert.equal(findIn(preview, (node) => node.getAttribute?.("class") === "typst-formula-editor__diagnostic").length, 0);
});

test("括号跳转：Alt+J 把光标移到配对括号上", () => {
  const { document } = createFakeDocument();
  const dialog = createFormulaEditorDialog(document, createFormulaEditorModel(target), {
    onInput() {}, onSave() {}, onCancel() {}, onCopy() {}, onComposition() {},
  });
  const input = findIn(dialog.element, (node) => node.getAttribute?.("class") === "typst-formula-editor__input")[0];
  input.value = "frac(1, 2)";
  input.selectionStart = 5; // 紧跟 "("
  input.selectionEnd = 5;
  input.fire("keydown", { key: "j", altKey: true, ctrlKey: false, metaKey: false, preventDefault: () => {}, stopPropagation: () => {} });
  assert.deepEqual([input.selectionStart, input.selectionEnd], [9, 10], "从左括号跳到右括号");
  input.fire("keydown", { key: "∆", code: "KeyJ", altKey: true, ctrlKey: false, metaKey: false, preventDefault: () => {}, stopPropagation: () => {} });
  assert.deepEqual([input.selectionStart, input.selectionEnd], [4, 5], "Option+J may report a non-ASCII key");

  // 未在任何括号旁：不应改动光标
  input.value = "abc";
  input.selectionStart = 2;
  input.selectionEnd = 2;
  input.fire("keydown", { key: "j", altKey: true, ctrlKey: false, metaKey: false, preventDefault: () => {}, stopPropagation: () => {} });
  assert.deepEqual([input.selectionStart, input.selectionEnd], [2, 2]);
});

test("选区包裹：Ctrl+B 用圆括号包住所选内容并保持选区", () => {
  const { document } = createFakeDocument();
  const inserted = [];
  const dialog = createFormulaEditorDialog(document, createFormulaEditorModel(target), {
    onInput: (value) => inserted.push(value), onSave() {}, onCancel() {}, onCopy() {}, onComposition() {},
  });
  const input = findIn(dialog.element, (node) => node.getAttribute?.("class") === "typst-formula-editor__input")[0];
  input.value = "x + y";
  input.selectionStart = 4;
  input.selectionEnd = 5;
  input.fire("keydown", { key: "b", ctrlKey: true, metaKey: false, preventDefault: () => {}, stopPropagation: () => {} });
  assert.equal(input.value, "x + (y)");
  assert.deepEqual([input.selectionStart, input.selectionEnd], [5, 6], "包裹后仍选中原内容");
  assert.equal(inserted.at(-1), "x + (y)");
});

test("撤销/重做：Ctrl+Z 回退、Ctrl+Shift+Z 前进，选区一起恢复", () => {
  const { document } = createFakeDocument();
  const dialog = createFormulaEditorDialog(document, createFormulaEditorModel(target), {
    onInput() {}, onSave() {}, onCancel() {}, onCopy() {}, onComposition() {},
  });
  const input = findIn(dialog.element, (node) => node.getAttribute?.("class") === "typst-formula-editor__input")[0];
  const fire = (extra) => input.fire("keydown", {
    ctrlKey: true, metaKey: false, altKey: false, shiftKey: false,
    preventDefault: () => {}, stopPropagation: () => {}, ...extra,
  });

  // 初始 "x + 1" → 输入 "x + 12" → 输入 "x + 123"
  input.value = "x + 12";
  input.selectionStart = input.selectionEnd = 6;
  input.fire("input");
  input.value = "x + 123";
  input.selectionStart = input.selectionEnd = 7;
  input.fire("input");

  fire({ key: "z" });
  assert.equal(input.value, "x + 12", "撤销回到上一次输入");
  fire({ key: "z" });
  assert.equal(input.value, "x + 1", "再撤销回到初始内容");
  fire({ key: "z", shiftKey: true });
  assert.equal(input.value, "x + 12", "重做回到下一步");
});

test("撤销：片段插入是一次独立历史点", () => {
  const { document } = createFakeDocument();
  const dialog = createFormulaEditorDialog(document, createFormulaEditorModel({ ...target, dialect: "typst" }), {
    onInput() {}, onSave() {}, onCancel() {}, onCopy() {}, onComposition() {},
  });
  const input = findIn(dialog.element, (node) => node.getAttribute?.("class") === "typst-formula-editor__input")[0];
  const buttons = findIn(dialog.element, (node) => node.getAttribute?.("data-snippet") !== null);
  input.value = "x + ";
  input.selectionStart = input.selectionEnd = 4;
  input.fire("input"); // 记录 "x + " 这个起点，否则撤销会回到打开时的原内容
  buttons[0].fire("click");
  assert.match(input.value, /^x \+ mat\(/);

  input.fire("keydown", { key: "z", ctrlKey: true, metaKey: false, altKey: false, shiftKey: false, preventDefault: () => {}, stopPropagation: () => {} });
  assert.equal(input.value, "x + ", "撤销应整段回退片段插入");
});

test("打开即聚焦输入框，且键盘快捷键在输入框上直接生效", () => {
  const { document } = createFakeDocument();
  const dialog = createFormulaEditorDialog(document, createFormulaEditorModel(target), {
    onInput() {}, onSave() {}, onCancel() {}, onCopy() {}, onComposition() {},
  });
  const input = findIn(dialog.element, (node) => node.getAttribute?.("class") === "typst-formula-editor__input")[0];
  // 真实 DOM 里 focus() 会把 activeElement 设成它；替身记录 focus 调用次数
  assert.ok((input.focusCalls ?? 0) >= 1, "打开时应当调用 focus()");
  assert.equal(dialog.element.getAttribute("data-typst-formula-editor"), "1");
});

test("IME owns provisional text, Escape and shortcuts; commit is one undo step", () => {
  const { document } = createFakeDocument();
  const inputs = [];
  const composition = [];
  let model = createFormulaEditorModel(target);
  let saves = 0, cancels = 0;
  const dialog = createFormulaEditorDialog(document, model, {
    onInput(value) {
      inputs.push(value);
      model = editDraft(model, value);
      dialog.update(model);
    },
    onComposition(active) {
      composition.push(active);
      model = setComposing(model, active);
      if (active) dialog.update(model);
    },
    onSave: () => saves++, onCancel: () => cancels++, onCopy() {},
  });
  const input = findIn(dialog.element, (node) => node.tagName === "TEXTAREA")[0];
  const press = (key, other = {}) => {
    let prevented = false;
    input.fire("keydown", { key, ctrlKey: false, metaKey: false, preventDefault: () => { prevented = true; }, stopPropagation() {}, ...other });
    return prevented;
  };
  input.fire("compositionstart");
  input.value = "zhong";
  input.selectionStart = input.selectionEnd = 5;
  input.fire("input", { isComposing: true });
  dialog.update(model);
  assert.equal(input.value, "zhong", "model updates must not replace provisional IME input");
  assert.equal(press("Escape"), false);
  assert.equal(press("b", { ctrlKey: true }), false);
  assert.equal(press("1", { altKey: true }), false);
  assert.equal(press("Enter", { metaKey: true }), false);
  assert.deepEqual([saves, cancels, inputs.length], [0, 0, 0]);
  input.value = "中文";
  input.selectionStart = input.selectionEnd = 2;
  input.fire("compositionend");
  input.fire("input", { isComposing: false });
  assert.deepEqual(inputs, ["中文"]);
  assert.deepEqual(composition, [true, false]);
  assert.equal(press("Escape", { keyCode: 229 }), false);
  assert.equal(press("z", { ctrlKey: true }), true);
  assert.equal(input.value, "x + 1");
  assert.equal(press("z", { ctrlKey: true, shiftKey: true }), true);
  assert.equal(input.value, "中文");
});

test("diagnostic targets are keyboard buttons and old callbacks cannot jump after replacement", () => {
  const { document } = createFakeDocument();
  const dialog = createFormulaEditorDialog(document, createFormulaEditorModel(target), {
    onInput() {}, onSave() {}, onCancel() {}, onCopy() {}, onComposition() {},
  });
  const input = findIn(dialog.element, (node) => node.tagName === "TEXTAREA")[0];
  dialog.setPreviewDiagnostics([
    { message: "located", from: 4, to: 5 },
    { message: "preamble error", from: 0, to: 0, navigable: false },
    { message: "invalid", from: 0, to: 99 },
  ]);
  const rows = findIn(dialog.preview(), (node) => node.getAttribute?.("class") === "typst-formula-editor__diagnostic");
  assert.deepEqual(rows.map(row => row.tagName), ["BUTTON", "DIV", "DIV"]);
  let prevented = false;
  dialog.element.fire("keydown", { target: rows[0], key: "Enter", preventDefault: () => { prevented = true; } });
  assert.equal(prevented, false);
  rows[0].fire("click");
  assert.deepEqual([input.selectionStart, input.selectionEnd], [4, 5]);
  input.selectionStart = input.selectionEnd = 0;
  dialog.setPreviewStatus("new revision");
  rows[0].fire("click");
  assert.deepEqual([input.selectionStart, input.selectionEnd], [0, 0]);
});

const completionFixture = (options = {}) => {
  const {document} = createFakeDocument();
  const edits = [];
  const dialog = createFormulaEditorDialog(document, createFormulaEditorModel({ ...target, dialect: options.dialect ?? 'typst' }), {
    onInput: value => edits.push(value), onSave() {}, onCancel() {}, onCopy() {}, onComposition() {}, symbolSource: options.symbolSource,
    snippetPreferenceStore: options.snippetPreferenceStore,
  });
  const input = findIn(dialog.element, node => node.tagName === 'TEXTAREA')[0];
  const list = findIn(dialog.element, node => node.getAttribute('role') === 'listbox')[0];
  const type = (value, caret = value.length) => {
    input.value = value;
    input.selectionStart = input.selectionEnd = caret;
    input.fire('input');
  };
  const key = (name, extra = {}) => {
    let prevent = false;
    input.fire('keydown', {key:name, preventDefault:()=>{prevent=true;},stopPropagation(){},...extra});
    return prevent;
  };
  return {dialog, edits, input, list, type, key};
};

test('completion snapshots cannot replace an old source, moved caret, selection or stale DOM row', () => {
  const {input,list,type,key,edits} = completionFixture();
  type('alph + nab', 4);
  const oldRow = list.children[0];
  input.selectionStart = input.selectionEnd = 10;
  assert.equal(key('Enter'), false, 'leave actual newline/navigation to browser when lease is stale');
  assert.equal(input.value,'alph + nab');
  oldRow.fire('click');
  assert.deepEqual(edits,['alph + nab']);
  type('alph');
  const replacedRow = list.children[0];
  type('nabl');
  replacedRow.fire('click');
  assert.equal(input.value,'nabl');
  input.selectionStart = 0;
  assert.equal(key('Tab'), false);
  assert.equal(input.value,'nabl');
});

test('Unicode alias in explicit Typst draft works on KaTeX, preserves neighbors and is one undo step', () => {
  const {input,type,key,list} = completionFixture({dialect:'katex'});
  const original = '\\t{🧪 + 梯度 + y}';
  type(original, 10);
  const first = list.children[0];
  assert.equal(first.getAttribute('id'), input.getAttribute('aria-activedescendant'));
  assert.equal(first.getAttribute('aria-selected'), 'true');
  assert.equal(key('Enter'),true);
  assert.equal(input.value,'\\t{🧪 + nabla + y}');
  assert.equal(input.selectionStart,input.selectionEnd);
  assert.equal(key('z',{ctrlKey:true}),true);
  assert.equal(input.value,original);
  assert.equal(key('y',{ctrlKey:true}),true);
  assert.equal(input.value,'\\t{🧪 + nabla + y}');
});

test('complete tokens and quoted or unrelated variables do not steal Tab; custom literal data remains text', () => {
  const f = completionFixture();
  for (const draft of ['alpha','x','"alph"','// 梯度']) {
    f.type(draft);
    assert.equal(f.list.hidden,true);
    assert.equal(f.key('Tab'),false);
    assert.equal(f.input.value,draft);
  }
  const injected = completionFixture({symbolSource:{entries:[{id:'test:symbol',aliases:['自定义'],typst:'alpha',latex:'\\alpha',signature:'<span>literal</span>'}]}});
  injected.type('自定');
  assert.equal(injected.list.children[0].textContent,'自定义  <span>literal</span>');
  injected.list.children[0].fire('click');
  assert.equal(injected.input.value,'alpha');
});

const snippetControls = (dialog) => {
  const inputs = Object.fromEntries(findIn(dialog.element, n => n.getAttribute('data-snippet-count')).map(n => [n.getAttribute('data-snippet-count'),n]));
  const buttons = Object.fromEntries(findIn(dialog.element, n => n.getAttribute('data-snippet')).map(n => [n.getAttribute('data-snippet'),n]));
  const status = findIn(dialog.element, n => n.getAttribute('class') === 'typst-formula-editor__snippet-status')[0];
  return {inputs,buttons,status};
};
const selected = (input) => input.value.slice(input.selectionStart,input.selectionEnd);

test('matrix picker and native-style input rebase Tab and Shift-Tab; Tab leaves after the last field', () => {
  const f = completionFixture();
  const {inputs,buttons,status} = snippetControls(f.dialog);
  assert.deepEqual(Object.values(inputs).map(n=>n.children.length),[20,20,20]);
  inputs.rows.value='3'; inputs.columns.value='3';
  f.type('x +  + y',4);
  buttons.mat.fire('click');
  assert.equal(f.input.value,'x + mat(11, 12, 13; 21, 22, 23; 31, 32, 33) + y');
  assert.equal(selected(f.input),'11');
  assert.equal(status.textContent,t("dialog.formula.snippet.field",{index:1,total:9}));
  const start=f.input.selectionStart;
  f.input.fire('beforeinput');
  f.type(f.input.value.slice(0,start)+'"漢🧪"'+f.input.value.slice(f.input.selectionEnd),start+5);
  assert.equal(f.key('Tab'),true);
  assert.equal(selected(f.input),'12');
  assert.equal(f.key('Tab',{shiftKey:true}),true);
  assert.equal(selected(f.input),'"漢🧪"');
  for (const s of ['12','13','21','22','23','31','32','33']) {
    assert.equal(f.key('Tab'),true);
    assert.equal(selected(f.input),s);
  }
  assert.equal(f.key('Tab'),true,'final Tab leaves the snippet selection once');
  assert.equal(f.input.value.slice(f.input.selectionStart),' + y');
  assert.equal(status.hidden,true);
  assert.equal(f.key('Tab'),false,'then the browser moves focus normally');
});

test('nested snippet undo and redo restore parent, child, and exact fields without writing documents', () => {
  const f = completionFixture();
  const {inputs,buttons,status} = snippetControls(f.dialog);
  inputs.rows.value='1'; inputs.columns.value='2';
  f.type('');
  buttons.mat.fire('click');
  buttons.vector.fire('click');
  assert.equal(f.input.value,'mat(vec(x, y, z), 12)');
  assert.equal(f.key('Tab'),true);
  assert.equal(selected(f.input),'y');
  assert.equal(f.key('z',{ctrlKey:true}),true);
  assert.equal(f.input.value,'mat(11, 12)');
  assert.equal(selected(f.input),'11');
  assert.equal(f.key('y',{ctrlKey:true}),true);
  assert.equal(selected(f.input),'y');
  assert.equal(f.key('Tab'),true);
  assert.equal(selected(f.input),'z');
  assert.equal(f.key('Tab'),true);
  assert.equal(selected(f.input),'12');
  assert.equal(status.textContent,t("dialog.formula.snippet.field",{index:2,total:2}));
  assert.equal(f.key('z',{ctrlKey:true}),true);
  assert.equal(f.key('z',{ctrlKey:true}),true);
  assert.equal(f.input.value,'');
  assert.equal(status.hidden,true);
});

test('selected cases count uses valid Typst seeds inside an explicit wrapper and ignores IME Tab', () => {
  const f = completionFixture({dialect:'katex'});
  const {inputs,buttons,status}=snippetControls(f.dialog);
  inputs.cases.value='3';
  f.type('\\t{}',3);
  buttons.casesn.fire('click');
  assert.equal(f.input.value,'\\t{cases(v_(1) & c_(1), v_(2) & c_(2), v_(3) & c_(3))}');
  assert.equal(selected(f.input),'v_(1)');
  assert.equal(f.key('Tab',{keyCode:229}),false);
  assert.equal(selected(f.input),'v_(1)');
  assert.equal(f.key('Tab',{shiftKey:true}),false,'first reverse tab does not trap focus');
  assert.equal(status.hidden,true);
});

test('draft preference UI rejects collision, persists labels literally and scopes replacement keys', async () => {
  let value=null,writes=0;
  const store=createSnippetPreferenceStore({
    read:async()=>value===null?{missing:true}:{missing:false,data:value},
    write:async next=>{writes++;value=next;return true;},
  });
  const f=completionFixture({snippetPreferenceStore:store});
  const by=(name,id='1')=>findIn(f.dialog.element,n=>n.getAttribute(name)===id)[0];
  const tick=()=>new Promise(r=>setImmediate(r));
  by('data-snippet-preferences-toggle').fire('click');
  await tick();
  const save=by('data-snippet-preferences-save'), status=by('data-snippet-preferences-status');
  assert.equal(save.disabled,false);
  by('data-snippet-category-for','mat').value='线代 <b>literal</b>';
  by('data-snippet-shortcut-for','mat').value='4';
  save.fire('click');
  await tick();
  assert.equal(status.textContent,t("dialog.formula.snippets.status.duplicateShortcut"));
  assert.equal(writes,0);
  by('data-snippet-shortcut-for','mat').value='7';
  by('data-snippet-shortcut-for','vector').value='';
  save.fire('click');
  await tick();
  assert.equal(status.textContent,t("common.savedAndVerified"));
  assert.equal(writes,1);
  assert.equal(by('data-snippet-category').textContent,'线代 <b>literal</b>');
  assert.equal(by('data-snippet','mat').getAttribute('aria-keyshortcuts'),'Alt+7');
  assert.equal(by('data-snippet','vector').getAttribute('aria-keyshortcuts'),null);
  f.type('');
  assert.equal(f.key('1',{altKey:true}),false);
  assert.equal(f.key('4',{altKey:true}),false);
  assert.equal(f.key('7',{altKey:true,ctrlKey:true}),false);
  assert.equal(f.key('7',{altKey:true,keyCode:229}),false);
  assert.equal(f.key('7',{altKey:true}),true);
  assert.match(f.input.value,/^mat\(/);
  const fresh=completionFixture({snippetPreferenceStore:store});
  await tick();
  assert.equal(snippetControls(fresh.dialog).buttons.mat.getAttribute('title'),'Alt+7');
});

test('preference confirmation deadlines belong only to the open save UI', async (context) => {
  let now = 0, nextId = 0;
  const pending = new Map();
  context.mock.method(globalThis, 'setTimeout', (callback, delay) => {
    const id = ++nextId;
    pending.set(id, {callback, due: now + delay});
    return id;
  });
  const clear = context.mock.method(globalThis, 'clearTimeout', id => pending.delete(id));
  const advance = (ms) => {
    now += ms;
    for (const [id, {callback, due}] of pending) {
      if (due > now) continue;
      pending.delete(id);
      callback();
    }
  };

  const saves = [];
  const store = {
    read: async () => ({ok: true, value: defaultSnippetPreferences()}),
    save: (_baseline, value) => new Promise(resolve => saves.push({value, resolve})),
  };
  const {dialog} = completionFixture({snippetPreferenceStore: store});
  const by = (name, id = '1') => findIn(dialog.element, n => n.getAttribute(name) === id)[0];
  const toggle = by('data-snippet-preferences-toggle');
  const save = by('data-snippet-preferences-save');
  const status = by('data-snippet-preferences-status');
  const category = by('data-snippet-category-for', 'mat');
  const close = findIn(status.parentNode, n => n.textContent === t("dialog.formula.snippets.close"))[0];
  const open = async () => {
    toggle.fire('click');
    await Promise.resolve();
    assert.equal(save.disabled, false);
  };
  const start = (label) => {
    category.value = label;
    save.fire('click');
    assert.equal(save.disabled, true);
    assert.equal(status.textContent, t("common.savingAndChecking"));
    assert.equal(pending.size, 1);
    return pending.entries().next().value;
  };
  const settle = async (index) => {
    const {value, resolve} = saves[index];
    resolve({ok: true, value});
    await Promise.resolve();
  };
  const cleared = () => clear.mock.calls.map(call => call.arguments[0]);

  await open();
  const [oldId, oldTimer] = start('old synthetic category');
  close.fire('click');
  close.fire('click');
  assert.equal(status.parentNode.hidden, true);
  assert.equal(pending.size, 0);
  assert.deepEqual(cleared(), [oldId]);

  await open();
  const [currentId] = start('current synthetic category');
  oldTimer.callback(); // Simulate delivery of a callback queued before close.
  assert.equal(status.textContent, t("common.savingAndChecking"));
  await settle(0);
  assert.equal(status.textContent, t("common.savingAndChecking"));
  assert.equal(category.value, 'current synthetic category');
  assert.equal(save.disabled, true);
  assert.deepEqual([...pending.keys()], [currentId]);
  assert.deepEqual(cleared(), [oldId]);

  advance(7999);
  assert.equal(status.textContent, t("common.savingAndChecking"));
  advance(1);
  assert.equal(status.textContent, t("dialog.formula.snippets.unconfirmed"));
  await settle(1);
  assert.equal(status.textContent, t("common.savedAndVerified"));
  assert.equal(save.disabled, false);

  const [settledId] = start('quick synthetic category');
  await settle(2);
  assert.equal(pending.size, 0);
  assert.deepEqual(cleared(), [oldId, settledId]);
  assert.equal(status.textContent, t("common.savedAndVerified"));

  const [destroyedId, destroyedTimer] = start('destroyed synthetic category');
  dialog.destroy();
  dialog.destroy();
  assert.equal(pending.size, 0);
  assert.deepEqual(cleared(), [oldId, settledId, destroyedId]);
  destroyedTimer.callback();
  assert.equal(status.textContent, t("common.savingAndChecking"));
  await settle(3);
  assert.equal(status.textContent, t("common.savingAndChecking"));
  assert.equal(save.disabled, true);
  assert.deepEqual(cleared(), [oldId, settledId, destroyedId]);
  assert.equal(saves.length, 4, 'one fake save per explicit click, with no lifecycle retries');
});

test("history toggle in the title row mounts the caller panel and closes it without leaving DOM behind", () => {
  const { document } = createFakeDocument();
  const model = createFormulaEditorModel(target);
  let hostSeen = null;
  let calls = 0;
  const dialog = createFormulaEditorDialog(document, model, {
    onInput() {}, onSave() {}, onCancel() {}, onCopy() {}, onComposition() {},
    onHistory(host) {
      calls += 1;
      hostSeen = host;
      const marker = document.createElement("div");
      marker.setAttribute("data-history-panel", "1");
      host.append(marker);
    },
  });
  dialog.update(model);
  const toggle = findIn(dialog.element, (node) => node.getAttribute?.("data-typst-history-toggle") === "1")[0];
  assert.ok(toggle, "the formula editor exposes a history entry in the title row");
  assert.match(toggle.textContent, /历史记录/);

  toggle.fire("click");
  assert.equal(calls, 1);
  assert.ok(hostSeen, "the panel receives a mount point");
  assert.equal(hostSeen.hidden, false);
  assert.ok(findIn(hostSeen, (node) => node.getAttribute?.("data-history-panel") === "1").length === 1);
  assert.match(toggle.textContent, /关闭历史/);

  toggle.fire("click");
  assert.equal(hostSeen.hidden, true, "second click hides the panel");
  assert.equal(findIn(hostSeen, (node) => node.getAttribute?.("data-history-panel") === "1").length, 0);
  assert.match(toggle.textContent, /历史记录/);
  dialog.destroy();
});

test("history fill replaces the draft only on request and can be undone", () => {
  const { document } = createFakeDocument();
  const model = createFormulaEditorModel(target);
  const edits = [];
  let fill;
  const dialog = createFormulaEditorDialog(document, model, {
    onInput(value) { edits.push(value); }, onSave() { assert.fail("unexpected save"); },
    onCancel() {}, onCopy() {}, onComposition() {},
    onHistory(_host, apply) { fill = apply; },
  });
  dialog.update(model);
  const input = findIn(dialog.element, node => node.tagName === "TEXTAREA")[0];
  findIn(dialog.element, node => node.getAttribute?.("data-typst-history-toggle"))[0].fire("click");
  assert.deepEqual(edits, []);
  fill("sqrt(x)");
  assert.equal(input.value, "sqrt(x)");
  fill("stale");
  assert.deepEqual(edits, ["sqrt(x)"]);
  input.fire("keydown", { key: "z", ctrlKey: true, preventDefault() {}, stopPropagation() {} });
  assert.equal(input.value, target.source);
  dialog.destroy();
});

test("dialog bracket editing preserves undo, selection and literal Typst content", () => {
  const { input, type, key, edits } = completionFixture();
  type("frac");
  assert.equal(key("("), true);
  assert.equal(input.value, "frac()");
  assert.equal(input.selectionStart, 5);
  assert.equal(key("Backspace"), true);
  assert.equal(input.value, "frac");
  assert.equal(key("z", { ctrlKey: true }), true);
  assert.equal(input.value, "frac()");
  assert.equal(input.selectionStart, 5);
  const count = edits.length;
  assert.equal(key(")"), true);
  assert.equal(input.selectionStart, 6);
  assert.equal(edits.length, count);
  input.selectionStart = 0;
  assert.equal(key("["), true);
  assert.equal(input.value, "[frac()]");
  assert.deepEqual([input.selectionStart, input.selectionEnd], [1, 7]);
  type('"text"', 3);
  assert.equal(key("("), false);
  type("// test");
  assert.equal(key("["), false);
  type("text");
  assert.equal(key("("), true);
  assert.equal(key(")"), true);
  assert.equal(input.value, "text()");
});

test("草稿换行自动缩进，撤销时恢复括号内原始选区", () => {
  const { document } = createFakeDocument();
  const model = createFormulaEditorModel({ ...target, source: "mat(x)" });
  const changes = [];
  const dialog = createFormulaEditorDialog(document, model, {
    indentOptions: { options: () => ({ mode: "tab", width: 4 }), guides: () => false },
    onInput: value => changes.push(value), onSave() {}, onCancel() {}, onCopy() {}, onComposition() {},
  });
  dialog.update(model);
  const input = findIn(dialog.element, node => node.tagName === "TEXTAREA")[0];
  input.selectionStart = 4;
  input.selectionEnd = 5;
  const press = (key, props = {}) => {
    let prevented = false;
    input.fire("keydown", { key, preventDefault() { prevented = true; }, stopPropagation() {}, ...props });
    return prevented;
  };
  assert.equal(press("Enter", { isComposing: true }), false);
  assert.equal(press("Enter"), true);
  assert.equal(input.value, "mat(\n\t\n)");
  assert.deepEqual([input.selectionStart, input.selectionEnd], [6, 6]);
  assert.equal(press("z", { ctrlKey: true }), true);
  assert.deepEqual(changes, ["mat(\n\t\n)", "mat(x)"]);
  assert.deepEqual([input.selectionStart, input.selectionEnd], [4, 5]);
});

test("Ctrl+Shift+9 removes only the selected outer pair in a formula draft", () => {
  const { document } = createFakeDocument();
  const inserted = [];
  const dialog = createFormulaEditorDialog(document, createFormulaEditorModel(target), {
    onInput: value => inserted.push(value), onSave() {}, onCancel() {}, onCopy() {}, onComposition() {},
  });
  const input = findIn(dialog.element, node => node.getAttribute?.("class") === "typst-formula-editor__input")[0];
  input.value = "2(x+1)";
  input.selectionStart = 1;
  input.selectionEnd = 6;
  input.fire("keydown", { key: "(", code: "Digit9", ctrlKey: true, shiftKey: true, preventDefault() {}, stopPropagation() {} });
  assert.equal(input.value, "2x+1");
  assert.deepEqual([input.selectionStart, input.selectionEnd], [1, 4]);
  assert.deepEqual(inserted, ["2x+1"]);
});
