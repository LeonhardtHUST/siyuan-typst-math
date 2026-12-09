/**
 * WP-C R3：刚创建公式的回退会话（会话有效性 + Backspace / Ctrl+Z 回退分支）。
 *
 * 不引入 jsdom：复用最小 DOM 替身（节点/属性/Range/Selection/事件派发）跑真实
 * installer 的 document 捕获监听，断言宿主 undo / 合成 Escape / DOM 回退分支。
 */
import assert from "node:assert/strict";
import test from "node:test";
import { installEditorInput } from "../../src/features/editor-input/installer.ts";
import {
  createSessionRegistry,
  isFormulaSessionValid,
} from "../../src/features/editor-input/session.ts";
import { formulaSessionTtlMs } from "../../src/features/editor-input/symbol-shortcut.ts";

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
// 会话注册表（纯逻辑矩阵）
// ---------------------------------------------------------------------------

const createSessionElement = (doc, options = {}) => {
  const { kind = "inline", content = null, connected = true } = options;
  const element = doc.createElement(kind === "block" ? "div" : "span");
  element.setAttribute("data-type", kind === "block" ? "NodeMathBlock" : "inline-math");
  element.setAttribute("data-subtype", "math");
  if (content !== null) element.setAttribute("data-content", content);
  if (connected) doc.body.appendChild(element);
  return element;
};

test("session validity requires connected / empty data-content / untouched panel / <15s / editable", () => {
  const doc = new FakeDocument();
  const element = createSessionElement(doc);
  let clock = 1_000;
  let editable = true;
  const registry = createSessionRegistry({ now: () => clock, isEditable: () => editable });
  const session = registry.register({
    element,
    kind: "inline",
    symbols: "$$",
    origin: "shortcut",
  });

  assert.equal(session.createdAt, 1_000);
  assert.equal(session.panelInputSeen, false);
  assert.equal(registry.size(), 1);
  assert.equal(registry.byElement(element), session);
  assert.equal(registry.isValid(session), true);

  clock = 1_000 + formulaSessionTtlMs - 1;
  assert.equal(registry.isValid(session), true, "14999ms is still valid");
  clock = 1_000 + formulaSessionTtlMs;
  assert.equal(registry.isValid(session), false, "15s is expired (strict <)");
  clock = 1_000;

  element.setAttribute("data-content", "x");
  assert.equal(registry.isValid(session), false, "non-empty formula invalidates the session");
  element.removeAttribute("data-content");
  assert.equal(registry.isValid(session), true);

  editable = false;
  assert.equal(registry.isValid(session), false, "readonly document invalidates the session");
  editable = true;

  element.remove();
  assert.equal(registry.isValid(session), false, "disconnected element invalidates the session");
  doc.body.appendChild(element);

  const panel = doc.createElement("div");
  panel.setAttribute("class", "protyle-util");
  doc.body.appendChild(panel);
  const textarea = doc.createElement("textarea");
  panel.appendChild(textarea);
  registry.associatePanel(session, panel, textarea);
  assert.equal(registry.byPanel(textarea), session);
  assert.equal(registry.byPanel(panel), session);
  assert.equal(registry.byPanel(doc.body), null);

  registry.markPanelInput(textarea);
  assert.equal(session.panelInputSeen, true);
  assert.equal(registry.isValid(session), false, "any panel input invalidates the session");
});

test("registry consume/invalidate/clear", () => {
  const doc = new FakeDocument();
  const registry = createSessionRegistry();
  const first = registry.register({
    element: createSessionElement(doc),
    kind: "inline",
    symbols: "$$",
    origin: "shortcut",
  });
  const second = registry.register({
    element: createSessionElement(doc, { kind: "block" }),
    kind: "block",
    symbols: "￥￥",
    origin: "host",
  });
  assert.equal(registry.size(), 2);
  assert.equal(registry.consume(first), true);
  assert.equal(registry.size(), 1);
  assert.equal(registry.byElement(first.element), null);
  assert.equal(registry.invalidate(second), true);
  assert.equal(registry.size(), 0);
  registry.clear();
  assert.equal(registry.size(), 0);
});

test("isFormulaSessionValid is a pure check (no registry mutation)", () => {
  const doc = new FakeDocument();
  const element = createSessionElement(doc);
  const session = {
    element,
    kind: "inline",
    symbols: "$$",
    origin: "shortcut",
    createdAt: 1_000,
    panelInputSeen: false,
    panel: null,
    textarea: null,
    root: null,
    protyle: null,
  };
  assert.equal(isFormulaSessionValid(session, { now: () => 1_001 }), true);
  assert.equal(isFormulaSessionValid(session, { now: () => 16_000 }), false);
  assert.equal(isFormulaSessionValid(null), false);
  assert.equal(isFormulaSessionValid({ ...session, element: null }), false);
});

// ---------------------------------------------------------------------------
// 回退集成：空面板 Backspace / Ctrl+Z、正文紧贴公式的 Backspace
// ---------------------------------------------------------------------------

const inlineSpanOf = (host) =>
  host.block.childNodes.find(
    (node) => node.nodeType === 1 && node.getAttribute?.("data-type") === "inline-math",
  ) ?? null;

const key = (init) =>
  new FakeKeyboardEvent("keydown", { bubbles: true, cancelable: true, ...init });

test("empty panel Backspace with host undo: intercept, close panel with Escape, then undo", () => {
  const host = createHost();
  const sequence = [];
  const originalUndo = host.protyle.undo.undo;
  host.protyle.undo.undo = function undo(target) {
    sequence.push("undo");
    originalUndo.call(this, target);
  };
  host.textarea.addEventListener("keydown", (event) => {
    if (event.key === "Escape") sequence.push("escape");
  });
  install(host);
  typeSymbols(host, "$$");
  assert.equal(host.calls.length, 1);
  const span = inlineSpanOf(host);
  assert.ok(span);

  const backspace = key({ key: "Backspace" });
  host.textarea.dispatchEvent(backspace);
  assert.equal(backspace.defaultPrevented, true);
  assert.equal(backspace.immediatePropagationStopped, true);
  assert.deepEqual(sequence, ["escape", "undo"], "panel closes before host undo runs");
  assert.equal(host.undoCalls.length, 1);
  assert.equal(host.undoCalls[0], host.protyle);
  assert.equal(inlineSpanOf(host), span, "host undo owns the DOM change");

  const again = key({ key: "Backspace" });
  host.textarea.dispatchEvent(again);
  assert.equal(again.defaultPrevented, false, "the session is consumed after one rollback");
});

test("panel Ctrl/Cmd+Z: no-shift only, same rollback path", () => {
  const host = createHost();
  install(host);
  typeSymbols(host, "$$");
  const shift = key({ key: "z", ctrlKey: true, shiftKey: true });
  host.textarea.dispatchEvent(shift);
  assert.equal(shift.defaultPrevented, false, "Ctrl+Shift+Z is redo, never intercepted");
  const undo = key({ key: "z", metaKey: true });
  host.textarea.dispatchEvent(undo);
  assert.equal(undo.defaultPrevented, true);
  assert.equal(host.undoCalls.length, 1);
});

test("without host undo the empty inline formula falls back to symbols in the DOM", () => {
  const host = createHost({ undo: false });
  install(host);
  typeSymbols(host, "$$");
  const span = inlineSpanOf(host);
  assert.ok(span);
  const syntheticInputs = [];
  host.root.addEventListener("input", (event) => syntheticInputs.push(event));

  const backspace = key({ key: "Backspace" });
  host.textarea.dispatchEvent(backspace);

  assert.equal(backspace.defaultPrevented, true);
  assert.equal(host.block.childNodes.includes(span), false, "empty inline formula element is removed");
  const texts = host.block.childNodes.filter((node) => node.nodeType === 3).map((node) => node.data);
  assert.deepEqual(texts, ["abc", "$$"], "symbols are inserted in place as a text node");
  const caret = host.doc.selection.getRangeAt(0);
  assert.equal(caret.startContainer.data, "$$");
  assert.equal(caret.startOffset, 2, "caret sits after the restored symbols");
  assert.equal(syntheticInputs.length, 1, "host is asked to persist through a synthetic input");
  assert.equal(host.calls.length, 1, "the synthetic input does not re-trigger creation");
});

test("body Backspace immediately after the inline formula uses the same fallback", () => {
  const host = createHost({ undo: false });
  install(host);
  typeSymbols(host, "$$");
  const span = inlineSpanOf(host);
  const after = host.doc.createTextNode("def");
  host.block.appendChild(after);
  placeCaret(host.doc, after, 0);
  const syntheticInputs = [];
  host.root.addEventListener("input", (event) => syntheticInputs.push(event));

  const backspace = key({ key: "Backspace" });
  host.block.dispatchEvent(backspace);

  assert.equal(backspace.defaultPrevented, true);
  assert.equal(host.block.childNodes.includes(span), false);
  assert.deepEqual(
    host.block.childNodes.filter((node) => node.nodeType === 3).map((node) => node.data),
    ["abc", "$$", "def"],
  );
  assert.equal(syntheticInputs.length, 1);
});

test("body Backspace not adjacent to the formula is left to the host", () => {
  const host = createHost({ undo: false });
  install(host);
  typeSymbols(host, "$$");
  const span = inlineSpanOf(host);
  const after = host.doc.createTextNode("def");
  host.block.appendChild(after);
  placeCaret(host.doc, after, 2);
  const backspace = key({ key: "Backspace" });
  host.block.dispatchEvent(backspace);
  assert.equal(backspace.defaultPrevented, false);
  assert.equal(inlineSpanOf(host), span);
});

test("non-empty panel textarea is never intercepted", () => {
  const host = createHost();
  install(host);
  typeSymbols(host, "$$");
  host.textarea.value = "x";
  const backspace = key({ key: "Backspace" });
  host.textarea.dispatchEvent(backspace);
  assert.equal(backspace.defaultPrevented, false);
  assert.equal(host.undoCalls.length, 0);
});

test("typing in the panel invalidates the session (host keeps the key)", () => {
  const host = createHost();
  install(host);
  typeSymbols(host, "$$");
  host.textarea.dispatchEvent(new FakeInputEvent("input", {
    bubbles: true,
    cancelable: true,
    inputType: "insertText",
  }));
  const backspace = key({ key: "Backspace" });
  host.textarea.dispatchEvent(backspace);
  assert.equal(backspace.defaultPrevented, false);
  assert.equal(host.undoCalls.length, 0);
});

test("expired (>15s) sessions are not intercepted", () => {
  const originalNow = Date.now;
  let clock = originalNow();
  Date.now = () => clock;
  try {
    const host = createHost();
    install(host);
    typeSymbols(host, "$$");
    clock += formulaSessionTtlMs;
    const backspace = key({ key: "Backspace" });
    host.textarea.dispatchEvent(backspace);
    assert.equal(backspace.defaultPrevented, false);
    assert.equal(host.undoCalls.length, 0);
  } finally {
    Date.now = originalNow;
  }
});

test("disconnected or filled formula elements invalidate the session", () => {
  for (const mutate of [
    (span) => span.remove(),
    (span) => span.setAttribute("data-content", "x"),
  ]) {
    const host = createHost();
    install(host);
    typeSymbols(host, "$$");
    const span = inlineSpanOf(host);
    mutate(span);
    const backspace = key({ key: "Backspace" });
    host.textarea.dispatchEvent(backspace);
    assert.equal(backspace.defaultPrevented, false);
    assert.equal(host.undoCalls.length, 0);
  }
});

test("readonly document invalidates the session at keydown time", () => {
  const host = createHost();
  install(host);
  typeSymbols(host, "$$");
  host.root.setAttribute("data-readonly", "true");
  const backspace = key({ key: "Backspace" });
  host.textarea.dispatchEvent(backspace);
  assert.equal(backspace.defaultPrevented, false);
  assert.equal(host.undoCalls.length, 0);
});

test("restoreSymbols=false: creation still happens but no rollback session is registered", () => {
  const host = createHost();
  install(host, { settings: { autoInlineMath: true, restoreSymbols: false } });
  typeSymbols(host, "$$");
  assert.equal(host.calls.length, 1, "autoInlineMath still owns the creation");
  const backspace = key({ key: "Backspace" });
  host.textarea.dispatchEvent(backspace);
  assert.equal(backspace.defaultPrevented, false);
  assert.equal(host.undoCalls.length, 0);
});

test("block formula (origin host) with undo: panel Backspace closes the panel then undoes", () => {
  const host = createHost({ text: "", convertBlock: true });
  const sequence = [];
  host.textarea.addEventListener("keydown", (event) => {
    if (event.key === "Escape") sequence.push("escape");
  });
  install(host);
  typeSymbols(host, "￥￥");
  const mathBlock = host.root.childNodes.find(
    (node) => node.nodeType === 1 && node.getAttribute?.("data-type") === "NodeMathBlock",
  );
  assert.ok(mathBlock);

  const backspace = key({ key: "Backspace" });
  host.textarea.dispatchEvent(backspace);
  assert.equal(backspace.defaultPrevented, true);
  assert.deepEqual(sequence, ["escape"]);
  assert.equal(host.undoCalls.length, 1);
});

test("block formula without host undo stays untouched (no safe DOM fallback)", () => {
  const host = createHost({ text: "", convertBlock: true, undo: false });
  let escaped = 0;
  host.textarea.addEventListener("keydown", (event) => {
    if (event.key === "Escape") escaped += 1;
  });
  install(host);
  typeSymbols(host, "￥￥");
  const mathBlock = host.root.childNodes.find(
    (node) => node.nodeType === 1 && node.getAttribute?.("data-type") === "NodeMathBlock",
  );
  assert.ok(mathBlock);

  const backspace = key({ key: "Backspace" });
  host.textarea.dispatchEvent(backspace);
  assert.equal(backspace.defaultPrevented, false, "no interception without a safe rollback path");
  assert.equal(escaped, 0);
  assert.ok(host.root.childNodes.includes(mathBlock), "block formula is not touched");
});

test("microtask path registers a block session even without hostEvents forwarding", async () => {
  const host = createHost({ text: "", convertBlock: true });
  install(host, { hostEvents: undefined });
  typeSymbols(host, "￥￥");
  await Promise.resolve();
  await Promise.resolve();
  const backspace = key({ key: "Backspace" });
  host.textarea.dispatchEvent(backspace);
  assert.equal(backspace.defaultPrevented, true);
  assert.equal(host.undoCalls.length, 1);
});

test("dispose clears sessions so later keys are left to the host", () => {
  const host = createHost();
  const controller = install(host);
  typeSymbols(host, "$$");
  controller.dispose();
  const backspace = key({ key: "Backspace" });
  host.textarea.dispatchEvent(backspace);
  assert.equal(backspace.defaultPrevented, false);
  assert.equal(host.undoCalls.length, 0);
});

test("Ctrl/Cmd+Z outside the panel is not intercepted (only the panel path exists)", () => {
  const host = createHost();
  install(host);
  typeSymbols(host, "$$");
  const undo = key({ key: "z", ctrlKey: true });
  host.block.dispatchEvent(undo);
  assert.equal(undo.defaultPrevented, false);
  assert.equal(host.undoCalls.length, 0);
});
