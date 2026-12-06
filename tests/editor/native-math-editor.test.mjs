import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import {
  createNativeMathEditorEnhancer,
} from "../../src/editor/native-math-editor.ts";
import { getMathCompletions } from "../../src/editor/math-language.ts";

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
    const wanted = String(selector).toLowerCase();
    const visit = (node) => {
      for (const child of node.childNodes) {
        if (child.nodeType !== 1) continue;
        if (child.tagName.toLowerCase() === wanted) results.push(child);
        visit(child);
      }
    };
    visit(this);
    return results;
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
    /setRangeText/,
    /console\./,
    /\.value\s*=(?!=)/,
  ];
  for (const pattern of forbidden) {
    assert.doesNotMatch(moduleSource, pattern);
  }
  assert.match(moduleSource, /export function createNativeMathEditorEnhancer/);
});
