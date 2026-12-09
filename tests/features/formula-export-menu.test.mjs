import assert from "node:assert/strict";
import test from "node:test";
import {
  detectWebpEncoding,
  exportButtonLabel,
  exportMenuItems,
  installFormulaPanelExport,
} from "../../src/features/formula-export/export-menu.ts";
import { setLocaleForTesting, t } from "../../src/i18n/index.ts";

// 测试确定性：无宿主时 t() 默认就是 zh_CN，这里再显式固定一次。
setLocaleForTesting("zh_CN");

const emptyRect = { left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0 };
const makeEvent = (type, target, extra) => ({
  type,
  target,
  defaultPrevented: false,
  propagationStopped: false,
  immediateStopped: false,
  preventDefault() { this.defaultPrevented = true; },
  stopPropagation() { this.propagationStopped = true; },
  stopImmediatePropagation() { this.immediateStopped = true; this.propagationStopped = true; },
  ...extra,
});

const dispatch = (owner, type, event) => {
  const eventObject = makeEvent(type, owner, event);
  const matching = owner.listeners.filter((record) => record.type === type);
  // 同一节点上 capture 监听先于 bubble 监听执行（与浏览器一致，便于验证拦截）。
  const ordered = [...matching.filter((record) => record.capture), ...matching.filter((record) => !record.capture)];
  for (const record of ordered) {
    if (eventObject.immediateStopped) break;
    record.listener(eventObject);
  }
  return eventObject;
};

const createElement = (doc, tag) => {
  const element = {
    tagName: String(tag).toUpperCase(),
    attributes: new Map(),
    style: {},
    children: [],
    listeners: [],
    parentNode: null,
    textContent: "",
    rect: { ...emptyRect },
    focusCount: 0,
    setAttribute(name, value) { this.attributes.set(String(name), String(value)); },
    getAttribute(name) { return this.attributes.has(name) ? this.attributes.get(name) : null; },
    hasAttribute(name) { return this.attributes.has(name); },
    removeAttribute(name) { this.attributes.delete(name); },
    appendChild(node) { node.parentNode = this; this.children.push(node); return node; },
    append(...nodes) { for (const node of nodes) this.appendChild(node); },
    remove() {
      const parent = this.parentNode;
      if (parent !== null) {
        const index = parent.children.indexOf(this);
        if (index >= 0) parent.children.splice(index, 1);
        this.parentNode = null;
      }
    },
    contains(node) {
      if (node === this) return true;
      for (const child of this.children) if (child.contains(node)) return true;
      return false;
    },
    matches(selector) {
      const attribute = /^\[([^=\]]+)="([^"]*)"\]$/.exec(String(selector));
      if (attribute !== null) return this.getAttribute(attribute[1]) === attribute[2];
      const tagName = /^([A-Za-z][A-Za-z0-9-]*)$/.exec(String(selector));
      if (tagName !== null) return this.tagName === tagName[1].toUpperCase();
      return false;
    },
    querySelector(selector) {
      for (const child of this.children) {
        if (child.matches(selector)) return child;
        const nested = child.querySelector(selector);
        if (nested !== null) return nested;
      }
      return null;
    },
    addEventListener(type, listener, capture = false) {
      this.listeners.push({ type, listener, capture: capture === true });
    },
    removeEventListener(type, listener, capture = false) {
      const index = this.listeners.findIndex((record) =>
        record.type === type && record.listener === listener && record.capture === (capture === true));
      if (index >= 0) this.listeners.splice(index, 1);
    },
    focus() { this.focusCount += 1; doc.activeElement = this; },
    getBoundingClientRect() { return { ...this.rect }; },
    fire(type, event = {}) { return dispatch(this, type, event); },
  };
  return element;
};

const createFakeDocument = ({ width = 1000, height = 800, encodeWebp = true, canvases = true } = {}) => {
  const doc = {
    body: null,
    activeElement: null,
    listeners: [],
    defaultView: { innerWidth: width, innerHeight: height },
    documentElement: { clientWidth: width, clientHeight: height },
    createElement(tag) {
      const element = createElement(doc, tag);
      if (String(tag) === "canvas" && canvases !== false) {
        element.toDataURL = (type) =>
          type === "image/webp" && encodeWebp ? "data:image/webp;base64,AAAA" : "data:image/png;base64,AAAA";
      }
      return element;
    },
    addEventListener(type, listener, capture = false) {
      doc.listeners.push({ type, listener, capture: capture === true });
    },
    removeEventListener(type, listener, capture = false) {
      const index = doc.listeners.findIndex((record) =>
        record.type === type && record.listener === listener && record.capture === (capture === true));
      if (index >= 0) doc.listeners.splice(index, 1);
    },
    fire(type, event = {}) { return dispatch(doc, type, event); },
  };
  doc.body = doc.createElement("body");
  return doc;
};

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

const findMenu = (doc) =>
  doc.body.children.find((child) => child.getAttribute("data-typst-export-menu") === "1") ?? null;

const menuItemElements = (menu) => menu.children.filter((child) => child.getAttribute("role") === "menuitem");

const createHarness = (overrides = {}) => {
  const doc = createFakeDocument({
    ...(overrides.viewport ?? {}),
    encodeWebp: overrides.encodeWebp,
    canvases: overrides.canvases,
  });
  const panel = doc.createElement("div");
  const button = doc.createElement("span");
  button.setAttribute("data-type", "export");
  button.setAttribute("title", overrides.originalTitle ?? "导出图片");
  button.setAttribute("aria-label", overrides.originalAriaLabel ?? "导出图片");
  button.rect = overrides.buttonRect
    ?? { left: 40, top: 100, right: 120, bottom: 120, width: 80, height: 20 };
  panel.append(button);

  const formats = { current: overrides.formats ?? ["png"] };
  const runs = [];
  const reports = [];
  const menusOpened = [];
  const options = {
    document: doc,
    panel,
    resolveFormats: () => (typeof formats.current === "function" ? formats.current() : formats.current),
    supportsWebp: overrides.supportsWebp ?? (() => true),
    run: async (format) => {
      runs.push(format);
      if (typeof overrides.run === "function") return overrides.run(format);
      return { ok: true };
    },
    report: (message, kind) => { reports.push({ message, kind }); },
    onMenuOpen: () => { menusOpened.push(true); },
  };
  if (overrides.omitSupportsWebp === true) delete options.supportsWebp;
  if (overrides.omitReport === true) delete options.report;
  const handle = installFormulaPanelExport(options);
  return { doc, panel, button, formats, runs, reports, menusOpened, handle };
};

test("单格式：按钮文案显示“导出为 PNG”，点击直接 run 且不开菜单", async () => {
  const h = createHarness({ formats: ["png"] });
  assert.equal(h.button.getAttribute("title"), "导出为 PNG");
  assert.equal(h.button.getAttribute("aria-label"), "导出为 PNG");
  assert.equal(h.handle.menuOpen(), false);

  const event = h.button.fire("click");
  assert.equal(event.defaultPrevented, true);
  assert.equal(event.immediateStopped, true);
  assert.equal(h.handle.menuOpen(), false);
  assert.equal(findMenu(h.doc), null);
  await flush();
  assert.deepEqual(h.runs, ["png"]);
  assert.deepEqual(h.reports, [{ message: t("export.done", { format: "PNG" }), kind: "info" }]);
  h.handle.dispose();
});

test("多格式：按钮文案为“导出”，点击打开 role=menu 菜单并逐项列出", async () => {
  const h = createHarness({ formats: ["svg", "png", "webp"] });
  assert.equal(h.button.getAttribute("title"), "导出");
  assert.equal(h.button.getAttribute("aria-label"), "导出");

  h.button.fire("click");
  assert.equal(h.handle.menuOpen(), true);
  assert.equal(h.menusOpened.length, 1);
  const menu = findMenu(h.doc);
  assert.ok(menu, "菜单必须挂到 document.body");
  assert.equal(menu.getAttribute("role"), "menu");
  assert.equal(menu.style.position, "fixed");
  const items = menuItemElements(menu);
  assert.deepEqual(items.map((item) => item.textContent), ["导出为 SVG", "导出为 PNG", "导出为 WebP"]);
  assert.deepEqual(items.map((item) => item.getAttribute("role")), ["menuitem", "menuitem", "menuitem"]);
  assert.equal(items[2].getAttribute("aria-disabled"), null);
  assert.equal(h.doc.activeElement, items[0], "打开菜单时焦点在第一项");

  items[1].fire("click");
  assert.equal(h.handle.menuOpen(), false);
  assert.equal(findMenu(h.doc), null);
  await flush();
  assert.deepEqual(h.runs, ["png"]);
  assert.deepEqual(h.reports, [{ message: t("export.done", { format: "PNG" }), kind: "info" }]);
  h.handle.dispose();
});

test("capture 阶段拦截：宿主自身的按钮 click 监听不会被调用", () => {
  const h = createHarness({ formats: ["png"] });
  let hostClicks = 0;
  h.button.addEventListener("click", () => { hostClicks += 1; });
  h.button.fire("click");
  assert.equal(hostClicks, 0, "stopImmediatePropagation 必须挡住宿主原生导出");
  h.handle.dispose();
});

test("WebP 不支持：菜单项 aria-disabled + 禁用外观 + 原因 title，点击不执行", async () => {
  const h = createHarness({ formats: ["svg", "webp"], supportsWebp: () => false });
  h.button.fire("click");
  const items = menuItemElements(findMenu(h.doc));
  const webp = items[1];
  assert.equal(webp.getAttribute("aria-disabled"), "true");
  assert.equal(webp.getAttribute("data-typst-export-disabled"), "1");
  assert.equal(webp.getAttribute("title"), t("export.webpUnsupported"));
  assert.equal(webp.style.cursor, "not-allowed");

  // 方向键跳过禁用项（只有 SVG 可聚焦）。
  findMenu(h.doc).fire("keydown", { key: "ArrowDown" });
  assert.equal(h.doc.activeElement, items[0], "方向键必须跳过禁用项");

  webp.fire("click");
  await flush();
  assert.deepEqual(h.runs, []);
  assert.equal(h.handle.menuOpen(), true, "点禁用项不执行也不关菜单");

  items[0].fire("click");
  await flush();
  assert.deepEqual(h.runs, ["svg"]);
  h.handle.dispose();
});

test("install 未注入 supportsWebp 时默认用 detectWebpEncoding 判断 WebP 支持", () => {
  const unsupported = createHarness({ formats: ["svg", "webp"], encodeWebp: false, omitSupportsWebp: true });
  unsupported.button.fire("click");
  assert.equal(menuItemElements(findMenu(unsupported.doc))[1].getAttribute("aria-disabled"), "true");
  unsupported.handle.dispose();

  const supported = createHarness({ formats: ["svg", "webp"], encodeWebp: true, omitSupportsWebp: true });
  supported.button.fire("click");
  assert.equal(menuItemElements(findMenu(supported.doc))[1].getAttribute("aria-disabled"), null);
  supported.handle.dispose();
});

test("run 失败或 reject：report 错误文案含 reason，不误报成功", async () => {
  const failed = createHarness({ formats: ["png"], run: async () => ({ ok: false, reason: "disk-full" }) });
  failed.button.fire("click");
  await flush();
  assert.deepEqual(failed.reports, [{ message: t("export.failed", { reason: "disk-full" }), kind: "error" }]);
  assert.match(failed.reports[0].message, /disk-full/);
  failed.handle.dispose();

  const rejected = createHarness({ formats: ["svg"], run: async () => { throw new Error("encode-crashed"); } });
  rejected.button.fire("click");
  await flush();
  assert.equal(rejected.reports.length, 1);
  assert.equal(rejected.reports[0].kind, "error");
  assert.match(rejected.reports[0].message, /encode-crashed/);
  assert.doesNotMatch(rejected.reports[0].message, /已导出/);
  rejected.handle.dispose();

  // 多格式走菜单失败：菜单关闭 + 错误提示，不假装成功。
  const fromMenu = createHarness({ formats: ["svg", "png"], run: async () => ({ ok: false, reason: "no-output" }) });
  fromMenu.button.fire("click");
  menuItemElements(findMenu(fromMenu.doc))[0].fire("click");
  assert.equal(fromMenu.handle.menuOpen(), false);
  await flush();
  assert.deepEqual(fromMenu.reports, [{ message: t("export.failed", { reason: "no-output" }), kind: "error" }]);
  fromMenu.handle.dispose();
});

test("菜单按视口空间定位：fixed、下方不够时向上弹、左右限制在视口内", () => {
  const h = createHarness({
    formats: ["svg", "png", "webp"],
    viewport: { width: 320, height: 200 },
    buttonRect: { left: 300, top: 180, right: 320, bottom: 196, width: 20, height: 16 },
  });
  h.button.fire("click");
  const menu = findMenu(h.doc);
  assert.equal(menu.style.position, "fixed");
  const left = Number.parseFloat(menu.style.left);
  const top = Number.parseFloat(menu.style.top);
  assert.equal(left, 192, "视口宽 320、菜单宽回退 120 时右边界夹到 192");
  assert.ok(top >= 8, "不能越过视口上边界");
  assert.ok(top + 92 <= 200, "菜单高 3*28+8=92，必须落在视口内");
  h.handle.dispose();
});

test("点击外部或 Escape 关闭菜单，焦点回到按钮", () => {
  const h = createHarness({ formats: ["svg", "png"] });
  h.button.fire("click");
  assert.equal(h.handle.menuOpen(), true);
  const baseFocus = h.button.focusCount;

  const outside = h.doc.createElement("div");
  h.doc.fire("click", { target: outside });
  assert.equal(h.handle.menuOpen(), false);
  assert.equal(findMenu(h.doc), null);
  assert.equal(h.button.focusCount, baseFocus + 1, "关闭后焦点回到按钮");

  h.button.fire("click");
  assert.equal(h.handle.menuOpen(), true);
  const escape = h.doc.fire("keydown", { key: "Escape" });
  assert.equal(escape.defaultPrevented, true);
  assert.equal(h.handle.menuOpen(), false);
  assert.equal(h.button.focusCount, baseFocus + 2);
  h.handle.dispose();
});

test("键盘：方向键移动焦点、Enter/Space 执行、Escape/Tab 关闭", async () => {
  const h = createHarness({ formats: ["svg", "png", "webp"] });
  h.button.fire("click");
  let menu = findMenu(h.doc);
  let items = menuItemElements(menu);
  assert.equal(h.doc.activeElement, items[0]);

  menu.fire("keydown", { key: "ArrowDown" });
  assert.equal(h.doc.activeElement, items[1]);
  menu.fire("keydown", { key: "ArrowDown" });
  assert.equal(h.doc.activeElement, items[2]);
  menu.fire("keydown", { key: "ArrowDown" });
  assert.equal(h.doc.activeElement, items[0], "越过末项回到第一项");
  menu.fire("keydown", { key: "ArrowUp" });
  assert.equal(h.doc.activeElement, items[2], "越过首项回到末项");

  const enter = menu.fire("keydown", { key: "Enter" });
  assert.equal(enter.defaultPrevented, true);
  assert.equal(h.handle.menuOpen(), false);
  await flush();
  assert.deepEqual(h.runs, ["webp"]);

  h.button.fire("click");
  items = menuItemElements(findMenu(h.doc));
  const spaceMenu = findMenu(h.doc);
  spaceMenu.fire("keydown", { key: "ArrowDown" });
  spaceMenu.fire("keydown", { key: " " });
  await flush();
  assert.deepEqual(h.runs, ["webp", "png"]);

  h.button.fire("click");
  findMenu(h.doc).fire("keydown", { key: "Tab" });
  assert.equal(h.handle.menuOpen(), false, "Tab 关闭菜单");
  await flush();
  assert.deepEqual(h.runs, ["webp", "png"], "Tab 不执行");

  h.button.fire("click");
  findMenu(h.doc).fire("keydown", { key: "Escape" });
  assert.equal(h.handle.menuOpen(), false);
  await flush();
  assert.deepEqual(h.runs, ["webp", "png"]);
  h.handle.dispose();
});

test("键盘事件落在 document 时（焦点被宿主抢走）也能导航与执行", async () => {
  const h = createHarness({ formats: ["svg", "png"] });
  h.button.fire("click");
  const items = menuItemElements(findMenu(h.doc));
  h.doc.fire("keydown", { key: "ArrowDown" });
  assert.equal(h.doc.activeElement, items[1]);
  h.doc.fire("keydown", { key: "Enter" });
  assert.equal(h.handle.menuOpen(), false);
  await flush();
  assert.deepEqual(h.runs, ["png"]);
  h.handle.dispose();
});

test("refresh 重新读取格式并更新文案；菜单打开时关闭", () => {
  const h = createHarness({ formats: ["png"] });
  assert.equal(h.button.getAttribute("title"), "导出为 PNG");

  h.formats.current = ["svg"];
  h.handle.refresh();
  assert.equal(h.button.getAttribute("title"), "导出为 SVG");
  assert.equal(h.button.getAttribute("aria-label"), "导出为 SVG");

  h.formats.current = ["svg", "png"];
  h.handle.refresh();
  assert.equal(h.button.getAttribute("title"), "导出");
  h.button.fire("click");
  assert.equal(h.handle.menuOpen(), true);

  h.formats.current = ["webp"];
  h.handle.refresh();
  assert.equal(h.handle.menuOpen(), false);
  assert.equal(findMenu(h.doc), null);
  assert.equal(h.button.getAttribute("title"), "导出为 WebP");
  h.handle.dispose();
});

test("0 种格式：保持原按钮文案并禁用；恢复后 refresh 解除禁用", () => {
  const h = createHarness({ formats: [] });
  assert.equal(h.button.getAttribute("title"), "导出图片");
  assert.equal(h.button.getAttribute("aria-label"), "导出图片");
  assert.equal(h.button.getAttribute("aria-disabled"), "true");

  const event = h.button.fire("click");
  assert.equal(event.defaultPrevented, true, "没有格式也要拦住宿主原生导出");

  h.formats.current = ["svg"];
  h.handle.refresh();
  assert.equal(h.button.getAttribute("aria-disabled"), null);
  assert.equal(h.button.getAttribute("title"), "导出为 SVG");
  h.handle.dispose();
});

test("dispose 恢复原始文案、移除监听且幂等；宿主改过的字段不覆盖", async () => {
  const h = createHarness({ formats: ["png"] });
  h.button.fire("click");
  await flush();
  assert.deepEqual(h.runs, ["png"]);

  h.handle.dispose();
  assert.equal(h.button.getAttribute("title"), "导出图片");
  assert.equal(h.button.getAttribute("aria-label"), "导出图片");
  const afterDispose = h.button.fire("click");
  assert.equal(afterDispose.defaultPrevented, false, "dispose 后不再拦截点击");
  await flush();
  assert.deepEqual(h.runs, ["png"], "dispose 后点击不再执行导出");
  h.handle.dispose();
  assert.equal(h.handle.menuOpen(), false);

  // 宿主中途改过的字段：dispose 只恢复仍等于我们写入值的字段。
  const changed = createHarness({ formats: ["png"] });
  changed.button.setAttribute("title", "宿主新文案");
  changed.handle.dispose();
  assert.equal(changed.button.getAttribute("title"), "宿主新文案");
  assert.equal(changed.button.getAttribute("aria-label"), "导出图片");

  // dispose 同时关闭已打开的菜单。
  const open = createHarness({ formats: ["svg", "png"] });
  open.button.fire("click");
  assert.equal(open.handle.menuOpen(), true);
  open.handle.dispose();
  assert.equal(open.handle.menuOpen(), false);
  assert.equal(findMenu(open.doc), null);
});

test("找不到导出按钮时 install 返回 no-op 且不抛", () => {
  const doc = createFakeDocument();
  const panel = doc.createElement("div");
  const handle = installFormulaPanelExport({
    document: doc,
    panel,
    resolveFormats: () => ["png"],
    run: async () => ({ ok: true }),
  });
  assert.equal(handle.menuOpen(), false);
  handle.refresh();
  handle.dispose();
  handle.dispose();
});

test("detectWebpEncoding：编码结果决定真假，异常/不可用返回 false", () => {
  assert.equal(detectWebpEncoding(createFakeDocument({ encodeWebp: true })), true);
  assert.equal(detectWebpEncoding(createFakeDocument({ encodeWebp: false })), false);
  assert.equal(detectWebpEncoding(createFakeDocument({ canvases: false })), false);

  const throwing = createFakeDocument();
  const baseCreateElement = throwing.createElement;
  throwing.createElement = (tag) => {
    const element = baseCreateElement(tag);
    if (String(tag) === "canvas") element.toDataURL = () => { throw new Error("security"); };
    return element;
  };
  assert.equal(detectWebpEncoding(throwing), false);
});

test("未注入 report 时失败走 console.warn 且不抛", async () => {
  const warnings = [];
  const previous = console.warn;
  console.warn = (message) => warnings.push(String(message));
  try {
    const h = createHarness({ formats: ["png"], run: async () => ({ ok: false, reason: "io" }), omitReport: true });
    h.button.fire("click");
    await flush();
    assert.equal(warnings.length, 1);
    assert.match(warnings[0], /io/);
    h.handle.dispose();
  } finally {
    console.warn = previous;
  }
});

test("exportButtonLabel / exportMenuItems 纯函数约定", () => {
  assert.equal(exportButtonLabel(["png"]), "导出为 PNG");
  assert.equal(exportButtonLabel(["webp"]), "导出为 WebP");
  assert.equal(exportButtonLabel(["svg", "png"]), "导出");
  assert.equal(exportButtonLabel([]), "导出");

  const items = exportMenuItems(["webp", "png", "svg", "png"], { webpSupported: false });
  assert.deepEqual(items.map((item) => item.format), ["svg", "png", "webp"], "固定顺序并去重");
  assert.deepEqual(items.map((item) => item.label), ["导出为 SVG", "导出为 PNG", "导出为 WebP"]);
  assert.deepEqual(items.map((item) => item.disabled), [false, false, true]);
  assert.equal(items[2].description, "当前环境不支持 WebP 导出");
  assert.equal(items[0].description, undefined);

  const enabled = exportMenuItems(["webp"], { webpSupported: true });
  assert.equal(enabled[0].disabled, false);
  assert.equal(enabled[0].description, undefined);
});
