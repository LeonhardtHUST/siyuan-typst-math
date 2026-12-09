/**
 * WP-C R2：`$$` / `￥￥` 快捷建式的触发矩阵与创建路径。
 *
 * 不引入 jsdom：下面用最小 DOM 替身（节点/属性/Range/Selection/事件派发）跑真实
 * installer 的 document 捕获监听，断言宿主替身的调用参数与 DOM 改动。
 */
import assert from "node:assert/strict";
import test from "node:test";
import { installEditorInput } from "../../src/features/editor-input/installer.ts";

// ---------------------------------------------------------------------------
// 最小 DOM 替身
// ---------------------------------------------------------------------------

class FakeEvent {
  constructor(type, init = {}) {
    this.type = type;
    this.bubbles = init.bubbles !== false;
    this.cancelable = init.cancelable !== false;
    this.defaultPrevented = false;
    this.target = null;
    this.currentTarget = null;
    this.propagationStopped = false;
    this.immediatePropagationStopped = false;
    for (const [key, value] of Object.entries(init)) this[key] = value;
    this.type = type;
  }

  preventDefault() {
    this.defaultPrevented = true;
  }

  stopPropagation() {
    this.propagationStopped = true;
  }

  stopImmediatePropagation() {
    this.propagationStopped = true;
    this.immediatePropagationStopped = true;
  }
}

class FakeKeyboardEvent extends FakeEvent {}
class FakeInputEvent extends FakeEvent {}

class FakeNode {
  constructor(ownerDocument, nodeType, tagName = "") {
    this.ownerDocument = ownerDocument;
    this.nodeType = nodeType;
    this.tagName = tagName;
    this.parentNode = null;
    this.childNodes = [];
    this.listeners = [];
    this.attributes = new Map();
  }

  get parentElement() {
    return this.parentNode && this.parentNode.nodeType === 1 ? this.parentNode : null;
  }

  get firstChild() {
    return this.childNodes[0] ?? null;
  }

  get nextSibling() {
    if (!this.parentNode) return null;
    const index = this.parentNode.childNodes.indexOf(this);
    return index < 0 ? null : this.parentNode.childNodes[index + 1] ?? null;
  }

  get previousSibling() {
    if (!this.parentNode) return null;
    const index = this.parentNode.childNodes.indexOf(this);
    return index <= 0 ? null : this.parentNode.childNodes[index - 1] ?? null;
  }

  get isConnected() {
    let current = this;
    while (current) {
      if (current.nodeType === 9) return true;
      current = current.parentNode;
    }
    return false;
  }

  appendChild(node) {
    if (node.parentNode) node.parentNode.removeChild(node);
    node.parentNode = this;
    this.childNodes.push(node);
    return node;
  }

  insertBefore(node, reference) {
    if (node.parentNode) node.parentNode.removeChild(node);
    node.parentNode = this;
    const index = reference ? this.childNodes.indexOf(reference) : -1;
    if (index < 0) this.childNodes.push(node);
    else this.childNodes.splice(index, 0, node);
    return node;
  }

  removeChild(node) {
    const index = this.childNodes.indexOf(node);
    if (index < 0) throw new Error("removeChild: not a child");
    this.childNodes.splice(index, 1);
    node.parentNode = null;
    return node;
  }

  remove() {
    if (this.parentNode) this.parentNode.removeChild(this);
  }

  contains(node) {
    let current = node;
    while (current) {
      if (current === this) return true;
      current = current.parentNode;
    }
    return false;
  }

  get textContent() {
    return this.childNodes.map((child) => child.textContent).join("");
  }

  set textContent(value) {
    this.childNodes = [];
    if (value !== "" && value !== null && value !== undefined) {
      this.appendChild(new FakeText(this.ownerDocument, String(value)));
    }
  }

  setAttribute(name, value) {
    this.attributes.set(name, String(value));
  }

  getAttribute(name) {
    return this.attributes.has(name) ? this.attributes.get(name) : null;
  }

  hasAttribute(name) {
    return this.attributes.has(name);
  }

  removeAttribute(name) {
    this.attributes.delete(name);
  }

  addEventListener(type, listener, options = false) {
    const capture = typeof options === "boolean" ? options : options?.capture === true;
    this.listeners.push({ type, listener, capture });
  }

  removeEventListener(type, listener, options = false) {
    const capture = typeof options === "boolean" ? options : options?.capture === true;
    const index = this.listeners.findIndex(
      (record) => record.type === type && record.listener === listener && record.capture === capture,
    );
    if (index >= 0) this.listeners.splice(index, 1);
  }

  listenerCount(type) {
    return this.listeners.filter((record) => record.type === type).length;
  }

  dispatchEvent(event) {
    return dispatchEvent(this, event);
  }

  getBoundingClientRect() {
    return { top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0 };
  }
}

class FakeText extends FakeNode {
  constructor(ownerDocument, data) {
    super(ownerDocument, 3, "#text");
    this.data = data;
  }

  get textContent() {
    return this.data;
  }

  set textContent(value) {
    this.data = String(value);
  }

  insertData(offset, text) {
    this.data = `${this.data.slice(0, offset)}${text}${this.data.slice(offset)}`;
  }
}

class FakeElement extends FakeNode {
  constructor(ownerDocument, tagName) {
    super(ownerDocument, 1, String(tagName).toUpperCase());
  }
}

class FakeTextarea extends FakeElement {
  constructor(ownerDocument) {
    super(ownerDocument, "TEXTAREA");
    this.value = "";
    this.selectionStart = 0;
    this.selectionEnd = 0;
    this.readOnly = false;
    this.disabled = false;
    this.focusCalls = 0;
  }

  setSelectionRange(start, end) {
    this.selectionStart = start;
    this.selectionEnd = end;
  }

  focus() {
    this.focusCalls += 1;
  }
}

class FakeRange {
  constructor(ownerDocument) {
    this.ownerDocument = ownerDocument;
    this.startContainer = null;
    this.startOffset = 0;
    this.endContainer = null;
    this.endOffset = 0;
  }

  get collapsed() {
    return this.startContainer === this.endContainer && this.startOffset === this.endOffset;
  }

  setStart(node, offset) {
    this.startContainer = node;
    this.startOffset = offset;
  }

  setEnd(node, offset) {
    this.endContainer = node;
    this.endOffset = offset;
  }

  collapse(toStart = true) {
    if (toStart) {
      this.endContainer = this.startContainer;
      this.endOffset = this.startOffset;
    } else {
      this.startContainer = this.endContainer;
      this.startOffset = this.endOffset;
    }
  }

  deleteContents() {
    if (this.startContainer !== this.endContainer || this.startContainer.nodeType !== 3) {
      throw new Error("FakeRange.deleteContents: only same text node is supported");
    }
    const text = this.startContainer;
    text.data = `${text.data.slice(0, this.startOffset)}${text.data.slice(this.endOffset)}`;
    this.endContainer = text;
    this.endOffset = this.startOffset;
  }

  insertNode(node) {
    const container = this.startContainer;
    if (container.nodeType === 3) {
      container.parentNode.insertBefore(node, container.nextSibling);
      return;
    }
    container.appendChild(node);
  }

  getBoundingClientRect() {
    return { top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0 };
  }
}

class FakeSelection {
  constructor(ownerDocument) {
    this.ownerDocument = ownerDocument;
    this.ranges = [];
  }

  get rangeCount() {
    return this.ranges.length;
  }

  getRangeAt(index) {
    return this.ranges[index] ?? null;
  }

  removeAllRanges() {
    this.ranges = [];
  }

  addRange(range) {
    this.ranges.push(range);
  }
}

function dispatchEvent(target, event) {
  if (!(event instanceof FakeEvent)) {
    event = new FakeEvent(event?.type ?? "event", event ?? {});
  }
  event.target = target;
  const path = [];
  let current = target;
  while (current) {
    path.push(current);
    current = current.parentNode;
  }
  const invoke = (node, capture) => {
    for (const record of node.listeners) {
      if (record.type !== event.type || record.capture !== capture) continue;
      if (event.immediatePropagationStopped) return;
      event.currentTarget = node;
      record.listener.call(node, event);
    }
  };
  for (let index = path.length - 1; index >= 0; index -= 1) {
    invoke(path[index], true);
    if (event.propagationStopped) break;
  }
  if (!event.propagationStopped) {
    for (let index = 0; index < path.length; index += 1) {
      invoke(path[index], false);
      if (event.propagationStopped) break;
    }
  }
  return !event.defaultPrevented;
}

class FakeDocument extends FakeNode {
  constructor() {
    super(null, 9, "#document");
    this.isDocument = true;
    this.ownerDocument = null;
    this.body = new FakeElement(this, "body");
    this.body.parentNode = this;
    this.selection = new FakeSelection(this);
    this.activeElement = null;
    this.inputEvents = [];
    this.defaultView = {
      getSelection: () => this.selection,
      KeyboardEvent: FakeKeyboardEvent,
      InputEvent: FakeInputEvent,
      Event: FakeEvent,
    };
  }

  createElement(tag) {
    const name = String(tag).toUpperCase();
    if (name === "TEXTAREA") return new FakeTextarea(this);
    return new FakeElement(this, name);
  }

  createTextNode(text) {
    return new FakeText(this, String(text));
  }

  createRange() {
    return new FakeRange(this);
  }

  getSelection() {
    return this.selection;
  }
}

// ---------------------------------------------------------------------------
// 宿主替身
// ---------------------------------------------------------------------------

const placeCaret = (doc, node, offset) => {
  const range = new FakeRange(doc);
  range.setStart(node, offset);
  range.setEnd(node, offset);
  doc.selection.removeAllRanges();
  doc.selection.addRange(range);
  return range;
};

const createHost = (options = {}) => {
  const {
    api = "full",
    undo = true,
    convertBlock = false,
    text = "abc",
  } = options;
  const doc = new FakeDocument();
  const root = doc.createElement("div");
  root.setAttribute("class", "protyle-wysiwyg");
  root.setAttribute("contenteditable", "true");
  doc.body.appendChild(root);
  const block = doc.createElement("div");
  block.setAttribute("data-node-id", "block-1");
  block.setAttribute("data-type", "NodeParagraph");
  root.appendChild(block);
  const textNode = doc.createTextNode(text);
  block.appendChild(textNode);
  placeCaret(doc, textNode, textNode.data.length);

  const panel = doc.createElement("div");
  panel.setAttribute("class", "protyle-util");
  doc.body.appendChild(panel);
  const textarea = doc.createElement("textarea");
  panel.appendChild(textarea);

  const calls = [];
  const openListeners = [];
  const undoCalls = [];
  const toolbar = { range: null, subElement: panel };
  if (api === "full" || api === "set-inline-mark-only") {
    toolbar.setInlineMark = function setInlineMark(protyle, type, action, markOptions) {
      calls.push({ protyle, type, action, options: markOptions, range: this.range });
      if (api !== "full") return;
      const span = doc.createElement("span");
      span.setAttribute("data-type", "inline-math");
      span.setAttribute("data-subtype", "math");
      const range = this.range;
      const container = range?.startContainer ?? null;
      if (container !== null && container.nodeType === 3) {
        container.parentNode.insertBefore(span, container.nextSibling);
      } else if (container !== null) {
        container.appendChild(span);
      }
      for (const listener of [...openListeners]) {
        listener({ protyle, renderElement: span, blockElement: block, toolbar: this });
      }
    };
  }
  if (api === "range-readonly") {
    Object.defineProperty(toolbar, "range", { value: null, writable: false, configurable: true });
    toolbar.setInlineMark = function setInlineMark(protyle, type, action, markOptions) {
      calls.push({ protyle, type, action, options: markOptions, range: this.range });
    };
  }
  const protyle = { toolbar, wysiwyg: { element: root }, disabled: false };
  if (undo) {
    protyle.undo = {
      undo(target) {
        undoCalls.push(target);
      },
    };
  }

  if (convertBlock) {
    root.addEventListener("input", (event) => {
      if (event.inputType !== "insertText") return;
      const blockText = block.textContent.replace(/[\u200b\u200c\u200d\u2060\ufeff]/g, "");
      if (blockText !== "￥￥" && blockText !== "$$") return;
      const mathBlock = doc.createElement("div");
      mathBlock.setAttribute("data-type", "NodeMathBlock");
      mathBlock.setAttribute("data-node-id", block.getAttribute("data-node-id"));
      root.insertBefore(mathBlock, block);
      root.removeChild(block);
      for (const listener of [...openListeners]) {
        listener({ protyle, renderElement: mathBlock, blockElement: mathBlock, toolbar });
      }
    });
  }

  const host = {
    doc, root, block, text: textNode, panel, textarea, toolbar, protyle,
    calls, undoCalls, openListeners,
  };
  return host;
};

const install = (host, options = {}) => {
  const settings = options.settings ?? { autoInlineMath: true, restoreSymbols: true };
  const protyleOf = options.protyleOf ?? ((root) => (root === host.root ? host.protyle : null));
  const hostEvents = options.hostEvents !== undefined
    ? options.hostEvents
    : {
        onEditorOpen(listener) {
          host.openListeners.push(listener);
          return () => {
            const index = host.openListeners.indexOf(listener);
            if (index >= 0) host.openListeners.splice(index, 1);
          };
        },
      };
  return installEditorInput(host.doc, { settings: () => settings, protyleOf, hostEvents });
};

const dispatchInput = (host, init = {}) => {
  const event = new FakeInputEvent("input", {
    bubbles: true,
    cancelable: true,
    inputType: "insertText",
    isComposing: false,
    ...init,
  });
  host.root.dispatchEvent(event);
  return event;
};

const typeSymbols = (host, symbols, init = {}) => {
  host.text.data += symbols;
  placeCaret(host.doc, host.text, host.text.data.length);
  return dispatchInput(host, init);
};

// ---------------------------------------------------------------------------
// 创建矩阵
// ---------------------------------------------------------------------------

test("$$ at the end of a paragraph creates an inline formula through the host transaction", () => {
  const host = createHost();
  install(host);
  const event = typeSymbols(host, "$$");

  assert.equal(host.text.data, "abc", "the two typed symbols are deleted from the same text node");
  assert.equal(host.calls.length, 1);
  const call = host.calls[0];
  assert.equal(call.protyle, host.protyle);
  assert.equal(call.type, "inline-math");
  assert.equal(call.action, "range");
  assert.deepEqual(call.options, { type: "inline-math" });
  assert.ok(call.range, "toolbar.range is written before setInlineMark");
  assert.equal(call.range.collapsed, true);
  assert.equal(call.range.startContainer, host.text);
  assert.equal(call.range.startOffset, 3);
  assert.equal(host.doc.selection.getRangeAt(0), call.range, "selection is synced to the collapsed range");
  assert.equal(event.defaultPrevented, true);
  assert.equal(event.immediatePropagationStopped, true);
});

test("￥￥ is equivalent to $$", () => {
  const host = createHost();
  install(host);
  const event = typeSymbols(host, "￥￥");
  assert.equal(host.text.data, "abc");
  assert.equal(host.calls.length, 1);
  assert.equal(host.calls[0].type, "inline-math");
  assert.equal(event.defaultPrevented, true);
});

test("a whole block that only contains the symbols is left to the host (no inline creation)", () => {
  const host = createHost({ text: "" });
  install(host);
  const event = typeSymbols(host, "$$");
  assert.equal(host.text.data, "$$", "literal symbols stay for the host");
  assert.equal(host.calls.length, 0);
  assert.equal(event.defaultPrevented, false);
});

test("zero-width placeholders do not count as other block content", () => {
  const host = createHost({ text: "\u200b" });
  install(host);
  typeSymbols(host, "$$");
  assert.equal(host.calls.length, 0, "a ZWSP-only paragraph is still “only the symbols”");
});

test("mixed `$￥` and single symbols do not trigger", () => {
  const host = createHost({ text: "a$" });
  install(host);
  host.text.data += "￥";
  placeCaret(host.doc, host.text, host.text.data.length);
  const event = dispatchInput(host);
  assert.equal(host.calls.length, 0);
  assert.equal(event.defaultPrevented, false);
  assert.equal(host.text.data, "a$￥");
});

test("IME composition, non-insert input types and command modifiers are never intercepted", () => {
  for (const init of [
    { isComposing: true },
    { inputType: "insertCompositionText" },
    { inputType: "deleteContentBackward" },
    { altKey: true },
    { metaKey: true },
  ]) {
    const host = createHost();
    install(host);
    const event = typeSymbols(host, "$$", init);
    assert.equal(host.calls.length, 0, `no creation for ${JSON.stringify(init)}`);
    assert.equal(host.text.data, "abc$$");
    assert.equal(event.defaultPrevented, false);
  }
});

test("code / kbd / existing inline-math / code-block contexts are excluded", () => {
  const contexts = [
    (doc, block) => {
      const span = doc.createElement("span");
      span.setAttribute("data-type", "code");
      block.appendChild(span);
      return span;
    },
    (doc, block) => {
      const span = doc.createElement("span");
      span.setAttribute("data-type", "kbd");
      block.appendChild(span);
      return span;
    },
    (doc, block) => {
      const span = doc.createElement("span");
      span.setAttribute("data-type", "inline-math");
      span.setAttribute("data-subtype", "math");
      span.setAttribute("data-content", "x");
      block.appendChild(span);
      return span;
    },
    (doc, block) => {
      const codeBlock = doc.createElement("div");
      codeBlock.setAttribute("data-type", "NodeCodeBlock");
      block.appendChild(codeBlock);
      return codeBlock;
    },
  ];
  for (const createContainer of contexts) {
    const host = createHost({ text: "" });
    const block = host.block;
    block.textContent = "";
    const container = createContainer(host.doc, block);
    const inner = host.doc.createTextNode("abc");
    container.appendChild(inner);
    placeCaret(host.doc, inner, inner.data.length);
    install(host);
    inner.data += "$$";
    placeCaret(host.doc, inner, inner.data.length);
    const event = dispatchInput(host);
    assert.equal(host.calls.length, 0, `no creation inside ${container.getAttribute("data-type")}`);
    assert.equal(inner.data, "abc$$");
    assert.equal(event.defaultPrevented, false);
  }
});

test("readonly / non-editable roots are excluded", () => {
  const host = createHost();
  host.root.setAttribute("data-readonly", "true");
  install(host);
  typeSymbols(host, "$$");
  assert.equal(host.calls.length, 0);

  const host2 = createHost();
  host2.root.setAttribute("contenteditable", "false");
  install(host2);
  typeSymbols(host2, "$$");
  assert.equal(host2.calls.length, 0);
});

test("no protyle: zero DOM change and a single console warning even after repeated input", () => {
  const warnings = [];
  const originalWarn = console.warn;
  console.warn = (...args) => warnings.push(args);
  try {
    const host = createHost();
    install(host, { protyleOf: () => null, hostEvents: undefined });
    const first = typeSymbols(host, "$$");
    const second = typeSymbols(host, "$$");
    assert.equal(host.text.data, "abc$$$$");
    assert.equal(host.calls.length, 0);
    assert.equal(first.defaultPrevented, false);
    assert.equal(second.defaultPrevented, false);
    assert.equal(warnings.length, 1, "warn once per reason, not per keystroke");
  } finally {
    console.warn = originalWarn;
  }
});

test("missing host API (no setInlineMark) or read-only toolbar.range: zero DOM change + warn once", () => {
  for (const api of ["set-inline-mark-only-never", "range-readonly"]) {
    const warnings = [];
    const originalWarn = console.warn;
    console.warn = (...args) => warnings.push(args);
    try {
      const host = createHost({ api: api === "range-readonly" ? "range-readonly" : "none" });
      install(host);
      typeSymbols(host, "$$");
      typeSymbols(host, "$$");
      assert.equal(host.text.data, "abc$$$$", `${api}: symbols stay literal`);
      assert.equal(host.calls.length, 0, `${api}: host API is never called`);
      assert.equal(warnings.length, 1, `${api}: warn once`);
    } finally {
      console.warn = originalWarn;
    }
  }
});

test("settings autoInlineMath=false disables creation without touching the DOM", () => {
  const host = createHost();
  install(host, { settings: { autoInlineMath: false, restoreSymbols: true } });
  const event = typeSymbols(host, "$$");
  assert.equal(host.calls.length, 0);
  assert.equal(host.text.data, "abc$$");
  assert.equal(event.defaultPrevented, false);
});

test("a non-collapsed selection or a caret outside .protyle-wysiwyg never triggers", () => {
  const host = createHost();
  install(host);
  host.text.data += "$$";
  const range = new FakeRange(host.doc);
  range.setStart(host.text, 3);
  range.setEnd(host.text, 5);
  host.doc.selection.removeAllRanges();
  host.doc.selection.addRange(range);
  let event = dispatchInput(host);
  assert.equal(host.calls.length, 0);
  assert.equal(event.defaultPrevented, false);

  const outside = host.doc.createTextNode("abc$$");
  host.doc.body.appendChild(outside);
  placeCaret(host.doc, outside, outside.data.length);
  event = dispatchInput(host);
  assert.equal(host.calls.length, 0);
});

test("host-created empty NodeMathBlock from ￥￥ registers a rollback session (origin=host)", () => {
  const host = createHost({ text: "", convertBlock: true });
  install(host);
  placeCaret(host.doc, host.text, 0);
  typeSymbols(host, "￥￥");

  assert.equal(host.calls.length, 0, "the block formula is the host's own transaction");
  const mathBlock = host.root.childNodes.find((node) => node.getAttribute?.("data-type") === "NodeMathBlock");
  assert.ok(mathBlock, "host replaced the paragraph with NodeMathBlock");

  const keydown = new FakeKeyboardEvent("keydown", {
    key: "Backspace", bubbles: true, cancelable: true,
  });
  host.textarea.dispatchEvent(keydown);
  assert.equal(keydown.defaultPrevented, true, "empty panel Backspace is intercepted for the host-created block");
  assert.equal(host.undoCalls.length, 1);
});

test("host-created block session is not registered when restoreSymbols is off", () => {
  const host = createHost({ text: "", convertBlock: true });
  install(host, { settings: { autoInlineMath: true, restoreSymbols: false } });
  typeSymbols(host, "￥￥");
  const keydown = new FakeKeyboardEvent("keydown", { key: "Backspace", bubbles: true, cancelable: true });
  host.textarea.dispatchEvent(keydown);
  assert.equal(keydown.defaultPrevented, false);
  assert.equal(host.undoCalls.length, 0);
});

test("dispose removes listeners, unsubscribes host events and stops handling input", () => {
  const host = createHost();
  const controller = install(host);
  assert.equal(host.doc.listenerCount("input"), 1);
  assert.equal(host.doc.listenerCount("keydown"), 1);
  assert.equal(host.openListeners.length, 1);

  controller.dispose();
  assert.equal(host.doc.listenerCount("input"), 0);
  assert.equal(host.doc.listenerCount("keydown"), 0);
  assert.equal(host.openListeners.length, 0);
  controller.dispose();

  typeSymbols(host, "$$");
  assert.equal(host.calls.length, 0);
  assert.equal(host.text.data, "abc$$");
});

test("install is a no-op when the document lacks DOM capabilities", () => {
  const controller = installEditorInput(undefined, {
    settings: () => ({ autoInlineMath: true, restoreSymbols: true }),
    protyleOf: () => null,
  });
  controller.dispose();
  const controller2 = installEditorInput({}, {
    settings: () => ({ autoInlineMath: true, restoreSymbols: true }),
    protyleOf: () => null,
  });
  controller2.dispose();
});
