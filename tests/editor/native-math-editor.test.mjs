import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import {
  createNativeMathEditorEnhancer,
} from "../../src/editor/native-math-editor.ts";
import { getMathCompletions } from "../../src/editor/math-language.ts";
import { indentColumnsOf } from "../../src/features/editor-indent/indent-policy.ts";

const moduleSource = await readFile(
  new URL("../../src/editor/native-math-editor.ts", import.meta.url),
  "utf8",
);

class FakeStyle {
  values = new Map();
  priorities = new Map();

  setProperty(name, value, priority = "") {
    this.values.set(name, String(value));
    this.priorities.set(name, priority ?? "");
  }

  getPropertyValue(name) {
    return this.values.get(name) ?? "";
  }

  getPropertyPriority(name) {
    return this.priorities.get(name) ?? "";
  }

  removeProperty(name) {
    this.values.delete(name);
    this.priorities.delete(name);
  }
}

class FakeEvent {
  constructor(type, init = {}) {
    this.type = type;
    this.bubbles = init.bubbles ?? true;
    this.cancelable = init.cancelable ?? true;
    this.target = null;
    this.currentTarget = null;
    this.defaultPrevented = false;
    this.propagationStopped = false;
    this.immediatePropagationStopped = false;
    for (const [key, value] of Object.entries(init)) {
      if (key === "type" || key === "bubbles" || key === "cancelable") continue;
      this[key] = value;
    }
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

class FakeNode {
  constructor(ownerDocument, nodeType, tagName) {
    this.ownerDocument = ownerDocument;
    this.nodeType = nodeType;
    this.tagName = tagName;
    this.parentNode = null;
    this.childNodes = [];
    this.style = new FakeStyle();
    this.listeners = new Map();
    this.dispatches = [];
    this.attributes = new Map();
    this.id = "";
    this.scrollTop = 0;
    this.scrollLeft = 0;
    this.clientHeight = 0;
    this.offsetTop = 0;
    this.offsetHeight = 0;
    this.clientLeft = 0;
    this.clientTop = 0;
    this.rect = { top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0 };
  }

  get parentElement() {
    return this.parentNode && this.parentNode.nodeType === 1
      ? this.parentNode
      : null;
  }

  get isConnected() {
    let current = this;
    while (current) {
      if (current.isDocument === true) return true;
      current = current.parentNode;
    }
    return false;
  }

  get firstChild() {
    return this.childNodes[0] ?? null;
  }

  get textContent() {
    return this.childNodes.map((child) => child.textContent).join("");
  }

  set textContent(value) {
    this.childNodes = [];
    for (const child of this.childNodes) child.parentNode = null;
    if (value !== "" && value !== null && value !== undefined) {
      this.appendChild(new FakeText(this.ownerDocument, String(value)));
    }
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

  addEventListener(type, listener, options = false) {
    const capture =
      typeof options === "boolean" ? options : options?.capture === true;
    if (!this.listeners.has(type)) this.listeners.set(type, []);
    this.listeners.get(type).push({ listener, capture });
  }

  removeEventListener(type, listener, options = false) {
    const capture =
      typeof options === "boolean" ? options : options?.capture === true;
    const list = this.listeners.get(type);
    if (!list) return;
    const index = list.findIndex(
      (record) => record.listener === listener && record.capture === capture,
    );
    if (index >= 0) list.splice(index, 1);
  }

  listenerCount(type) {
    return this.listeners.get(type)?.length ?? 0;
  }

  dispatchEvent(event) {
    return dispatchEvent(this, event);
  }

  getAttribute(name) {
    return this.attributes.has(name) ? this.attributes.get(name) : null;
  }

  hasAttribute(name) {
    return this.attributes.has(name);
  }

  setAttribute(name, value) {
    this.attributes.set(name, String(value));
  }

  removeAttribute(name) {
    this.attributes.delete(name);
  }

  querySelector(selector) {
    return this.querySelectorAll(selector)[0] ?? null;
  }

  querySelectorAll(selector) {
    const results = [];
    const text = String(selector).trim();
    // 只实现测试用到的两种形态：标签名，以及简单属性选择器 [name="value"]。
    const attribute =
      /^\[([A-Za-z0-9_:-]+)(?:=(?:"([^"]*)"|'([^']*)'|([^\]]+)))?\]$/.exec(
        text,
      );
    const attributeName = attribute ? attribute[1] : null;
    const expected = attribute
      ? attribute[2] ?? attribute[3] ?? attribute[4]
      : null;
    const wanted = text.toLowerCase();
    const visit = (node) => {
      for (const child of node.childNodes) {
        if (child.nodeType !== 1) continue;
        if (attributeName !== null) {
          const value = child.getAttribute(attributeName);
          if (
            value !== null &&
            (expected === undefined || value === expected)
          ) {
            results.push(child);
          }
        } else if (child.tagName.toLowerCase() === wanted) {
          results.push(child);
        }
        visit(child);
      }
    };
    visit(this);
    return results;
  }

  getBoundingClientRect() {
    return this.rect;
  }
}

class FakeRange {
  constructor(document) {
    this.ownerDocument = document;
    this.startNode = null;
    this.startOffset = 0;
    this.collapsed = false;
  }

  setStart(node, offset) {
    this.startNode = node;
    this.startOffset = offset;
    this.collapsed = false;
  }

  setEnd() {}

  collapse() {
    this.collapsed = true;
  }

  getBoundingClientRect() {
    return this.ownerDocument.rectFor?.(this.startNode, this.startOffset, this.collapsed) ??
      { top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0 };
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
}

class FakeElement extends FakeNode {
  constructor(ownerDocument, tagName) {
    super(ownerDocument, 1, tagName);
  }
}

class FakeTextarea extends FakeElement {
  #value = "";

  constructor(ownerDocument) {
    super(ownerDocument, "TEXTAREA");
    this.valueWrites = [];
    this.selectionWrites = [];
    this.rangeTextCalls = [];
    this.readOnly = false;
    this.disabled = false;
    this.selectionStart = 0;
    this.selectionEnd = 0;
    this.selectionDirection = "none";
    this.focusCalls = 0;
  }

  get value() {
    return this.#value;
  }

  set value(next) {
    this.valueWrites.push(String(next));
    this.#value = String(next);
  }

  setNativeValue(next) {
    this.#value = String(next);
  }

  setSelectionRange(start, end, direction = "none") {
    this.selectionWrites.push({ start, end, direction });
    this.selectionStart = start;
    this.selectionEnd = end;
    this.selectionDirection = direction;
  }

  select() {
    this.setSelectionRange(0, this.value.length);
  }

  setRangeText(...args) {
    this.rangeTextCalls.push(args);
    const [text, start, end] = args;
    this.#value = `${this.#value.slice(0, start)}${text}${this.#value.slice(end)}`;
    this.selectionStart = start + text.length;
    this.selectionEnd = this.selectionStart;
  }

  focus() {
    this.focusCalls += 1;
    this.ownerDocument.activeElement = this;
  }

  blur() {
    this.dispatchEvent(new FakeEvent("blur"));
  }

  nativeInsert(text) {
    const from = this.selectionStart;
    const to = this.selectionEnd;
    this.#value = `${this.#value.slice(0, from)}${text}${this.#value.slice(to)}`;
    this.selectionStart = from + text.length;
    this.selectionEnd = this.selectionStart;
    this.dispatchEvent(new FakeEvent("input", { isComposing: false }));
  }

  get inputEvents() {
    return this.dispatches.filter((event) => event.type === "input");
  }
}

class FakeDocument {
  constructor() {
    this.isDocument = true;
    this.nodeType = 9;
    this.parentNode = null;
    this.ownerDocument = null;
    this.listeners = new Map();
    this.dispatches = [];
    this.elapsed = 0;
    this.activeElement = null;
    this.defaultView = null;
    this.execCommandCalls = [];
    this.execCommandImpl = (document, command, showUI, value) => {
      if (command !== "insertText") return false;
      const target = document.activeElement;
      if (!target || typeof target.nativeInsert !== "function") return false;
      target.nativeInsert(value);
      return true;
    };
    this.body = new FakeElement(this, "BODY");
    this.body.parentNode = this;
    this.rectFor = null;
  }

  createRange() {
    return new FakeRange(this);
  }

  createElement(tag) {
    const name = String(tag).toUpperCase();
    if (name === "TEXTAREA") return new FakeTextarea(this);
    return new FakeElement(this, name);
  }

  createTextNode(text) {
    return new FakeText(this, String(text));
  }

  addEventListener(type, listener) {
    if (!this.listeners.has(type)) this.listeners.set(type, []);
    this.listeners.get(type).push({ listener, capture: false });
  }

  removeEventListener(type, listener) {
    const list = this.listeners.get(type);
    if (!list) return;
    const index = list.findIndex((record) => record.listener === listener);
    if (index >= 0) list.splice(index, 1);
  }

  listenerCount(type) {
    return this.listeners.get(type)?.length ?? 0;
  }

  dispatchEvent(event) {
    return dispatchEvent(this, event);
  }

  execCommand(command, showUI, value) {
    this.execCommandCalls.push({ command, showUI, value });
    if (typeof this.execCommandImpl !== "function") return false;
    return this.execCommandImpl(this, command, showUI, value);
  }
}

function dispatchEvent(target, event) {
  if (!(event instanceof FakeEvent)) {
    event = new FakeEvent(event?.type ?? "event", event ?? {});
  }
  event.target = target;
  if (Array.isArray(target.dispatches)) target.dispatches.push(event);
  const path = [];
  let current = target;
  while (current) {
    path.push(current);
    current = current.parentNode;
  }
  const invoke = (node, capture) => {
    const list = node.listeners?.get(event.type) ?? [];
    for (const record of list) {
      if (record.capture !== capture) continue;
      event.currentTarget = node;
      record.listener.call(node, event);
      if (event.immediatePropagationStopped) return false;
    }
    return true;
  };
  for (let index = path.length - 1; index >= 1; index -= 1) {
    if (!invoke(path[index], true)) return event;
    if (event.propagationStopped) return event;
  }
  if (!invoke(target, true)) return event;
  if (!invoke(target, false)) return event;
  if (event.bubbles === false) return event;
  for (let index = 1; index < path.length; index += 1) {
    if (!invoke(path[index], false)) return event;
    if (event.propagationStopped) return event;
  }
  return event;
}

function createWindow() {
  const window = {
    mutationObservers: [],
    resizeObservers: [],
  };
  window.MutationObserver = class {
    constructor(callback) {
      this.callback = callback;
      this.targets = [];
      this.disconnected = false;
      window.mutationObservers.push(this);
    }

    observe(target, options) {
      this.targets.push({ target, options });
    }

    disconnect() {
      this.disconnected = true;
    }

    trigger() {
      if (!this.disconnected) this.callback([], this);
    }
  };
  window.ResizeObserver = class {
    constructor(callback) {
      this.callback = callback;
      this.targets = [];
      this.disconnected = false;
      window.resizeObservers.push(this);
    }

    observe(target) {
      if (!this.targets.includes(target)) this.targets.push(target);
    }

    disconnect() {
      this.disconnected = true;
    }

    trigger() {
      if (!this.disconnected) this.callback([], this);
    }
  };
  window.getComputedStyle = (element) => ({
    getPropertyValue: (name) => element.computed?.get(name) ?? "",
  });
  window.Event = FakeEvent;
  // 浏览器里存在这两个构造器；Enter 语义依赖它们派发合成事件。
  window.KeyboardEvent = FakeEvent;
  window.InputEvent = FakeEvent;
  return window;
}

const baseComputed = () => {
  const computed = new Map();
  computed.set("padding-top", "4px");
  computed.set("padding-right", "8px");
  computed.set("padding-bottom", "4px");
  computed.set("padding-left", "8px");
  for (const side of ["top", "right", "bottom", "left"]) {
    computed.set(`border-${side}-width`, "0px");
  }
  computed.set("font-family", "monospace");
  computed.set("font-size", "15px");
  computed.set("line-height", "22px");
  computed.set("font-weight", "400");
  computed.set("font-style", "normal");
  computed.set("font-variant-ligatures", "none");
  computed.set("letter-spacing", "0px");
  computed.set("word-spacing", "0px");
  computed.set("tab-size", "4");
  computed.set("text-indent", "0px");
  computed.set("text-transform", "none");
  return computed;
};

const installStockKeydown = (document, textarea, stock) => {
  textarea.addEventListener("keydown", (event) => {
    stock.keys.push(event.key);
    if (event.isComposing === true || event.keyCode === 229) return;
    if (event.key === "Escape") stock.escapes += 1;
    if (event.key === "Tab") {
      stock.tabs += 1;
      document.execCommand("insertText", false, "\t");
      event.preventDefault();
    }
  });
};

const createHost = (options = {}) => {
  const document = new FakeDocument();
  const window = createWindow();
  document.defaultView = window;
  const panel = document.createElement("div");
  document.body.appendChild(panel);
  const column = document.createElement("div");
  panel.appendChild(column);
  const scroll = document.createElement("div");
  column.appendChild(scroll);
  const row = document.createElement("div");
  scroll.appendChild(row);
  const gutter = document.createElement("div");
  row.appendChild(gutter);
  const textarea = document.createElement("textarea");
  textarea.setAttribute("class", "b3-text-field fn__flex-1");
  row.appendChild(textarea);
  textarea.computed = baseComputed();
  if (options.source !== undefined) textarea.setNativeValue(options.source);
  textarea.selectionStart = textarea.value.length;
  textarea.selectionEnd = textarea.value.length;
  textarea.readOnly = options.readOnly === true;
  textarea.disabled = options.disabled === true;
  const renderElement = document.createElement("div");
  renderElement.setAttribute("data-type", options.dataType ?? "NodeMathBlock");
  renderElement.setAttribute("data-subtype", options.subtype ?? "math");
  const blockElement = document.createElement("div");
  const detail = {
    protyle: { id: "protyle-1" },
    toolbar: { subElement: panel },
    renderElement,
    blockElement,
  };
  const stock = { keys: [], escapes: 0, tabs: 0 };
  installStockKeydown(document, textarea, stock);
  return {
    document,
    window,
    panel,
    column,
    scroll,
    row,
    gutter,
    textarea,
    renderElement,
    blockElement,
    detail,
    stock,
  };
};

const rebuildPanel = (host, source = "new") => {
  host.panel.removeChild(host.column);
  const document = host.document;
  const column = document.createElement("div");
  host.panel.appendChild(column);
  const scroll = document.createElement("div");
  column.appendChild(scroll);
  const row = document.createElement("div");
  scroll.appendChild(row);
  const gutter = document.createElement("div");
  row.appendChild(gutter);
  const textarea = document.createElement("textarea");
  textarea.computed = baseComputed();
  textarea.setNativeValue(source);
  textarea.selectionStart = textarea.value.length;
  textarea.selectionEnd = textarea.value.length;
  row.appendChild(textarea);
  const stock = { keys: [], escapes: 0, tabs: 0 };
  installStockKeydown(document, textarea, stock);
  host.column = column;
  host.scroll = scroll;
  host.row = row;
  host.gutter = gutter;
  host.textarea = textarea;
  host.stock = stock;
  host.detail = { ...host.detail, toolbar: { subElement: host.panel } };
  return host;
};

const createEnhancer = (notices, resolveDialect = () => "typst") =>
  createNativeMathEditorEnhancer({
    resolveDialect,
    onNotice: (reason) => notices.push(reason),
  });

function replaceEditingBlock() {
  const host = createHost({ source: "x + y" });
  const { document, textarea, renderElement: original, detail } = host;
  const { toolbar, protyle } = detail;
  const root = document.body.appendChild(document.createElement("div"));
  root.setAttribute("class", "protyle-wysiwyg");
  Object.assign(protyle, { toolbar, block: { rootID: "20261213111111-doc0001" }, wysiwyg: { element: root } });
  detail.blockElement = original;
  original.setAttribute("data-node-id", "20261213111111-math001");
  original.setAttribute("data-content", textarea.value);
  original.setAttribute("data-editing", "true");
  original.setAttribute("data-render-typst", "key");
  const previousSibling = root.appendChild(document.createElement("div"));
  root.appendChild(original);
  const nextSibling = root.appendChild(document.createElement("div"));
  // The stock toolbar's commit callback retains the exact node it opened.
  toolbar.subElementCloseCB = () => {
    if (original.parentElement) original.setAttribute("data-content", textarea.value);
  };
  const notices = [];
  const enhancer = createEnhancer(notices);
  assert.equal(enhancer.enhance(detail), true);
  textarea.focus();
  textarea.setNativeValue("uncommitted");
  textarea.setSelectionRange(1, 4, "backward");

  const clone = document.createElement("div");
  clone.attributes = new Map(original.attributes);
  clone.previousSibling = previousSibling;
  clone.nextSibling = nextSibling;
  clone.isEqualNode = original.isEqualNode = function (other) {
    return this.tagName === other.tagName && this.attributes.size === other.attributes.size &&
      [...this.attributes].every(([key, value]) => other.getAttribute(key) === value);
  };
  clone.replaceWith = node => { root.insertBefore(node, clone); clone.remove(); };
  original.remove();
  root.insertBefore(clone, nextSibling);
  const record = {
    type: "childList", target: root, previousSibling, nextSibling,
    removedNodes: [original], addedNodes: [clone],
  };
  return { enhancer, protyle, toolbar, original, clone, record, root, textarea, notices };
}

test("an exact block replacement preserves the native commit target and draft selection", t => {
  const { enhancer, protyle, toolbar, original, clone, record, root, textarea } = replaceEditingBlock();
  t.after(() => enhancer.dispose());
  enhancer.reconcileReplacements(protyle, [record]);
  assert.equal(root.childNodes[1], original);
  assert.equal(clone.isConnected, false);
  assert.equal(textarea.ownerDocument.activeElement, textarea);
  assert.equal(textarea.value, "uncommitted");
  assert.deepEqual([textarea.selectionStart, textarea.selectionEnd, textarea.selectionDirection], [1, 4, "backward"]);
  assert.equal(original.getAttribute("data-content"), "x + y", "recovery must not force a save");
  toolbar.subElementCloseCB();
  assert.equal(root.childNodes[1].getAttribute("data-content"), "uncommitted");
});

test("different replacement source warns once and preserves both the new source and the draft", t => {
  const { enhancer, protyle, clone, record, notices, textarea } = replaceEditingBlock();
  t.after(() => enhancer.dispose());
  clone.setAttribute("data-content", "changed remotely");
  enhancer.reconcileReplacements(protyle, [record]);
  enhancer.reconcileReplacements(protyle, [record]);
  assert.deepEqual(notices, ["block-replaced"]);
  assert.ok(clone.isConnected);
  assert.equal(clone.getAttribute("data-content"), "changed remotely");
  assert.equal(textarea.value, "uncommitted");
});

for (const [reason, change] of [
  ["metadata change", ({ clone }) => clone.setAttribute("updated", "20261213112222")],
  ["duplicate block ID", ({ root, clone }) => root.appendChild(root.ownerDocument.createElement("div"))
    .setAttribute("data-node-id", clone.getAttribute("data-node-id"))],
  ["different document", ({ protyle }) => { protyle.block.rootID = "20261213111111-doc0002"; }],
  ["different editor", state => { state.protyle = { ...state.protyle }; }],
  ["reused toolbar", ({ toolbar }) => { toolbar.subElementCloseCB = () => {}; }],
  ["hidden panel", ({ toolbar }) => { toolbar.subElement.classList = { contains: name => name === "fn__none" }; }],
  ["read-only textarea", ({ textarea }) => { textarea.readOnly = true; }],
  ["disabled host", ({ protyle }) => { protyle.disabled = true; }],
  ["multiple insertions", ({ root, record }) => {
    const extra = root.insertBefore(root.ownerDocument.createElement("div"), record.nextSibling);
    record.addedNodes.push(extra);
  }],
  ["moved clone", ({ record }) => { record.previousSibling = null; }],
  ["disposed editor", ({ enhancer }) => enhancer.dispose()],
]) {
  test(`native block replacement leaves the new node intact after ${reason}`, t => {
    const state = replaceEditingBlock();
    t.after(() => state.enhancer.dispose());
    change(state);
    state.enhancer.reconcileReplacements(state.protyle, [state.record]);
    assert.equal(state.original.isConnected, false);
    assert.equal(state.clone.parentElement, state.root);
    assert.equal(state.textarea.value, "uncommitted");
  });
}

const descendants = (root) => {
  const results = [];
  const visit = (node) => {
    for (const child of node.childNodes) {
      if (child.nodeType !== 1) continue;
      results.push(child);
      visit(child);
    }
  };
  visit(root);
  return results;
};

const findRole = (root, role) =>
  descendants(root).find((node) => node.getAttribute("role") === role);

const listboxOf = (host) => findRole(host.panel, "listbox");

const overlayOf = (host) =>
  descendants(host.textarea.parentElement).find(
    (node) => node.tagName === "PRE",
  );

const optionsOf = (listbox) =>
  descendants(listbox).filter((node) => node.getAttribute("role") === "option");

const typeSource = (host, source, caret = source.length) => {
  host.textarea.setNativeValue(source);
  host.textarea.selectionStart = caret;
  host.textarea.selectionEnd = caret;
  host.textarea.dispatchEvent(new FakeEvent("input", { isComposing: false }));
};

const pressKey = (host, key, init = {}) => {
  const event = new FakeEvent("keydown", {
    key,
    code: init.code ?? "",
    keyCode: init.keyCode ?? 0,
    ctrlKey: init.ctrlKey ?? false,
    metaKey: init.metaKey ?? false,
    altKey: init.altKey ?? false,
    shiftKey: init.shiftKey ?? false,
    isComposing: init.isComposing ?? false,
  });
  host.textarea.dispatchEvent(event);
  return event;
};

const expectEntries = (source, position, dialect = "typst", explicit = false) =>
  getMathCompletions({ source, position, dialect, explicit });

const applyEntry = (source, entry) =>
  `${source.slice(0, entry.from)}${entry.insertText}${source.slice(entry.to)}`;

test("creating the manager in a non-DOM environment never touches the document", () => {
  assert.equal(typeof globalThis.document, "undefined");
  assert.equal(typeof globalThis.window, "undefined");
  let resolveCalls = 0;
  const enhancer = createNativeMathEditorEnhancer({
    resolveDialect: () => {
      resolveCalls += 1;
      return "typst";
    },
  });
  assert.equal(resolveCalls, 0);
  assert.equal(enhancer.enhance({}), false);
  assert.equal(resolveCalls, 0);
  assert.doesNotThrow(() => enhancer.dispose());
  assert.doesNotThrow(() => enhancer.dispose());
});

test("non-math details and read-only editors are left untouched", () => {
  const rejected = [
    { dataType: "NodeParagraph" },
    { dataType: "NodeCodeBlock" },
    { dataType: "inline-memo" },
    { dataType: "NodeMathBlock", subtype: "code" },
    { dataType: "inline-math", subtype: "" },
    { readOnly: true },
    { disabled: true },
  ];
  for (const options of rejected) {
    const host = createHost({ source: "alpha", ...options });
    const notices = [];
    const enhancer = createEnhancer(notices);
    assert.equal(enhancer.enhance(host.detail), false);
    assert.equal(host.textarea.parentElement, host.row);
    assert.equal(host.textarea.listenerCount("input"), 0);
    assert.equal(host.textarea.listenerCount("scroll"), 0);
    assert.equal(host.textarea.listenerCount("compositionstart"), 0);
    assert.equal(host.textarea.selectionWrites.length, 0);
    assert.equal(host.textarea.valueWrites.length, 0);
    assert.equal(host.panel.querySelector("textarea"), host.textarea);
    assert.equal(overlayOf(host), undefined);
    assert.equal(host.textarea.getAttribute("role"), null);
    assert.deepEqual(notices, []);
    enhancer.dispose();
  }
  const host = createHost({ source: "alpha" });
  const enhancer = createEnhancer([]);
  for (const detail of [null, undefined, 42, "detail", {}, { toolbar: null }]) {
    assert.equal(enhancer.enhance(detail), false);
  }
  assert.equal(
    enhancer.enhance({ toolbar: { subElement: host.panel } }),
    false,
  );
  assert.equal(host.textarea.parentElement, host.row);
  enhancer.dispose();
});

test("math block and inline math install one wrapper without touching host DOM semantics", () => {
  for (const dataType of ["NodeMathBlock", "inline-math"]) {
    const host = createHost({ source: "alpha + beta", dataType });
    const notices = [];
    const enhancer = createEnhancer(notices);
    assert.equal(enhancer.enhance(host.detail), true);
    const wrapper = host.textarea.parentElement;
    assert.notEqual(wrapper, host.row);
    assert.equal(wrapper.parentElement, host.row);
    assert.equal(wrapper.tagName, "DIV");
    assert.equal(wrapper.childNodes[0], host.textarea);
    const overlay = overlayOf(host);
    assert.ok(overlay);
    assert.equal(overlay.tagName, "PRE");
    assert.equal(overlay.textContent, "alpha + beta");
    assert.equal(host.row.childNodes[0], host.gutter);
    assert.equal(host.row.childNodes[1], wrapper);
    assert.equal(host.textarea.value, "alpha + beta");
    assert.equal(host.textarea.valueWrites.length, 0);
    assert.equal(host.textarea.listenerCount("input"), 1);
    assert.equal(host.textarea.listenerCount("scroll"), 1);
    assert.equal(host.textarea.listenerCount("compositionstart"), 2);
    assert.equal(host.textarea.listenerCount("compositionend"), 2);
    assert.equal(host.textarea.listenerCount("blur"), 2);
    assert.equal(
      host.textarea.style.getPropertyValue("-webkit-text-fill-color"),
      "transparent",
    );
    assert.equal(enhancer.enhance(host.detail), false);
    assert.equal(
      descendants(host.panel).filter((node) => node.tagName === "PRE").length,
      1,
    );
    assert.equal(host.textarea.listenerCount("input"), 1);
    enhancer.dispose();
  }
});

test("highlight overlay builds text-only spans and never executes source markup", () => {
  const source = "<img src=x onerror=alert(1)> alpha";
  const host = createHost({ source });
  const enhancer = createEnhancer([]);
  assert.equal(enhancer.enhance(host.detail), true);
  const overlay = overlayOf(host);
  assert.equal(overlay.textContent, source);
  const children = descendants(overlay);
  assert.ok(children.length > 0);
  for (const child of children) {
    assert.equal(child.tagName, "SPAN");
    assert.equal(child.childNodes.every((node) => node.nodeType === 3), true);
    assert.notEqual(child.tagName, "IMG");
  }
  assert.equal(host.panel.querySelector("img"), null);
  const colored = children.filter(
    (child) => child.style.getPropertyValue("color") !== "",
  );
  assert.equal(colored.length, children.length);
  enhancer.dispose();
});

test("oversized token streams fall back to one plain text node", () => {
  const source = "a ".repeat(1200);
  const host = createHost({ source });
  const notices = [];
  const enhancer = createEnhancer(notices);
  assert.equal(enhancer.enhance(host.detail), true);
  const overlay = overlayOf(host);
  assert.equal(overlay.childNodes.length, 1);
  assert.equal(overlay.childNodes[0].nodeType, 3);
  assert.equal(overlay.textContent, source);
  assert.ok(notices.includes("highlight-plain"));
  enhancer.dispose();
});

test("overlay keeps font, padding and scroll in sync with the textarea", () => {
  const host = createHost({ source: "alpha\nbeta\ngamma" });
  const enhancer = createEnhancer([]);
  assert.equal(enhancer.enhance(host.detail), true);
  const overlay = overlayOf(host);
  assert.equal(overlay.style.getPropertyValue("font-size"), "15px");
  assert.equal(overlay.style.getPropertyValue("line-height"), "22px");
  assert.equal(overlay.style.getPropertyValue("white-space"), "pre-wrap");
  assert.equal(overlay.style.getPropertyValue("pointer-events"), "none");
  assert.equal(
    overlay.style.getPropertyValue("padding"),
    "calc(4px + 0px) calc(8px + 0px) calc(4px + 0px) calc(8px + 0px)",
  );
  host.textarea.scrollTop = 37;
  host.textarea.dispatchEvent(new FakeEvent("scroll"));
  assert.equal(overlay.scrollTop, 37);
  host.textarea.computed.set("font-size", "18px");
  host.window.resizeObservers[0].trigger();
  assert.equal(overlay.style.getPropertyValue("font-size"), "18px");
  assert.equal(host.window.resizeObservers[0].targets.length, 2);
  enhancer.dispose();
  assert.equal(host.window.resizeObservers[0].disconnected, true);
});

test("prefix suggestions render label, signature and detail inside the panel", () => {
  const host = createHost({ source: "" });
  const notices = [];
  const enhancer = createEnhancer(notices);
  assert.equal(enhancer.enhance(host.detail), true);
  typeSource(host, "al", 2);
  const listbox = listboxOf(host);
  assert.ok(listbox);
  assert.equal(listbox.parentElement, host.panel);
  const options = optionsOf(listbox);
  assert.ok(options.length > 0);
  const entries = expectEntries("al", 2);
  assert.deepEqual(
    options.map((option) => option.childNodes[0].textContent),
    entries.map((entry) => entry.label),
  );
  for (let index = 0; index < options.length; index += 1) {
    const spans = options[index].childNodes;
    assert.equal(spans.length, 3);
    assert.equal(spans[0].textContent, entries[index].label);
    assert.equal(spans[1].textContent, entries[index].signature);
    assert.equal(spans[2].textContent, entries[index].detail);
  }
  assert.equal(host.textarea.getAttribute("role"), "combobox");
  assert.equal(host.textarea.getAttribute("aria-expanded"), "true");
  assert.equal(host.textarea.getAttribute("aria-activedescendant"), options[0].id);
  assert.equal(options[0].getAttribute("aria-selected"), "true");
  assert.equal(options[1].getAttribute("aria-selected"), "false");
  assert.equal(host.textarea.valueWrites.length, 0);
  enhancer.dispose();
});

test("accepting a suggestion inserts once natively and selects the new-source placeholder", () => {
  const source = "sqr";
  const host = createHost({ source: "" });
  const enhancer = createEnhancer([]);
  assert.equal(enhancer.enhance(host.detail), true);
  typeSource(host, source, 3);
  const entries = expectEntries(source, 3);
  assert.ok(entries.length > 0);
  const entry = entries.find((candidate) => candidate.label === "sqrt");
  assert.ok(entry);
  const inputEventsBefore = host.textarea.inputEvents.length;
  pressKey(host, "Enter");
  assert.equal(host.document.execCommandCalls.length, 1);
  assert.deepEqual(host.document.execCommandCalls[0], {
    command: "insertText",
    showUI: false,
    value: entry.insertText,
  });
  assert.equal(host.textarea.value, applyEntry(source, entry));
  assert.equal(host.textarea.value, "sqrt(x)");
  assert.equal(host.textarea.rangeTextCalls.length, 0);
  assert.equal(host.textarea.valueWrites.length, 0);
  assert.equal(host.textarea.inputEvents.length, inputEventsBefore + 1);
  assert.equal(host.textarea.selectionStart, entry.selectionStart);
  assert.equal(host.textarea.selectionEnd, entry.selectionEnd);
  assert.deepEqual(
    [
      host.textarea.selectionStart,
      host.textarea.selectionEnd,
    ],
    [5, 6],
  );
  assert.equal(listboxOf(host), undefined);
  assert.equal(host.textarea.getAttribute("aria-expanded"), null);
  enhancer.dispose();
});

test("completion ranges replace only the prefix inside a larger source", () => {
  const source = "x + al";
  const host = createHost({ source: "" });
  const enhancer = createEnhancer([]);
  assert.equal(enhancer.enhance(host.detail), true);
  typeSource(host, source, 6);
  const entry = expectEntries(source, 6)[0];
  assert.equal(entry.from, 4);
  assert.equal(entry.to, 6);
  assert.equal(entry.insertText, "alpha");
  pressKey(host, "Enter");
  assert.equal(host.textarea.value, "x + alpha");
  assert.equal(host.document.execCommandCalls.length, 1);
  assert.equal(host.document.execCommandCalls[0].value, "alpha");
  assert.equal(host.textarea.selectionStart, 9);
  assert.equal(host.textarea.selectionEnd, 9);
  assert.equal(host.textarea.valueWrites.length, 0);
  enhancer.dispose();
});

test("explicit completion supports up and down selection before accepting", () => {
  const host = createHost({ source: "" });
  const enhancer = createEnhancer([]);
  assert.equal(enhancer.enhance(host.detail), true);
  const event = pressKey(host, " ", { ctrlKey: true, code: "Space" });
  assert.equal(event.defaultPrevented, true);
  const entries = expectEntries("", 0, "typst", true);
  assert.ok(entries.length > 2);
  const listbox = listboxOf(host);
  assert.ok(listbox);
  pressKey(host, "ArrowDown");
  pressKey(host, "ArrowDown");
  const options = optionsOf(listbox);
  assert.equal(options[2].getAttribute("aria-selected"), "true");
  assert.equal(options[0].getAttribute("aria-selected"), "false");
  assert.equal(host.textarea.getAttribute("aria-activedescendant"), options[2].id);
  const entry = entries[2];
  pressKey(host, "Enter");
  assert.equal(host.textarea.value, entry.insertText);
  assert.equal(host.document.execCommandCalls.length, 1);
  assert.equal(host.textarea.selectionStart, entry.selectionStart);
  assert.equal(host.textarea.selectionEnd, entry.selectionEnd);
  enhancer.dispose();
});

test("active Tab accepts while active Esc only closes the list and leaves host keys alone", () => {
  const host = createHost({ source: "" });
  const enhancer = createEnhancer([]);
  assert.equal(enhancer.enhance(host.detail), true);
  typeSource(host, "al", 2);
  const entries = expectEntries("al", 2);
  const tabEvent = pressKey(host, "Tab");
  assert.equal(tabEvent.defaultPrevented, true);
  assert.equal(host.stock.tabs, 0);
  assert.equal(host.textarea.value, entries[0].insertText);
  assert.equal(host.textarea.value.includes("\t"), false);
  assert.equal(host.document.execCommandCalls.length, 1);
  assert.equal(host.document.execCommandCalls[0].value, entries[0].insertText);
  typeSource(host, "al", 2);
  assert.ok(listboxOf(host));
  const escapeEvent = pressKey(host, "Escape");
  assert.equal(escapeEvent.defaultPrevented, true);
  assert.equal(host.stock.escapes, 0);
  assert.equal(host.textarea.value, "al");
  assert.equal(listboxOf(host), undefined);
  assert.equal(host.textarea.getAttribute("aria-expanded"), null);
  pressKey(host, "Escape");
  assert.equal(host.stock.escapes, 1);
  assert.equal(host.textarea.value, "al");
  pressKey(host, "Tab");
  assert.equal(host.stock.tabs, 1);
  assert.equal(host.textarea.value, "al\t");
  assert.equal(host.document.execCommandCalls.at(-1).value, "\t");
  enhancer.dispose();
});

test("matching source, selection and entry bounds guard every acceptance", () => {
  const host = createHost({ source: "" });
  const notices = [];
  const enhancer = createEnhancer(notices);
  assert.equal(enhancer.enhance(host.detail), true);
  typeSource(host, "al", 2);
  host.textarea.setNativeValue("aXl");
  host.textarea.selectionStart = 2;
  host.textarea.selectionEnd = 2;
  pressKey(host, "Enter");
  assert.equal(host.document.execCommandCalls.length, 0);
  assert.equal(host.textarea.value, "aXl");
  assert.equal(host.textarea.rangeTextCalls.length, 0);
  assert.equal(notices.filter((reason) => reason === "completion-stale").length, 1);
  assert.equal(listboxOf(host), undefined);
  typeSource(host, "al", 2);
  host.textarea.value = "alp";
  host.textarea.selectionStart = 3;
  host.textarea.selectionEnd = 3;
  pressKey(host, "Enter");
  assert.equal(host.document.execCommandCalls.length, 0);
  assert.equal(host.textarea.value, "alp");
  assert.equal(host.textarea.rangeTextCalls.length, 0);
  assert.ok(notices.includes("completion-stale"));
  assert.equal(listboxOf(host), undefined);
  typeSource(host, "al", 2);
  host.textarea.setSelectionRange(0, 0);
  pressKey(host, "Enter");
  assert.equal(host.document.execCommandCalls.length, 0);
  assert.equal(host.textarea.value, "al");
  assert.equal(notices.filter((reason) => reason === "completion-stale").length, 1);
  enhancer.dispose();
});

for (const scenario of ["source", "selection", "readOnly", "disabled", "detach", "redirect", "composition", "dispose", "throw"]) {
  test(`completion revalidates after synchronous focus changes: ${scenario}`, () => {
    const host = createHost({ source: "" });
    const notices = [];
    const enhancer = createEnhancer(notices);
    assert.equal(enhancer.enhance(host.detail), true);
    typeSource(host, "al", 2);
    const textarea = host.textarea;
    const other = host.document.createElement("textarea");
    other.setNativeValue("other");
    host.document.body.appendChild(other);
    textarea.focus = () => {
      host.document.activeElement = textarea;
      if (scenario === "source") {
        textarea.setNativeValue("NEW");
        textarea.selectionStart = 3;
        textarea.selectionEnd = 3;
      }
      if (scenario === "selection") {
        textarea.selectionStart = 0;
        textarea.selectionEnd = 1;
      }
      if (scenario === "readOnly") textarea.readOnly = true;
      if (scenario === "disabled") textarea.disabled = true;
      if (scenario === "detach") textarea.remove();
      if (scenario === "redirect") other.focus();
      if (scenario === "composition") textarea.dispatchEvent(new FakeEvent("compositionstart"));
      if (scenario === "dispose") enhancer.dispose();
      if (scenario === "throw") throw new Error("synthetic private focus detail");
    };
    const selectionsBefore = textarea.selectionWrites.length;
    assert.doesNotThrow(() => pressKey(host, "Enter"));
    assert.equal(host.document.execCommandCalls.length, 0);
    assert.equal(textarea.value, scenario === "source" ? "NEW" : "al");
    assert.equal(other.value, "other");
    assert.equal(textarea.selectionWrites.length, selectionsBefore);
    assert.deepEqual(
      [textarea.selectionStart, textarea.selectionEnd],
      scenario === "source" ? [3, 3] : scenario === "selection" ? [0, 1] : [2, 2],
    );
    assert.equal(textarea.valueWrites.length, 0);
    assert.equal(textarea.rangeTextCalls.length, 0);
    assert.equal(listboxOf(host), undefined);
    assert.deepEqual(notices, [scenario === "source" || scenario === "selection"
      ? "completion-stale" : "completion-unavailable"]);
    enhancer.dispose();
  });
}

test("a false command result with exact native output still selects the placeholder", () => {
  const host = createHost({ source: "" });
  const notices = [];
  const enhancer = createEnhancer(notices);
  assert.equal(enhancer.enhance(host.detail), true);
  typeSource(host, "sqr", 3);
  const entry = expectEntries("sqr", 3)[0];
  host.document.execCommandImpl = (document, command, showUI, value) => {
    document.activeElement.nativeInsert(value);
    return false;
  };
  pressKey(host, "Enter");
  assert.equal(host.document.execCommandCalls.length, 1);
  assert.equal(host.textarea.value, applyEntry("sqr", entry));
  assert.deepEqual([host.textarea.selectionStart, host.textarea.selectionEnd],
    [entry.selectionStart, entry.selectionEnd]);
  assert.equal(host.textarea.valueWrites.length, 0);
  assert.equal(host.textarea.rangeTextCalls.length, 0);
  assert.deepEqual(notices, []);
  enhancer.dispose();
});

test("suggestion refresh and close release every old option listener over 100 rounds", () => {
  const host = createHost({ source: "" });
  const enhancer = createEnhancer([]);
  assert.equal(enhancer.enhance(host.detail), true);
  const retired = [];
  const assertReleased = () => {
    for (const option of retired) {
      assert.equal(option.listenerCount("mousedown"), 0);
      assert.equal(option.listenerCount("click"), 0);
      const event = new FakeEvent("mousedown");
      option.dispatchEvent(event);
      assert.equal(event.defaultPrevented, false);
      option.dispatchEvent(new FakeEvent("click"));
    }
    assert.equal(host.document.execCommandCalls.length, 0);
  };
  for (let round = 0; round < 100; round += 1) {
    typeSource(host, "al", 2);
    assertReleased();
    const options = optionsOf(listboxOf(host));
    for (const option of options) {
      assert.equal(option.listenerCount("mousedown"), 1);
      assert.equal(option.listenerCount("click"), 1);
    }
    host.window.mutationObservers[0].trigger();
    assert.ok(listboxOf(host));
    retired.push(...options);
    if (round % 2 === 0) {
      pressKey(host, "Escape");
      assertReleased();
    }
  }
  enhancer.dispose();
  assertReleased();
});

test("host replacement releases active suggestion listeners before enhancing again", () => {
  const host = createHost({ source: "" });
  const enhancer = createEnhancer([]);
  assert.equal(enhancer.enhance(host.detail), true);
  typeSource(host, "al", 2);
  const options = optionsOf(listboxOf(host));
  rebuildPanel(host, "new");
  host.window.mutationObservers[0].trigger();
  for (const option of options) {
    assert.equal(option.listenerCount("mousedown"), 0);
    assert.equal(option.listenerCount("click"), 0);
  }
  assert.equal(listboxOf(host), undefined);
  assert.equal(enhancer.enhance(host.detail), true);
  enhancer.dispose();
});

test("failed native insertion keeps the source and never falls back to value writes", () => {
  const host = createHost({ source: "" });
  const notices = [];
  const enhancer = createEnhancer(notices);
  assert.equal(enhancer.enhance(host.detail), true);
  typeSource(host, "al", 2);
  const inputEventsBefore = host.textarea.inputEvents.length;
  host.document.execCommandImpl = () => false;
  pressKey(host, "Enter");
  assert.equal(host.textarea.value, "al");
  assert.equal(host.textarea.valueWrites.length, 0);
  assert.equal(host.textarea.rangeTextCalls.length, 0);
  assert.equal(host.textarea.inputEvents.length, inputEventsBefore);
  assert.ok(notices.includes("completion-unavailable"));
  assert.equal(listboxOf(host), undefined);
  typeSource(host, "al", 2);
  host.document.execCommand = undefined;
  pressKey(host, "Enter");
  assert.equal(host.textarea.value, "al");
  assert.equal(host.textarea.valueWrites.length, 0);
  assert.equal(host.textarea.rangeTextCalls.length, 0);
  assert.equal(notices.filter((reason) => reason === "completion-unavailable").length, 1);
  enhancer.dispose();
});

test("a command that writes unexpected text reports a mismatch without repairs", () => {
  const host = createHost({ source: "" });
  const notices = [];
  const enhancer = createEnhancer(notices);
  assert.equal(enhancer.enhance(host.detail), true);
  typeSource(host, "al", 2);
  host.document.execCommandImpl = (document) => {
    const target = document.activeElement;
    target.setNativeValue("zzz");
    target.selectionStart = 3;
    target.selectionEnd = 3;
    target.dispatchEvent(new FakeEvent("input", { isComposing: false }));
    return true;
  };
  pressKey(host, "Enter");
  assert.equal(host.textarea.value, "zzz");
  assert.equal(host.textarea.valueWrites.length, 0);
  assert.equal(notices.includes("completion-mismatch"), true);
  enhancer.dispose();
});

test("IME composition never opens suggestions or steals host keys", () => {
  const host = createHost({ source: "" });
  const enhancer = createEnhancer([]);
  assert.equal(enhancer.enhance(host.detail), true);
  host.textarea.dispatchEvent(new FakeEvent("compositionstart"));
  host.textarea.setNativeValue("al");
  host.textarea.selectionStart = 2;
  host.textarea.selectionEnd = 2;
  host.textarea.dispatchEvent(new FakeEvent("input", { isComposing: true }));
  assert.equal(listboxOf(host), undefined);
  const tabEvent = pressKey(host, "Tab", { isComposing: true });
  assert.equal(tabEvent.defaultPrevented, false);
  assert.equal(host.stock.tabs, 0);
  assert.equal(host.document.execCommandCalls.length, 0);
  const ctrlSpace = pressKey(host, " ", { ctrlKey: true, code: "Space" });
  assert.equal(ctrlSpace.defaultPrevented, false);
  assert.equal(listboxOf(host), undefined);
  host.textarea.dispatchEvent(new FakeEvent("compositionend"));
  host.textarea.dispatchEvent(new FakeEvent("input", { isComposing: false }));
  assert.ok(listboxOf(host));
  enhancer.dispose();
});

test("mousedown keeps focus and click accepts the chosen option", () => {
  const host = createHost({ source: "" });
  const enhancer = createEnhancer([]);
  assert.equal(enhancer.enhance(host.detail), true);
  typeSource(host, "al", 2);
  const entries = expectEntries("al", 2);
  const options = optionsOf(listboxOf(host));
  const focusBefore = host.textarea.focusCalls;
  const mousedown = new FakeEvent("mousedown");
  options[1].dispatchEvent(mousedown);
  assert.equal(mousedown.defaultPrevented, true);
  assert.equal(host.textarea.focusCalls, focusBefore);
  options[1].dispatchEvent(new FakeEvent("click"));
  assert.equal(host.textarea.value, applyEntry("al", entries[1]));
  assert.equal(host.document.execCommandCalls.length, 1);
  assert.equal(host.document.execCommandCalls[0].value, entries[1].insertText);
  assert.equal(listboxOf(host), undefined);
  enhancer.dispose();
});

test("wrap controller still works inside the enhanced editor and reports failures by reason", () => {
  const host = createHost({ source: "xbcx" });
  const notices = [];
  const enhancer = createEnhancer(notices);
  assert.equal(enhancer.enhance(host.detail), true);
  host.textarea.setSelectionRange(1, 3);
  const event = pressKey(host, "(");
  assert.equal(event.defaultPrevented, true);
  assert.equal(host.textarea.value, "x(bc)x");
  assert.equal(host.document.execCommandCalls.length, 1);
  assert.equal(host.document.execCommandCalls[0].value, "(bc)");
  assert.deepEqual([host.textarea.selectionStart, host.textarea.selectionEnd], [2, 4]);
  assert.equal(host.textarea.inputEvents.length, 1);
  assert.equal(overlayOf(host).textContent, "x(bc)x");
  host.textarea.setSelectionRange(0, 1);
  host.document.execCommandImpl = () => false;
  pressKey(host, "(");
  assert.equal(host.textarea.value, "x(bc)x");
  assert.ok(notices.includes("wrap-failed:exec-command-rejected"));
  assert.equal(host.textarea.valueWrites.length, 0);
  assert.equal(host.textarea.rangeTextCalls.length, 0);
  enhancer.dispose();
});

test("the dialect resolver drives prefix candidates for both dialects", () => {
  const typstHost = createHost({ source: "" });
  const typstNotices = [];
  const typstEnhancer = createEnhancer(typstNotices);
  assert.equal(typstEnhancer.enhance(typstHost.detail), true);
  typeSource(typstHost, "al", 2);
  assert.deepEqual(
    optionsOf(listboxOf(typstHost))[0].childNodes[0].textContent,
    "alpha",
  );
  typstEnhancer.dispose();
  const katexHost = createHost({ source: "" });
  const katexNotices = [];
  const katexEnhancer = createEnhancer(
    katexNotices,
    (context) => (context.source.trimStart().startsWith("\\") ? "katex" : "typst"),
  );
  assert.equal(katexEnhancer.enhance(katexHost.detail), true);
  typeSource(katexHost, "\\al", 3);
  const entries = expectEntries("\\al", 3, "katex");
  assert.equal(entries[0].label, "\\alpha");
  assert.deepEqual(
    optionsOf(listboxOf(katexHost)).map((node) => node.childNodes[0].textContent),
    entries.map((entry) => entry.label),
  );
  pressKey(katexHost, "Enter");
  assert.equal(katexHost.textarea.value, "\\alpha");
  assert.equal(katexHost.document.execCommandCalls.length, 1);
  katexEnhancer.dispose();
});

test("dialect resolution runs on every refresh with the current textarea source", () => {
  const host = createHost({ source: "\\alpha" });
  const contexts = [];
  const enhancer = createNativeMathEditorEnhancer({
    resolveDialect: (context) => {
      contexts.push({
        source: context.source,
        textareaValue: context.textarea.value,
        renderElement: context.renderElement,
        textarea: context.textarea,
      });
      const trimmed = context.source.trimStart();
      if (
        context.source.startsWith("\t{") ||
        context.source.startsWith("\traw{")
      ) {
        return "typst";
      }
      return trimmed.startsWith("\\") ? "katex" : "typst";
    },
  });
  assert.equal(enhancer.enhance(host.detail), true);
  assert.ok(contexts.length > 0);
  assert.equal(contexts.at(-1).source, "\\alpha");
  assert.equal(contexts.at(-1).textareaValue, "\\alpha");
  assert.equal(contexts.at(-1).renderElement, host.renderElement);
  assert.equal(contexts.at(-1).textarea, host.textarea);
  const overlay = overlayOf(host);
  assert.equal(overlay.textContent, "\\alpha");
  assert.deepEqual([overlay.childNodes.length, overlay.childNodes[0].textContent], [1, "\\alpha"]);
  typeSource(host, "alpha", 5);
  assert.equal(contexts.at(-1).source, "alpha");
  assert.equal(contexts.at(-1).textareaValue, "alpha");
  assert.deepEqual([overlay.childNodes.length, overlay.childNodes[0].textContent], [1, "alpha"]);
  typeSource(host, "\\al", 3);
  assert.equal(contexts.at(-1).source, "\\al");
  assert.equal(optionsOf(listboxOf(host))[0].childNodes[0].textContent, "\\alpha");
  typeSource(host, "al", 2);
  assert.equal(contexts.at(-1).source, "al");
  assert.equal(optionsOf(listboxOf(host))[0].childNodes[0].textContent, "alpha");
  const countBefore = contexts.length;
  typeSource(host, "al", 2);
  assert.ok(contexts.length > countBefore);
  assert.equal(contexts.at(-1).source, "al");
  typeSource(host, "\t{alpha", 7);
  assert.equal(contexts.at(-1).source, "\t{alpha");
  assert.equal(overlay.textContent, "\t{alpha");
  assert.equal(optionsOf(listboxOf(host))[0].childNodes[0].textContent, "alpha");
  enhancer.dispose();
});

test("a throwing dialect resolver falls back to typst once and keeps editing", () => {
  const host = createHost({ source: "alpha" });
  const notices = [];
  const enhancer = createNativeMathEditorEnhancer({
    resolveDialect: () => {
      throw new Error("resolver failed");
    },
    onNotice: (reason) => notices.push(reason),
  });
  assert.equal(enhancer.enhance(host.detail), true);
  assert.equal(overlayOf(host).textContent, "alpha");
  assert.equal(notices.filter((reason) => reason === "dialect-fallback").length, 1);
  typeSource(host, "alpha + ", 8);
  assert.equal(notices.filter((reason) => reason === "dialect-fallback").length, 1);
  enhancer.dispose();
});

test("multiple panels stay independent and manager dispose unwraps every editor", () => {
  const first = createHost({ source: "alpha" });
  const second = createHost({ source: "beta" });
  const notices = [];
  const enhancer = createEnhancer(notices);
  assert.equal(enhancer.enhance(first.detail), true);
  assert.equal(enhancer.enhance(second.detail), true);
  assert.notEqual(first.textarea.parentElement, first.row);
  assert.notEqual(second.textarea.parentElement, second.row);
  typeSource(first, "al", 2);
  assert.ok(listboxOf(first));
  assert.equal(first.textarea.getAttribute("aria-expanded"), "true");
  enhancer.dispose();
  assert.equal(first.textarea.parentElement, first.row);
  assert.equal(second.textarea.parentElement, second.row);
  assert.equal(first.row.childNodes[0], first.gutter);
  assert.equal(first.row.childNodes[1], first.textarea);
  assert.equal(first.row.childNodes.length, 2);
  for (const host of [first, second]) {
    assert.equal(overlayOf(host), undefined);
    assert.equal(listboxOf(host), undefined);
    assert.equal(host.textarea.listenerCount("input"), 0);
    assert.equal(host.textarea.listenerCount("scroll"), 0);
    assert.equal(host.textarea.listenerCount("blur"), 0);
    assert.equal(host.textarea.listenerCount("compositionstart"), 0);
    assert.equal(host.textarea.listenerCount("compositionend"), 0);
    assert.equal(host.textarea.getAttribute("role"), null);
    assert.equal(host.textarea.getAttribute("aria-expanded"), null);
    assert.equal(host.textarea.style.getPropertyValue("width"), "");
    assert.equal(host.textarea.style.getPropertyValue("display"), "");
    assert.equal(
      host.textarea.style.getPropertyValue("-webkit-text-fill-color"),
      "",
    );
    assert.equal(host.document.listenerCount("keydown"), 0);
    assert.equal(host.document.listenerCount("mousedown"), 0);
  }
  enhancer.dispose();
});

test("cleanup restores only its own style fields and preserves host height edits", () => {
  const host = createHost({ source: "alpha" });
  host.textarea.style.setProperty("height", "42px");
  host.textarea.style.setProperty("background-color", "rgb(1, 2, 3)");
  const notices = [];
  const enhancer = createEnhancer(notices);
  assert.equal(enhancer.enhance(host.detail), true);
  assert.equal(host.textarea.style.getPropertyValue("width"), "100%");
  host.textarea.style.setProperty("height", "99px");
  enhancer.dispose();
  assert.equal(host.textarea.style.getPropertyValue("height"), "99px");
  assert.equal(
    host.textarea.style.getPropertyValue("background-color"),
    "rgb(1, 2, 3)",
  );
  assert.equal(host.textarea.style.getPropertyValue("width"), "");
  assert.equal(host.textarea.style.getPropertyValue("display"), "");
  assert.equal(host.textarea.style.getPropertyValue("flex"), "");
  assert.equal(host.textarea.style.getPropertyValue("min-height"), "");
  assert.equal(host.textarea.style.getPropertyValue("box-sizing"), "");
});

test("host subtree replacement auto-disposes and never resurrects the old textarea", () => {
  const host = createHost({ source: "alpha" });
  const notices = [];
  const enhancer = createEnhancer(notices);
  assert.equal(enhancer.enhance(host.detail), true);
  const oldWrapper = host.textarea.parentElement;
  const oldTextarea = host.textarea;
  rebuildPanel(host, "beta");
  const observer = host.window.mutationObservers[0];
  assert.ok(observer);
  observer.trigger();
  assert.equal(oldTextarea.listenerCount("input"), 0);
  assert.equal(oldTextarea.listenerCount("scroll"), 0);
  assert.equal(host.panel.contains(oldTextarea), false);
  assert.equal(host.panel.contains(oldWrapper), false);
  assert.equal(host.panel.querySelector("textarea"), host.textarea);
  assert.equal(host.textarea.parentElement, host.row);
  assert.equal(enhancer.enhance(host.detail), true);
  const wrapper = host.textarea.parentElement;
  assert.notEqual(wrapper, host.row);
  assert.equal(host.panel.querySelector("textarea"), host.textarea);
  assert.equal(
    descendants(host.panel).filter((node) => node.tagName === "PRE").length,
    1,
  );
  enhancer.dispose();
  assert.equal(host.textarea.parentElement, host.row);
  assert.equal(oldTextarea.parentNode, oldWrapper);
  assert.equal(oldWrapper.isConnected, false);
  assert.equal(host.panel.contains(oldTextarea), false);
});

test("reopening the same toolbar enhances the new textarea exactly once", () => {
  const host = createHost({ source: "alpha" });
  const notices = [];
  const enhancer = createEnhancer(notices);
  assert.equal(enhancer.enhance(host.detail), true);
  const oldTextarea = host.textarea;
  rebuildPanel(host, "gamma");
  assert.equal(enhancer.enhance(host.detail), true);
  assert.equal(enhancer.enhance(host.detail), false);
  assert.equal(oldTextarea.listenerCount("input"), 0);
  const overlayCount = descendants(host.panel).filter(
    (node) => node.tagName === "PRE",
  ).length;
  assert.equal(overlayCount, 1);
  assert.equal(
    descendants(host.panel).filter(
      (node) => node.getAttribute("role") === "listbox",
    ).length,
    0,
  );
  typeSource(host, "be", 2);
  assert.ok(listboxOf(host));
  enhancer.dispose();
  assert.equal(host.panel.querySelector("textarea"), host.textarea);
  assert.equal(host.textarea.parentElement, host.row);
});

test("overlay rendering does not re-render itself when its own mutations are observed", () => {
  const host = createHost({ source: "" });
  const enhancer = createEnhancer([]);
  assert.equal(enhancer.enhance(host.detail), true);
  typeSource(host, "alpha + beta", 12);
  const overlay = overlayOf(host);
  const before = overlay.childNodes.length;
  assert.ok(before > 1);
  host.window.mutationObservers[0].trigger();
  assert.equal(overlay.childNodes.length, before);
  assert.equal(overlay.textContent, "alpha + beta");
  enhancer.dispose();
});

test("notices only carry static reason codes, never source text", () => {
  const malicious = "SECRET<img src=x onerror=alert(1)>";
  const host = createHost({ source: "" });
  const notices = [];
  const enhancer = createEnhancer(notices);
  assert.equal(enhancer.enhance(host.detail), true);
  typeSource(host, "al", 2);
  host.textarea.value = malicious;
  pressKey(host, "Enter");
  host.document.execCommandImpl = () => false;
  typeSource(host, "al", 2);
  pressKey(host, "Enter");
  assert.ok(notices.length > 0);
  for (const notice of notices) {
    assert.match(
      notice,
      /^(dialect-fallback|highlight-plain|completion-(stale|unavailable|mismatch)|wrap-failed:[a-z-]+)$/,
    );
    assert.equal(notice.includes("SECRET"), false);
    assert.equal(notice.includes("<img"), false);
  }
  enhancer.dispose();
});

test("a textarea detached from its wrapper auto-disposes without reinsertion", () => {
  const host = createHost({ source: "alpha" });
  const notices = [];
  const enhancer = createEnhancer(notices);
  assert.equal(enhancer.enhance(host.detail), true);
  const wrapper = host.textarea.parentElement;
  wrapper.removeChild(host.textarea);
  host.window.mutationObservers[0].trigger();
  assert.equal(host.textarea.listenerCount("input"), 0);
  assert.equal(host.textarea.listenerCount("scroll"), 0);
  assert.equal(host.panel.contains(wrapper), false);
  assert.equal(host.row.contains(wrapper), false);
  assert.equal(host.panel.querySelector("textarea"), null);
  enhancer.dispose();
});

const textNodesOf = (root, skip) => {
  const out = [];
  const visit = (node) => {
    if (node === skip) return;
    if (node.nodeType === 3) out.push(node);
    for (const child of node.childNodes) visit(child);
  };
  visit(root);
  return out;
};

/** 简化布局模型：每列 8px，制表符按 width 展开；覆盖层左边 10px，内边距 8px。 */
const layoutOverlay = (host, source, width = 4) => {
  const overlay = overlayOf(host);
  overlay.rect = { top: 5, left: 10, right: 310, bottom: 105, width: 300, height: 100 };
  const starts = new Map();
  let offset = 0;
  for (const node of textNodesOf(overlay, null)) {
    starts.set(node, offset);
    offset += node.data.length;
  }
  host.document.rectFor = (node, local) => {
    const global = starts.get(node) + local;
    const lineStart = source.lastIndexOf("\n", global - 1) + 1;
    const line = source.slice(0, global).split("\n").length - 1;
    const column = indentColumnsOf(source.slice(lineStart, global), { mode: "tab", width });
    return { top: 5 + line * 22, left: 18 + column * 8, width: 8, height: 22 };
  };
  return overlay;
};

const guidesLayerOf = (host) =>
  descendants(overlayOf(host)).find((node) => node.getAttribute("data-typst-indent-guides") !== null);

const indentSettings = () => {
  const state = { mode: "tab", width: 4, guides: true, optionReads: 0 };
  return {
    state,
    indent: {
      options: () => {
        state.optionReads += 1;
        return { mode: state.mode, width: state.width };
      },
      guides: () => state.guides,
    },
  };
};

test("Tab and Shift+Tab apply the injected indent options instead of the host tab key", () => {
  const host = createHost({ source: "alpha" });
  const { indent } = indentSettings();
  const enhancer = createNativeMathEditorEnhancer({ resolveDialect: () => "typst", indent });
  assert.equal(enhancer.enhance(host.detail), true);
  const inputsBefore = host.textarea.inputEvents.length;
  const event = pressKey(host, "Tab");
  assert.equal(event.defaultPrevented, true);
  assert.equal(event.immediatePropagationStopped, true);
  assert.equal(host.stock.tabs, 0);
  assert.equal(host.document.execCommandCalls.length, 0);
  assert.equal(host.textarea.value, "alpha\t");
  assert.equal(host.textarea.valueWrites.length, 1);
  assert.deepEqual([host.textarea.selectionStart, host.textarea.selectionEnd], [6, 6]);
  assert.equal(host.textarea.focusCalls, 1);
  assert.equal(host.textarea.inputEvents.length, inputsBefore + 1);
  assert.equal(host.textarea.inputEvents.at(-1).bubbles, true);
  assert.equal(overlayOf(host).textContent, "alpha\t");
  const shift = pressKey(host, "Tab", { shiftKey: true });
  assert.equal(shift.defaultPrevented, true);
  // 行尾的制表符不是行首缩进：没有可减少的层级，文本不变，但按键仍被接管。
  assert.equal(host.textarea.value, "alpha\t");
  assert.deepEqual([host.textarea.selectionStart, host.textarea.selectionEnd], [6, 6]);
  assert.equal(host.stock.tabs, 0);
  enhancer.dispose();
});

test("multi-line selections indent and dedent through the textarea value with one input event", () => {
  const host = createHost({ source: "a\n  b\n\nc" });
  const { state, indent } = indentSettings();
  state.mode = "spaces";
  state.width = 2;
  const enhancer = createNativeMathEditorEnhancer({ resolveDialect: () => "typst", indent });
  assert.equal(enhancer.enhance(host.detail), true);
  const source = host.textarea.value;
  host.textarea.setSelectionRange(0, source.length);
  const inputsBefore = host.textarea.inputEvents.length;
  pressKey(host, "Tab");
  assert.equal(host.textarea.value, "  a\n    b\n\n  c");
  assert.deepEqual([host.textarea.selectionStart, host.textarea.selectionEnd], [0, 14]);
  assert.equal(host.textarea.inputEvents.length, inputsBefore + 1);
  assert.equal(host.document.execCommandCalls.length, 0);
  pressKey(host, "Tab", { shiftKey: true });
  assert.equal(host.textarea.value, "a\n  b\n\nc");
  pressKey(host, "Tab", { shiftKey: true });
  assert.equal(host.textarea.value, "a\nb\n\nc");
  // 没有缩进可减时仍然接管按键：焦点不移动，文本不变，也不派发 input。
  const inputsAfter = host.textarea.inputEvents.length;
  const swallowed = pressKey(host, "Tab", { shiftKey: true });
  assert.equal(swallowed.defaultPrevented, true);
  assert.equal(host.textarea.value, "a\nb\n\nc");
  assert.equal(host.textarea.inputEvents.length, inputsAfter);
  enhancer.dispose();
});

test("indent options are read on every key and drive tab-size on both layers", () => {
  const host = createHost({ source: "alpha" });
  host.textarea.style.setProperty("tab-size", "8");
  const { state, indent } = indentSettings();
  const enhancer = createNativeMathEditorEnhancer({ resolveDialect: () => "typst", indent });
  assert.equal(enhancer.enhance(host.detail), true);
  const overlay = overlayOf(host);
  assert.equal(overlay.style.getPropertyValue("tab-size"), "4");
  assert.equal(host.textarea.style.getPropertyValue("tab-size"), "4");
  state.mode = "spaces";
  state.width = 2;
  const reads = state.optionReads;
  pressKey(host, "Tab");
  assert.ok(state.optionReads > reads);
  assert.equal(host.textarea.value, "alpha  ");
  assert.equal(overlay.style.getPropertyValue("tab-size"), "2");
  assert.equal(host.textarea.style.getPropertyValue("tab-size"), "2");
  host.textarea.computed.set("font-size", "18px");
  host.window.resizeObservers[0].trigger();
  assert.equal(overlay.style.getPropertyValue("tab-size"), "2");
  enhancer.dispose();
  assert.equal(host.textarea.style.getPropertyValue("tab-size"), "8", "host value restored");
});

test("an open suggestion list keeps Tab for completion, and IME composition is left alone", () => {
  const host = createHost({ source: "" });
  const { indent } = indentSettings();
  const enhancer = createNativeMathEditorEnhancer({ resolveDialect: () => "typst", indent });
  assert.equal(enhancer.enhance(host.detail), true);
  typeSource(host, "al", 2);
  const entry = expectEntries("al", 2)[0];
  pressKey(host, "Tab");
  assert.equal(host.textarea.value, entry.insertText);
  assert.equal(host.textarea.value.includes("\t"), false);
  assert.equal(host.textarea.valueWrites.length, 0);
  assert.equal(host.document.execCommandCalls.length, 1);
  // 组合期间与带修饰键的 Tab 都不归缩进逻辑：插件不写 value，交给宿主自己的 Tab 处理。
  const writesAfterAccept = host.textarea.valueWrites.length;
  host.textarea.dispatchEvent(new FakeEvent("compositionstart"));
  pressKey(host, "Tab");
  assert.equal(host.textarea.valueWrites.length, writesAfterAccept);
  assert.equal(host.document.execCommandCalls.at(-1).value, "\t", "any insertion is the stand-in host's own tab key");
  host.textarea.dispatchEvent(new FakeEvent("compositionend"));
  pressKey(host, "Tab", { ctrlKey: true });
  assert.equal(host.textarea.valueWrites.length, writesAfterAccept);
  // 之后的插入来自替身宿主自己的 Tab 处理（execCommand），不是插件的缩进编辑。
  assert.equal(host.document.execCommandCalls.at(-1).value, "\t");
  enhancer.dispose();
});

test("indent guides are drawn inside the overlay from measured character rects and follow the setting", () => {
  const source = "\talpha\n\tbeta\n\n  x\n";
  const host = createHost({ source });
  const { state, indent } = indentSettings();
  const enhancer = createNativeMathEditorEnhancer({ resolveDialect: () => "typst", indent });
  assert.equal(enhancer.enhance(host.detail), true);
  const overlay = layoutOverlay(host, source);
  host.window.resizeObservers[0].trigger();
  const layer = guidesLayerOf(host);
  // 每次输入后覆盖层重建文本节点：按新源码重新布置替身布局并触发 resize。
  const type = (next) => {
    typeSource(host, next, 0);
    layoutOverlay(host, next);
    host.window.resizeObservers[0].trigger();
  };
  assert.ok(layer);
  assert.equal(layer.parentNode, overlay);
  assert.equal(layer.getAttribute("aria-hidden"), "true");
  assert.equal(layer.style.getPropertyValue("pointer-events"), "none");
  assert.equal(overlay.textContent, source + "\u200b", "the layer adds no text");
  const bars = () => layer.childNodes;
  assert.equal(bars().length, 2, "two tab stops; the blank line and the two-space line have none");
  assert.deepEqual(bars().map((bar) => bar.style.getPropertyValue("left")), ["36px", "36px"]);
  assert.deepEqual(bars().map((bar) => bar.style.getPropertyValue("top")), ["0px", "22px"]);
  assert.equal(bars()[0].style.getPropertyValue("width"), "1px");
  type("\talpha\n\t\tbeta\n\n  x\n");
  assert.equal(bars().length, 3);
  state.guides = false;
  type("\t\talpha\n\t\tbeta\n\n  x\n");
  assert.equal(bars().length, 0);
  assert.equal(layer.style.getPropertyValue("display"), "none");
  assert.equal(overlay.textContent, "\t\talpha\n\t\tbeta\n\n  x\n\u200b");
  state.guides = true;
  type("\t\talpha\n\t\tbeta\n\n  x\n");
  assert.equal(bars().length, 4);
  assert.deepEqual(bars().map((bar) => bar.style.getPropertyValue("left")), ["36px", "68px", "36px", "68px"]);
  enhancer.dispose();
  assert.equal(overlayOf(host), undefined);
  assert.equal(descendants(host.panel).filter((node) => node.tagName === "PRE").length, 0);
  assert.equal(descendants(host.panel).filter((node) => node.getAttribute("data-typst-indent-guides") !== null).length, 0);
});

test("without indent options the enhancer neither draws guides nor overrides tab-size", () => {
  const host = createHost({ source: "\talpha" });
  const enhancer = createEnhancer([]);
  assert.equal(enhancer.enhance(host.detail), true);
  assert.equal(guidesLayerOf(host), undefined);
  assert.equal(overlayOf(host).style.getPropertyValue("tab-size"), "4");
  assert.equal(host.textarea.style.getPropertyValue("tab-size"), "");
  pressKey(host, "Tab");
  assert.equal(host.stock.tabs, 1, "the host tab key stays in charge");
  assert.equal(host.document.execCommandCalls.at(-1).value, "\t");
  enhancer.dispose();
});

test("module source avoids unsafe DOM, global listeners, timers and fallback writes", () => {
  const forbidden = [
    /innerHTML/,
    /outerHTML/,
    /insertAdjacent/,
    /document\.body/,
    /document\.addEventListener/,
    /window\.addEventListener/,
    /setTimeout/,
    /setInterval/,
    /requestAnimationFrame/,
    /new Function/,
    /\beval\(/,
    /console\./,
    /\.value\s*=(?!=)/,
  ];
  for (const pattern of forbidden) {
    assert.doesNotMatch(moduleSource, pattern);
  }
  // Enter 换行必须用原生 setRangeText 替换选区（不写 value、不丢撤销/宿主监听）；
  // 只允许这一种调用形态。
  assert.match(moduleSource, /setRangeText\(insert, start, end, "end"\)/);
  assert.match(moduleSource, /queueMicrotask\(/);
  assert.match(moduleSource, /export function createNativeMathEditorEnhancer/);
});

test("source changes reach the capture hook except while the IME owns the field", () => {
  const calls = [];
  const host = createHost({ source: "alpha" });
  const enhancer = createNativeMathEditorEnhancer({
    resolveDialect: () => "typst",
    onSourceChange: (input) => calls.push({ source: input.source, composing: input.composing, renderElement: input.renderElement }),
  });
  assert.equal(enhancer.enhance(host.detail), true);
  typeSource(host, "alpha + beta");
  assert.equal(calls.length, 1);
  assert.equal(calls[0].source, "alpha + beta");
  assert.equal(calls[0].composing, false);
  assert.equal(calls[0].renderElement, host.renderElement);

  host.textarea.dispatchEvent(new FakeEvent("compositionstart"));
  host.textarea.setNativeValue("alpha + beta + 酉");
  host.textarea.dispatchEvent(new FakeEvent("input", { isComposing: true }));
  assert.equal(calls.length, 1, "IME composition must not emit a checkpoint");
  host.textarea.dispatchEvent(new FakeEvent("compositionend"));
  assert.equal(calls.length, 2);
  assert.equal(calls[1].source, "alpha + beta + 酉");
  enhancer.dispose();
});

test("wrapping restores focus and collapses the host select-all to the end", () => {
  const host = createHost({ source: "f(x)" });
  host.document.activeElement = host.textarea;
  host.textarea.setSelectionRange(0, host.textarea.value.length);
  const enhancer = createNativeMathEditorEnhancer({ resolveDialect: () => "typst" });
  assert.equal(enhancer.enhance(host.detail), true);
  assert.equal(host.document.activeElement, host.textarea, "moving the textarea must not leave it unfocused");
  assert.equal(host.textarea.selectionStart, "f(x)".length);
  assert.equal(host.textarea.selectionEnd, "f(x)".length);
  enhancer.dispose();
});

test("Ctrl/Cmd+S is consumed by the formula editor and reaches the save hook", () => {
  const calls = [];
  const host = createHost({ source: "alpha" });
  const enhancer = createNativeMathEditorEnhancer({
    resolveDialect: () => "typst",
    onSaveShortcut: (input) => calls.push({ source: input.source, renderElement: input.renderElement }),
  });
  assert.equal(enhancer.enhance(host.detail), true);
  const event = pressKey(host, "s", { ctrlKey: true });
  assert.equal(event.defaultPrevented, true, "browser save-page must be prevented");
  assert.equal(event.immediatePropagationStopped, true);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].source, "alpha");
  assert.equal(calls[0].renderElement, host.renderElement);
  enhancer.dispose();
});

test("editing lifecycle reports open once and close once, even if dispose runs twice", () => {
  const events = [];
  const host = createHost({ source: "alpha" });
  const enhancer = createNativeMathEditorEnhancer({
    resolveDialect: () => "typst",
    onEditingChange: (open, renderElement) => events.push([open, renderElement === host.renderElement]),
  });
  assert.equal(enhancer.enhance(host.detail), true);
  enhancer.dispose();
  enhancer.dispose();
  assert.deepEqual(events, [[true, true], [false, true]]);
});

test("panel-ready hook installs once and its cleanup runs exactly once on dispose", () => {
  const calls = [];
  const host = createHost({ source: "alpha" });
  const enhancer = createNativeMathEditorEnhancer({
    resolveDialect: () => "typst",
    onPanelReady: (panel, renderElement) => {
      calls.push({ panel, renderElement });
      return () => calls.push("cleanup");
    },
  });
  assert.equal(enhancer.enhance(host.detail), true);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].renderElement, host.renderElement);
  assert.ok(calls[0].panel);
  enhancer.dispose();
  enhancer.dispose();
  assert.equal(calls.filter((entry) => entry === "cleanup").length, 1, "cleanup must be idempotent");
});

test("a throwing panel-ready hook never breaks the editor", () => {
  const host = createHost({ source: "alpha" });
  const enhancer = createNativeMathEditorEnhancer({
    resolveDialect: () => "typst",
    onPanelReady: () => { throw new Error("export menu failed"); },
  });
  assert.equal(enhancer.enhance(host.detail), true);
  typeSource(host, "alpha + beta");
  assert.equal(host.textarea.value, "alpha + beta");
  enhancer.dispose();
});

// ---------------------------------------------------------------------------
// Enter / Shift+Enter 语义（#3）
// ---------------------------------------------------------------------------

/** 让 queueMicrotask 里排队的收尾逻辑先跑完。 */
const flushMicrotasks = async () => {
  await new Promise((resolve) => queueMicrotask(resolve));
};

const enterEnhancer = (options = {}, extras = {}) =>
  createNativeMathEditorEnhancer({
    resolveDialect: () => "typst",
    ...extras,
    ...(options.enter === undefined ? {} : { enter: options.enter }),
  });

const finishEnterOptions = (resolveCalls, target = "nextLineEnd", moves = null) => ({
  resolve: (shiftKey) => {
    resolveCalls.push(shiftKey);
    return { action: "finish", target };
  },
  ...(moves ? { moveAfterFinish: (moved) => moves.push(moved) } : {}),
});

const newlineEnterOptions = (resolveCalls) => ({
  resolve: (shiftKey) => {
    resolveCalls.push(shiftKey);
    return { action: "newline", target: "newLine" };
  },
});

test("Enter is untouched when no enter options are injected", () => {
  const host = createHost({ source: "alpha" });
  const enhancer = createEnhancer([]);
  assert.equal(enhancer.enhance(host.detail), true);
  const event = pressKey(host, "Enter");
  assert.equal(event.defaultPrevented, false);
  assert.equal(event.immediatePropagationStopped, false);
  assert.equal(host.stock.escapes, 0);
  assert.equal(host.textarea.value, "alpha");
  assert.equal(host.textarea.valueWrites.length, 0);
  assert.equal(host.textarea.rangeTextCalls.length, 0);
  assert.equal(host.textarea.inputEvents.length, 0);
  enhancer.dispose();
});

test("finish consumes Enter, dispatches one Escape and moves focus in a microtask", async () => {
  const host = createHost({ source: "alpha" });
  const resolveCalls = [];
  const moves = [];
  const enhancer = enterEnhancer({
    enter: finishEnterOptions(resolveCalls, "nextLineStart", moves),
  });
  assert.equal(enhancer.enhance(host.detail), true);
  const event = pressKey(host, "Enter");
  assert.equal(event.defaultPrevented, true);
  assert.equal(event.immediatePropagationStopped, true);
  assert.equal(host.stock.escapes, 1, "the host sees exactly one synthetic Escape");
  assert.deepEqual(resolveCalls, [false]);
  assert.equal(host.textarea.value, "alpha", "finish never edits the textarea");
  assert.equal(host.textarea.valueWrites.length, 0);
  assert.equal(host.textarea.rangeTextCalls.length, 0);
  assert.deepEqual(moves, [], "the focus move waits for the host commit");
  await flushMicrotasks();
  assert.deepEqual(moves, ["nextLineStart"]);
  assert.deepEqual(resolveCalls, [false], "resolve runs once per real key");
  enhancer.dispose();
});

test("Shift+Enter reports the real shiftKey to resolve instead of a hardcoded action", async () => {
  const host = createHost({ source: "alpha" });
  const resolveCalls = [];
  const enhancer = enterEnhancer({
    enter: finishEnterOptions(resolveCalls, "newLine"),
  });
  assert.equal(enhancer.enhance(host.detail), true);
  const event = pressKey(host, "Enter", { shiftKey: true });
  assert.equal(event.defaultPrevented, true);
  assert.equal(host.stock.escapes, 1);
  assert.deepEqual(resolveCalls, [true]);
  assert.equal(host.textarea.value, "alpha", "finish must not insert a newline");
  enhancer.dispose();
});

test("swapped enter semantics come entirely from resolve", async () => {
  const host = createHost({ source: "alpha" });
  const resolveCalls = [];
  const enhancer = enterEnhancer({
    enter: {
      resolve: (shiftKey) => {
        resolveCalls.push(shiftKey);
        return shiftKey
          ? { action: "finish", target: "nextLineEnd" }
          : { action: "newline", target: "newLine" };
      },
    },
  });
  assert.equal(enhancer.enhance(host.detail), true);
  const plain = pressKey(host, "Enter");
  assert.equal(plain.defaultPrevented, true);
  assert.equal(host.stock.escapes, 0, "plain Enter inserts a newline in this mapping");
  assert.equal(host.textarea.value, "alpha\n");
  await flushMicrotasks();
  const shifted = pressKey(host, "Enter", { shiftKey: true });
  assert.equal(shifted.defaultPrevented, true);
  assert.equal(host.stock.escapes, 1, "Shift+Enter finishes in this mapping");
  assert.equal(host.textarea.value, "alpha\n");
  assert.deepEqual(resolveCalls, [false, true]);
  enhancer.dispose();
});

test("repeated Enter events inside one submission window never resubmit", async () => {
  const host = createHost({ source: "alpha" });
  const resolveCalls = [];
  const moves = [];
  const enhancer = enterEnhancer({
    enter: finishEnterOptions(resolveCalls, "nextLineEnd", moves),
  });
  assert.equal(enhancer.enhance(host.detail), true);
  const first = pressKey(host, "Enter");
  const second = pressKey(host, "Enter");
  const third = pressKey(host, "Enter", { shiftKey: true });
  for (const event of [first, second, third]) {
    assert.equal(event.defaultPrevented, true, "repeats are consumed, not leaked to the host");
    assert.equal(event.immediatePropagationStopped, true);
  }
  assert.equal(host.stock.escapes, 1, "only the first key of the burst commits");
  assert.deepEqual(resolveCalls, [false], "repeats do not even re-run resolve");
  assert.deepEqual(moves, []);
  await flushMicrotasks();
  assert.deepEqual(moves, ["nextLineEnd"], "the queued focus move runs exactly once");
  // 微任务收尾后防重入标记释放：之后的新按键可以再次提交。
  pressKey(host, "Enter");
  assert.equal(host.stock.escapes, 2);
  await flushMicrotasks();
  assert.deepEqual(moves, ["nextLineEnd", "nextLineEnd"]);
  assert.deepEqual(resolveCalls, [false, false]);
  enhancer.dispose();
});

test("newline replaces the selection natively and emits exactly one input event", () => {
  const host = createHost({ source: "abc" });
  const resolveCalls = [];
  const captures = [];
  const enhancer = enterEnhancer(
    { enter: newlineEnterOptions(resolveCalls) },
    { onSourceChange: (input) => captures.push(input.source) },
  );
  assert.equal(enhancer.enhance(host.detail), true);
  host.textarea.setSelectionRange(1, 2);
  host.textarea.scrollTop = 17;
  host.textarea.scrollLeft = 3;
  const nativeSetRangeText = host.textarea.setRangeText.bind(host.textarea);
  host.textarea.setRangeText = (...args) => {
    nativeSetRangeText(...args);
    host.textarea.scrollTop = 0;
    host.textarea.scrollLeft = 0;
  };
  const inputsBefore = host.textarea.inputEvents.length;
  const event = pressKey(host, "Enter");
  assert.equal(event.defaultPrevented, true);
  assert.equal(event.immediatePropagationStopped, true);
  assert.equal(host.stock.escapes, 0, "newline must never ask the host to close");
  assert.deepEqual(host.textarea.rangeTextCalls, [["\n", 1, 2, "end"]]);
  assert.equal(host.textarea.value, "a\nc");
  assert.deepEqual(
    [host.textarea.selectionStart, host.textarea.selectionEnd],
    [2, 2],
    "caret stays right after the inserted line break",
  );
  assert.equal(host.textarea.valueWrites.length, 0);
  assert.equal(host.textarea.inputEvents.length, inputsBefore + 1);
  const inputEvent = host.textarea.inputEvents.at(-1);
  assert.equal(inputEvent.type, "input");
  assert.equal(inputEvent.bubbles, true);
  assert.equal(inputEvent.inputType, "insertLineBreak");
  assert.equal(inputEvent.data, "\n");
  assert.deepEqual(
    [host.textarea.scrollTop, host.textarea.scrollLeft],
    [17, 3],
    "the user's scroll viewport is preserved",
  );
  assert.equal(overlayOf(host).textContent, "a\nc");
  assert.deepEqual(captures, ["a\nc"], "the plugin's own input pipeline saw the edit");
  assert.deepEqual(resolveCalls, [false]);
  enhancer.dispose();
});

test("newline falls back to a plain bubbling input Event without InputEvent", () => {
  const host = createHost({ source: "ab" });
  const resolveCalls = [];
  const enhancer = enterEnhancer({
    enter: newlineEnterOptions(resolveCalls),
  });
  assert.equal(enhancer.enhance(host.detail), true);
  delete host.window.InputEvent;
  pressKey(host, "Enter");
  assert.equal(host.textarea.value, "ab\n");
  const inputEvent = host.textarea.inputEvents.at(-1);
  assert.equal(inputEvent.type, "input");
  assert.equal(inputEvent.bubbles, true);
  assert.equal(inputEvent.inputType, undefined);
  enhancer.dispose();
});

test("enter handling is skipped for IME, read-only, candidates and non-textarea targets", () => {
  const host = createHost({ source: "" });
  const resolveCalls = [];
  const enhancer = enterEnhancer({
    enter: finishEnterOptions(resolveCalls),
  });
  assert.equal(enhancer.enhance(host.detail), true);
  // IME 组合期（含 keyCode 229）一律放行。
  host.textarea.dispatchEvent(new FakeEvent("compositionstart"));
  const composing = pressKey(host, "Enter", { isComposing: true, keyCode: 229 });
  assert.equal(composing.defaultPrevented, false);
  assert.equal(host.stock.escapes, 0);
  assert.deepEqual(resolveCalls, []);
  host.textarea.dispatchEvent(new FakeEvent("compositionend"));
  // 只读/禁用态即使在 enhance 之后发生也不接管。
  host.textarea.readOnly = true;
  const readOnly = pressKey(host, "Enter");
  assert.equal(readOnly.defaultPrevented, false);
  assert.equal(host.stock.escapes, 0);
  host.textarea.readOnly = false;
  // 候选列表打开时 Enter 仍归补全（优先级最高）。
  typeSource(host, "al", 2);
  assert.ok(listboxOf(host));
  const entries = expectEntries("al", 2);
  const accepted = pressKey(host, "Enter");
  assert.equal(accepted.defaultPrevented, true);
  assert.equal(host.textarea.value, entries[0].insertText);
  assert.equal(host.stock.escapes, 0);
  assert.deepEqual(resolveCalls, []);
  // 事件目标不是 textarea 时不接管。
  const wrapper = host.textarea.parentElement;
  const wrongTarget = new FakeEvent("keydown", { key: "Enter", bubbles: true });
  wrapper.dispatchEvent(wrongTarget);
  assert.equal(wrongTarget.defaultPrevented, false);
  assert.equal(host.stock.escapes, 0);
  // 带 ctrl/meta/alt 的 Enter 交回宿主。
  for (const modifier of [{ ctrlKey: true }, { metaKey: true }, { altKey: true }]) {
    const modified = pressKey(host, "Enter", modifier);
    assert.equal(modified.defaultPrevented, false);
  }
  assert.equal(host.stock.escapes, 0);
  assert.deepEqual(resolveCalls, []);
  enhancer.dispose();
});

test("a throwing or invalid enter resolver leaves Enter to the host", async () => {
  const invalidResolvers = [
    () => {
      throw new Error("resolver failed");
    },
    () => null,
    () => "finish",
    () => ({ action: "bogus", target: "nextLineEnd" }),
    () => ({ action: "newline", target: "bogus" }),
    () => ({ action: "finish", target: "bogus" }),
    () => ({ action: "finish" }),
  ];
  for (const resolve of invalidResolvers) {
    const host = createHost({ source: "alpha" });
    const enhancer = enterEnhancer({ enter: { resolve } });
    assert.equal(enhancer.enhance(host.detail), true);
    const event = pressKey(host, "Enter");
    assert.equal(event.defaultPrevented, false);
    assert.equal(event.immediatePropagationStopped, false);
    assert.equal(host.stock.escapes, 0);
    assert.equal(host.textarea.rangeTextCalls.length, 0);
    await flushMicrotasks();
    assert.doesNotThrow(() => enhancer.dispose());
  }
});

test("a throwing moveAfterFinish cannot break the finished commit", async () => {
  const host = createHost({ source: "alpha" });
  const enhancer = enterEnhancer({
    enter: {
      resolve: () => ({ action: "finish", target: "nextLineStart" }),
      moveAfterFinish: () => {
        throw new Error("focus move failed");
      },
    },
  });
  assert.equal(enhancer.enhance(host.detail), true);
  pressKey(host, "Enter");
  assert.equal(host.stock.escapes, 1);
  await assert.doesNotReject(flushMicrotasks());
  assert.doesNotThrow(() => enhancer.dispose());
});

test("a host that closes inside the synthetic Escape skips the queued focus move", async () => {
  const host = createHost({ source: "alpha" });
  const moves = [];
  const enhancer = enterEnhancer({
    enter: finishEnterOptions([], "nextLineEnd", moves),
  });
  assert.equal(enhancer.enhance(host.detail), true);
  host.textarea.addEventListener("keydown", (event) => {
    if (event.key === "Escape") enhancer.dispose();
  });
  pressKey(host, "Enter");
  assert.equal(host.stock.escapes, 1);
  assert.equal(host.textarea.parentElement, host.row, "dispose unwrapped synchronously");
  await flushMicrotasks();
  assert.deepEqual(moves, [], "no focus move may touch DOM after dispose");
  assert.doesNotThrow(() => enhancer.dispose());
});

// ---------------------------------------------------------------------------
// 面板“刷新”按钮改名为“自动刷新”（#6）
// ---------------------------------------------------------------------------

const addRefreshButton = (host, { title, ariaLabel } = {}) => {
  const button = host.document.createElement("button");
  button.setAttribute("data-type", "refresh");
  if (title !== undefined) button.setAttribute("title", title);
  if (ariaLabel !== undefined) button.setAttribute("aria-label", ariaLabel);
  host.panel.appendChild(button);
  return button;
};

const labelEnhancer = (labels) =>
  createNativeMathEditorEnhancer({
    resolveDialect: () => "typst",
    ...(labels === undefined ? {} : { labels }),
  });

test("enhance renames the host refresh button and dispose restores its labels", () => {
  const host = createHost({ source: "alpha" });
  const button = addRefreshButton(host, { title: "刷新", ariaLabel: "刷新" });
  const enhancer = labelEnhancer(() => ({ autoRefresh: "自动刷新" }));
  assert.equal(enhancer.enhance(host.detail), true);
  assert.equal(button.getAttribute("title"), "自动刷新");
  assert.equal(button.getAttribute("aria-label"), "自动刷新");
  assert.equal(button.getAttribute("data-typst-auto-refresh-label"), "1");
  enhancer.dispose();
  assert.equal(button.getAttribute("title"), "刷新");
  assert.equal(button.getAttribute("aria-label"), "刷新");
  assert.equal(button.getAttribute("data-typst-auto-refresh-label"), null);
});

test("refresh renaming removes attributes it added when the host had none", () => {
  const host = createHost({ source: "alpha" });
  const button = addRefreshButton(host);
  assert.equal(button.getAttribute("title"), null);
  assert.equal(button.getAttribute("aria-label"), null);
  const enhancer = labelEnhancer(() => ({ autoRefresh: "自动刷新" }));
  assert.equal(enhancer.enhance(host.detail), true);
  assert.equal(button.getAttribute("title"), "自动刷新");
  assert.equal(button.getAttribute("aria-label"), "自动刷新");
  enhancer.dispose();
  assert.equal(button.getAttribute("title"), null);
  assert.equal(button.getAttribute("aria-label"), null);
  assert.equal(button.getAttribute("data-typst-auto-refresh-label"), null);
});

test("host label updates during the session win over the dispose restore", () => {
  const host = createHost({ source: "alpha" });
  const button = addRefreshButton(host, { title: "刷新", ariaLabel: "刷新" });
  const enhancer = labelEnhancer(() => ({ autoRefresh: "自动刷新" }));
  assert.equal(enhancer.enhance(host.detail), true);
  button.setAttribute("title", "宿主自己更新");
  enhancer.dispose();
  assert.equal(button.getAttribute("title"), "宿主自己更新");
  assert.equal(button.getAttribute("aria-label"), "刷新");
  assert.equal(button.getAttribute("data-typst-auto-refresh-label"), null);
});

test("refresh renaming is skipped without labels, empty text, throwing labels or a button", () => {
  const scenarios = [
    { button: true, labels: undefined },
    { button: true, labels: () => ({ autoRefresh: "   " }) },
    {
      button: true,
      labels: () => {
        throw new Error("labels failed");
      },
    },
    { button: true, labels: () => null },
    { button: false, labels: () => ({ autoRefresh: "自动刷新" }) },
  ];
  for (const scenario of scenarios) {
    const host = createHost({ source: "alpha" });
    const button = scenario.button
      ? addRefreshButton(host, { title: "刷新", ariaLabel: "刷新" })
      : null;
    const enhancer = labelEnhancer(scenario.labels);
    assert.equal(enhancer.enhance(host.detail), true);
    if (button) {
      assert.equal(button.getAttribute("title"), "刷新");
      assert.equal(button.getAttribute("aria-label"), "刷新");
      assert.equal(button.getAttribute("data-typst-auto-refresh-label"), null);
    }
    assert.doesNotThrow(() => enhancer.dispose());
    if (button) {
      assert.equal(button.getAttribute("title"), "刷新");
      assert.equal(button.getAttribute("aria-label"), "刷新");
      assert.equal(button.getAttribute("data-typst-auto-refresh-label"), null);
    }
  }
});

test("manager dispose restores refresh labels for every enhanced panel", () => {
  const first = createHost({ source: "alpha" });
  const second = createHost({ source: "beta" });
  const firstButton = addRefreshButton(first, { title: "refresh", ariaLabel: "refresh" });
  const secondButton = addRefreshButton(second, { title: "refresh", ariaLabel: "refresh" });
  let reads = 0;
  const enhancer = labelEnhancer(() => {
    reads += 1;
    return { autoRefresh: "Auto refresh" };
  });
  assert.equal(enhancer.enhance(first.detail), true);
  assert.equal(enhancer.enhance(second.detail), true);
  assert.equal(reads, 2);
  assert.equal(firstButton.getAttribute("title"), "Auto refresh");
  assert.equal(secondButton.getAttribute("title"), "Auto refresh");
  enhancer.dispose();
  assert.equal(firstButton.getAttribute("title"), "refresh");
  assert.equal(secondButton.getAttribute("title"), "refresh");
  assert.equal(firstButton.getAttribute("data-typst-auto-refresh-label"), null);
  assert.equal(secondButton.getAttribute("data-typst-auto-refresh-label"), null);
});

test("a focused native textarea moves without a blur/focus cycle", () => {
  const host = createHost({ source: "x" });
  host.document.activeElement = host.textarea;
  const create = host.document.createElement.bind(host.document);
  let moves = 0;
  host.document.createElement = tag => {
    const node = create(tag);
    node.moveBefore = (child, before) => {
      assert.equal(child, host.textarea);
      assert.equal(before, null);
      moves++;
      node.appendChild(child);
    };
    return node;
  };
  const enhancer = createEnhancer([]);
  assert.equal(enhancer.enhance(host.detail), true);
  assert.equal(moves, 1);
  assert.equal(host.textarea.focusCalls, 0);
  enhancer.dispose();
});

test("a reused textarea switches its panel binding to the new formula", () => {
  const host = createHost({ source: "x" });
  const next = createHost({ source: "y" });
  const events = [];
  const enhancer = createNativeMathEditorEnhancer({
    resolveDialect: () => "typst",
    onPanelReady: (_, element) => {
      events.push(element);
      return () => events.push("cleanup");
    },
  });
  assert.equal(enhancer.enhance(host.detail), true);
  assert.equal(enhancer.enhance({ ...host.detail, renderElement: next.detail.renderElement }), true);
  assert.deepEqual(events, [host.detail.renderElement, "cleanup", next.detail.renderElement]);
  enhancer.dispose();
});

test("layout updates remeasure wrapped lines, keep the source and restore host styles on dispose", () => {
  const { detail, textarea, gutter, row } = createHost({ source: "    alpha + beta" });
  row.querySelector = selector => selector === ".protyle-linenumber__rows" ? gutter : null;
  let calls = 0;
  detail.toolbar.subElementResizeCB = () => { calls++; };
  const prefs = { editorFontSize: 0, editorPadding: 8, editorLineHeight: 1.6, guideOffset: 4, monoFont: "" };
  let refresh;
  const enhancer = createNativeMathEditorEnhancer({
    resolveDialect: () => "typst",
    appearance: {
      read: () => prefs,
      subscribe(fn) { refresh = fn; return () => { refresh = null; }; },
    },
  });
  assert.equal(enhancer.enhance(detail), true);
  assert.equal(textarea.style.getPropertyValue("font-size"), "15px");
  assert.equal(gutter.style.getPropertyValue("line-height"), "24px");
  prefs.editorFontSize = 20;
  prefs.editorPadding = 12;
  refresh();
  assert.equal(calls, 2);
  assert.equal(textarea.style.getPropertyValue("line-height"), "32px");
  assert.equal(gutter.style.getPropertyValue("padding-block"), "12px");
  assert.equal(textarea.value, "    alpha + beta");
  enhancer.dispose();
  assert.equal(refresh, null);
  assert.equal(gutter.style.getPropertyValue("padding-block"), "");
  assert.equal(textarea.style.getPropertyValue("font-size"), "");
});

test("Cmd+S during IME commits the finalized value once", () => {
  const calls = [];
  const host = createHost({ source: "alpha" });
  const enhancer = createNativeMathEditorEnhancer({
    resolveDialect: () => "typst",
    onSaveShortcut: input => calls.push(input.source),
  });
  assert.equal(enhancer.enhance(host.detail), true);
  host.textarea.dispatchEvent(new FakeEvent("compositionstart"));
  assert.equal(pressKey(host, "s", { metaKey: true }).defaultPrevented, true);
  assert.deepEqual(calls, []);
  host.textarea.value = "alpha 甲";
  host.textarea.dispatchEvent(new FakeEvent("compositionend"));
  assert.deepEqual(calls, ["alpha 甲"]);
  enhancer.dispose();
});

test("typing reveals only the focused preview after layout and subsequent resizes", async () => {
  const host = createHost({ source: "x" });
  const enhancer = createEnhancer([]);
  host.document.body.appendChild(host.renderElement);
  const rect = (top, bottom) => ({ top, bottom, left: 0, right: 500 });
  Object.assign(host.window, { innerHeight: 800, innerWidth: 600 });
  const moves = [];
  const pane = {
    clientTop: 0, clientLeft: 0, clientHeight: 400, clientWidth: 500,
    scrollTop: 200, scrollHeight: 1200,
    getBoundingClientRect: () => rect(80, 480),
    scrollBy({ top, behavior }) {
      assert.equal(behavior, "instant");
      this.scrollTop += top;
      moves.push(top);
    },
  };
  let height = 20;
  host.renderElement.closest = selector => selector === ".protyle-content" ? pane : null;
  host.renderElement.getBoundingClientRect = () => rect(620 - pane.scrollTop, 620 + height - pane.scrollTop);
  host.panel.getClientRects = () => [host.panel.getBoundingClientRect()];
  host.panel.getBoundingClientRect = () => rect(450, 700);
  assert.equal(enhancer.enhance(host.detail), true);
  host.textarea.focus();
  typeSource(host, "xy");
  typeSource(host, "xyz");
  host.panel.getBoundingClientRect = () => rect(400, 700);
  await Promise.resolve();
  assert.deepEqual(moves, [40]);
  height = 50;
  host.window.resizeObservers[0].trigger();
  await Promise.resolve();
  assert.deepEqual(moves, [40, 30]);
  typeSource(host, "xyzz");
  height = 60;
  enhancer.dispose();
  await Promise.resolve();
  assert.deepEqual(moves, [40, 30]);
});

test("a hidden but connected formula panel releases its session and can reopen", () => {
  const host = createHost({ source: "alpha" });
  const changes = [];
  let cleanups = 0;
  const enhancer = createNativeMathEditorEnhancer({
    resolveDialect: () => "typst",
    onEditingChange: open => changes.push(open),
    onPanelReady: () => () => cleanups++,
  });
  enhancer.enhance(host.detail);
  host.panel.classList = { contains: name => name === "fn__none" };
  host.window.mutationObservers[0].trigger();
  assert.equal(cleanups, 1);
  assert.equal(host.textarea.listenerCount("input"), 0);
  assert.equal(host.textarea.parentElement, host.row);
  host.panel.classList = { contains: () => false };
  assert.equal(enhancer.enhance(host.detail), true);
  enhancer.dispose();
  assert.equal(cleanups, 2);
  assert.deepEqual(changes, [true, false, true, false]);
});

test("hiding on synthetic Escape allows the Enter focus move before cleanup", async () => {
  const host = createHost({ source: "alpha" });
  const moves = [];
  const enhancer = enterEnhancer({ enter: finishEnterOptions([], "nextLineEnd", moves) });
  enhancer.enhance(host.detail);
  host.textarea.addEventListener("keydown", event => {
    if (event.key !== "Escape") return;
    host.panel.classList = { contains: name => name === "fn__none" };
    queueMicrotask(() => host.window.mutationObservers[0].trigger());
  });
  pressKey(host, "Enter");
  await flushMicrotasks();
  assert.deepEqual(moves, ["nextLineEnd"]);
  assert.equal(host.textarea.parentElement, host.row);
  enhancer.dispose();
});

test("only dragging the title with an active textarea preserves formula focus", () => {
  const host = createHost({ source: "alpha" });
  const handle = host.document.createElement("span");
  const after = host.document.createElement("button");
  host.panel.appendChild(handle);
  host.panel.appendChild(after);
  const query = host.panel.querySelector.bind(host.panel);
  host.panel.querySelector = selector => selector === ".resize__move" ? handle : query(selector);
  const enhancer = createEnhancer([]);
  enhancer.enhance(host.detail);
  const down = node => {
    const e = new FakeEvent("mousedown", { button: 0 });
    node.dispatchEvent(e);
    return e.defaultPrevented;
  };
  host.textarea.focus();
  assert.equal(down(handle), true);
  assert.equal(down(after), false);
  host.document.activeElement = null;
  assert.equal(down(handle), false);
  enhancer.dispose();
  assert.equal(handle.listenerCount("mousedown"), 0);
});

test("Shift+Enter auto-indents using live settings and reports one native edit", () => {
  const host = createHost({ source: "  mat()" });
  const { indent, state } = indentSettings();
  const enhancer = enterEnhancer({ enter: newlineEnterOptions([]) }, { indent });
  assert.equal(enhancer.enhance(host.detail), true);
  state.mode = "spaces";
  state.width = 2;
  host.textarea.setSelectionRange(6, 6);
  const inputsBefore = host.textarea.inputEvents.length;
  pressKey(host, "Enter", { shiftKey: true });
  assert.deepEqual(host.textarea.rangeTextCalls, [["\n    \n  ", 6, 6, "end"]]);
  assert.equal(host.textarea.value, "  mat(\n    \n  )");
  assert.equal(host.textarea.valueWrites.length, 0);
  assert.deepEqual([host.textarea.selectionStart, host.textarea.selectionEnd], [11, 11]);
  assert.equal(host.textarea.inputEvents.length, inputsBefore + 1);
  assert.equal(host.textarea.inputEvents.at(-1).data, "\n    \n  ");
  enhancer.dispose();
});

test("transient save blur preserves the selected completion, real blur dismisses it", async () => {
  const host = createHost({ source: "" });
  host.renderElement.closest = () => null;
  const enhancer = createEnhancer([]);
  enhancer.enhance(host.detail);
  const box = host.textarea;
  box.focus();
  typeSource(host, "al");
  pressKey(host, "ArrowDown");
  const list = listboxOf(host);
  host.document.activeElement = null;
  box.blur();
  box.focus();
  await Promise.resolve();
  assert.equal(listboxOf(host), list);
  assert.equal(optionsOf(list)[1].getAttribute("aria-selected"), "true");
  pressKey(host, "Tab");
  assert.equal(box.value, expectEntries("al", 2)[1].insertText);

  typeSource(host, "al");
  box.blur();
  box.setSelectionRange(0, 0);
  await Promise.resolve();
  assert.equal(listboxOf(host), undefined);
  typeSource(host, "al");
  host.document.activeElement = null;
  box.blur();
  await Promise.resolve();
  assert.equal(listboxOf(host), undefined);
  enhancer.dispose();
});

test("an occluded or hidden suggestion never accepts on Tab or Enter", t => {
  const host = createHost({ source: "" });
  host.renderElement.closest = () => null;
  const enhancer = createEnhancer([]);
  t.after(() => enhancer.dispose());
  enhancer.enhance(host.detail);
  for (const key of ["Tab", "Enter"]) {
    for (const visibility of ["covered", "hidden", "visible"]) {
      typeSource(host, "al");
      const list = listboxOf(host);
      const row = optionsOf(list)[0];
      const label = row.firstElementChild ?? row;
      label.rect = { left: 20, top: 60, width: 32, height: 20 };
      row.checkVisibility = () => visibility !== "hidden";
      host.document.elementFromPoint = (x, y) => {
        assert.deepEqual([x, y], [36, 70]);
        return visibility === "covered" ? host.textarea : label;
      };
      pressKey(host, key);
      assert.equal(listboxOf(host), undefined);
      assert.equal(host.textarea.value, visibility === "visible" ? "alpha" : key === "Tab" ? "al\t" : "al");
    }
  }
});
