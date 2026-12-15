import * as nativeMathSave from "../../src/editor/native-math-save.ts";
import * as fastpath from "../../src/renderer/fastpath/index.ts";
import * as lightPresentation from "../../src/renderer/light-math-presentation.ts";
import * as usageModule from "../../src/features/usage/index.ts";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import vm from "node:vm";
import { stripTypeScriptTypes } from "node:module";
import { createHash } from "node:crypto";
import { gzipSync, inflateSync } from "node:zlib";
import * as cache from "../../src/renderer/cache.ts";
import * as requests from "../../src/renderer/render-requests.ts";
import * as preview from "../../src/renderer/render-preview.ts";
import * as scanAdmission from "../../src/renderer/scan-admission.ts";
import * as templates from "../../src/renderer/math-source-template.ts";
import * as diagnostics from "../../src/renderer/diagnostic-view.ts";
import * as emptyFormulaView from "../../src/renderer/empty-formula-view.ts";
import * as renderFailure from "../../src/renderer/render-failure.ts";
import * as failurePolicy from "../../src/renderer/failure-policy.ts";
import * as exportClient from "../../src/features/copilot/export-client.ts";
import * as notifications from "../../src/notifications.ts";
import * as exportNotices from "../../src/features/export-notices.ts";
import * as i18nModule from "../../src/i18n/index.ts";
import * as diagnosticSourceMap from "../../src/renderer/diagnostic-source-map.ts";
// E3-02：index 新增了转换预览入口，VM 宿主必须登记该模块，否则整片宿主测试报 unexpected module。
import * as conversionPlanModule from "../../src/features/conversion/plan.ts";
import * as conversionPreview from "../../src/features/conversion/preview.ts";
import * as conversionDiffView from "../../src/features/conversion/diff-view.ts";
import * as conversionHostWriteback from "../../src/features/conversion/host-writeback.ts";
import * as conversionWriteback from "../../src/features/conversion/writeback.ts";
import * as conversionKernelPost from "../../src/features/conversion/kernel-post.ts";
import * as conversionOperation from "../../src/features/conversion/operation.ts";
import * as documentModeHost from "../../src/features/document-mode/host.ts";
import * as documentModeModule from "../../src/features/document-mode/mode.ts";
import * as documentModeSync from "../../src/features/document-mode/sync.ts";
import * as formulaEditorModule from "../../src/features/formula-editor/editor.ts";
import * as formulaEditorDialog from "../../src/features/formula-editor/dialog.ts";
import * as formulaEditorSyntax from "../../src/features/formula-editor/syntax.ts";
import * as formulaEditorDiagnostics from "../../src/features/formula-editor/diagnostics.ts";
import * as formulaEditorHighlight from "../../src/features/formula-editor/highlight.ts";
import * as snippetPreferences from "../../src/features/snippets/preferences.ts";
import * as editorSettingsModule from "../../src/features/settings/editor-settings.ts";
import * as exportSettingsModule from "../../src/features/settings/export-settings.ts";
// 原生导出接管：index 组合根在 onload 时包裹 window.fetch，这里登记真实模块，
// 让安装/释放路径照常执行（导出端点的行为由 native-export.test.mjs 覆盖）。
import * as nativeExportHooks from "../../src/features/native-export/native-export-hooks.ts";
import * as hostPlatform from "../../src/features/host-platform.ts";
import * as abortCompat from "../../src/libs/abort-compat.ts";
import * as assetSettingsModule from "../../src/features/settings/asset-settings.ts";
import * as settingsLayoutModule from "../../src/features/settings/settings-layout.ts";
import * as historySettingsModule from "../../src/features/settings/history-settings.ts";
import * as editorInputModule from "../../src/features/editor-input/index.ts";
import * as historyCaptureModule from "../../src/features/formula-history/capture.ts";
import * as historyCaptureContextModule from "../../src/features/formula-history/capture-context.ts";
import * as historyStoreModule from "../../src/features/formula-history/store.ts";
import * as historyHostStoreModule from "../../src/features/formula-history/host-store.ts";
import * as historyRestoreModule from "../../src/features/formula-history/restore.ts";
import * as historyUiModule from "../../src/features/formula-history/ui.ts";
import * as historyTypesModule from "../../src/features/formula-history/types.ts";
import * as pluginPrivateJson from "../../src/features/resources/plugin-private-json.ts";
import * as presetsModule from "../../src/features/presets/presets.ts";
import * as presetsStorage from "../../src/features/presets/storage.ts";
import * as presetsInvalidation from "../../src/features/presets/invalidation.ts";
import * as conversionContent from "../../src/features/conversion/content.ts";
import * as presetsEditorForm from "../../src/features/presets/editor-form.ts";
import * as scopedPresetEditor from "../../src/features/presets/scoped-editor.ts";
import * as scopedPresetDialog from "../../src/features/presets/scoped-dialog.ts";
import * as resourcePaths from "../../src/features/resources/paths.ts";
import * as fontsStack from "../../src/features/fonts/stack.ts";
import * as fontsCoverageIndex from "../../src/features/fonts/coverage-index.ts";
import * as fontsManifest from "../../src/features/fonts/manifest.ts";
import * as fontsImportedStore from "../../src/features/fonts/imported-store.ts";
import * as packagesInstall from "../../src/features/packages/install.ts";
import * as packageDependencies from "../../src/features/packages/dependencies.ts";
import * as packageSnapshots from "../../src/features/packages/snapshot.ts";
import * as documentWorkerPool from "../../src/typst/document-worker-pool.ts";
import * as packagesValidate from "../../src/features/packages/validate.ts";
import * as packagesIntegrity from "../../src/features/packages/integrity.ts";
import * as packagesManager from "../../src/features/packages/manager.ts";
import * as packagesScope from "../../src/features/packages/scope.ts";
import * as typstBlockDetect from "../../src/features/typst-block/detect.ts";
import * as typstBlockIsolation from "../../src/features/typst-block/isolation.ts";
import * as typstBlockPreview from "../../src/features/typst-block/preview.ts";
import * as pluginAssetBase from "../../src/typst/plugin-asset-base.ts";
import * as resourcesKernelFile from "../../src/features/resources/kernel-file.ts";
import * as resourcesPolicy from "../../src/features/resources/policy.ts";
import * as resourcesDocDir from "../../src/features/resources/doc-dir.ts";
import * as fontsTtf from "../../src/features/fonts/ttf.ts";
import * as fontsCustom from "../../src/features/fonts/custom.ts";
import * as presetsDiagnosticHint from "../../src/features/presets/diagnostic-hint.ts";
import * as presetsTargets from "../../src/features/presets/targets.ts";
import * as presetsBackup from "../../src/features/presets/backup.ts";
import * as svgExport from "../../src/features/formula-export/svg-export.ts";
import * as exportActions from "../../src/features/formula-export/export-actions.ts";
import * as formulaPngOptions from "../../src/features/formula-export/single-formula-options.ts";
import * as numberedSvg from "../../src/features/formula-export/numbered-svg.ts";
import * as formulaExportMenu from "../../src/features/formula-export/export-menu.ts";
import * as referenceTemplate from "../../src/features/equation-reference/template.ts";
import * as templateEditor from "../../src/features/equation-reference/template-editor.ts";
import * as referenceDialog from "../../src/features/equation-reference/template-dialog.ts";
import * as inlineTemplate from "../../src/features/equation-reference/inline-template.ts";
import * as referenceAttributes from "../../src/features/equation-reference/attributes.ts";
import * as equationPreview from "../../src/features/equation-reference/preview.ts";
import * as equationCaption from "../../src/features/equation-reference/caption.ts";
import * as equationSession from "../../src/features/equation-reference/session.ts";
import * as equationDisplay from "../../src/features/equation-reference/display.ts";
import * as equationLabel from "../../src/features/equation-reference/label.ts";
import * as equationOutline from "../../src/features/equation-reference/outline.ts";
import * as documentExporter from "../../src/features/formula-export/document-export-pipeline.ts";
import * as documentExportJob from "../../src/features/formula-export/document-export-job.ts";
import * as documentExportInput from "../../src/features/formula-export/document-export-input.ts";
import * as documentExportKatex from "../../src/features/formula-export/native-katex-export.ts";
import * as documentExportDialog from "../../src/features/formula-export/document-export-dialog.ts";
import * as documentExportMenu from "../../src/features/formula-export/document-export-menu.ts";
import * as notePdfExport from "../../src/features/formula-export/note-pdf-export.ts";
import * as formulaIndexDialog from "../../src/features/formula-index/dialog.ts";
import {indexFormulaSnapshot} from "../../src/features/formula-index/index.ts";
import * as formulaAgentDiagnostics from "../../src/features/agent-api/diagnostics.ts";
import * as typstDocumentDialog from "../../src/features/typst-document/dialog.ts";
import * as symbolLibrary from "../../src/features/symbol-library/library.ts";
import * as svgSanitizer from "../../src/renderer/svg-sanitizer.ts";
import * as svgLayout from "../../src/renderer/svg-layout.ts";
import * as formulaEditorPreviewSource from "../../src/features/formula-editor/preview-source.ts";
import * as blockPresentation from "../../src/renderer/block-presentation.ts";
import * as surface from "../../src/renderer/render-surface.ts";
import * as schedulerAdapter from "../../src/renderer/compile-scheduler-adapter.ts";
import { measureTypstCompileOutput, TypstCompileServiceError } from "../../src/typst/worker-service.ts";
import { validateMainMessage } from "../../src/typst/worker-protocol.ts";

const entrySource = await readFile(new URL("../../src/index.ts", import.meta.url), "utf8");
function compileEntryForVm(source) {
  let code = stripTypeScriptTypes(source, { mode: "strip" });
  code = code.replace(/^import\s+\{([^}]+)\}\s+from\s+"([^"\r\n]+)";/gm, (_declaration, clause, name) => {
    const bindings = clause.split(",").map((binding) => binding.trim()).filter(Boolean);
    assert.ok(bindings.length > 0, "entry imports must have named bindings");
    for (const binding of bindings) {
      assert.match(binding, /^[A-Za-z_$][\w$]*(?:\s+as\s+[A-Za-z_$][\w$]*)?$/);
    }
    const fields = bindings.map((binding) => binding.replace(/\s+as\s+/, ": ")).join(", ");
    return `const { ${fields} } = require(${JSON.stringify(name)});`;
  });
  code = code.replace(/^import\s+\*\s+as\s+([A-Za-z_$][\w$]*)\s+from\s+"([^"\r\n]+)";/gm,
    (_declaration, binding, name) => `const ${binding} = require(${JSON.stringify(name)});`);
  assert.doesNotMatch(code, /^\s*import\b/m, "unsupported entry import form");
  assert.equal((code.match(/export default class TypstPlugin\b/g) ?? []).length, 1);
  code = code.replace("export default class TypstPlugin", "class TypstPlugin");
  assert.doesNotMatch(code, /^\s*export\b/m, "unsupported entry export form");
  return `${code}\nexports.default = TypstPlugin;`;
}

const entryCode = compileEntryForVm(entrySource);

test("entry VM bootstrap uses builtin stripping and rejects unsupported module syntax", () => {
  const source = 'import { input as value } from "local-module"; export default class TypstPlugin { field: number = value; }';
  const code = compileEntryForVm(source);
  const exports = {};
  vm.runInNewContext(code, { exports, require: (name) => {
    assert.equal(name, "local-module");
    return { input: 42 };
  } });
  assert.equal(new exports.default().field, 42);
  assert.throws(() => compileEntryForVm('import "side-effect-module";\nexport default class TypstPlugin {}'), /unsupported entry import/);
  assert.throws(() => compileEntryForVm('import other from "default-module";\nexport default class TypstPlugin {}'), /unsupported entry import/);
  assert.throws(() => compileEntryForVm('export const other = 1;\nexport default class TypstPlugin {}'), /unsupported entry export/);
});

class FakeElement {
  constructor(tagName, ownerDocument) {
    this.tagName = tagName.toUpperCase();
    this.ownerDocument = ownerDocument;
    this.nodeType = 1;
    this.parentElement = null;
    this.children = [];
    this.attributes = new Map();
    this.shadowRoot = null;
    this.classList = {
      contains: (token) => (this.getAttribute("class") ?? "").split(" ").includes(token),
      add: (token) => this.setAttribute("class", `${this.getAttribute("class") ?? ""} ${token}`.trim()),
      remove: (token) => this.setAttribute("class", (this.getAttribute("class") ?? "").split(" ").filter((item) => item !== token).join(" ")),
    };
  }
  get firstElementChild() { return this.children[0] ?? null; }
  // 真实 DOM 的 childNodes 还包含文本节点；替身把文本存在 this.text，这里只暴露元素子节点，
  // 足以覆盖"接管前保存 / 清理时恢复"的断言。
  get childNodes() { return this.children; }
  get parentNode() { return this.parentElement; }
  get isConnected() { return this === this.ownerDocument.body || this === this.ownerDocument.head || Boolean(this.parentElement?.isConnected); }
  get textContent() { return this.text ?? this.children.map((child) => child.textContent).join(""); }
  set textContent(text) { this.replaceChildren(); this.text = text; }
  get innerHTML() { return this.textContent; }
  set innerHTML(text) { this.textContent = text; }
  hasAttribute(name) { return this.attributes.has(name); }
  getAttribute(name) { return this.attributes.get(name) ?? null; }
  setAttribute(name, value) { this.attributes.set(name, String(value)); }
  removeAttribute(name) { this.attributes.delete(name); }
  addEventListener(type, listener) {
    if (this.listeners === undefined) this.listeners = [];
    this.listeners.push({ type, listener });
  }
  removeEventListener(type, listener) {
    this.listeners = (this.listeners ?? []).filter(item => item.type !== type || item.listener !== listener);
  }
  append(...children) {
    for (const child of children) {
      child.remove();
      child.parentElement = this;
      this.children.push(child);
    }
  }
  appendChild(child) { this.append(child); return child; }
  insertBefore(child, before) {
    if (before === null) return this.appendChild(child);
    child.remove();
    const index = this.children.indexOf(before);
    assert.ok(index >= 0, "insertBefore requires an existing child");
    this.children.splice(index, 0, child);
    child.parentElement = this;
    return child;
  }
  removeChild(child) {
    assert.equal(child.parentElement,this,"removeChild must target an owned child");
    child.remove();
    return child;
  }
  replaceChildren(...children) {
    for (const child of this.children) child.parentElement = null;
    this.children = [];
    this.text = undefined;
    this.append(...children);
    this.ownerDocument.mutations.push({ type: "childList", target: this, addedNodes: children });
  }
  remove() {
    if (this.parentElement) {
      this.parentElement.children = this.parentElement.children.filter((child) => child !== this);
      this.parentElement = null;
    }
  }
  contains(element) { return element === this || this.children.some((child) => child.contains(element)); }
  cloneNode(deep = false) {
    const clone = new FakeElement(this.tagName, this.ownerDocument);
    for (const [name, value] of this.attributes) clone.attributes.set(name, value);
    if (this.text !== undefined) clone.text = this.text;
    if (deep) for (const child of this.children) clone.append(child.cloneNode(true));
    return clone;
  }
  matches(selector) {
    // 通用单类选择器（如 `.protyle-action__language`、`.hljs`）：真实 DOM 支持，替身也要支持。
    const simpleClass = /^\.([A-Za-z0-9_-]+)$/.exec(selector);
    if (simpleClass !== null) return this.classList.contains(simpleClass[1]);
    if (selector === ".protyle") return this.classList.contains("protyle");
    if (selector === ".protyle-wysiwyg") return this.classList.contains("protyle-wysiwyg");
    if (selector === "span[data-type='inline-math']") return this.tagName === "SPAN" && this.getAttribute("data-type") === "inline-math";
    if (selector === 'div.render-node[data-type="NodeMathBlock"]') return this.tagName === "DIV" && this.classList.contains("render-node") && this.getAttribute("data-type") === "NodeMathBlock";
    const hidePrefix = '.protyle-wysiwyg[data-typst-math="1"] ';
    if (selector.startsWith(hidePrefix)) {
      const root = this.closest(".protyle-wysiwyg");
      return root !== null &&
        root.getAttribute("data-typst-math") === "1" &&
        this.matchesCompound(selector.slice(hidePrefix.length));
    }
    // 支持逗号分隔的选择器列表（生产代码里常见 `[data-type="X"], span[data-type="Y"]` 这种写法）。
    const groups = selector.split(",").map((part) => part.trim()).filter((part) => part.length > 0);
    if (groups.length > 1) {
      return groups.some((group) => this.matches(group));
    }
    // 支持 token 匹配选择器 `[attr~="value"]`（data-type 是空格分隔列表，如 "strong inline-math"）。
    const attributeToken = /^\[([^\]=~]+)~=(?:"([^"]*)"|'([^']*)')\]$/.exec(selector);
    if (attributeToken !== null) {
      const wanted = attributeToken[2] ?? attributeToken[3];
      const actual = this.getAttribute(attributeToken[1]);
      return typeof actual === "string" && actual.split(/\s+/).includes(wanted);
    }
    // 支持带值属性选择器（单双引号均可）。
    const attributeWithValue = /^\[([^\]=]+)=(?:"([^"]*)"|'([^']*)')\]$/.exec(selector);
    if (attributeWithValue !== null) {
      const expected = attributeWithValue[2] ?? attributeWithValue[3];
      return this.getAttribute(attributeWithValue[1]) === expected;
    }
    const attribute = /^\[([^\]]+)\]$/.exec(selector);
    if (attribute !== null) return this.getAttribute(attribute[1]) !== null;
    // 其余形态（如 `span[data-type~="inline-math"]`）交给通用解析。
    return this.matchesSimple(selector);
  }
  matchesCompound(selector) {
    const negativeAttributes = [];
    const base = selector.replace(/:not\(\[([^\]]+)\]\)/g, (_match, name) => {
      negativeAttributes.push(name);
      return "";
    });
    if (negativeAttributes.some((name) => this.getAttribute(name) !== null)) return false;
    return this.matchesSimple(base);
  }
  matchesSimple(selector) {
    const tag = /^[a-z]+/i.exec(selector)?.[0];
    if (tag !== undefined && this.tagName !== tag.toUpperCase()) return false;
    for (const [, token] of selector.matchAll(/\.([\w-]+)/g)) {
      if (!this.classList.contains(token)) return false;
    }
    // 支持 `[attr]`、`[attr="v"]`、`[attr~="v"]`（token 匹配，data-type 是空格分隔列表）。
    const attributePattern = /\[([^\]=~*]+)(?:([~*]?)="([^"]*)")?\]/g;
    let match;
    while ((match = attributePattern.exec(selector)) !== null) {
      const value = this.getAttribute(match[1]);
      if (value === null) return false;
      if (match[3] === undefined) continue;
      if (match[2] === "*") {
        if (!value.includes(match[3])) return false;
      } else if (match[2] === "~") {
        if (!value.split(/\s+/).includes(match[3])) return false;
      } else if (value !== match[3]) {
        return false;
      }
    }
    return true;
  }
  closest(selector) { return this.matches(selector) ? this : this.parentElement?.closest(selector) ?? null; }
  querySelector(selector) { return this.querySelectorAll(selector)[0] ?? null; }
  querySelectorAll(selector) { return this.children.flatMap((child) => [...(child.matches(selector) ? [child] : []), ...child.querySelectorAll(selector)]); }
  attachShadow() {
    this.shadowRoot = new FakeElement("shadow-root", this.ownerDocument);
    return this.shadowRoot;
  }
}

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((accept, decline) => { resolve = accept; reject = decline; });
  return { promise, resolve, reject };
}

const compileError = {
  kind: "compile-error",
  outcome: { status: "compile-error", errorCount: 1, diagnostics: [{ severity: "error", message: "bad source" }] },
};
const success = { kind: "success", svg: "safe-svg", inlineBaselineEm: 1 };

const hiddenSelectorFor = (display) => {
  const base = display === "block"
    ? 'div.render-node[data-type="NodeMathBlock"]'
    : 'span[data-type="inline-math"]';
  return `.protyle-wysiwyg[data-typst-math="1"] ${base}:not([data-render-typst])`;
};
const exemptHiddenSelectorFor = (display) => `${hiddenSelectorFor(display)}:not([data-typst-katex-fallback])`;

function writeHostKatex(document, target) {
  const katex = document.createElement("span");
  katex.setAttribute("class", "katex");
  katex.text = "host KaTeX";
  if (target.tagName === "DIV") {
    const frame = target.firstElementChild;
    if (frame !== null) frame.replaceChildren(katex);
    else target.append(katex);
  } else {
    target.replaceChildren(katex);
  }
}

async function createHost(display = "block", raw = false, registry = false, options = {}) {
  const document = { mutations: [], createElement: (tagName) => new FakeElement(tagName, document) };
  document.body = document.createElement("body");
  document.head = document.createElement("head");
  if (options.frontend) {
    document.documentElement = document.createElement("html");
    document.documentElement.setAttribute("data-frontend", options.frontend);
  }
  document.baseURI = options.documentBaseURI ?? "http://test/stage/build/desktop/";
  for (const [parent, values] of [[document.head, options.assetPrefixes ?? []], [document.body, options.bodyAssetPrefixes ?? []]]) {
    for (const value of values) {
      const item = document.createElement("meta");
      item.setAttribute("name", pluginAssetBase.typstAssetPrefixMetaName);
      if (value !== null) item.setAttribute("content", value);
      parent.append(item);
    }
  }
  document.querySelectorAll = (selector) => document.body.querySelectorAll(selector);
  // document 级监听器（E2-02 双击入口用）：记录后可由测试触发。
  const documentListeners = new Map();
  document.addEventListener = (type, listener) => {
    if (!documentListeners.has(type)) documentListeners.set(type, []);
    documentListeners.get(type).push(listener);
  };
  document.removeEventListener = (type, listener) => {
    const list = documentListeners.get(type);
    if (!list) return;
    const index = list.indexOf(listener);
    if (index >= 0) list.splice(index, 1);
  };
  document.getElementById = () => null;
  // 同一文档可以有多个视图（页签/浮窗）：每个视图有自己的 wysiwyg 根与公式节点。
  const create_view = () => {
    const root = document.createElement("div");
    root.setAttribute("class", "protyle-wysiwyg");
    const element = document.createElement(display === "block" ? "div" : "span");
    element.setAttribute("data-type", display === "block" ? "NodeMathBlock" : "inline-math");
    element.setAttribute("data-content", options.content ?? (raw ? "\\traw{hello}" : "\\t{x}"));
    if (display === "block") {
      element.setAttribute("class", "render-node");
      element.append(document.createElement("div"));
    }
    options.initializeFormula?.(element, document);
    if (options.marker) {
      const marker = document.createElement("div");
      marker.text = "<!-- typst-math -->";
      root.append(marker);
    }
    root.append(element);
    if (options.emptyView) element.remove();
    // options.docId：模拟真实结构 protyle[data-doc-id] > protyle-wysiwyg > 块，
    // 让"按文档作用域的预设"能在测试里被真实验证。
    if (typeof options.docId === "string" && options.docId.length > 0) {
      const protyleWrapper = document.createElement("div");
      protyleWrapper.setAttribute("class", "protyle");
      protyleWrapper.setAttribute("data-doc-id", options.docId);
      protyleWrapper.append(root);
      document.body.append(protyleWrapper);
    } else {
      document.body.append(root);
    }
    return { root, element, protyle: { contentElement: root, wysiwyg: { element: root } } };
  };
  const views = [create_view()];
  for (let index = 1; index < (options.views ?? 1); index += 1) {
    views.push(create_view());
  }
  const { root, element, protyle } = views[0];
  // 同一个事件名允许注册多个监听器（多 protyle 的 loaded/destroy 各自触发）；
  // events.get(name) 返回按当前监听器列表分发的函数，保持既有调用方式。
  const events = new Map();
  const eventListeners = new Map();
  const jobs = [];
  const sessionListeners = new Set();
  const observers = [];
  const observerDisconnects = [];
  const timers = new Map();
  const timerLog = [];
  let timerSequence = 0;
  let disposed = false;
  let disposeCalls = 0;
  let unregisterCalls = 0;
  let registeredRenderer = null;
  const rerenders = [];
  /** window 级监听器（storage 同步用）与 localStorage 替身。 */
  const windowListeners = new Map();
  const storageWrites = [];
  const runtimeWindow = {
    addEventListener: (type, listener) => {
      if (!windowListeners.has(type)) windowListeners.set(type, []);
      windowListeners.get(type).push(listener);
    },
    removeEventListener: (type, listener) => {
      const list = windowListeners.get(type);
      if (!list) return;
      const index = list.indexOf(listener);
      if (index >= 0) list.splice(index, 1);
    },
    localStorage: {
      setItem: (key, value) => storageWrites.push([key, value]),
      getItem: () => null,
    },
    Protyle: {
      mathRender: (target) => {
        rerenders.push({
          element: target,
          renderState: target.getAttribute("data-render"),
          typstState: target.getAttribute("data-render-typst"),
        });
        writeHostKatex(document, target);
        return Promise.resolve();
      },
    },
  };
  const notices = [];
  /**
   * 转换入口的内核替身：一个极小的内存内核，只实现 getBlockKramdown / updateBlock。
   * 默认行为足以让"预览 → 再次点击写入"跑通；测试可用 kernelOverride 模拟 stale、
   * API 失败等分支，不需要真实宿主。
   */
  const kernelStore = new Map();
  const kernelAttrs = new Map();
  const fetchPostCalls = [];
  /** saveData 的调用记录（行为测试用）。 */
  const dataWrites = [];
  const readCounts = new Map();
  const diskPrivateWrites = new Map();
  const readStored = name => diskPrivateWrites.has(name) ? diskPrivateWrites.get(name) : options.dataStore?.[name] ?? null;
  let kernelOverride = null;
  const fetchPost = (url, data, callback) => {
    fetchPostCalls.push([url, data]);
    const overridden = typeof kernelOverride === "function" ? kernelOverride(url, data) : undefined;
    if (overridden !== undefined) {
      if (overridden && typeof overridden.then === "function") void overridden.then(callback);
      else callback(overridden);
      return;
    }
    if (url === "/api/block/getBlockKramdown") {
      const content = kernelStore.get(data.id);
      callback(content === undefined
        ? { code: -1, msg: "block not found" }
        : { code: 0, data: { kramdown: `$$\n${content}\n$$` } });
      return;
    }
    if (url === "/api/attr/getBlockAttrs") {
      const attrs = kernelAttrs.get(data.id);
      callback(attrs === undefined ? { code: -1, msg: "block not found" } : { code: 0, data: { attrs: { ...attrs } } });
      return;
    }
    if (url === "/api/attr/setBlockAttrs") {
      const attrs = kernelAttrs.get(data.id) ?? {};
      for (const [name, value] of Object.entries(data.attrs ?? {})) {
        if (value === null) delete attrs[name];
        else attrs[name] = value;
      }
      kernelAttrs.set(data.id, attrs);
      callback({ code: 0 });
      return;
    }
    if (url === "/api/block/updateBlock") {
      const matched = /^\$\$\n([\s\S]*)\n\$\$$/.exec(String(data.data ?? ""));
      if (matched === null) {
        callback({ code: -1, msg: "invalid markdown" });
        return;
      }
      kernelStore.set(data.id, matched[1]);
      callback({ code: 0 });
      return;
    }
    callback({ code: -1, msg: `unexpected path ${url}` });
  };
  const createdRenderKeys = [];
  let compileServiceOptions;
  const assetIdentity = Object.freeze({
    sdkVersion: "0.6.1-rc3",
    compilerSha256: "a".repeat(64),
    rendererSha256: "b".repeat(64),
    fontDigest: "c".repeat(64),
    resourceLockDigest: "d".repeat(64),
  });
  const runtimeAssets = Object.freeze([
    { path: "wasm/typst_ts_web_compiler_bg.wasm", size: 1, sha256: "a".repeat(64) },
    { path: "wasm/typst_ts_renderer_bg.wasm", size: 1, sha256: "b".repeat(64) },
    { path: "fonts/Test.ttf", size: 4, sha256: "e".repeat(64) },
  ]);
  const cacheModule = {
    ...cache,
    createCompileContextKey: (context, options) => {
      const key = cache.createCompileContextKey(context, options);
      createdRenderKeys.push({ key, context });
      return key;
    },
  };
  // 只观察真实适配器的 compile 请求（priority 是否按生产映射传入），不改执行语义。
  const compileRequests = [];
  const adapters = [];
  const releaseCalls = [];
  const diagnosticsPresented = [];
  const editor = { factoryCalls: 0, enhanced: [], disposals: 0, options: null };
  /** 顶栏按钮：此前完全没有替身，导致组合根的顶栏接线（档位切换、转换预览）从未被测过。 */
  const topBarButtons = [];
  class Plugin {
    addTopBar(options) {
      topBarButtons.push(options);
      const element = document.createElement("div");
      if (typeof options?.title === "string") element.setAttribute("title", options.title);
      return element;
    }
    constructor() {
      if (registry) {
        this.registerMathRenderer = (_name, renderer) => { registeredRenderer = renderer; };
        this.unregisterMathRenderer = () => { unregisterCalls += 1; registeredRenderer = null; };
      }
    }
    name = "test-plugin";
    eventBus = {
      on: (name, callback) => {
        if (!eventListeners.has(name)) eventListeners.set(name, []);
        eventListeners.get(name).push(callback);
        events.set(name, (event) => {
          for (const listener of [...(eventListeners.get(name) ?? [])]) listener(event);
        });
      },
      off: (name, callback) => {
        const listeners = eventListeners.get(name);
        if (!listeners) return;
        const index = listeners.indexOf(callback);
        if (index >= 0) listeners.splice(index, 1);
        if (listeners.length === 0) {
          eventListeners.delete(name);
          events.delete(name);
        }
      },
    };
    // 行为测试需要观测"真的写了什么"：记录 saveData 的 (文件名, 内容)。
    loadData = async (name) => {
      options.observeLoadData?.(name);
      return name==='packages.json'&&Object.hasOwn(options,'cachedPackageValue')
        ? options.cachedPackageValue : readStored(name);
    };
    saveData = async (name, value) => {
      dataWrites.push([name, value]);
      const fault=name==='presets.json'?options.presetFault:name==='packages.json'?options.packageFault:name==='fonts.json'?options.fontFault:name==='settings.json'?options.settingsFault:null;
      if (!fault && ['presets.json','packages.json','fonts.json','settings.json'].includes(name)) diskPrivateWrites.set(name,value);
      return {code:fault==='receipt'?-1:0};
    };
  }
  const hostMathApi = {};
  // 原生导出接管会包裹 window.fetch；给它一个与组合根默认一致、绝不外网的替身，
  // 这样安装/恢复真实执行，也不会让宿主级用例碰真实网络。
  const harnessFetch = async (url, init) => {
    if (url === '/api/file/getFile') {
      const path=JSON.parse(init?.body??'{}').path;
      const file=typeof path==='string'?/^\/data\/storage\/petal\/test-plugin\/(packages|presets|fonts|settings)\.json$/.exec(path):null;
      if(file){
        options.observePrivateRead?.(file[1],init);
        const count=(readCounts.set(file[1],(readCounts.get(file[1])??0)+1));
        const override=options.privateRead?.(file[1],count);
        if(override!==undefined)return override;
        const value=readStored(`${file[1]}.json`);
        return value===null?new Response('{"code":404,"msg":"missing"}',{status:202}):
          new Response(typeof value==='string'?value:JSON.stringify(value));
      }
      // 公式历史分片：默认没有历史（202 + kernel missing envelope），不落到测试注入的 fetch，
      // 否则会把历史读取误当成插件资产请求（污染 base URL 等断言）。
      if(typeof path==='string' && path.startsWith('/data/storage/petal/test-plugin/')){
        return new Response('{"code":404,"msg":"missing"}',{status:202});
      }
    }
    if (options.fetch) return options.fetch(url,init);
    throw new Error(`unexpected fetch: ${String(url)}`);
  };
  runtimeWindow.fetch = harnessFetch;
  const modules = {
    siyuan: {
      Plugin,
      getAllEditor: options.listOpenEditors ? () => views.map(({ protyle }) => ({ protyle })) : undefined,
      ProtyleMethod: hostMathApi,
      Setting: class {
        items = [];
        constructor({confirmCallback, destroyCallback}) { this.confirm = confirmCallback; this.cancel = destroyCallback; }
        addItem(item) { this.items.push(item); }
      },
      showMessage: (...args) => notices.push(args),
      fetchPost,
    },
    "./editor/scrollbars.ts": await import("../../src/editor/scrollbars.ts"),
    "./editor/select-controls.ts": await import("../../src/editor/select-controls.ts"),
    "./editor/formula-panel-tools.ts": await import("../../src/editor/formula-panel-tools.ts"),
    "./editor/keyword-tracker.ts": await import("../../src/editor/keyword-tracker.ts"),
    "./editor/motion.ts": await import("../../src/editor/motion.ts"),
    "./editor/panel-motion.ts": await import("../../src/editor/panel-motion.ts"),
    "./editor/tool-popup.ts": await import("../../src/editor/tool-popup.ts"),
    "./editor/panel-viewport.ts": await import("../../src/editor/panel-viewport.ts"),
    "./editor/panel-close.ts": await import("../../src/editor/panel-close.ts"),
    "./editor/native-math-save.ts": nativeMathSave,
    "./editor/native-math-editor.ts": {
      createNativeMathEditorEnhancer: (options) => {
        editor.factoryCalls += 1;
        editor.options = options;
        return {
          enhance: (detail) => { editor.enhanced.push(detail); return true; },
          reconcileReplacements() {},
          dispose: () => { editor.disposals += 1; },
        };
      },
    },
    "./renderer/cache.ts": cacheModule,
    "./renderer/render-requests.ts": requests,
    "./renderer/render-preview.ts": preview,
    "./renderer/scan-admission.ts": scanAdmission,
    "./renderer/math-source-template.ts": templates,
    // E1-05：index 在呈现前把诊断位置映射回用户源码，宿主用真实模块即可。
    "./renderer/diagnostic-source-map.ts": diagnosticSourceMap,
    "./features/conversion/plan.ts": conversionPlanModule,
    "./features/conversion/preview.ts": conversionPreview,
    "./features/conversion/diff-view.ts": conversionDiffView,
    "./features/conversion/host-writeback.ts": conversionHostWriteback,
    "./features/conversion/writeback.ts": conversionWriteback,
    "./features/conversion/kernel-post.ts": conversionKernelPost,
    "./features/conversion/operation.ts": conversionOperation,
    "./features/document-mode/host.ts": documentModeHost,
    "./features/document-mode/mode.ts": documentModeModule,
    "./features/document-mode/sync.ts": documentModeSync,
    "./features/formula-editor/editor.ts": formulaEditorModule,
    "./features/formula-editor/dialog.ts": formulaEditorDialog,
    "./features/formula-editor/syntax.ts": formulaEditorSyntax,
    "./features/formula-editor/diagnostics.ts": formulaEditorDiagnostics,
    "./features/formula-editor/highlight.ts": formulaEditorHighlight,
    "./features/snippets/preferences.ts": snippetPreferences,
    "./features/usage/index.ts": usageModule,
    "./features/settings/editor-settings.ts": editorSettingsModule,
    "./features/settings/export-settings.ts": exportSettingsModule,
    "./features/native-export/native-export-hooks.ts": nativeExportHooks,
    "./features/host-platform.ts": hostPlatform,
    "./libs/abort-compat.ts": abortCompat,
    "./features/settings/asset-settings.ts": assetSettingsModule,
    "./features/settings/settings-layout.ts": settingsLayoutModule,
    "./features/settings/history-settings.ts": historySettingsModule,
    "./features/inline-margin.ts": {
      normalizeInlineMarginSettings: (raw) => ({
        enabled: raw?.inlineMarginEnabled === true || raw?.enabled === true,
        left: typeof (raw?.inlineMarginLeft ?? raw?.left) === "number" ? (raw.inlineMarginLeft ?? raw.left) : 0,
        right: typeof (raw?.inlineMarginRight ?? raw?.right) === "number" ? (raw.inlineMarginRight ?? raw.right) : 0,
        mode: (raw?.inlineMarginMode ?? raw?.mode) === "always" ? "always" : "adjacent",
      }),
      resolveInlineMarginPlan: (settings, context) => {
        const enabled = settings?.inlineMarginEnabled === true || settings?.enabled === true;
        const left = settings?.inlineMarginLeft ?? settings?.left ?? 0;
        const right = settings?.inlineMarginRight ?? settings?.right ?? 0;
        const mode = settings?.inlineMarginMode ?? settings?.mode;
        if (!enabled) return { applyLeft: false, applyRight: false };
        const ok = (value, adjacent) => value > 0 && (mode === "always" || adjacent === true);
        return { applyLeft: ok(left, context?.leftText), applyRight: ok(right, context?.rightText) };
      },
    },
    "./features/settings/shortcut-settings.ts": {
      defaultShortcuts: { exportImage: "Ctrl+Alt+D", pin: "Ctrl+Alt+P", close: "Escape" },
      normalizeShortcut: (value) => typeof value === "string" ? value : "",
      eventToShortcut: (event) => [event.ctrlKey ? "Ctrl" : "", event.altKey ? "Alt" : "", event.shiftKey ? "Shift" : "", event.metaKey ? "Meta" : "", event.key].filter(Boolean).join("+"),
      matchesShortcut: (event, shortcut) => {
        if (typeof shortcut !== "string" || shortcut.length === 0) return false;
        const parts = shortcut.split("+");
        const key = parts.pop();
        const expected = { Ctrl: parts.includes("Ctrl"), Alt: parts.includes("Alt"), Shift: parts.includes("Shift"), Meta: parts.includes("Meta") };
        return (event.key === key || event.key?.toLowerCase() === key?.toLowerCase()) && !!event.ctrlKey === expected.Ctrl && !!event.altKey === expected.Alt && !!event.shiftKey === expected.Shift && !!event.metaKey === expected.Meta;
      },
      shortcutHint: (label, shortcut) => shortcut ? `${label} (${shortcut})` : label,
      isRecordingModifier: () => false,
    },
    "./features/settings/color-scheme-settings.ts": {
      defaultColorScheme: { preset: "auto", fill: "var(--b3-theme-on-background)", stroke: "var(--b3-theme-on-background)", background: "transparent", error: "var(--b3-theme-error)", warning: "var(--b3-theme-warning)", muted: "var(--b3-theme-on-surface-light)", ghostOpacity: 0.55 },
      parseColorScheme: (raw) => (raw && typeof raw === "object" ? raw : { preset: "auto", fill: "var(--b3-theme-on-background)", stroke: "var(--b3-theme-on-background)", background: "transparent", error: "var(--b3-theme-error)", warning: "var(--b3-theme-warning)", muted: "var(--b3-theme-on-surface-light)", ghostOpacity: 0.55 }),
      colorSchemeVariables: () => ({}),
      createColorSchemeStore: (initial) => ({ get: () => initial, update: async () => ({ ok: true }) }),
      buildColorSchemeItems: () => [],
    },
    "./features/editor-input/index.ts": editorInputModule,
    "./features/formula-history/capture.ts": historyCaptureModule,
    "./features/formula-history/capture-context.ts": historyCaptureContextModule,
    "./features/formula-history/store.ts": historyStoreModule,
    "./features/formula-history/host-store.ts": historyHostStoreModule,
    "./features/formula-history/restore.ts": historyRestoreModule,
    "./features/formula-history/ui.ts": historyUiModule,
    "./features/formula-history/types.ts": historyTypesModule,
    "./features/resources/plugin-private-json.ts": pluginPrivateJson,
    "./features/presets/presets.ts": presetsModule,
    "./features/presets/storage.ts": presetsStorage,
    "./features/presets/invalidation.ts": presetsInvalidation,
    "./features/conversion/content.ts": conversionContent,
    "./features/presets/editor-form.ts": presetsEditorForm,
    "./features/presets/scoped-editor.ts": scopedPresetEditor,
    "./features/presets/scoped-dialog.ts": scopedPresetDialog,
    "./features/resources/paths.ts": resourcePaths,
    "./features/fonts/stack.ts": fontsStack,
    "./features/fonts/coverage-index.ts": fontsCoverageIndex,
    "./features/fonts/manifest.ts": fontsManifest,
    "./features/fonts/imported-store.ts": fontsImportedStore,
    "./features/packages/install.ts": packagesInstall,
    "./features/packages/dependencies.ts": packageDependencies,
    "./features/packages/snapshot.ts": packageSnapshots,
    "./typst/document-worker-pool.ts": documentWorkerPool,
    "./features/packages/validate.ts": packagesValidate,
    "./features/packages/integrity.ts": packagesIntegrity,
    "./features/packages/manager.ts": packagesManager,
    "./features/packages/scope.ts": packagesScope,
    "./features/typst-block/detect.ts": typstBlockDetect,
    "./features/typst-block/isolation.ts": typstBlockIsolation,
    "./features/typst-block/preview.ts": typstBlockPreview,
    "./features/resources/kernel-file.ts": resourcesKernelFile,
    "./features/resources/policy.ts": resourcesPolicy,
    "./features/resources/doc-dir.ts": resourcesDocDir,
    "./features/fonts/ttf.ts": fontsTtf,
    "./features/fonts/custom.ts": fontsCustom,
    "./features/presets/diagnostic-hint.ts": presetsDiagnosticHint,
    "./features/presets/targets.ts": presetsTargets,
    "./features/presets/backup.ts": presetsBackup,
    "./features/formula-export/svg-export.ts": svgExport,
    "./features/formula-export/export-actions.ts": exportActions,
    "./features/formula-export/single-formula-options.ts": formulaPngOptions,
    "./features/formula-export/numbered-svg.ts": numberedSvg,
    "./features/formula-export/export-menu.ts": formulaExportMenu,
    "./features/equation-reference/template.ts": referenceTemplate,
    "./features/equation-reference/template-editor.ts": templateEditor,
    "./features/equation-reference/template-dialog.ts": referenceDialog,
    "./features/equation-reference/inline-template.ts": inlineTemplate,
    "./features/equation-reference/attributes.ts": referenceAttributes,
    "./features/equation-reference/preview.ts": equationPreview,
    "./features/equation-reference/caption.ts": equationCaption,
    "./features/equation-reference/session.ts": {
      createEquationSession: config => equationSession.createEquationSession({
        ...config, debounceMs: 0, load: options.equationLoad ?? (async () =>
          equationOutline.readLoadedEquationOutline(root, () => true, options.docId)),
      }),
    },
    "./features/equation-reference/display.ts": equationDisplay,
    "./features/equation-reference/row-labels.ts": await import("../../src/features/equation-reference/row-labels.ts"),
    "./features/equation-reference/label.ts": equationLabel,
    "./features/equation-reference/outline.ts": equationOutline,
    "./features/formula-export/document-export-pipeline.ts": {
      ...documentExporter,
      createPortableDocumentExporter: deps => {
        options.captureExportPlan?.(deps.createPlan);
        const makeExporter = () => {
          return documentExporter.createPortableDocumentExporter(deps);
        };
        const exporter = makeExporter();
        options.captureExporter?.(exporter);
        return exporter;
      },
    },
    "./features/formula-export/document-export-job.ts": documentExportJob,
    "./features/formula-export/document-export-input.ts": documentExportInput,
    "./features/formula-export/native-katex-export.ts": documentExportKatex,
    "./features/formula-export/document-export-dialog.ts": documentExportDialog,
    "./features/formula-export/document-export-menu.ts": documentExportMenu,
    "./features/formula-export/note-pdf-export.ts": notePdfExport,
    "./features/formula-index/dialog.ts": formulaIndexDialog,
    "./features/agent-api/diagnostics.ts": formulaAgentDiagnostics,
    "./features/typst-document/dialog.ts": typstDocumentDialog,
    "./features/symbol-library/library.ts": symbolLibrary,
    "./renderer/svg-sanitizer.ts": svgSanitizer,
    "./renderer/svg-layout.ts": svgLayout,
    "./features/formula-editor/preview-source.ts": formulaEditorPreviewSource,
    "./renderer/empty-formula-view.ts": emptyFormulaView,
    "./renderer/render-failure.ts": renderFailure,
    "./i18n/index.ts": i18nModule,
    "./notifications.ts": notifications,
    "./features/copilot/export-client.ts": exportClient,
    "./features/export-notices.ts": exportNotices,
    "./renderer/failure-policy.ts": failurePolicy,
    "./renderer/diagnostic-view.ts": {
      ...diagnostics,
      presentCompileDiagnostic: (target, outcome, options) => {
        diagnosticsPresented.push(outcome);
        return diagnostics.presentCompileDiagnostic(target, outcome, options);
      },
    },
    "./renderer/compile-scheduler-adapter.ts": {
      ...schedulerAdapter,
      createCompileSchedulerAdapter: (options) => {
        const adapter = schedulerAdapter.createCompileSchedulerAdapter(options);
        adapters.push(adapter);
        const compile = adapter.compile.bind(adapter);
        adapter.compile = (request, signal) => {
          compileRequests.push(request);
          return compile(request, signal);
        };
        // 观测真正的 consumer 释放（destroy/卸载边界），不改变适配器语义。
        const releaseConsumer = adapter.releaseConsumer.bind(adapter);
        adapter.releaseConsumer = (target) => {
          releaseCalls.push(target);
          return releaseConsumer(target);
        };
        return adapter;
      },
    },
    "./renderer/math-block-style.ts": { typstMathBlockLayoutStyles: "" },
    "./renderer/block-presentation.ts": {
      ...blockPresentation,
      presentBlockMath: (target, shadowRoot, options) => {
        assert.equal(shadowRoot.firstElementChild.tagName, "SVG");
        const state = options.raw ? "skipped" : "measured";
        target.setAttribute("data-typst-layout", state);
        return { state };
      },
    },
    "./renderer/render-surface.ts": surface,
    "./renderer/svg-presentation.ts": {
      svgPresentationPolicyVersion: "test-policy",
      SvgPresentationError: class extends Error {},
      secureExistingSvg() {},
      mountSanitizedSvg: (target, svg) => {
        assert.equal(svg, "safe-svg");
        const node = document.createElement("svg");
        if (!node.hasAttribute("viewBox")) node.setAttribute("viewBox", "0 0 22 22");
        node.setAttribute("data-width", "22");
        node.setAttribute("data-height", "22");
        target.replaceChildren(node);
        return node;
      },
      serializePresentedSvg: () => "safe-svg",
    },
    "./renderer/fastpath/index.ts": {
      ...fastpath,
      createLightMathBackend: () => fastpath.createLightMathBackend({
        load: options.lightLoader ?? (() => import("typlet/mathml")),
      }),
    },
    "./renderer/light-math-presentation.ts": {
      ...lightPresentation,
      // This fake DOM cannot parse templates. The browser suite exercises the real sanitizer.
      mountLightMathMl: (root, markup) => {
        assert.match(markup, /<math\b/);
        const math = document.createElement("math");
        root.replaceChildren(math);
        return { kind: "mounted", math };
      },
    },
    "./typst/worker-url.ts": { getTypstWorkerUrl: (base) => `${base}typst-worker.mjs` },
    "./typst/plugin-asset-base.ts": pluginAssetBase,
    "./typst/runtime-assets.ts": {
      runtimeSdkVersion: "0.6.1-rc3",
      runtimePluginVersion: "0.1.7",
      runtimeAssets,
      getRuntimeEngineIdentity: async () => assetIdentity,
    },
    "./typst/worker-service.ts": {
      createTypstCompileService: (serviceOptions) => {
        compileServiceOptions ??= serviceOptions;
        return {
          compileSvg: (request, signal) => {
            const job = { ...deferred(), options: request, signal, serviceOptions };
            jobs.push(job);
            if (signal) {
              const cancel = () => job.resolve({ kind: "cancelled" });
              if (signal.aborted) cancel();
              else signal.addEventListener("abort", cancel, { once: true });
            }
            options.onCompile?.(job);
            return job.promise;
          },
          subscribeSessionEvents: (listener) => {
            sessionListeners.add(listener);
            return () => sessionListeners.delete(listener);
          },
          dispose: () => { disposed = true; disposeCalls += 1; },
        };
      },
      measureTypstCompileOutput,
      TypstCompileServiceError,
    },
  };
  const exports = {};
  const exportBindings = options.exportGlobals === undefined ? "" :
    "const { URL, Image, XMLSerializer, getComputedStyle, ClipboardItem } = environment.exportGlobals;";
  const execute = vm.runInThisContext(`(function(environment) { const { exports, require, document, window, navigator, location, Node, HTMLElement, MutationObserver, setTimeout, clearTimeout, console, fetch } = environment; ${exportBindings} ${entryCode}\n})`);
  execute({
    exports,
    exportGlobals: options.exportGlobals,
    require: (name) => {
      assert.ok(modules[name], `unexpected module ${name}`);
      return modules[name];
    },
    document,
    window: runtimeWindow,
    navigator: options.navigator ?? {},
    atob,
    btoa,
    Blob,
    location: options.debug === true ? { origin: "http://test", search: "?typst-debug=1" } : { origin: "http://test" },
    Node: { ELEMENT_NODE: 1 },
    HTMLElement: FakeElement,
    URL,
    MutationObserver: class {
      constructor(callback) { this.callback = callback; this.observed = false; this.disconnected = false; observers.push(this); }
      observe(target) { this.observed = true; this.target = target; }
      disconnect() { this.disconnected = true; observerDisconnects.push(this); }
    },
    setTimeout: (callback, delay) => {
      timerSequence += 1;
      const id = timerSequence;
      timers.set(id, { callback, delay });
      timerLog.push({ type: "set", id, delay });
      return id;
    },
    clearTimeout: (id) => {
      if (timers.delete(id)) timerLog.push({ type: "clear", id });
    },
    // 组合根会调用全局 fetch（资源加载/字体索引/包下载）。测试里默认"没有网络"，
    // 需要行为测试时通过 options.fetch 注入——绝不让测试打到真实网络。
    fetch: harnessFetch,
    console: { log() {}, warn() {}, error() {} },
  });
  const plugin = new exports.default();
  options.beforeLoad?.(plugin);
  await plugin.onload();
  if (options.mode) await runtimeWindow.__typstNextRenderMode.set(options.mode);
  const scanView = (index) => {
    assert.ok(views[index], `view ${index} must exist`);
    events.get("loaded-protyle-static")({ detail: { protyle: views[index].protyle } });
  };
  const destroyView = (index) => {
    assert.ok(events.get("destroy-protyle"), "the plugin must listen for destroy-protyle");
    assert.ok(views[index], `view ${index} must exist`);
    events.get("destroy-protyle")({ detail: { protyle: views[index].protyle } });
  };
  const scan = () => scanView(0);
  if (!options.emptyView && !options.missedStaticLoad) {
    if (events.has("loaded-protyle-static")) scan();
  }
  const shadow = () => (display === "block" ? element.firstElementChild?.firstElementChild : element.firstElementChild)?.shadowRoot ?? null;
  const flush = async () => {
    await new Promise(setImmediate);
    for (let round = 0; round < 8; round += 1) {
      const mutations = document.mutations.splice(0).filter((mutation) => mutation.target.isConnected);
      if (mutations.length === 0) return;
      for (const observer of observers) observer.callback(mutations);
      await Promise.resolve();
    }
    assert.fail("owned light DOM mutations must converge without an observer loop");
  };
  const replace = (direct = false) => {
    if (display === "block") {
      if (direct) {
        const frame = document.createElement("div");
        frame.text = "host KaTeX response";
        element.replaceChildren(frame);
      } else element.firstElementChild.textContent = "host KaTeX response";
    } else element.textContent = "host KaTeX response";
  };
  const runRegistryRender = (target, extra = {}) => {
    assert.ok(registeredRenderer, "the plugin must register the renderer");
    // 宿主在发起调用时就持有当时的 renderer；卸载反注册不应影响在途调用的收尾。
    const renderer = registeredRenderer;
    target.setAttribute("data-render", "true");
    return renderer.render({ element: target, ...extra }).then((rendered) => {
      if (rendered === false) {
        // 契约宿主在 render=false 时同次调用 release、撤销认领并写入 KaTeX 兜底。
        renderer.release?.(target);
        target.removeAttribute("data-render");
        writeHostKatex(document, target);
      }
      return rendered;
    });
  };
  return {
    document, root, element, jobs, plugin, flush, replace, shadow, scan, events, editor, notices, runtimeWindow, hostMathApi,
    compileRequests,
    compileServiceOptions,
    adapters,
    releaseCalls,
    views,
    scanView,
    destroyView,
    protyle,
    diagnosticsPresented,
    /**
     * 调度器用 queueMicrotask 才启动任务：显式触发扫描/registry render 之后想同步观察
     * jobs 数组，必须先让出一个微任务轮次。渲染结果本身仍用 flush/settleJob 等。
     */
    tick: async () => { await Promise.resolve(); },
    rerenders,
    assetIdentity,
    keyContexts: createdRenderKeys,
    registry: () => registeredRenderer,
    registryRender: (extra = {}) => runRegistryRender(element, extra),
    canRender: (extra = {}) => {
      assert.ok(registeredRenderer, "the plugin must register the renderer");
      return registeredRenderer.canRender({ element, ...extra });
    },
    registryRenderFor: (target, extra = {}) => runRegistryRender(target, extra),
    canRenderFor: (target, extra = {}) => {
      assert.ok(registeredRenderer, "the plugin must register the renderer");
      return registeredRenderer.canRender({ element: target, ...extra });
    },
    detachedElement: (kind = display, content = "x^2") => {
      const target = document.createElement(kind === "block" ? "div" : "span");
      target.setAttribute("data-type", kind === "block" ? "NodeMathBlock" : "inline-math");
      target.setAttribute("data-content", content);
      if (kind === "block") {
        target.setAttribute("class", "render-node");
        target.append(document.createElement("div"));
      }
      return target;
    },
    disposed: () => disposed,
    /** 只观测 VM 假 service 的 dispose 次数；它不是真实 Worker 终止。 */
    disposeCount: () => disposeCalls,
    unregistered: () => unregisterCalls,
    observers,
    observerDisconnects: () => observerDisconnects.slice(),
    sessionListenerCount: () => sessionListeners.size,
    timerLog: () => timerLog.slice(),
    pendingTimerCount: () => timers.size,
    fireTimerWithDelay: (delay) => {
      const matches = [...timers].filter(([, entry]) => entry.delay === delay);
      assert.equal(matches.length, 1, `expected a unique timer of ${delay}ms`);
      const [[id, { callback }]] = matches;
      timers.delete(id);
      callback();
    },
    styleCount: () => document.head.children.filter((child) => child.tagName === "STYLE").length,
    topBarButtons: () => topBarButtons.slice(),
    storageWrites: () => storageWrites.slice(),
    emitDocument: (type, event) => {
      for (const listener of documentListeners.get(type) ?? []) listener(event);
    },
    documentListenerCount: (type) => (documentListeners.get(type) ?? []).length,
    emitStorage: (event) => {
      for (const listener of windowListeners.get("storage") ?? []) listener(event);
    },
    storageListenerCount: () => (windowListeners.get("storage") ?? []).length,
    kernelStore,
    kernelAttrs,
    fetchPostCalls: () => fetchPostCalls.slice(),
    dataWrites: () => dataWrites.map(([name, value]) => [name, value]),
    setKernelOverride: (handler) => { kernelOverride = handler; },
    listenerCount: (name) => (eventListeners.get(name) ?? []).length,
    /** 模拟 worker-service 的会话事件（generation/recoverable 由测试指定）。 */
    emitSession: (event) => {
      assert.ok(sessionListeners.size > 0, "entry must subscribe to worker session events");
      for (const listener of [...sessionListeners]) listener(event);
    },
  };
}

test("E1-04: trusted head deployment metadata routes Worker and font metadata to one plugin base", async (t) => {
  const fetched = [];
  const host = await createHost("block", false, true, { assetPrefixes: ["/tenant/notes"], bodyAssetPrefixes: ["/ignore-body"],
    documentBaseURI: "https://foreign.invalid/elsewhere/",
    fetch: async (url, options) => { fetched.push({ url: new URL(url, "https://foreign.invalid/elsewhere/").href, options }); return { ok: false }; } });
  t.after(() => host.plugin.onunload());
  const base = "http://test/tenant/notes/plugins/test-plugin/";
  assert.equal(host.compileServiceOptions.assetBaseUrl, base);
  assert.equal(host.compileServiceOptions.workerUrl, `${base}typst-worker.mjs?v=0.1.7`);
  assert.equal(host.compileServiceOptions.trustedOrigin, "http://test");
  assert.ok(fetched.some(({ url, options }) => url === `${base}font-coverage.json?v=0.1.7` && options.redirect === "error"));
  assert.ok(fetched.every(({ url }) => url.startsWith(base)), "a foreign <base> cannot redirect the configured plugin asset directory");
});

test("E1-04: absent trusted-head setting keeps the root; note body markup cannot select a prefix", async (t) => {
  const host = await createHost("block", false, true, { bodyAssetPrefixes: ["/ignore-body"] });
  t.after(() => host.plugin.onunload());
  assert.equal(host.compileServiceOptions.assetBaseUrl, "http://test/plugins/test-plugin/");
  assert.equal(host.compileServiceOptions.workerUrl, "http://test/plugins/test-plugin/typst-worker.mjs?v=0.1.7");
});

test("E1-04: malformed or repeated head metadata disables startup without claiming or reading assets", async (t) => {
  for (const assetPrefixes of [["//foreign.invalid"], ["/tenant", "/tenant"], [null]]) {
    const network = [];
    const host = await createHost("block", false, true, { assetPrefixes, fetch: async (url) => { network.push(url); return { ok: false }; } });
    t.after(() => host.plugin.onunload());
    assert.equal(host.compileServiceOptions, undefined);
    assert.equal(host.registry(), null);
    assert.equal(host.runtimeWindow.__typstNextRenderMode, undefined);
    assert.equal(host.jobs.length, 0);
    assert.deepEqual(network, []);
    assert.match(host.notices[0][0], /Typst 资源部署配置错误/);
  }
});

test("entry forwards the native math editor hook and removes it on stop", async () => {
  const host = await createHost();
  const callback = host.events.get("open-noneditableblock");
  assert.equal(host.editor.factoryCalls, 1);
  assert.equal(typeof callback, "function");
  const detail = { protyle: { wysiwyg: { element: host.root } }, renderElement: host.element, toolbar: {} };
  callback({ detail });
  assert.equal(host.editor.enhanced[0], detail);
  host.plugin.onunload();
  assert.equal(host.events.has("open-noneditableblock"), false);
  assert.equal(host.editor.disposals, 1);
  callback({ detail });
  assert.equal(host.editor.enhanced.length, 1);
  host.plugin.onunload();
  assert.equal(host.editor.disposals, 1);
});

test("startup observes already open editors before any tab or edit event", async (t) => {
  const host = await createHost("block", false, false, { missedStaticLoad: true, listOpenEditors: true });
  t.after(() => host.plugin.onunload());
  await settleJob(host, 0);
  const clone = host.element.cloneNode(true);
  clone.setAttribute("data-render", "true");
  host.root.replaceChildren(clone);
  await host.flush();
  assert.equal(preview.renderPreviewOutputOf(clone, "block")?.tagName, "SVG");
  host.scan();
  assert.equal(host.observers.filter(observer => observer.target === host.root).length, 1);
  host.destroyView(0);
  assert.ok(host.observers.find(observer => observer.target === host.root).disconnected);
});

const hopitalSource = "lim_(u arrow 0)g_T (u) =^&quot;L'Hopital&quot; 2T lim_(u arrow 0)cos(2pi T u) = 2T";

function rebuildMathFrame(element) {
  const frame = element.firstElementChild;
  frame.setAttribute("spin", "1");
  frame.setAttribute("class", "katex-display");
  const placeholder = element.ownerDocument.createElement("span");
  const cursor = element.ownerDocument.createElement("span");
  cursor.setAttribute("class", "protyle-cursor");
  cursor.textContent = "\u200b";
  frame.replaceChildren(placeholder, cursor);
  return { frame, placeholder, cursor };
}

test("desktop block preserves the native focus target through rendering and release", async (t) => {
  let original;
  const host = await createHost("block", false, true, {
    initializeFormula(element) { original = rebuildMathFrame(element); },
  });
  t.after(() => host.plugin.onunload());
  const pending = host.registryRender();
  await settleJob(host, 0);
  assert.equal(await pending, true);
  const { frame, placeholder, cursor } = original;
  assert.equal(frame.children.at(-1) === cursor, true, "genRenderFrame would clear the preview without the cursor");
  assert.equal(frame.firstElementChild.getAttribute("tabindex"), "0");
  assert.equal(host.shadow().firstElementChild.tagName, "SVG");
  host.registry().release(host.element);
  assert.deepEqual(frame.children, [placeholder, cursor]);
});

test("opening a desktop block recovers an empty focus frame rebuilt before observation", async (t) => {
  const host = await createHost("block", false, false, {
    missedStaticLoad: true, mode: "typst-first", content: hopitalSource,
  });
  t.after(() => host.plugin.onunload());
  await settleJob(host, 0);
  const clone = host.element.cloneNode(true);
  clone.setAttribute("data-render", "true");
  const { frame, cursor } = rebuildMathFrame(clone);
  host.root.replaceChildren(clone);
  await host.flush();
  assert.equal(clone.getAttribute("data-typst-layout"), "measured");
  assert.equal(preview.renderPreviewOutputOf(clone, "block"), null);
  const detail = { protyle: host.protyle, renderElement: clone, toolbar: {} };
  host.events.get("open-noneditableblock")({ detail });
  host.editor.options.onEditingChange(true, clone);
  await host.flush();
  assert.equal(preview.renderPreviewOutputOf(clone, "block")?.tagName, "SVG");
  assert.equal(frame.children.at(-1) === cursor, true);
  assert.equal(clone.getAttribute("data-content"), hopitalSource);
  assert.equal(host.jobs.length, 1);
});

for (const event of ["open-noneditableblock", "loaded-protyle-dynamic"]) {
  test(`${event} recovers a restored tab that missed static load and observes subsequent edits`, async (t) => {
    const host = await createHost("block", false, false, {
      missedStaticLoad: true, mode: "typst-first", content: "integral x dif x\n&= x^2 / 2",
    });
    t.after(() => host.plugin.onunload());
    await settleJob(host, 0);
    assert.equal(host.shadow()?.firstElementChild?.tagName, "SVG");
    const clone = host.element.cloneNode(true);
    clone.setAttribute("data-render", "true");
    clone.setAttribute("data-editing", "true");
    assert.equal(clone.getAttribute("data-typst-layout"), "measured");
    host.root.replaceChildren(clone);
    await host.flush();
    assert.equal(preview.renderPreviewOutputOf(clone, "block"), null);
    const detail = { protyle: host.protyle, renderElement: clone, toolbar: {} };
    host.events.get(event)({ detail });
    if (event === "open-noneditableblock") host.editor.options.onEditingChange(true, clone);
    await host.flush();
    assert.equal(preview.renderPreviewOutputOf(clone, "block")?.tagName, "SVG");
    assert.equal(host.jobs.length, 1);
    assert.equal(clone.getAttribute("data-editing"), "true");
    assert.equal(clone.getAttribute("data-content"), host.element.getAttribute("data-content"));
    clone.setAttribute("data-content", "x+1");
    host.document.mutations.push({ type: "attributes", target: clone, attributeName: "data-content" });
    await host.flush();
    assert.equal(host.jobs.length, 2);
    await settleJob(host, 1);
    assert.equal(preview.renderPreviewOutputOf(clone, "block")?.tagName, "SVG");
  });
}

test("entry editor dialect follows the working source and current document/global mode", async () => {
  const host = await createHost();
  const dialect = (source) => host.editor.options.resolveDialect({ source, renderElement: host.element });
  assert.equal(dialect("a+b"), "katex");
  assert.equal(dialect("\\t{sq"), "typst");
  assert.equal(dialect("\\traw{hello"), "typst");
  assert.equal(dialect("a+b"), "katex", "stale Typst data-content must not override the working source");
  host.element.setAttribute("custom-typstmath", "1");
  assert.equal(dialect("a+b"), "typst");
  host.element.removeAttribute("custom-typstmath");
  host.root.setAttribute("custom-typstmath", "1");
  assert.equal(dialect("a+b"), "typst");
  host.root.setAttribute("custom-katexmath", "1");
  assert.equal(dialect("a+b"), "katex");
  assert.equal(dialect("\\t{x"), "typst");
  host.root.removeAttribute("custom-typstmath");
  host.root.removeAttribute("custom-katexmath");
  await host.runtimeWindow.__typstNextRenderMode.set("typst-first");
  assert.equal(dialect("a+b"), "typst");
  await host.runtimeWindow.__typstNextRenderMode.set("katex-first");
  assert.equal(dialect("a+b"), "katex");
  host.plugin.onunload();
});

// 在替身 DOM 里查元素：按 class 或 textContent 递归找。
const findInTree = (root, predicate) => {
  const out = [];
  const visit = (node) => {
    if (node === null || typeof node !== "object") return;
    if (predicate(node)) out.push(node);
    for (const child of node.children ?? []) visit(child);
  };
  visit(root);
  return out;
};
const clickIn = (root, predicate) => {
  const target = findInTree(root, predicate)[0];
  assert.ok(target, "找不到要点击的元素");
  for (const entry of target.listeners ?? []) if (entry.type === "click") entry.listener({ target });
  return target;
};
const modalOf = (host) => findInTree(host.document.body, (node) => node.getAttribute?.("data-typst-conversion-modal") === "1")[0] ?? null;
const conversionButton = (host) => host.topBarButtons()
  .find((button) => typeof button.title === "string" && button.title.includes("公式转换预览"));

const conversionHost=async (source,hostOptions={})=>{
  const host=await createHost('block',false,false,hostOptions);
  host.element.setAttribute('data-node-id','blk-conv');
  host.element.setAttribute('data-content',source);
  const original=host.document.createElement.bind(host.document);
  host.document.createElement=tag=>{
    const el=original(tag);
    el.showModal=()=>{el.open=true;};
    el.focus=()=>{host.document.activeElement=el;};
    el.fire=(type)=>{for(const listener of el.listeners??[])if(listener.type===type)listener.listener({target:el,preventDefault(){}});};
    return el;
  };
  return host;
};
const conversionAction=(modal,name)=>findInTree(modal, node=>node.getAttribute?.('data-conversion-action')===name)[0];
const blockConversion=(host)=>{
  const items=[];
  host.events.get('click-blockicon')({detail:{menu:{addItem:item=>items.push(item)},blockElements:[host.element]}});
  items.find(item=>item.label.includes('转换公式预览')).click();
  return modalOf(host);
};

test('toolbar requires a single active target; lossy result is initially unselected and cancel never writes',async()=>{
  const host=await conversionHost('\\left( x + 1 \\right)');
  const conversion=conversionButton(host);
  conversion.callback();
  assert.equal(modalOf(host),null);
  host.runtimeWindow.getSelection=()=>({anchorNode:host.element,focusNode:host.root});
  conversion.callback();
  assert.equal(modalOf(host),null);
  host.runtimeWindow.getSelection=()=>({anchorNode:host.element,focusNode:host.element});
  conversion.callback();
  const modal=modalOf(host);
  assert.ok(modal?.open);
  assert.equal(findInTree(modal,node=>node.getAttribute?.('data-id')).length,1);
  const box=findInTree(modal,node=>node.getAttribute?.('type')==='checkbox')[0];
  assert.equal(box.checked,false);
  assert.equal(conversionAction(modal,'copy').disabled,true);
  conversionAction(modal,'close').fire('click');
  assert.equal(modalOf(host),null);
  assert.deepEqual(host.fetchPostCalls(),[]);
  host.plugin.onunload();
});

test('formula menu exposes both directions without a kernel writer; exact source fences copy',async()=>{
  const copied=[];
  const host=await conversionHost('\\t{frac(1, 2)}',{navigator:{clipboard:{writeText:async value=>{copied.push(value);}}}});
  const modal=blockConversion(host);
  assert.ok(modal?.open);
  const select=modal.querySelector('[data-conversion-direction]');
  assert.equal(select.value,'typst-to-latex');
  assert.equal(modal.querySelector('.typst-conversion-diff__source').textContent,'\\t{frac(1, 2)}');
  conversionAction(modal,'copy').fire('click');
  await host.flush();
  assert.deepEqual(copied,['\\frac{1}{2}']);
  select.value='latex-to-typst';select.fire('change');
  assert.equal(conversionAction(modal,'copy').disabled,true);
  select.value='typst-to-latex';select.fire('change');
  host.element.setAttribute('data-content','\\t{frac(2, 3)}');
  conversionAction(modal,'copy').fire('click');
  assert.match(modal.querySelector('[role="status"]').textContent,/公式已变更/);
  assert.deepEqual(copied,['\\frac{1}{2}']);
  assert.deepEqual(host.fetchPostCalls(),[]);
  host.plugin.onunload();
  assert.equal(modalOf(host),null);
});

test('conversion preview: a delivered native close releases the singleton and retires held controls',async()=>{
  const copied=[];
  const pending=deferred();
  const host=await conversionHost('\\t{frac(1, 2)}',{navigator:{clipboard:{writeText:value=>{copied.push(value);return pending.promise;}}}});
  let restoredFocus=0;
  host.element.focus=()=>{++restoredFocus;host.document.activeElement=host.element;};
  host.document.activeElement=host.element;
  const first=blockConversion(host);
  assert.ok(first?.open);
  const status=first.querySelector('[role="status"]');
  const copy=conversionAction(first,'copy');
  copy.fire('click');
  assert.deepEqual(copied,['\\frac{1}{2}'],'copy starts exactly one clipboard write');
  first.fire('close'); // 送达的原生 close，不是点 Close 按钮
  assert.equal(first.isConnected,false,'a delivered native close must remove the preview');
  assert.equal(restoredFocus,1,'focus returns to the owning block exactly once');
  const second=blockConversion(host);
  assert.ok(second?.open,'the singleton must be released so the preview can open again');
  assert.notEqual(second,first);
  first.fire('close'); // 迟到的重复 close 不得退休替代实例
  assert.equal(restoredFocus,1,'a late repeat must not restore focus again');
  assert.equal(modalOf(host),second,'a late repeat must not retire the replacement');
  pending.resolve();
  await host.flush();
  assert.equal(status.textContent,'只复制，不写回笔记。',
    'a late clipboard settlement must not write status on the retired preview');
  copy.fire('click');
  assert.deepEqual(copied,['\\frac{1}{2}'],'held controls must not start a new clipboard write');
  conversionAction(second,'close').fire('click');
  assert.equal(second.isConnected,false);
  assert.equal(modalOf(host),null);
  host.plugin.onunload();
});

for (const [name, flags, shouldOpen] of [
  ["plain Enter passes through", {}, false],
  ["Ctrl+Enter opens", { ctrlKey: true }, true],
  ["Cmd+Enter opens", { metaKey: true }, true],
  ["isComposing Ctrl+Enter passes through", { ctrlKey: true, isComposing: true }, false],
  ["legacy keyCode 229 Cmd+Enter passes through", { metaKey: true, keyCode: 229 }, false],
]) {
  test(`rendered formula keyboard entry: ${name}`, async () => {
    const host = await createHost();
    const source = "\\t{ a + b }";
    try {
      host.element.setAttribute("data-node-id", "blk-key-1");
      host.element.setAttribute("data-content", source);
      host.element.setAttribute("data-render-typst", "1");

      let prevented = false;
      let stopped = false;
      host.emitDocument("keydown", {
        target: host.element,
        key: "Enter",
        ctrlKey: false,
        metaKey: false,
        isComposing: false,
        keyCode: 13,
        ...flags,
        preventDefault: () => { prevented = true; },
        stopPropagation: () => { stopped = true; },
      });
      const dialog = findInTree(host.document.body, (node) => node.getAttribute?.("data-typst-formula-editor") === "1")[0];
      assert.deepEqual({ opened: Boolean(dialog), prevented, stopped }, { opened: shouldOpen, prevented: shouldOpen, stopped: shouldOpen });
      if (shouldOpen) {
        const textarea = findInTree(dialog, (node) => node.tagName === "TEXTAREA")[0];
        assert.equal(textarea.value, source);
      }
    } finally {
      host.plugin.onunload();
    }
    assert.equal(host.documentListenerCount("keydown"), 0, "卸载后必须移除键盘监听");
  });
}

test("formula working copy has raw preview, no unsafe host writes even on forced save, and owned cleanup", async () => {
  const host=await createHost("block",false,false,{content:"a+b"});
  host.element.setAttribute("data-node-id","20261129182053-math001");
  host.element.setAttribute("data-render-typst","fixture");
  const dialogs=()=>findInTree(host.document.body,node=>node.getAttribute?.("data-typst-formula-editor")==="1");
  const open=()=>host.emitDocument("dblclick",{target:host.element,preventDefault(){},stopPropagation(){}});
  open();open();
  assert.equal(dialogs().length,1);
  const dialog=dialogs()[0];
  const textarea=findInTree(dialog,node=>node.tagName==="TEXTAREA")[0];
  const input=()=>textarea.listeners.find(row=>row.type==="input").listener();
  textarea.value="\\traw{#rect(width: 45pt, height: 9pt)}";input();
  const save=findInTree(dialog,node=>node.tagName==="BUTTON"&&node.textContent.includes("保存"))[0];
  assert.equal(save.disabled,true);
  save.listeners.find(row=>row.type==="click").listener();
  assert.equal(host.fetchPostCalls().filter(([path])=>path==="/api/block/updateBlock").length,0);
  host.fireTimerWithDelay(350);
  await new Promise(setImmediate);
  assert.equal(host.jobs.length,1);
  assert.equal(host.jobs[0].options.sourceKind,"raw");
  assert.match(host.jobs[0].options.source,/#rect\(width: 45pt, height: 9pt\)/);
  assert.ok(!host.jobs[0].options.source.includes("\\traw{"));
  host.plugin.onunload();
  assert.equal(dialogs().length,0);
  assert.equal(host.pendingTimerCount(),0);
  assert.equal(host.adapters[0].counts.subscriptions,0);
  await settleJob(host,0);
  assert.equal(dialogs().length,0,"late preview cannot resurrect the dialog");
});

test("raw working-copy diagnostics select original draft offsets and ignore superseded results", async () => {
  const host=await createHost("block",false,false,{content:"a+b"});
  try {
    host.element.setAttribute("data-node-id","fixture-draft-diagnostic");
    host.element.setAttribute("data-render-typst","fixture");
    host.emitDocument("dblclick",{target:host.element,preventDefault(){},stopPropagation(){}});
    const dialog=findInTree(host.document.body,node=>node.getAttribute?.("data-typst-formula-editor")==="1")[0];
    const textarea=findInTree(dialog,node=>node.tagName==="TEXTAREA")[0];
    const set=value=>{textarea.value=value;textarea.listeners.find(row=>row.type==="input").listener();};
    const raw="\\traw{#text[😀]\n#missing()}";
    set(raw);
    host.fireTimerWithDelay(350);
    await waitForJob(host,1);
    const source=host.jobs[0].options.source;
    const offset=source.indexOf("missing");
    const lines=source.slice(0,offset).split("\n");
    const row=lines.length-1, col=Array.from(lines.at(-1)).length;
    const error={kind:"compile-error",outcome:{status:"compile-error",errorCount:1,diagnostics:[{
      severity:"error",message:"unknown variable: missing",path:"/project/.jobs/job-0.typ",package:null,range:`${row}:${col}-${row}:${col+7}`,
    }]}};
    await settleJob(host,0,error);
    const diagnostics=()=>findInTree(dialog,node=>node.getAttribute?.("class")==="typst-formula-editor__diagnostic");
    assert.equal(diagnostics().length,1);
    diagnostics()[0].listeners.find(item=>item.type==="click").listener();
    assert.equal(textarea.value.slice(textarea.selectionStart,textarea.selectionEnd),"missing");
    set("\\t{bad}");
    host.fireTimerWithDelay(350);
    await waitForJob(host,2);
    set("\\t{x+17}");
    assert.equal(diagnostics().length,0);
    await settleJob(host,1,error);
    assert.equal(diagnostics().length,0,"cancelled older result must not repaint diagnostics");
  } finally {host.plugin.onunload();}
});

test("clipboard denial selects the working copy without a false success and an expired dialog ignores the denial", async t => {
  for (const closeBeforeRejection of [false,true]) await t.test(String(closeBeforeRejection), async () => {
    const pending=deferred();
    const sources=[];
    const host=await createHost("block",false,false,{content:"a+b",navigator:{clipboard:{writeText(source){sources.push(source);return pending.promise;}}}});
    try {
      host.element.setAttribute("data-node-id","fixture-draft-copy");
      host.element.setAttribute("data-render-typst","fixture");
      host.emitDocument("dblclick",{target:host.element,preventDefault(){},stopPropagation(){}});
      const dialog=findInTree(host.document.body,node=>node.getAttribute?.("data-typst-formula-editor")==="1")[0];
      const textarea=findInTree(dialog,node=>node.tagName==="TEXTAREA")[0];
      const draft="\\t{x+17}";
      textarea.value=draft;
      textarea.listeners.find(row=>row.type==="input").listener();
      const button=name=>findInTree(dialog,node=>node.tagName==="BUTTON"&&node.textContent.includes(name))[0];
      button("复制源").listeners.find(row=>row.type==="click").listener();
      assert.deepEqual(sources,[draft]);
      if(closeBeforeRejection) button("取消").listeners.find(row=>row.type==="click").listener();
      pending.reject(new Error("clipboard denied"));
      await new Promise(setImmediate);
      const notices=host.notices.map(([text])=>text);
      assert.ok(!notices.some(text=>String(text).includes("已复制公式源")));
      if(closeBeforeRejection) assert.ok(!notices.some(text=>String(text).includes("剪贴板不可用")));
      else {
        assert.equal(textarea.value,draft);
        assert.equal(textarea.selectionStart,0);
        assert.equal(textarea.selectionEnd,draft.length);
        assert.ok(notices.some(text=>String(text).includes("剪贴板不可用")));
      }
      assert.equal(host.fetchPostCalls().filter(([path])=>path==="/api/block/updateBlock").length,0);
    } finally { host.plugin.onunload(); }
  });
});

test("E1-03: active formula dialog draft overtakes a queued passive visible render", async () => {
  const host = await createHost("block", false, false, { content: "\\t{12345}", views: 2 });
  await waitForJob(host, 1);
  host.element.setAttribute("data-node-id", "active-formula-fixture");
  const passive = host.views[1].element;
  passive.setAttribute("data-content", "\\t{24680}");
  host.scanView(1);
  await host.tick();
  assert.equal(host.jobs.length, 1, "the passive render is queued behind the active job");
  assert.equal(host.compileRequests.at(-1).priority, "visible");

  host.emitDocument("keydown", { target: host.element, key: "Enter", ctrlKey: true, metaKey: false,
    preventDefault() {}, stopPropagation() {} });
  const dialog = findInTree(host.document.body, (node) => node.getAttribute?.("data-typst-formula-editor") === "1")[0];
  assert.ok(dialog, "use the production formula editor entry");
  const textarea = findInTree(dialog, (node) => node.tagName === "TEXTAREA")[0];
  textarea.value = "13579";
  textarea.listeners.find(({ type }) => type === "input").listener();
  host.fireTimerWithDelay(350);
  await host.tick();
  assert.equal(host.compileRequests.at(-1).priority, "edit");
  assert.match(host.compileRequests.at(-1).source, /13579/);
  await settleJob(host, 0);
  await waitForJob(host, 2);
  assert.match(host.jobs[1].options.source, /13579/, "live draft leads queued passive work");
  await settleJob(host, 1);
  await waitForJob(host, 3);
  assert.match(host.jobs[2].options.source, /24680/);
  await settleJob(host, 2);
  host.plugin.onunload();
});

test("whole document numbers survive lazy pages, split panes and committed structure changes", async t => {
  const docId = "20261129182053-doc0001";
  const block = "20261129182053-eq00001";
  const other = "20261129182053-eq00002";
  const first = {kind:"equation", blockId:other, label:"eq:first"};
  const last = {kind:"equation", blockId:block, label:"eq:last"};
  let saved = [first, last], reads = 0;
  const host = await createHost("block",false,false,{
    views:2, docId, initializeFormula(node) {
      node.setAttribute("data-node-id",block);
      node.setAttribute(equationOutline.equationLabelAttribute,last.label);
    },
    equationLoad:async () => { reads++; return equationOutline.buildEquationOutline(saved, docId); },
  });
  t.after(() => host.plugin.onunload());
  host.scanView(1);
  await new Promise(setImmediate);
  const value = i => host.views[i].element.firstElementChild.getAttribute(equationDisplay.displayAttribute);
  assert.deepEqual([value(0),value(1),reads],["(2)","(2)",1]);
  const ws = (rootID,operation) => host.events.get("ws-main")({detail:{cmd:"transactions",code:0,
    context:rootID ? {rootIDs:[rootID]} : {},data:[{doOperations:[operation]}]}});
  ws(docId,{action:"foldHeading"});
  ws("20261129182053-doc0002",{action:"move"});
  ws(null,{action:"updateAttrs",rootID:docId,data:{old:{},new:{foo:"unrelated"}}});
  for(let i=0;i<4;i++) host.events.get("loaded-protyle-dynamic")({detail:{protyle:host.protyle}});
  await new Promise(setImmediate);
  assert.equal(reads,1);
  saved=[last,first];
  ws(docId,{action:"move",id:block});
  assert.equal(value(0),null,"no stale number while the read is pending");
  await new Promise(setImmediate);
  assert.deepEqual([value(0),value(1),reads],["(1)","(1)",2]);
  host.destroyView(0);
  saved=[first,last];
  ws(null,{action:"updateAttrs",rootID:docId,data:{old:{},new:{"custom-typst-equation-label":"eq:first"}}});
  await new Promise(setImmediate);
  assert.deepEqual([value(0),value(1),reads],[null,"(2)",3]);
  host.destroyView(1);
  ws(docId,{action:"move"});
  await new Promise(setImmediate);
  assert.equal(reads,3);
});

test("only a reference is mounted, and clicking opens the native block by its saved ID",async t=>{
  const docId="20261129182053-doc0001", targetId="20261129182053-eq00001";
  let reads=0;
  const host=await createHost("block",false,false,{docId,
    equationLoad:async()=>{reads++;return equationOutline.buildEquationOutline([
      {kind:"equation",blockId:targetId,label:"eq:target",style:"roman"}],docId);}});
  t.after(()=>host.plugin.onunload());
  await new Promise(setImmediate);
  assert.equal(reads,0);
  const para = host.document.createElement("div");
  para.setAttribute("data-node-id","20261129182053-par0001");
  para.setAttribute("data-type","NodeParagraph");
  para.setAttribute(equationOutline.equationRefAttribute,"eq:target");
  host.root.append(para);
  host.document.mutations.push({type:"childList", target:host.root, addedNodes:[para]});
  await host.flush();
  await new Promise(setImmediate);
  const link=para.querySelector("[data-typst-equation-link]");
  assert.equal(link.getAttribute("data-typst-equation-link"),"(ⅰ)");
  const jumps=[];
  host.runtimeWindow.openFileByURL=uri=>{jumps.push(uri);return true;};
  link.onclick(new Event("click"));
  assert.deepEqual(jumps,["siyuan://blocks/"+targetId]);
  assert.equal(reads,1);
});

test("a failed saved read does not fall back to a visible first equation",async t=>{
  let reads=0;
  const host=await createHost("block",false,false,{docId:"20261129182053-doc0001",initializeFormula(node){
    node.setAttribute("data-node-id","20261129182053-eq00001");
    node.setAttribute(equationOutline.equationLabelAttribute,"eq:first");
  },equationLoad:async()=>{reads++;throw new Error("offline");}});
  t.after(()=>host.plugin.onunload());
  await host.flush();
  assert.equal(reads,1);
  assert.equal(host.element.firstElementChild.getAttribute(equationDisplay.displayAttribute),null);
});

test("native find shortcuts are local to the active editor and never steal IME or widget Escape", async t => {
  const host = await conversionHost("x", {
    dataStore: { "settings.json": { editor: { shortcutFind: "Ctrl+G", shortcutReplace: "Ctrl+H" } } },
  });
  t.after(() => host.plugin.onunload());
  const doc = host.document;
  const create = doc.createElement;
  doc.defaultView = { AbortController, addEventListener() {}, innerHeight: 800 };
  doc.createElement = tag => {
    const el = create(tag);
    el.dataset = {};
    el.style = {};
    el.toggleAttribute = (key, value) => value ? el.setAttribute(key, "") : el.removeAttribute(key);
    el.select = () => {};
    return el;
  };
  doc.createElementNS = (_, tag) => doc.createElement(tag);
  const panel = doc.createElement("div");
  const box = doc.createElement("textarea");
  panel.removeEventListener = () => {};
  panel.getBoundingClientRect = () => ({ top: 20, bottom: 140 });
  box.value = "x + x";
  box.selectionStart = box.selectionEnd = 0;
  panel.append(box);
  doc.body.append(panel);
  const dispose = host.editor.options.onPanelReady(panel, host.element);
  const keydown = panel.listeners.find(entry => entry.type === "keydown").listener;
  function press(key, target = box, isComposing = false) {
    let handled = false;
    keydown({ target, key, isComposing, ctrlKey: key !== "Escape", preventDefault() { handled = true; }, stopPropagation() {} });
    return handled;
  }
  const widget = () => panel.querySelector("[data-typst-find]");
  const toggle = panel.querySelector("[data-typst-native-find]");
  function checkToggle(open) {
    assert.equal(toggle.classList.contains("block__icon--active"), open);
    assert.equal(toggle.getAttribute("aria-pressed"), String(open));
    assert.equal(toggle.getAttribute("aria-expanded"), String(open));
    assert.equal(Boolean(widget()), open);
  }
  const animations = [];
  let timeout;
  let reduced = false;
  Object.assign(doc.defaultView, {
    getComputedStyle: () => ({ opacity: "0.5", transform: "translateY(3px)" }),
    matchMedia: () => ({ matches: reduced }),
    setTimeout(fn) { timeout = fn; return 1; },
    clearTimeout() { timeout = undefined; },
  });
  const make = doc.createElement;
  doc.createElement = tag => {
    const el = make(tag);
    el.animate = (frames, options) => {
      const animation = { frames, options, cancel() {} };
      animations.push(animation);
      return animation;
    };
    return el;
  };
  checkToggle(false);
  assert.equal(press("g"), false, "unfocused formula");
  box.focus();
  assert.equal(press("g", box, true), false);
  assert.equal(press("f"), false, "default was rebound");
  assert.equal(widget(), null);
  assert.equal(press("g"), true);
  checkToggle(true);
  const first = widget();
  const query = doc.activeElement;
  assert.equal(query.dataset.findAction, "query");
  const replacement = widget().querySelectorAll("input")[1];
  assert.equal(replacement.parentElement.parentElement.hidden, true);
  assert.equal(press("h", query), true);
  assert.equal(replacement.parentElement.parentElement.hidden, false);
  assert.equal(press("Escape", query), false, "widget handles its own Escape");
  box.focus();
  assert.equal(press("Escape"), true);
  checkToggle(false);
  assert.equal(first.inert, true);
  assert.equal(first.isConnected, true);
  assert.deepEqual(animations.map(a => [a.id, a.options.duration]), [
    ["typst-find-open", 180], ["typst-find-close", 140],
  ]);
  assert.equal(animations[1].frames[0].opacity, "0.5");
  const lateFinish = animations[1].onfinish;
  const click = () => toggle.onclick(new Event("click"));
  click();
  assert.equal(first.isConnected, false);
  assert.equal(doc.activeElement.dataset.findAction, "query");
  const second = widget();
  click();
  checkToggle(false);
  lateFinish();
  assert.equal(second.isConnected, true);
  timeout();
  assert.equal(second.isConnected, false);
  reduced = true;
  click();
  checkToggle(true);
  const third = widget();
  third.querySelectorAll("button").find(el => el.dataset.findAction === "close").onclick(new Event("click"));
  assert.equal(doc.activeElement, box);
  assert.equal(third.isConnected, false);
  checkToggle(false);
  assert.equal(animations.length, 4);
  reduced = false;
  click();
  const last = widget();
  last.onkeydown({ key: "Escape", preventDefault() {}, stopPropagation() {} });
  checkToggle(false);
  dispose();
  assert.equal(last.isConnected, false);
  assert.equal(timeout, undefined);
});

test("native history toggle, Escape, close and unmount leave one undo binding per editor", async t => {
  const host = await conversionHost("x", { docId: "20261129182053-doc0001" });
  t.after(() => host.plugin.onunload());
  host.element.setAttribute("data-node-id", "20261129182053-eq00001");
  const doc = host.document;
  const panel = doc.createElement("div");
  panel.removeEventListener = () => {};
  const box = doc.createElement("textarea");
  box.removeEventListener = (type, fn) => {
    box.listeners = box.listeners.filter(entry => entry.type !== type || entry.listener !== fn);
  };
  box.value = "draft";
  panel.append(box);
  doc.body.append(panel);
  const dispose = host.editor.options.onPanelReady(panel, host.element);
  const toggle = panel.querySelector("[data-typst-native-history-toggle]");
  const history = () => doc.body.querySelector("[data-typst-native-history-popup]");
  const keys = host.documentListenerCount("keydown");
  const bindings = box.listeners.length;
  toggle.fire("click");
  assert.ok(history().querySelector("[data-history-header]"));
  assert.equal(toggle.getAttribute("aria-expanded"), "true");
  assert.equal(doc.activeElement, history());
  host.emitDocument("keydown", { key: "Escape", preventDefault() {}, stopImmediatePropagation() {} });
  assert.equal(history(), null);
  assert.equal(doc.activeElement, box);
  assert.equal(toggle.getAttribute("aria-pressed"), "false");
  assert.equal(host.documentListenerCount("keydown"), keys);
  toggle.fire("click");
  history().querySelector("[data-history-close]").fire("click");
  assert.equal(history(), null);
  toggle.fire("click");
  toggle.fire("click");
  assert.equal(history(), null);
  toggle.fire("click");
  assert.equal(box.listeners.length, bindings);
  dispose();
  assert.equal(history(), null);
  assert.equal(box.value, "draft");
  assert.equal(host.documentListenerCount("keydown"), keys);
});

test("native block toolbar manages numbering without changing the formula draft or leaving controls behind", async t => {
  const host = await conversionHost("x", { docId: "20261129182053-doc0001" });
  t.after(() => host.plugin.onunload());
  const id = "20261129182053-eq00001";
  host.element.setAttribute("data-node-id", id);
  host.kernelAttrs.set(id, {});
  const create = host.document.createElement;
  host.document.createElement = tag => {
    const node = create(tag);
    if (tag === "input") node.select = node.focus;
    return node;
  };
  const panel = host.document.createElement("div");
  panel.removeEventListener = () => {};
  const toolbar = host.document.createElement("div");
  const anchor = host.document.createElement("button");
  anchor.setAttribute("data-type", "export");
  toolbar.append(anchor);
  const textarea = host.document.createElement("textarea");
  textarea.value = "unfinished draft";
  panel.append(toolbar, textarea);
  host.document.body.append(panel);
  const mount = () => host.editor.options.onPanelReady(panel, host.element);
  const button = () => panel.querySelector("[data-typst-native-numbering]");
  const dispose = mount();
  assert.ok(toolbar.querySelector("[data-typst-native-find]"));
  assert.ok(button());
  assert.equal(button().getAttribute("aria-label"), "编号与引用");
  assert.equal(button().getAttribute("aria-haspopup"), "dialog");
  const click = () => button().onclick(new Event("click"));
  const dialog = () => host.document.body.querySelector("dialog");
  click();
  assert.equal(button().getAttribute("aria-expanded"), "true");
  assert.equal(button().getAttribute("aria-controls"), dialog().id);
  click();
  assert.equal(dialog(), null);
  assert.equal(button().getAttribute("aria-pressed"), "false");
  assert.equal(button().getAttribute("aria-controls"), null);
  click();
  assert.equal(host.document.body.querySelectorAll("dialog").length, 1);
  dialog().querySelector("input").value = "eq:toolbar";
  assert.match(dialog().querySelector("p").textContent, /全文连续编号/);
  dialog().querySelector("select").value = "roman";
  dialog().querySelector("select").onchange();
  assert.match(dialog().querySelector("p").textContent, /ⅱ/);
  await dialog().querySelector("[data-equation-save]").onclick();
  assert.equal(dialog(), null);
  assert.equal(host.document.activeElement, textarea);
  assert.equal(textarea.value, "unfinished draft");
  assert.equal(host.element.getAttribute("data-content"), "x");
  assert.equal(host.element.getAttribute(equationOutline.equationLabelAttribute), "eq:toolbar");
  click();
  assert.equal(dialog().querySelector("select").value, "roman");
  dispose();
  assert.equal(textarea.listeners.some(item => item.type === "typst-number-row"), false);
  assert.equal(dialog(), null);
  assert.deepEqual(toolbar.children, [anchor]);
  textarea.readOnly = true;
  const readonly = mount();
  assert.equal(button(), null);
  readonly();
  textarea.readOnly = false;
  host.element.setAttribute("data-type", "inline-math");
  const inline = mount();
  assert.equal(button(), null);
  inline();
});

test("equation numbering saves only the label, mirrors a confirmed change and clears it", async t => {
  const host = await conversionHost("x", { docId: "20261129182053-doc0001" });
  t.after(() => host.plugin.onunload());
  const id = "20261129182053-eq00001";
  host.element.setAttribute("data-node-id", id);
  host.kernelAttrs.set(id, { "custom-other": "keep" });
  const { equationLabelAttribute: label } = equationOutline;
  const number = () => host.element.firstElementChild.getAttribute(equationDisplay.displayAttribute);
  const create = host.document.createElement;
  host.document.createElement = tag => {
    const node = create(tag);
    node.select = () => {};
    return node;
  };
  const open = () => {
    const items = [];
    host.events.get("click-blockicon")({ detail: { menu: { addItem: item => items.push(item) }, blockElements: [host.element] } });
    items.find(item => item.label === "编号与引用").click();
    const modal = host.document.body.querySelector("dialog");
    return { input: modal.querySelector("input"), style: modal.querySelector("select"), save: modal.querySelector("[data-equation-save]") };
  };
  const first = open();
  assert.equal(first.input.value, "eq:b" + id);
  first.input.value = "eq:UPPER";
  await first.save.onclick();
  assert.equal(number(), null);
  first.input.value = "eq:dft";
  await first.save.onclick();
  await new Promise(setImmediate);
  assert.equal(host.element.getAttribute(label), "eq:dft");
  assert.equal(number(), "(1)");
  const change = open();
  change.style.value = "roman";
  await change.save.onclick();
  await new Promise(setImmediate);
  assert.equal(number(), "(ⅰ)");
  const next = open();
  assert.equal(next.style.value, "roman");
  assert.equal(next.input.value, "eq:dft");
  next.input.value = "";
  await next.save.onclick();
  assert.equal(host.element.getAttribute(label), null);
  assert.equal(number(), null);
  assert.deepEqual(host.fetchPostCalls().filter(([path]) => path === "/api/attr/setBlockAttrs").map(([,body]) => body.attrs),
    [{ [label]: "eq:dft", [equationOutline.equationStyleAttribute]: "decimal" }, { [equationOutline.equationStyleAttribute]: "roman" },
     { [label]: null, [equationOutline.equationStyleAttribute]: null }]);
});

test("paragraph reference menu adds and removes a clickable number without changing native links", async t => {
  const host = await conversionHost("x", {docId:"20261129182053-doc0001"});
  t.after(() => host.plugin.onunload());
  const root = host.element.closest(".protyle-wysiwyg");
  const paragraph = host.document.createElement("div");
  const id = "20261129182053-par0001";
  paragraph.setAttribute("data-node-id", id);
  paragraph.setAttribute("data-type", "NodeParagraph");
  const native = host.document.createElement("a");
  native.setAttribute("href", "siyuan://blocks/20261129182053-other01");
  paragraph.append(native);
  root.append(paragraph);
  host.element.setAttribute("data-node-id", "20261129182053-eq00001");
  host.element.setAttribute(equationOutline.equationLabelAttribute, "eq:dft");
  host.element.setAttribute(equationOutline.equationStyleAttribute, "decimal");
  host.kernelAttrs.set(id, {});
  const choose = async value => {
    const items = [];
    host.events.get("click-blockicon")({ detail: {menu: {addItem:item => items.push(item)},blockElements:[paragraph]} });
    await items.find(row => row.label === "引用 Typst 公式…").click();
    const dialog = host.document.body.querySelector("dialog");
    dialog.querySelector("select").value = value;
    await dialog.querySelector("[data-equation-save]").onclick();
  };
  await choose("eq:dft");
  const link = paragraph.querySelector("[data-typst-equation-link]");
  assert.equal(link.getAttribute("data-typst-equation-link"), "(1)");
  let jumps = 0;
  host.element.scrollIntoView = () => jumps++;
  link.onclick(new Event("click"));
  assert.equal(jumps, 1);
  await choose("");
  assert.equal(paragraph.getAttribute(equationOutline.equationRefAttribute), null);
  assert.equal(link.isConnected, false);
  assert.equal(native.getAttribute("href"), "siyuan://blocks/20261129182053-other01");
});

test("a stale label or changed block prevents writes, and failed readback is reported", async () => {
  const id = "20261129182053-eq00001";
  let writes = 0;
  const post = async path => {
    if (path.endsWith("setBlockAttrs")) writes++;
    return { code: 0, data: { [equationOutline.equationLabelAttribute]: "eq:old" } };
  };
  await assert.rejects(equationLabel.saveEquationLabel(post, id, null, "eq:new", () => true));
  let checks = 0;
  await assert.rejects(equationLabel.saveEquationLabel(post, id, "eq:old", "eq:new", () => ++checks === 1));
  assert.equal(writes, 0);
  await assert.rejects(equationLabel.saveEquationLabel(post, id, "eq:old", null, () => true));
  assert.equal(writes, 1);
});

test("display follows loaded heading and block order, drops conflicts and cleans up", async t => {
  const host = await createHost("block");
  t.after(() => host.plugin.onunload());
  const root = host.element.closest(".protyle-wysiwyg");
  const { equationLabelAttribute: label } = equationOutline;
  const { displayAttribute: attr, refreshEquationDisplay, clearEquationDisplay } = equationDisplay;
  const refresh = () => refreshEquationDisplay(root, () => true);
  const append = (suffix, value) => {
    const node = host.document.createElement("div");
    node.setAttribute("data-node-id", "20261129182053-" + suffix);
    node.setAttribute("data-type", value ? "NodeMathBlock" : "NodeHeading");
    if (value) node.setAttribute(label, value);
    else node.setAttribute("data-subtype", "h1");
    node.append(host.document.createElement("div"));
    root.append(node);
    return node;
  };
  append("heading");
  const a = append("aaaaaaa", "eq:a"), b = append("bbbbbbb", "eq:b");
  const numbers = () => [a,b].map(block => block.firstElementChild.getAttribute(attr));
  refresh();
  assert.deepEqual(numbers(), ["(1.1)", "(1.2)"]);
  root.append(a);
  refresh();
  assert.deepEqual(numbers(), ["(1.2)", "(1.1)"]);
  a.setAttribute(label, "eq:b");
  refresh();
  assert.deepEqual(numbers(), [null, null]);
  a.removeAttribute(label);
  refresh();
  assert.deepEqual(numbers(), [null, "(1.1)"]);
  clearEquationDisplay(root);
  assert.deepEqual(numbers(), [null, null]);
});

test("entry 的单公式覆盖菜单：点『本公式强制 KaTeX』写出块属性并镜像到 DOM", async () => {
  const host = await createHost("block",false,false,{docId:"fixture-doc"});
  const listener = host.events.get("click-blockicon");
  host.element.setAttribute("data-node-id", "blk-ovr-1");
  host.kernelAttrs.set("blk-ovr-1",{});
  host.element.setAttribute("data-content", "\\t{ a + b }");

  const items = [];
  listener({ detail: { menu: { addItem: (item) => items.push(item) }, blockElements: [host.element] } });
  const katexItem = items.find((item) => String(item.label).includes("本公式强制 KaTeX"));
  assert.ok(katexItem, "缺少强制 KaTeX 菜单项");

  katexItem.click();
  await new Promise(setImmediate);
  await new Promise(setImmediate);

  const writes = host.fetchPostCalls().filter(([url]) => url === "/api/attr/setBlockAttrs");
  assert.equal(writes.length, 1, "应写一次块属性");
  assert.deepEqual(writes[0][1].attrs, { "custom-typstmath": null, "custom-katexmath": "1" });
  assert.deepEqual(host.fetchPostCalls().filter(([,data])=>data.id==="blk-ovr-1").map(([path])=>path),
    ["/api/attr/getBlockAttrs","/api/attr/setBlockAttrs","/api/attr/getBlockAttrs"]);
  assert.equal(host.element.getAttribute("custom-katexmath"), "1", "属性应镜像回 DOM");
  assert.match(String(host.notices.at(-1)?.[0] ?? ""), /本公式强制 KaTeX/);

  host.plugin.onunload();
});

test("kernel rejection and unpersisted acknowledgement never mirror a block override", async t => {
  for (const rejectedWrite of [{ code: -1, msg: "fixture permission denied" }, { code: 0 }]) {
    await t.test(`write response ${rejectedWrite.code}`, async () => {
      const host = await createHost("block",false,false,{content:"x+y",docId:"fixture-doc"});
      const id = "20261129182053-mode001";
      host.element.setAttribute("data-node-id",id);
      host.kernelAttrs.set(id,{"custom-sentinel":"untouched"});
      host.setKernelOverride((path) => path === "/api/attr/setBlockAttrs" ? rejectedWrite : undefined);
      const items=[];
      host.events.get("click-blockicon")({detail:{menu:{addItem:item=>items.push(item)},blockElements:[host.element]}});
      const mode=items.find(item=>item.label.startsWith("本公式强制 Typst"));
      assert.ok(mode);
      try {
        mode.click();
        await new Promise(setImmediate);
        await new Promise(setImmediate);
        assert.equal(host.element.getAttribute("custom-typstmath"),null,"do not render from unverified state");
        assert.equal(host.element.getAttribute("data-content"),"x+y");
        assert.deepEqual(host.kernelAttrs.get(id),{"custom-sentinel":"untouched"});
        assert.match(String(host.notices.at(-1)?.[0] ?? ""),/设置失败/);
      } finally { host.plugin.onunload(); }
    });
  }
});

test("a block rebound while reading attributes never receives a write or an override", async () => {
  const host=await createHost("block",false,false,{content:"a+b",docId:"fixture-doc"});
  const before="20261129182053-before1", after="20261129182053-after01";
  host.element.setAttribute("data-node-id",before);
  host.kernelAttrs.set(before,{});host.kernelAttrs.set(after,{});
  host.setKernelOverride((path,data)=>{
    if(path!=="/api/attr/getBlockAttrs"||data.id!==before)return undefined;
    queueMicrotask(()=>host.element.setAttribute("data-node-id",after));
    return {code:0,data:{}};
  });
  try {
    const items=[];
    host.events.get("click-blockicon")({detail:{menu:{addItem:item=>items.push(item)},blockElements:[host.element]}});
    items.find(item=>item.label.startsWith("本公式强制 Typst")).click();
    await new Promise(setImmediate);
    assert.equal(host.element.getAttribute("data-node-id"),after);
    assert.deepEqual(host.fetchPostCalls().filter(([path])=>path==="/api/attr/setBlockAttrs"),[]);
    assert.equal(host.element.getAttribute("custom-typstmath"),null);
    assert.match(String(host.notices.at(-1)?.[0]??""),/公式块已切换/);
  } finally { host.plugin.onunload(); }
});

test("storage invalidation scopes authoritative mode reads to matching mounted views; stale replies cannot roll back", async t => {
  const docA="20261129182053-file001", docB="20261129182053-file002", block="20261129182053-math001";
  const host=await createHost("block",false,false,{content:"a+b",docId:docA,views:4});
  t.after(()=>host.plugin.onunload());
  for(const [i,view] of host.views.entries()) {
    const id=i===3?docB:docA;
    view.root.parentElement.setAttribute("data-doc-id",id);
    view.protyle.block={rootID:id};
    view.element.setAttribute("data-node-id",block);
    host.scanView(i);
  }
  host.destroyView(2); // still physically connected: retirement must override DOM presence
  host.kernelAttrs.set(docA,{"custom-typstmath":"1"});
  const notify=(docId,mode,blockId)=>host.emitStorage({key:"siyuan-typst-math:document-mode",newValue:JSON.stringify({docId,mode,at:1,blockId})});
  notify(docA,"katex"); // never take the hint literally
  await new Promise(setImmediate);
  assert.deepEqual(host.views.map(v=>v.root.getAttribute("custom-typstmath")),["1","1",null,null]);
  assert.deepEqual(host.views.map(v=>v.root.getAttribute("custom-katexmath")),[null,null,null,null]);
  let old;
  let reads=0;
  host.setKernelOverride((path,data)=>{
    if(path!=="/api/attr/getBlockAttrs"||data.id!==block)return undefined;
    if(++reads===1) return new Promise(resolve=>{old=resolve;});
    return {code:0,data:{"custom-katexmath":"1"}};
  });
  notify(docA,"katex",block);
  notify(docA,"typst",block);
  await new Promise(setImmediate);
  assert.equal(reads,2);
  assert.deepEqual(host.views.map(v=>v.element.getAttribute("custom-katexmath")),["1","1",null,null]);
  old({code:0,data:{"custom-typstmath":"1"}});
  await new Promise(setImmediate);
  assert.deepEqual(host.views.map(v=>v.element.getAttribute("custom-katexmath")),["1","1",null,null]);
  assert.deepEqual(host.views.map(v=>v.element.getAttribute("custom-typstmath")),[null,null,null,null]);
  const facts=host.fetchPostCalls().filter(([p])=>p==="/api/attr/getBlockAttrs").map(([,d])=>d.id);
  assert.deepEqual(facts,[docA,block,block]);
});

test("confirmed title mode releases a claimed registry block using current attrs, without touching explicit or foreign blocks", async t => {
  const doc="20261129182053-file001";
  const host=await createHost("block",false,true,{docId:doc,content:"a+b",views:3});
  t.after(()=>host.plugin.onunload());
  const [first,second,foreign]=host.views;
  foreign.root.parentElement.setAttribute("data-doc-id","20261129182053-file002");
  second.element.setAttribute("data-content","\\t{a+b}");
  host.kernelAttrs.set(doc,{"custom-typstmath":"1"});
  first.root.setAttribute("custom-typstmath","1");
  second.root.setAttribute("custom-typstmath","1");
  const context={surface:"editor",docMode:"editable",rootID:doc,docAttributes:{"custom-typstmath":"1","custom-sentinel":"keep"}};
  const firstRender=host.registryRenderFor(first.element,context);
  const explicitRender=host.registryRenderFor(second.element,context);
  await waitForJob(host,2);
  await settleJob(host,0); await settleJob(host,1);
  assert.equal(await firstRender,true); assert.equal(await explicitRender,true);
  const explicitMarker=second.element.getAttribute("data-render-typst");
  const replays=[];
  host.hostMathApi.mathRender=(element,_cdn,maxWidth,options)=>{
    replays.push({element,options});
    if(!host.canRenderFor(element,{...options,maxWidth})) writeHostKatex(host.document,element);
  };
  const items=[];
  host.events.get("click-editortitleicon")({detail:{data:{id:doc},protyle:first.protyle,menu:{addItem:item=>items.push(item)}}});
  items.find(item=>item.label.startsWith("数学渲染：本文件强制 KaTeX")).click();
  await new Promise(setImmediate);
  assert.equal(replays.length,1);
  assert.equal(replays[0].element,first.element);
  assert.deepEqual({...replays[0].options.docAttributes},{"custom-sentinel":"keep","custom-katexmath":"1"});
  assert.equal(first.element.getAttribute("data-render-typst"),null);
  assert.ok(first.element.querySelector(".katex"));
  assert.equal(second.element.getAttribute("data-render-typst"),explicitMarker);
  assert.equal(second.root.getAttribute("custom-katexmath"),"1");
  assert.equal(foreign.root.getAttribute("custom-katexmath"),null);
});

test('loaded index title menu shows only its own view and refuses changed rows before rebuild',async t=>{
  const a='20261202200000-doc0001',b='20261202200000-doc0002';
  const host=await createHost('block',false,false,{docId:a,content:'IndexAlpha',views:2});
  t.after(()=>host.plugin.onunload());
  const [one,two]=host.views;
  one.protyle.block={rootID:a};one.element.setAttribute('data-node-id','20261202200000-math001');
  two.root.parentElement.setAttribute('data-doc-id',b);two.protyle.block={rootID:b};
  two.element.setAttribute('data-node-id','20261202200000-math002');two.element.setAttribute('data-content','IndexBeta');
  let notify, disconnected=0;
  host.document.defaultView={MutationObserver:class {
    constructor(callback){notify=callback;}
    observe(target){assert.equal(target,one.root);}
    disconnect(){disconnected++;}
  }};
  const create=host.document.createElement.bind(host.document);
  host.document.createElement=name=>{
    const node=create(name);
    if(name==='dialog')node.showModal=()=>{node.open=true;};
    if(name==='ol')node.style={};
    if(name==='input'){node.value='';node.focus=()=>{};}
    if(name==='button')node.click=()=>{for(const item of node.listeners??[])if(item.type==='click')item.listener({});};
    return node;
  };
  const titleMenu=()=>{const items=[];host.events.get('click-editortitleicon')({detail:{protyle:one.protyle,data:{id:a},menu:{addItem:x=>items.push(x)}}});return items;};
  const entry=titleMenu().find(x=>x.label.includes('检索已加载公式'));assert.ok(entry);
  entry.click();
  const dialog=host.document.body.querySelector('[data-typst-formula-index]');assert.ok(dialog?.open);
  const list=dialog.querySelector('[data-index-results]');
  assert.equal(list.querySelectorAll('button').length,1);assert.match(list.querySelector('button').textContent,/math001.*IndexAlpha/);
  assert.doesNotMatch(list.querySelector('button').textContent,/IndexBeta/);
  let jumps=0;one.element.scrollIntoView=()=>jumps++;
  const stale=list.querySelector('button');one.element.setAttribute('data-content','IndexChanged');stale.click();assert.equal(jumps,0);
  await new Promise(resolve=>setTimeout(resolve,65));
  assert.match(list.querySelector('button').textContent,/IndexChanged/);
  one.element.setAttribute('data-content','SyncedContent');notify([{type:'attributes',target:one.element}]);
  await new Promise(resolve=>setTimeout(resolve,65));
  assert.match(list.querySelector('button').textContent,/SyncedContent/);
  const search=dialog.querySelector('input');assert.ok(search);
  const input=value=>{search.value=value;search.listeners.find(i=>i.type==='input').listener({});};
  input('IndexBeta');assert.equal(list.querySelectorAll('button').length,0);
  input('synced');assert.equal(list.querySelectorAll('button').length,1);
  list.querySelector('button').click();assert.equal(jumps,1);
  assert.equal(host.document.body.querySelector('[data-typst-formula-index]'),null);
  one.element.setAttribute(equationOutline.equationLabelAttribute, 'eq:test');
  one.element.setAttribute(equationOutline.equationStyleAttribute, 'alphabetic');
  entry.click();
  const details = host.document.body.querySelector('[data-index-equations]');
  details.open = true;
  details.listeners.find(i=>i.type==='toggle').listener({});
  await new Promise(resolve=>setTimeout(resolve,65));
  const link = details.querySelector('a');
  assert.equal(link.textContent, '(A)');
  assert.equal(link.href, 'siyuan://blocks/20261202200000-math001');
  link.onclick(new Event('click'));
  assert.equal(jumps,2);
  titleMenu().find(x=>x.label.includes('检索已加载公式')).click();host.destroyView(0);
  assert.equal(disconnected,3);
  assert.equal(host.document.body.querySelector('[data-typst-formula-index]'),null);
  assert.ok(!host.fetchPostCalls().some(([path])=>path.includes('setBlock')||path.includes('putFile')));
});

test('saved index rebuild revokes query leases across failure, cancellation, and late replies',async t=>{
  const id='20261202200000-doc0001',blockId='20261202200000-math001';
  const host=await createHost('block',false,false,{docId:id,content:'ExactLiveSource'});
  t.after(()=>host.plugin.onunload());
  const [{root,element}]=host.views;
  element.setAttribute('data-node-id',blockId);
  host.document.defaultView={MutationObserver:class{observe(){} disconnect(){}}};
  const create=host.document.createElement.bind(host.document);
  host.document.createElement=name=>{
    const node=create(name);
    if(name==='dialog')node.showModal=()=>{node.open=true;};
    if(name==='ol')node.style={};
    if(name==='input'){node.value='';node.focus=()=>{};}
    return node;
  };
  const pending=[];
  const close=formulaIndexDialog.openFormulaIndexDialog({document:host.document,root,documentId:id,current:()=>true,admit:()=>true,closed(){}},
    async (doc,scope,signal)=>{assert.equal(doc,host.document);assert.equal(scope,id);return await new Promise((resolve,reject)=>pending.push({resolve,reject,signal}));});
  t.after(close);
  const dialog=host.document.body.querySelector('[data-typst-formula-index]');
  const button=key=>dialog.querySelector(`[data-${key}]`);
  const click=node=>node.listeners.find(x=>x.type==='click').listener({});
  const panel=button('index-agent-query'),output=button('agent-query-result'),run=button('agent-query-run');
  const read=button('index-saved'),cancel=button('index-live'),message=button('index-read');
  const reply=source=>({ok:true,formulas:indexFormulaSnapshot(id,[{node:null,blockId,kind:'block',source}]),
    outline:{ok:false,reason:'ambiguous-block'}});
  const drain=()=>new Promise(setImmediate);
  const queried=async source=>{
    panel.open=true;click(run);
    const deadline=performance.now()+3000;
    while(!output.textContent&&performance.now()<deadline)await new Promise(resolve=>setTimeout(resolve,5));
    assert.ok(output.textContent,'query output after Web Crypto completes');
    assert.equal(JSON.parse(output.textContent).rows[0].source,source);
  };
  click(read);pending[0].resolve(reply('ExactLiveSource'));await drain();assert.equal(panel.hidden,false);
  await queried('ExactLiveSource');
  const stale=button('index-results').querySelector('button');let jumps=0;element.scrollIntoView=()=>jumps++;
  click(read);assert.equal(panel.hidden,true);assert.equal(output.textContent,'');click(run);click(stale);assert.equal(jumps,0);
  pending[1].reject(new Error('saved payload unavailable'));await drain();
  assert.equal(panel.hidden,true);assert.equal(output.textContent,'');assert.match(message.textContent,/仅查看已加载公式/);
  click(read);assert.equal(cancel.hidden,false);click(cancel);assert.equal(pending[2].signal.aborted,true);
  click(read);pending[3].resolve(reply('NewestSavedSource'));await drain();
  pending[2].resolve(reply('LateUntrustedSource'));await drain();
  await queried('NewestSavedSource');
  close();assert.equal(output.textContent,'');
  assert.equal(pending.length,4);
});

test('Agent discards pending session init after switching to loaded view and rebuilding',async t=>{
  const id='20261202200000-doc0001',blockId='20261202200000-math001';
  const loaded='LoadedAgentSource',fresh='FreshAgentSource';
  const host=await createHost('block',false,false,{docId:id,content:loaded});
  t.after(()=>host.plugin.onunload());
  const {document,root,element}=host;
  element.setAttribute('data-node-id',blockId);
  document.defaultView={MutationObserver:class{observe(){} disconnect(){}}};
  const create=document.createElement.bind(document);
  document.createElement=name=>{
    const node=create(name);
    if(name==='dialog')node.showModal=()=>{node.open=true;};
    if(name==='ol')node.style={};
    if(name==='input'){node.value='';node.focus=()=>{};}
    return node;
  };
  // The old snapshot would enable pagination as well as per-row actions.
  const oldSources=Array.from({length:21},(_,i)=>`OldAgentSource${i}`);
  const snapshot=sources=>({ok:true,formulas:indexFormulaSnapshot(id,sources.map((source,i)=>({node:null,
    blockId:`20261202200000-math${String(i+1).padStart(3,'0')}`,kind:'block',source}))),outline:{ok:false,reason:'ambiguous-block'}});
  const snapshots=[snapshot(oldSources),snapshot([fresh])];
  let reads=0;
  const close=formulaIndexDialog.openFormulaIndexDialog({document,root,documentId:id,current:()=>true,admit:()=>true,closed(){}},
    async (target,scope)=>{assert.equal(target,document);assert.equal(scope,id);return snapshots[reads++];});
  t.after(close);
  const dialog=document.body.querySelector('[data-typst-formula-index]');
  const control=key=>dialog.querySelector(`[data-${key}]`);
  const click=node=>node.listeners.find(x=>x.type==='click').listener({});
  const panel=control('index-agent-query'),run=control('agent-query-run'),output=control('agent-query-result');
  const status=panel.querySelector('[role="status"]'),results=control('index-results');
  const rebuild=control('index-saved'),viewLoaded=control('index-live');
  const actions=['next','inspect','suggest-typst','suggest-latex'].map(key=>control(`agent-query-${key}`));
  const drain=()=>new Promise(setImmediate);
  const writes=()=>[host.fetchPostCalls(),host.dataWrites(),host.storageWrites()];
  const before=writes();
  const assertInactive=()=>{
    assert.equal(output.textContent,'');
    for(const action of actions){
      assert.equal(action.disabled,true);
      // Invoke the registered handler even though a real disabled button would not dispatch it.
      click(action);
      assert.equal(output.textContent,'');
    }
    assert.equal(status.textContent,'');
  };
  const runWithDigestHeld=expectedDigests=>{
    const gate=deferred(),digests=[];
    t.after(gate.resolve);
    const subtle=crypto.subtle,realDigest=subtle.digest.bind(subtle);
    // Gate real SHA-256 results only for this Run's synchronous dispatch. The real
    // session initializer is in flight even though the injected saved read is done.
    const mock=t.mock.method(Object.getPrototypeOf(subtle),'digest',(...args)=>{
      const digest=Promise.all([realDigest(...args),gate.promise]).then(([hash])=>hash);
      digests.push(digest);
      return digest;
    });
    try {click(run);} finally {mock.mock.restore();}
    assert.equal(digests.length,expectedDigests);
    assert.equal(run.disabled,true);
    assertInactive();
    return async ()=>{gate.resolve();await Promise.all(digests);await drain();};
  };

  click(rebuild);await drain();
  assert.equal(panel.hidden,false);
  assert.equal(rebuild.disabled,false,'saved read has finished before Run');
  assert.match(results.textContent,/OldAgentSource0/);
  panel.open=true;
  const releaseStale=runWithDigestHeld(oldSources.length);
  assert.equal(reads,1);

  click(viewLoaded);
  assert.equal(panel.hidden,true);
  assert.match(results.textContent,/LoadedAgentSource/);
  assert.doesNotMatch(results.textContent,/OldAgentSource/);
  assertInactive();
  click(rebuild);await drain();
  assert.equal(panel.hidden,false);
  assert.match(results.textContent,/FreshAgentSource/);
  assert.equal(reads,2);
  assertInactive();

  await releaseStale();
  assertInactive();
  assert.doesNotMatch(dialog.textContent,/OldAgentSource/);
  assert.equal(run.disabled,false);
  assert.deepEqual(writes(),before);

  const releaseFresh=runWithDigestHeld(1);
  await releaseFresh();
  const reply=JSON.parse(output.textContent);
  assert.equal(reply.ok,true);
  assert.equal(reply.op,'search');
  assert.deepEqual(reply.rows.map(row=>[row.blockId,row.source]),[[blockId,fresh]]);
  assert.equal(reply.nextCursor,null);
  assert.equal(run.disabled,false);
  assert.deepEqual(actions.map(action=>action.disabled),[true,false,false,false]);
  assert.deepEqual(writes(),before);
  assert.equal(element.getAttribute('data-content'),loaded);
});

for (const reopen of [false,true]) test(`document write excludes another local click and rereads peer invalidation (${reopen ? "pane reopened" : "same pane"})`, async t => {
  const doc="20261129182053-file001";
  const host=await createHost("block",false,false,{content:"x+y",docId:doc,views:2});
  const second=host.views[1];
  second.root.parentElement.setAttribute("data-doc-id","20261129182053-file002");
  t.after(()=>host.plugin.onunload());
  host.kernelAttrs.set(doc,{});
  let reads=0;
  let olderAck;
  host.setKernelOverride((path,data)=>{
    if(path!=="/api/attr/getBlockAttrs"||data.id!==doc)return undefined;
    if(++reads===2) return new Promise(resolve=>{olderAck=resolve;});
    return undefined;
  });
  const items=[];
  host.events.get("click-editortitleicon")({detail:{data:{id:doc},menu:{addItem:item=>items.push(item)}}});
  items.find(item=>item.label.startsWith("数学渲染：本文件强制 Typst")).click();
  await new Promise(setImmediate);
  assert.ok(olderAck);
  items.find(item=>item.label.startsWith("数学渲染：本文件强制 KaTeX")).click();
  host.kernelAttrs.set(doc,{"custom-katexmath":"1"}); // peer commits while local readback is held
  if (reopen) host.destroyView(0);
  host.emitStorage({key:"siyuan-typst-math:document-mode",newValue:JSON.stringify({docId:doc,mode:"katex",at:5})});
  assert.equal(reads,2);
  if (reopen) {
    second.root.parentElement.setAttribute("data-doc-id",doc);
    host.scanView(1);
  }
  const active = reopen ? second.root : host.root;
  olderAck({code:0,data:{"custom-typstmath":"1"}});
  await new Promise(setImmediate);
  assert.equal(host.fetchPostCalls().filter(([path])=>path==="/api/attr/setBlockAttrs").length,1);
  assert.equal(reads,3,"peer invalidation is reconciled rather than discarded");
  assert.equal(active.getAttribute("custom-typstmath"),null);
  assert.equal(active.getAttribute("custom-katexmath"),"1");
  if (reopen) assert.equal(host.root.getAttribute("custom-katexmath"),null,"retired origin cannot be mirrored");
});

test("a confirmed block change updates a surviving pane after the initiating pane closes", async t => {
  const doc="20261129182053-file001", block="20261129182053-math001";
  const host=await createHost("block",false,false,{content:"x+y",docId:doc,views:2});
  t.after(()=>host.plugin.onunload());
  host.kernelAttrs.set(block,{});
  for(const view of host.views) view.element.setAttribute("data-node-id",block);
  let confirm;
  let reads=0;
  host.setKernelOverride((path,data)=>{
    if(path!=="/api/attr/getBlockAttrs"||data.id!==block)return undefined;
    if(++reads===2) return new Promise(resolve=>{confirm=resolve;});
    return undefined;
  });
  const items=[];
  host.events.get("click-blockicon")({detail:{menu:{addItem:item=>items.push(item)},blockElements:[host.element]}});
  items.find(item=>item.label.startsWith("本公式强制 Typst")).click();
  await new Promise(setImmediate);
  assert.ok(confirm);
  assert.deepEqual(host.kernelAttrs.get(block),{"custom-typstmath":"1"});
  host.destroyView(0);
  confirm({code:0,data:{"custom-typstmath":"1"}});
  await new Promise(setImmediate);
  assert.equal(host.element.getAttribute("custom-typstmath"),null);
  assert.equal(host.views[1].element.getAttribute("custom-typstmath"),"1");
  assert.ok(host.storageWrites().some(([,value])=>JSON.parse(value).blockId===block));
});

test("stock reopening a forced-Typst document preserves its pre-existing plain KaTeX block override", async t => {
  const host=await createHost("block",false,false,{content:"a+b"});
  t.after(()=>host.plugin.onunload());
  host.root.setAttribute("custom-typstmath","1");
  host.element.setAttribute("custom-katexmath","1");
  host.element.setAttribute("data-render","true");
  writeHostKatex(host.document,host.element);
  host.scan();
  await new Promise(setImmediate);
  assert.equal(host.root.getAttribute("data-typst-math"),"1");
  assert.ok(host.element.querySelector(".katex"));
  assert.equal(host.element.getAttribute("data-typst-katex-fallback"),"1","native output needs the exemption from the Typst document mask");
  assert.equal(host.jobs.length,0);
});

test("entry 的双击入口：只接管已渲染的公式，未接管的不动", async () => {
  const host = await createHost();
  host.element.setAttribute("data-node-id", "blk-dbl-1");
  host.element.setAttribute("data-content", "\\t{ a + b }");
  // createHost 会先渲染一次，这里显式清掉认领标记，模拟"未接管"。
  host.element.removeAttribute?.("data-render-typst");

  // 未接管（没有 data-render-typst）：不应打开编辑器，也不应吞事件
  let prevented = false;
  host.emitDocument("dblclick", {
    target: host.element,
    preventDefault: () => { prevented = true; },
    stopPropagation: () => {},
  });
  assert.equal(prevented, false, "未接管的公式必须让宿主原生行为继续");
  assert.equal(findInTree(host.document.body, (node) => node.getAttribute?.("data-typst-formula-editor") === "1").length, 0);

  // 已接管：优先让宿主原生浮窗处理；只有宿主没有浮窗时才回退自绘编辑器。
  host.element.setAttribute("data-render-typst", "1");
  host.emitDocument("dblclick", {
    target: host.element,
    preventDefault: () => { prevented = true; },
    stopPropagation: () => {},
  });
  assert.equal(prevented, false, "原生浮窗路径不阻止宿主默认行为");
  const dialog = findInTree(host.document.body, (node) => node.getAttribute?.("data-typst-formula-editor") === "1")[0];
  assert.ok(dialog, "宿主无原生浮窗时回退自绘编辑器");
  const textarea = findInTree(dialog, (node) => node.tagName === "TEXTAREA")[0];
  assert.equal(textarea.value, "\\t{ a + b }");

  host.plugin.onunload();
  assert.equal(host.documentListenerCount("dblclick"), 0, "卸载后必须移除 document 监听");
});

test("entry 的块菜单：选中单条公式时提供编辑入口，点开后出现对话框", async () => {
  const host = await createHost();
  const listener = host.events.get("click-blockicon");
  assert.equal(typeof listener, "function", "应当订阅块图标菜单事件");

  const items = [];
  const menu = { addItem: (item) => items.push(item) };
  host.element.setAttribute("data-content", "\\t{ a + b }");
  host.element.setAttribute("data-node-id", "blk-editor-1");
  listener({ detail: { menu, blockElements: [host.element] } });
  // 草稿、作用域预设、三种覆盖项与六种导出项。
  assert.equal(items.length, 12, "单条可编辑公式应提供作用域预设及既有入口");
  assert.ok(items.some(item => item.label === "PNG 导出选项…"));
  assert.deepEqual(
    items.filter((item) => /公式 (SVG|PNG)|复制公式|保存为图片/.test(String(item.label))).map((item) => item.label),
    [
      "复制公式 SVG",
      "下载公式 SVG",
      "下载公式 PNG",
      "下载公式 PNG（白底）",
      "保存为图片并插入",
    ],
  );
  const editItem = items.find((item) => /编辑公式/.test(String(item.label)));
  assert.ok(editItem, "缺少编辑入口");
  assert.deepEqual(
    items.filter((item) => /本公式/.test(String(item.label))).map((item) => item.label),
    [
      "本公式跟随文档档位（公式覆盖）",
      "本公式强制 Typst（公式覆盖）",
      "本公式强制 KaTeX（公式覆盖）",
    ],
  );

  // 多选时不猜
  const multi = [];
  listener({ detail: { menu: { addItem: (item) => multi.push(item) }, blockElements: [host.element, host.element] } });
  assert.equal(multi.length, 0, "多选不应提供单条编辑入口");

  // 点击入口 → 对话框出现
  editItem.click();
  const editorError = host.runtimeWindow.__typstEditorError;
  assert.equal(editorError, undefined, `打开编辑器时不应抛错，实际：${editorError}`);
  const dialog = findInTree(host.document.body, (node) => node.getAttribute?.("data-typst-formula-editor") === "1")[0];
  assert.ok(dialog, "点击后应出现公式编辑对话框");
  const textarea = findInTree(dialog, (node) => node.tagName === "TEXTAREA")[0];
  assert.equal(textarea.value, "\\t{ a + b }", "对话框应带入当前源");

  host.plugin.onunload();
});

async function formulaPngOptionsMenu(t, options = {}) {
  // No committed SVG in this fixture; a live insert can enter host preflight but cannot save.
  let rasterStarts = 0;
  const uploads = [];
  const host = await createHost("block", false, false, {
    content: "a+b", docId: "20261204000000-doc0001", ...options,
    exportGlobals: { URL, ...options.exportGlobals, Image: class { constructor() { ++rasterStarts; } } },
    fetch: async (url) => {
      if (url === "/api/asset/upload") uploads.push(url);
      throw new Error(`unexpected fetch: ${url}`);
    },
  });
  t.after(() => host.plugin.onunload());
  const { document, element, root } = host;
  const parent = document.createElement("div");
  parent.setAttribute("data-node-id", "20261204000000-par0001");
  root.append(parent);
  parent.append(element);
  element.setAttribute("data-node-id", "20261204000000-math001");
  let restoredFocus = 0;
  const restoreFocus = () => { ++restoredFocus; document.activeElement = element; };
  element.focus = restoreFocus;
  document.activeElement = element;
  const reads = [];
  t.mock.method(element, "getAttribute", (name) => {
    // Ownership checks read data-node-id; only save preflight reads the source.
    if (name === "data-content") reads.push("insert preflight");
    return FakeElement.prototype.getAttribute.call(element, name);
  });
  const create = document.createElement;
  t.mock.method(document, "createElement", (tag) => {
    const node = create(tag);
    if (tag === "dialog") node.showModal = () => { node.open = true; };
    if (tag === "select") {
      let value;
      node.focus = () => { document.activeElement = node; };
      Object.defineProperty(node, "value", {
        get() { reads.push(node.getAttribute("data-export-option")); return value; },
        set(next) { value = next; },
      });
    }
    return node;
  });
  const dispatch = (node, type) => {
    assert.ok(node, `missing ${type} target`);
    const event = new Event(type);
    for (const entry of node.listeners ?? []) if (entry.type === type) entry.listener(event);
  };
  const modals = () => document.body.querySelectorAll("[data-formula-png-options]");
  const menuClick = (text) => {
    const items = [];
    host.events.get("click-blockicon")({ detail: { menu: { addItem: (item) => items.push(item) }, blockElements: [element] } });
    const item = items.find(({ label }) => label.includes(text));
    assert.ok(item);
    item.click();
  };
  const open = () => {
    menuClick("PNG 导出选项");
    assert.equal(modals().length, 1);
    const [modal] = modals();
    assert.equal(modal.open, true);
    return modal;
  };
  const click = (modal, id) => dispatch(modal.querySelector(`[data-formula-png-action="${id}"]`), "click");
  const nativeClose = (modal) => { modal.open = false; dispatch(modal, "close"); };
  const assertNoWrite = () => {
    assert.equal(rasterStarts, 0);
    assert.deepEqual(uploads, [], "no asset upload call");
    assert.deepEqual(host.fetchPostCalls(), [], "no kernel callback");
    assert.deepEqual(host.dataWrites(), [], "no plugin data writes");
    assert.deepEqual(host.storageWrites(), [], "no local storage writes");
  };
  return { host, parent, open, click, menuClick, nativeClose, modals, reads, restoreFocus, restoredFocus: () => restoredFocus, assertNoWrite };
}

test("formula PNG options: the equation-number option is off by default and unavailable without a unique number", async (t) => {
  const { open } = await formulaPngOptionsMenu(t);
  const modal = open();
  const field = modal.querySelector('[data-export-option="equation-number"]');
  assert.ok(field, "the dialog must expose the number option");
  assert.equal(field.type, "checkbox");
  assert.equal(field.checked, false, "baking a number in must be opt-in");
  // This fixture has no labelled outline, so the option must be disabled and say why
  // rather than silently exporting an unnumbered image.
  assert.equal(field.disabled, true);
  const label = field.parentElement;
  assert.match(label.textContent, /编号不可用|Number unavailable/);
});

test("formula PNG options: native close frees the singleton and retires held controls", async (t) => {
  const { open, click, nativeClose, reads, restoredFocus, modals } = await formulaPngOptionsMenu(t);
  const old = open();
  assert.equal(open(), old, "only one options dialog may be open");
  nativeClose(old);
  assert.equal(old.isConnected, false, "the delivered native close must remove the options dialog");
  assert.equal(restoredFocus(), 1);
  const current = open();
  assert.notEqual(current, old);
  reads.length = 0;
  for (const id of ["copy", "download", "insert", "close"]) click(old, id);
  nativeClose(old); // A late repeat must not retire the replacement or restore focus again.
  assert.deepEqual(reads, [], "held controls must not read options or enter insert preflight");
  assert.equal(restoredFocus(), 1);
  assert.deepEqual(modals(), [current]);
  assert.equal(open(), current, "the replacement still owns the singleton");
});

for (const condition of ["closed dialog", "disconnected target", "retired target"]) {
  test(`formula PNG options: insert preflight is blocked for a ${condition}`, async (t) => {
    const { host, open, click, reads } = await formulaPngOptionsMenu(t);
    const modal = open();
    if (condition === "closed dialog") click(modal, "close");
    if (condition === "disconnected target") host.element.remove();
    if (condition === "retired target") {
      host.destroyView(0);
      assert.equal(host.element.isConnected, true, "a retired pane can still be attached");
    }
    reads.length = 0;
    click(modal, "insert");
    assert.deepEqual(reads, [], "insert must not read options or enter host preflight");
    assert.equal(modal.isConnected, condition !== "closed dialog", "a blocked insert must not close an open dialog");
  });
}

for (const [field, rebind] of Object.entries({
  block: ({ host }) => host.element.setAttribute("data-node-id", "20261204000000-math002"),
  document: ({ host }) => host.root.parentElement.setAttribute("data-doc-id", "20261204000000-doc0002"),
  "editor root": ({ host, parent }) => {
    const otherRoot = host.root.cloneNode();
    host.root.parentElement.append(otherRoot);
    otherRoot.append(parent);
  },
  "parent object": ({ parent, host }) => {
    const replacement = parent.cloneNode();
    host.root.append(replacement);
    replacement.append(host.element);
    parent.remove();
  },
  "parent id": ({ parent }) => parent.setAttribute("data-node-id", "20261204000000-par0002"),
})) {
  test(`formula PNG options: insert refuses a connected target rebound to a different ${field}`, async (t) => {
    const fixture = await formulaPngOptionsMenu(t);
    const { host, open, click, reads, restoredFocus, assertNoWrite } = fixture;
    const modal = open();
    rebind(fixture);
    assert.equal(host.element.isConnected, true);
    reads.length = 0;
    click(modal, "insert");
    assert.deepEqual(reads, [], "must refuse before reading options or entering save preflight");
    assert.equal(modal.isConnected, true);
    assert.equal(restoredFocus(), 0);
    assert.match(modal.querySelector('[role="status"]').textContent, /无法确定图片的插入位置。请从目标公式重新打开导出选项/);
    assertNoWrite();
  });
}

test("formula PNG options: insert rechecks ownership after close restores focus", async (t) => {
  const { host, open, click, reads, restoreFocus, restoredFocus, assertNoWrite } = await formulaPngOptionsMenu(t);
  host.element.focus = () => {
    restoreFocus();
    host.element.setAttribute("data-node-id", "20261204000000-math002");
  };
  const modal = open();
  reads.length = 0;
  click(modal, "insert");
  assert.equal(modal.isConnected, false);
  assert.equal(restoredFocus(), 1);
  assert.equal(host.element.isConnected, true);
  assert.deepEqual(reads, ["scale", "background"], "valid click but no save preflight after focus rebinds the block");
  assert.match(host.notices.at(-1)?.[0], /无法确定图片的插入位置。请从目标公式重新打开导出选项/);
  assertNoWrite();
});

test("formula PNG options: unknown document ownership blocks Insert only", async (t) => {
  const { host, open, click, menuClick, reads, assertNoWrite } = await formulaPngOptionsMenu(t, { docId: undefined, debug: true });
  const modal = open();
  const status = modal.querySelector('[role="status"]');
  reads.length = 0;
  click(modal, "insert");
  assert.deepEqual(reads, []);
  assert.equal(modal.isConnected, true);
  assert.match(status.textContent, /无法确定图片的插入位置。请从目标公式重新打开导出选项/);

  for (const [action, expected] of [["copy", /无法复制 PNG/], ["download", /无法生成 PNG/]]) {
    click(modal, action);
    assert.deepEqual(reads.splice(0), ["scale", "background"]);
    await new Promise(setImmediate);
    assert.match(status.textContent, expected, `${action} should still use the existing no-SVG path`);
  }
  click(modal, "close");
  // The options-only owner predicate must not change the direct menu or debug paths.
  menuClick("保存为图片并插入");
  assert.ok(reads.splice(0).includes("insert preflight"));
  await host.runtimeWindow.__typstNextExport.saveToAssets(host.element);
  assert.ok(reads.includes("insert preflight"));
  assertNoWrite();
});

test("formula PNG options: known owner via data-node-id still permits Insert after a source edit", async (t) => {
  const { host, open, click, reads, assertNoWrite } = await formulaPngOptionsMenu(t);
  const protyle = host.root.parentElement;
  protyle.setAttribute("data-node-id", protyle.getAttribute("data-doc-id"));
  protyle.removeAttribute("data-doc-id");
  const modal = open();
  host.element.setAttribute("data-content", "c+d");
  reads.length = 0;
  click(modal, "insert");
  assert.equal(modal.isConnected, false);
  assert.deepEqual(reads.slice(0, 3), ["scale", "background", "insert preflight"]);
  assertNoWrite();
});

test("formula PNG options: busy insert is blocked without changing an already launched copy", async (t) => {
  const gate = deferred();
  t.after(gate.resolve);
  const copies = [];
  const { open, click, reads } = await formulaPngOptionsMenu(t, {
    exportGlobals: { URL, ClipboardItem: class { constructor({ "image/png": png }) { this.png = png; } } },
    navigator: { clipboard: { write: ([item]) => {
      const delivery = gate.promise.then(() => item.png);
      copies.push({ png: item.png, delivery });
      return delivery;
    } } },
  });
  const old = open();
  const oldStatus = old.querySelector('[role="status"]');
  reads.length = 0;
  click(old, "copy");
  assert.equal(copies.length, 1, "copy starts synchronously on the live click");
  assert.deepEqual(reads, ["scale", "background"]);
  const working = oldStatus.textContent;
  assert.match(working, /处理中/);
  reads.length = 0;
  click(old, "insert");
  assert.deepEqual(reads, [], "busy insert must not read options or enter host preflight");
  assert.equal(old.isConnected, true);

  click(old, "close");
  const current = open();
  reads.length = 0;
  click(current, "insert");
  assert.equal(current.isConnected, false);
  assert.deepEqual(reads.slice(0, 3), ["scale", "background", "insert preflight"], "live insert still enters the existing host path on its own click");
  const replacement = open();
  // The first copy's already-scheduled preparation runs even after close. No SVG
  // is mounted, so the synthetic clipboard request rejects without a real copy.
  await assert.rejects(copies[0].png, /PNG not available/);
  gate.resolve();
  await assert.rejects(copies[0].delivery, /PNG not available/);
  await new Promise(setImmediate);
  assert.equal(copies.length, 1);
  assert.equal(oldStatus.textContent, working, "late copy completion must not write a retired dialog");
  assert.equal(replacement.querySelector('[role="status"]').textContent, "");
});

test("entry 的文档菜单：三态写入互斥属性、写后读回并重扫", async () => {
  const host = await createHost();
  const listener = host.events.get("click-editortitleicon");
  assert.equal(typeof listener, "function", "应当订阅文档标题菜单事件");

  const docId = "20261125000000-docmode";
  host.kernelAttrs.set(docId, {});
  const allItems = [];
  const menu = { addItem: (item) => allItems.push(item) };
  listener({ detail: { menu, protyle: host.protyle, data: { id: docId } } });
  const items=allItems.filter(item=>item.label.startsWith("数学渲染："));
  assert.equal(items.length, 3, "三态菜单项");
  assert.deepEqual(allItems.filter(item=>!items.includes(item)).map(item=>item.label),[
    "便携 HTML (Typst)", "紧凑 ZIP (Typst)",
  ]);
  assert.deepEqual(items.map((item) => item.label), [
    "数学渲染：跟随全局档位",
    "数学渲染：本文件强制 Typst",
    "数学渲染：本文件强制 KaTeX",
  ]);

  // 选「强制 KaTeX」
  items[2].click();
  await new Promise(setImmediate);
  await new Promise(setImmediate);
  assert.deepEqual(host.kernelAttrs.get(docId), { "custom-katexmath": "1" });
  assert.match(String(host.notices.at(-1)?.[0] ?? ""), /已切换：本文件强制 KaTeX/);

  // 再切「强制 Typst」：必须先删掉 katex 属性
  items[0].click();
  await new Promise(setImmediate);
  await new Promise(setImmediate);
  items[1].click();
  await new Promise(setImmediate);
  await new Promise(setImmediate);
  assert.deepEqual(host.kernelAttrs.get(docId), { "custom-typstmath": "1" }, "互斥属性不能并存");

  host.plugin.onunload();
});

test("Web PDF and HTML share a provider-owned submenu without altering peer export actions", async () => {
  for (const frontend of ['browser-desktop','desktop','mobile','browser-mobile','desktop-window']) {
    const host=await createHost('block',false,false,{frontend});
    const peer=Object.freeze({id:'peer-export-pdf',label:'导出 PDF（浏览器打印）',click:()=>{throw new Error('unexpected peer action');}});
    const items=[peer];
    const event={detail:{data:{id:'20261125000000-docmode'},protyle:host.protyle,
      menu:{addItem:item=>items.push(item)}}};
    const onTitle=host.events.get('click-editortitleicon');
    onTitle(event);onTitle(event);
    assert.equal(items[0],peer,frontend);
    const prefix='siyuan-typst-math-document-export-';
    const exports=items.filter(x=>x.id?.startsWith(prefix));
    const browser=frontend==='browser-desktop';
    assert.deepEqual(exports.map(x=>x.id),browser?[`${prefix}group`]:[`${prefix}portable-html`,`${prefix}compact-zip`],frontend);
    const leaves=browser?exports[0].submenu:exports;
    assert.deepEqual(leaves.map(x=>x.id),['portable-html','compact-zip',...browser?['browser-print','direct-pdf']:[]].map(x=>prefix+x),frontend);
    assert.ok([...exports,...leaves].every(x=>x.label.endsWith(' (Typst)')));
    if (browser) assert.equal(exports[0].type,'submenu');
    host.plugin.onunload();
  }
});

test("entry editor notices never interpolate source-bearing failure payloads", async () => {
  const host = await createHost();
  host.editor.options.onNotice('<script>private formula</script>');
  assert.equal(host.notices.length, 1);
  assert.ok(!JSON.stringify(host.notices).includes("private formula"));
  host.editor.options.onNotice("completion-stale");
  assert.deepEqual(host.notices[1], [notifications.formatNotification(i18nModule.t("notice.completionStale")), 5000, "error"]);
  host.editor.options.onNotice("highlight-plain");
  assert.equal(host.notices.length, 3);
  host.plugin.onunload();
  host.editor.options.onNotice("completion-unavailable");
  assert.equal(host.notices.length, 3);
});

test("clicking a block preview must not select its source on pointer down", () => {
  const selectionMode = selector => {
    const rule = entrySource.split(selector + " {")[1]?.split("}")[0];
    return rule?.match(/user-select:\s*(\w+)/)?.[1];
  };
  assert.equal(selectionMode('[data-typst-preview="block"]:has(> [data-typst-source])'), "auto");
  assert.equal(selectionMode('[data-typst-preview="inline"]:has(> [data-typst-source])'), "all");
  assert.equal(selectionMode('[data-typst-preview] > [data-typst-source]'), "all");
});

for (const display of ["block", "inline"]) {
  test(`${display} selection follows the output without styling the source or exported SVG`, async t => {
    const host = await createHost(display);
    t.after(() => host.plugin.onunload());
    const { element, document } = host;
    const request = { isCurrent: () => true, signal: { aborted: false } };
    const root = preview.ensureRenderPreview(element, display, request);
    const svg = document.createElement("svg");
    preview.replacePreviewOutput(root, svg);
    const source = element.querySelector("[data-typst-source]");
    const text = source.textContent;
    const slot = root.children.at(-1);
    let intersects = false;
    const range = { commonAncestorContainer: host.root, intersectsNode: n => intersects && n === source };
    const selection = { isCollapsed: false, rangeCount: 1, getRangeAt: () => range };
    document.getSelection = () => selection;
    const update = () => host.emitDocument("selectionchange", {});
    update();
    assert.equal(slot.children.length, 0);
    intersects = true;
    update();
    update();
    assert.equal(slot.children.length, 1);
    assert.match(slot.firstElementChild.textContent, /:host > svg/);
    assert.equal(source.textContent, text);
    assert.equal(svg.getAttribute("style"), null);
    assert.equal(svg.children.length, 0);
    preview.replacePreviewOutput(root, document.createElement("math"));
    assert.match(root.children.at(-1).firstElementChild.textContent, /:host > math/);
    selection.isCollapsed = true;
    update();
    assert.equal(slot.children.length, 0);
    selection.isCollapsed = false;
    update();
    host.plugin.onunload();
    assert.equal(slot.children.length, 0);
    assert.equal(host.documentListenerCount("selectionchange"), 0);
  });

  test(`${display} preview projects selectable Markdown once and refreshes it on reuse`, async t => {
    const host = await createHost(display);
    t.after(() => host.plugin.onunload());
    const { element, document } = host;
    const request = { isCurrent: () => true, signal: { aborted: false } };
    const parent = display === "block" ? element.firstElementChild : element;
    const markdown = source => display === "block" ? `\n$$\n${source}\n$$\n` : `$${source}$`;
    element.setAttribute("data-content", "g_T(u)");
    const root = preview.ensureRenderPreview(element, display, request);
    const svg = document.createElement("svg");
    preview.replacePreviewOutput(root, svg);
    assert.equal(parent.textContent, markdown("g_T(u)"));
    assert.equal(root.firstElementChild, svg);
    assert.equal(root.children.at(-1).tagName, "SLOT");

    element.setAttribute("data-content", "a < b & c");
    assert.equal(preview.ensureEditingPreview(element, display), root);
    preview.replacePreviewOutput(root, svg, document.createElement("span"));
    assert.equal(root.children.filter(child => child.tagName === "SLOT").length, 1);
    assert.equal(parent.textContent, markdown("a < b & c"));
    assert.equal(parent.querySelector("[data-typst-source]").children.length, 0);
    preview.clearRenderPreview(element, display);
    assert.equal(parent.querySelector("[data-typst-source]"), null);

    for (const options of [{ allowDetached: true }, { isProjectionCurrent: () => true }]) {
      const other = preview.ensureRenderPreview(element, display, request, options);
      preview.replacePreviewOutput(other, svg);
      assert.equal(other.children.length, 1);
      assert.equal(parent.querySelector("[data-typst-source]"), null);
      preview.clearRenderPreview(element, display);
    }
  });

  test(`${display} takeover saves displaced host content and clearRenderPreview restores it in place`, async () => {
    const host = await createHost(display);
    const element = host.element;
    const parent = display === "block" ? element.firstElementChild : element;
    const hostOne = host.document.createElement("span");
    hostOne.text = "host-katex-one";
    const hostTwo = host.document.createElement("span");
    hostTwo.text = "host-katex-two";
    parent.replaceChildren(hostOne, hostTwo);

    const request = { isCurrent: () => true, signal: { aborted: false } };
    const shadowRoot = preview.ensureRenderPreview(element, display, request);
    assert.ok(shadowRoot, "ensureRenderPreview must create a shadow root");
    assert.equal(parent.children.length, 1, "接管后父节点只保留插件容器");
    assert.equal(parent.firstElementChild.getAttribute("data-typst-preview"), display);

    // 重复调用不得覆盖已保存的宿主内容。
    assert.ok(preview.ensureRenderPreview(element, display, request));

    assert.equal(preview.clearRenderPreview(element, display), true);
    assert.deepEqual(
      parent.children.map((child) => child.text),
      ["host-katex-one", "host-katex-two"],
      "清理时必须按原顺序恢复被挤掉的宿主内容",
    );
    assert.equal(parent.children.every((child) => child.getAttribute("data-typst-preview") === null), true);
    host.jobs[0].resolve(success);
    await host.jobs[0].promise;
    await host.flush();
  });

  test(`${display} container lookup tolerates host siblings inserted before it`, async () => {
    const host = await createHost(display);
    const element = host.element;
    const parent = display === "block" ? element.firstElementChild : element;
    const hostOne = host.document.createElement("span");
    hostOne.text = "host-a";
    parent.replaceChildren(hostOne);
    const request = { isCurrent: () => true, signal: { aborted: false } };
    const first = preview.ensureRenderPreview(element, display, request);
    assert.ok(first);

    // 宿主在容器之前插入装饰节点（真实宿主会插入游标/装饰 span）。
    const decoration = host.document.createElement("span");
    decoration.text = "cursor";
    decoration.parentElement = parent;
    parent.children.unshift(decoration);

    const second = preview.ensureRenderPreview(element, display, request);
    assert.equal(second, first, "必须复用已有容器，而不是因为首个子元素不是容器就新建");
    assert.equal(
      parent.children.filter((child) => child.getAttribute("data-typst-preview") === display).length,
      1,
      "不得出现第二个插件容器",
    );

    assert.equal(preview.clearRenderPreview(element, display), true);
    assert.equal(
      parent.children.some((child) => child.getAttribute("data-typst-preview") !== null),
      false,
      "清理时不得把插件容器当作宿主内容写回 DOM",
    );
    assert.deepEqual(parent.children.map((child) => child.text), ["cursor", "host-a"]);
    host.jobs[0].resolve(success);
    await host.jobs[0].promise;
    await host.flush();
  });

  test(`${display} restored host nodes are treated as owned exactly once`, async () => {
    const host = await createHost(display);
    const element = host.element;
    const parent = display === "block" ? element.firstElementChild : element;
    const hostOne = host.document.createElement("span");
    hostOne.text = "host-a";
    parent.replaceChildren(hostOne);
    const request = { isCurrent: () => true, signal: { aborted: false } };
    assert.ok(preview.ensureRenderPreview(element, display, request));
    assert.equal(preview.clearRenderPreview(element, display), true);

    const restored = parent.children.slice();
    assert.equal(restored.length, 1);
    assert.equal(
      preview.isOwnedPreviewMutation({ type: "childList", target: parent, addedNodes: restored }),
      true,
      "恢复动作本身必须被认作自有变更，否则会触发重扫",
    );
    assert.equal(
      preview.isOwnedPreviewMutation({ type: "childList", target: parent, addedNodes: restored }),
      false,
      "登记必须一次性消费：之后宿主改动同一父节点仍要被观察器看到",
    );
    host.jobs[0].resolve(success);
    await host.jobs[0].promise;
    await host.flush();
  });

  test(`${display} own mutation filter tracks the created container through detach`, async () => {
    const host = await createHost(display);
    const container = display === "block" ? host.element.firstElementChild.firstElementChild : host.element.firstElementChild;
    const parent = container.parentElement;
    assert.equal(preview.isOwnedPreviewMutation({ type: "childList", target: parent, addedNodes: [container] }), true);
    const lookalike = host.document.createElement(container.tagName);
    lookalike.setAttribute("data-typst-preview", display);
    assert.equal(preview.isOwnedPreviewMutation({ type: "childList", target: parent, addedNodes: [lookalike] }), false);
    assert.equal(preview.isOwnedPreviewMutation({ type: "attributes", target: parent, addedNodes: [container] }), false);
    parent.replaceChildren(lookalike);
    assert.equal(
      preview.isOwnedPreviewMutation({ type: "childList", target: parent, addedNodes: [container] }),
      true,
      "a stale insertion record of the owned container must not trigger a rescan",
    );
    // 宿主重建（genRenderFrame/innerHTML）移除本插件容器时，这是**外部**变更：
    // 观察器必须看到它并重渲染，否则节点会停在"已认领但无输出"的空白态。
    assert.equal(preview.isOwnedPreviewMutation({ type: "childList", target: parent, removedNodes: [container], addedNodes: [] }), false);
    assert.equal(preview.isOwnedPreviewMutation({ type: "childList", target: parent, removedNodes: [lookalike], addedNodes: [] }), false);
    host.jobs[0].resolve(success);
    await host.jobs[0].promise;
    await host.flush();
  });

  test(`${display} plugin clearRenderPreview removal is owned exactly once`, async () => {
    const host = await createHost(display);
    const container = display === "block" ? host.element.firstElementChild.firstElementChild : host.element.firstElementChild;
    const parent = container.parentElement;
    assert.equal(preview.clearRenderPreview(host.element, display), true);
    assert.equal(preview.isOwnedPreviewMutation({ type: "childList", target: parent, removedNodes: [container], addedNodes: [] }), true);
    assert.equal(preview.isOwnedPreviewMutation({ type: "childList", target: parent, removedNodes: [container], addedNodes: [] }), false,
      "the ownership record is one-shot");
    host.jobs[0].resolve(success);
    await host.jobs[0].promise;
    await host.flush();
  });

  test(`${display} editing keeps rendering live and restores last-good while the new compile is pending`, async (t) => {
    const host = await createHost(display);
    t.after(() => host.plugin.onunload());
    await host.flush();
    host.jobs[0].resolve(success);
    await host.jobs[0].promise;
    await host.flush();
    const lastGood = host.shadow().firstElementChild;
    assert.equal(lastGood.tagName, "SVG");

    host.element.setAttribute("data-editing", "true");
    const parent = display === "block" ? host.element.firstElementChild : host.element;
    const removed = parent.firstElementChild;
    const katex = host.document.createElement("span");
    katex.setAttribute("class", "katex");
    katex.text = "host KaTeX";
    parent.replaceChildren(katex);
    host.element.setAttribute("data-content", "\\t{y}");
    host.document.mutations.push({ type: "childList", target: parent, addedNodes: [katex], removedNodes: [removed] });
    host.document.mutations.push({ type: "attributes", target: host.element, attributeName: "data-content" });
    await host.flush();
    await host.tick();

    // 编辑中必须继续实时编译；宿主重绘期间只临时恢复 last-good，不能回退 KaTeX。
    assert.equal(host.jobs.length, 2, "editing must start a new compile for the changed source");
    assert.equal(host.shadow()?.firstElementChild?.tagName, "SVG", "last-good is shown while the new result is pending");
    host.jobs[1].resolve(success);
    await host.jobs[1].promise;
    await host.flush();
    assert.equal(host.shadow()?.firstElementChild?.tagName, "SVG");
  });

  test(`${display} nested HTML replacements recover marked clones without another edit`, async (t) => {
    const host = await createHost(display);
    t.after(() => host.plugin.onunload());
    await settleJob(host, 0, success);
    const original = host.element;
    original.setAttribute("data-render", "true");
    original.setAttribute("data-editing", "true");
    const item = host.document.createElement("div");
    item.setAttribute("data-type", "NodeListItem");
    host.root.append(item);
    item.append(original);
    const clone = original.cloneNode(true);
    assert.ok(clone.hasAttribute("data-render-typst"));
    assert.equal(preview.renderPreviewOutputOf(clone, display), null);
    item.replaceChildren(clone);
    await host.flush();
    assert.equal(preview.renderPreviewOutputOf(clone, display)?.tagName, "SVG");

    const subtree = item.cloneNode(true);
    const list = host.document.createElement("div");
    host.root.append(list);
    list.replaceChildren(subtree);
    await host.flush();
    const restored = subtree.firstElementChild;
    assert.equal(preview.renderPreviewOutputOf(restored, display)?.tagName, "SVG");
    assert.equal(restored.getAttribute("data-content"), original.getAttribute("data-content"));
    assert.equal(host.jobs.length, 1, "both clones use the cached output");
  });

  test(`${display} host rebuild of the owned preview subtree restores the formula`, async (t) => {
    const host = await createHost(display);
    t.after(() => host.plugin.onunload());
    await host.flush();
    host.jobs[0].resolve(success);
    await host.jobs[0].promise;
    await host.flush();
    assert.equal(host.shadow().firstElementChild.tagName, "SVG");

    const element = host.element;
    const parent = display === "block" ? element.firstElementChild : element;
    const container = parent.firstElementChild;
    // 宿主编辑提交：重建子树、留下 data-render=true（同源，键不变）。
    const hostFrame = host.document.createElement("div");
    hostFrame.text = "host rebuilt content";
    parent.replaceChildren(hostFrame);
    element.setAttribute("data-render", "true");
    host.document.mutations.push({ type: "childList", target: parent, addedNodes: [hostFrame], removedNodes: [container] });
    await host.flush();
    await host.tick();
    await waitForJob(host, 2, 20);
    if (host.jobs.length > 1) {
      host.jobs[1].resolve(success);
      await host.jobs[1].promise;
    }
    await host.flush();
    await host.tick();
    assert.equal(host.shadow()?.firstElementChild?.tagName, "SVG", "the formula must come back after a host rebuild");
  });
  for (const retry of ["scan", "registry"]) {
    test(`${display} visible source diagnostic still permits explicit ${retry} retry`, async () => {
      const host = await createHost(display, false, retry === "registry");
      host.replace(true);
      await host.flush();
      host.jobs[0].resolve(compileError);
      await host.jobs[0].promise;
      await host.flush();
      assert.equal(host.jobs.length, 1, "owned insertion must not retry a settled source error");
      const render = retry === "registry" ? host.registryRender() : host.scan();
      await host.tick();
      assert.equal(host.jobs.length, 2, "explicit same-source retry must not be negative-cached");
      host.jobs[1].resolve(success);
      await host.jobs[1].promise;
      await render;
      await host.flush();
      assert.equal(host.shadow().firstElementChild.tagName, "SVG");
    });
  }
  test(`${display} host replacement during infrastructure failure shows a diagnostic and permits recovery`, async () => {
    const host = await createHost(display);
    host.replace(true);
    await host.flush();
    host.jobs[0].reject(new Error("transient compiler transport failure"));
    await assert.rejects(host.jobs[0].promise, /transient compiler/);
    await host.flush();
    assert.equal(host.jobs.length, 1);
    assert.equal(host.shadow().firstElementChild.getAttribute("data-typst-diagnostic"),
      display === "inline" ? "inline-error" : "infrastructure-error");
    host.scan();
    await host.tick();
    assert.equal(host.jobs.length, 2);
    host.jobs[1].resolve(success);
    await host.jobs[1].promise;
    await host.flush();
    assert.equal(host.shadow().firstElementChild.tagName, "SVG");
  });
  test(`${display} same-key empty owned shadow restores cached success`, async () => {
    const host = await createHost(display);
    host.jobs[0].resolve(success);
    await host.jobs[0].promise;
    await host.flush();
    host.shadow().replaceChildren();
    host.scan();
    await host.flush();
    assert.equal(host.shadow().firstElementChild?.tagName, "SVG");
    assert.equal(host.jobs.length, 1);
  });
  for (const raw of [false, true]) {
    for (const direct of display === "block" ? [false, true] : [true]) {
    for (const outcome of [success, compileError]) {
      test(`${display} raw=${raw} direct=${direct} pending host replacement reuses one job and commits ${outcome.kind}`, async () => {
        const host = await createHost(display, raw);
        assert.equal(host.jobs.length, 1);
        host.replace(direct);
        await host.flush();
        assert.equal(host.jobs.length, 1, "same-key host notifications must reuse the pending gate promise");
        host.jobs[0].resolve(outcome);
        await host.jobs[0].promise;
        await host.flush();
        const preview = host.shadow();
        assert.ok(preview, "current compile must recreate the host-deleted preview");
        if (outcome === success) assert.equal(preview.firstElementChild.tagName, "SVG");
        else assert.equal(preview.firstElementChild.getAttribute("data-typst-diagnostic"),
          display === "inline" ? "inline-error" : "compile-error");
        assert.equal(host.jobs.length, 1);
      });
    }
    test(`${display} raw=${raw} direct=${direct} settled host replacement restores cache without compile or mutation loop`, async () => {
      const host = await createHost(display, raw);
      await host.flush();
      host.jobs[0].resolve(success);
      await host.jobs[0].promise;
      await host.flush();
      assert.equal(host.shadow().firstElementChild.tagName, "SVG");
      host.replace(direct);
      await host.flush();
      assert.equal(host.shadow()?.firstElementChild?.tagName, "SVG");
      assert.equal(host.jobs.length, 1);
    });
  }
  }
  for (const boundary of ["different-key", "abort", "stop", "disconnected", "outside-protyle"]) {
    for (const outcome of [success, compileError]) {
    test(`${display} ${boundary} prevents reconstruction and late ${outcome.kind} commit`, async () => {
      const host = await createHost(display);
      await host.flush();
      host.replace(true);
      if (boundary === "different-key") {
        host.element.setAttribute("data-content", "\\t{y}");
        await host.flush();
        assert.equal(host.jobs[0].signal.aborted, true);
        // The replacement can start once the old admitted render has settled.
        await waitForJob(host, 2);
        assert.equal(host.jobs.length, 2);
        host.replace(true);
      } else if (boundary === "abort") {
        host.element.setAttribute("data-content", "ordinary KaTeX");
        await host.flush();
      } else if (boundary === "stop") host.plugin.onunload();
      else if (boundary === "disconnected") host.root.remove();
      else host.document.body.append(host.element);
      host.jobs[0].resolve(outcome);
      await host.jobs[0].promise;
      await Promise.resolve();
      assert.equal(host.shadow(), null);
      if (boundary === "different-key" || boundary === "abort") assert.equal(host.jobs[0].signal.aborted, true);
      if (boundary === "stop") assert.equal(host.disposed(), true);
    });
    }
  }
  test(`E1-05: ${display} warning stays beside the current SVG and survives the SVG-only cache boundary`, async (t) => {
    const host = await createHost(display);
    t.after(() => host.plugin.onunload());
    await host.flush();
    const warning = { severity: "warning", message: "literal <img> warning", messageLength: 21, messageTruncated: false,
      package: "", path: "/project/.jobs/job-0.typ", range: null };
    const shown = { ...success, diagnostics: [warning] };
    const originalSource = host.element.getAttribute("data-content");
    const warningValue = display === "inline" ? "inline-warning" : "warning";
    const assertWarning = () => {
      const current = host.shadow();
      assert.equal(current.firstElementChild.tagName, "SVG");
      assert.equal(current.firstElementChild.getAttribute("data-typst-diagnostic"), null);
      const panel = current.querySelector(`[data-typst-diagnostic="${warningValue}"]`);
      assert.ok(panel);
      if (display === "inline") {
        // 行内标记只把完整警告放进 title/aria-label，视觉行里只有一个符号。
        assert.match(panel.getAttribute("title") ?? "", /literal <img> warning/);
        assert.equal(panel.textContent, "⚠");
      } else {
        assert.match(panel.textContent, /literal <img> warning/);
      }
      assert.equal(panel.querySelector("img"), null);
    };
    await settleJob(host, 0, shown);
    assertWarning();
    host.element.setAttribute("data-content", "\\t{y}");
    host.document.mutations.push({ type: "attributes", target: host.element });
    await host.flush();
    await settleJob(host, 1, success);
    assert.equal(host.shadow().querySelector(`[data-typst-diagnostic="${warningValue}"]`), null);
    host.element.setAttribute("data-content", originalSource);
    host.document.mutations.push({ type: "attributes", target: host.element });
    await host.flush();
    assert.equal(host.jobs.length, 2, "warning SVG may use the SVG cache; warnings are replayed separately");
    assertWarning();
  });

  test(`${display} source error preserves last-good preview and never becomes success cache`, async () => {
    const host = await createHost(display);
    await host.flush();
    host.jobs[0].resolve(success);
    await host.jobs[0].promise;
    await host.flush();
    const lastGood = host.shadow().firstElementChild;
    host.element.setAttribute("data-content", "\\t{broken}");
    host.document.mutations.push({ type: "attributes", target: host.element });
    await host.flush();
    host.jobs[1].resolve(compileError);
    await host.jobs[1].promise;
    await host.flush();
    assert.equal(host.shadow().firstElementChild, lastGood);
    assert.equal(lastGood.getAttribute("data-typst-diagnostic"), "stale-preview");
    host.replace(true);
    await host.flush();
    assert.equal(host.jobs.length, 3, "broken source must not read a success-cache entry");
    host.jobs[2].resolve(compileError);
    await host.jobs[2].promise;
    await host.flush();
    assert.equal(host.shadow().firstElementChild.getAttribute("data-typst-diagnostic"),
      display === "inline" ? "inline-error" : "compile-error");
    host.element.setAttribute("data-content", "\\t{x}");
    host.document.mutations.push({ type: "attributes", target: host.element });
    await host.flush();
    assert.equal(host.jobs.length, 3, "the previous source success cache must remain intact");
    assert.equal(host.shadow().firstElementChild.tagName, "SVG");
  });
}

async function settleJob(host, index, outcome = success) {
  host.jobs[index].resolve(outcome);
  try {
    await host.jobs[index].promise;
  } catch {
    // infrastructure rejections are asserted by the caller
  }
  await new Promise(setImmediate);
  await host.flush();
}

function previewOf(host, target) {
  return target.firstElementChild?.firstElementChild?.shadowRoot ??
    target.firstElementChild?.shadowRoot ?? null;
}

const attachmentSource = (name) => `\\traw{#read("assets/${name}.txt")}`;
const attachmentPath = (name) => `data/assets/${name}.txt`;

function holdScanAttachments() {
  const calls = [];
  let pending = 0;
  let peak = 0;
  return {
    calls,
    pending: () => pending,
    peak: () => peak,
    fetch: (url, request) => {
      assert.equal(url, "/api/file/getFile");
      const { path } = JSON.parse(request.body);
      const bytes = deferred();
      pending += 1;
      peak = Math.max(peak, pending);
      calls.push({
        path,
        signal: request.signal,
        reply: () => {
          pending -= 1;
          bytes.resolve(new TextEncoder().encode(path).buffer);
        },
      });
      // Simulate a non-cooperative response body; only the test decides when the read settles.
      return Promise.resolve({ ok: true, arrayBuffer: () => bytes.promise });
    },
  };
}

function appendScanCandidates(host, viewIndex, names, source = attachmentSource, display = "block") {
  const nodes = names.map((name) => host.detachedElement(display, source(name)));
  host.views[viewIndex].root.append(...nodes);
  return nodes;
}

function observerOfView(host, viewIndex) {
  const observer = host.observers.find(({ target }) => target === host.views[viewIndex].root);
  assert.ok(observer, `missing observer for view ${viewIndex}`);
  return observer;
}

async function waitForScan(predicate, message, waitMs = 3_000) {
  const deadline = performance.now() + waitMs;
  while (!predicate()) {
    assert.ok(performance.now() < deadline, message);
    // Run the real admission module's time-slice yield, as well as async attachment hashing.
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
}

const scanTurn = () => new Promise((resolve) => setTimeout(resolve, 0));
const hasMountedScan = (host, node) => node.hasAttribute("data-render-typst") &&
  previewOf(host, node)?.firstElementChild?.tagName === "SVG";

test("E1-03: two root scans and an observer share eight preflight slots and drain 1152 candidates", async (t) => {
  const files = holdScanAttachments();
  const host = await createHost("block", false, false, { views: 2, content: "KaTeX control", fetch: files.fetch });
  t.after(() => host.plugin.onunload());
  host.scanView(1);
  const second = host.views[1].root;
  const observer = observerOfView(host, 1);
  const namesA = Array.from({ length: 576 }, (_, index) => `root-a-${index}`);
  const namesB = Array.from({ length: 576 }, (_, index) => `root-b-${index}`);
  const nodesA = appendScanCandidates(host, 0, namesA.slice(0, 4));
  host.scanView(0);
  const nodesB = appendScanCandidates(host, 1, namesB.slice(0, 4));
  observer.callback([{ type: "childList", target: second, addedNodes: nodesB.slice() }]);

  nodesA.push(...appendScanCandidates(host, 0, namesA.slice(4)));
  nodesB.push(...appendScanCandidates(host, 1, namesB.slice(4, -1)));
  host.scanView(0);
  host.scanView(1);
  // This last candidate has only an observer notification, not a root scan.
  const observerOnly = appendScanCandidates(host, 1, namesB.slice(-1));
  nodesB.push(...observerOnly);
  observer.callback([{ type: "childList", target: second, addedNodes: [nodesB[0], ...observerOnly] }]);

  await waitForScan(() => files.calls.length >= 8, "the full preflight window should start");
  await scanTurn();
  assert.equal(files.calls.length, 8, "overlapping root/observer discovery may not start a ninth attachment");
  assert.deepEqual(files.calls.map(({ path }) => path).sort(),
    [...namesA.slice(0, 4), ...namesB.slice(0, 4)].map(attachmentPath).sort());
  assert.equal(host.compileRequests.length, 0, "held attachments precede any renderer/scheduler call");

  files.calls[0].reply();
  await waitForScan(() => host.jobs.length === 1, "the first attachment should now reach the worker");
  assert.equal(files.calls.length, 8, "an unresolved render still owns its scan slot");
  host.jobs[0].resolve(success);
  await waitForScan(() => files.calls.length >= 9, "one real renderer settlement should refill one slot");
  await scanTurn();
  assert.equal(files.calls.length, 9);
  assert.equal(files.pending(), 8, "the other seven held reads did not need to settle to refill one slot");

  let replied = 1;
  let settled = 1;
  const allNodes = [...nodesA, ...nodesB];
  await waitForScan(() => {
    while (replied < files.calls.length) files.calls[replied++].reply();
    while (settled < host.jobs.length) host.jobs[settled++].resolve(success);
    return allNodes.every((node) => hasMountedScan(host, node));
  // 1152 candidates, each with a real attachment hash and a real render. Under
  // full-suite parallelism this drain has been observed to exceed 12 s on a loaded
  // machine (a spurious failure: the assertion is about slot accounting, not speed),
  // so the budget is 30 s. Do not raise it further without a measurement.
  }, "all 1152 connected candidates, including observer-only work, should mount", 30_000);
  await scanTurn();
  assert.equal(files.peak(), 8);
  assert.equal(files.pending(), 0);
  assert.deepEqual(files.calls.map(({ path }) => path).sort(), [...namesA, ...namesB].map(attachmentPath).sort(),
    "every unique attachment was read exactly once; overlap did not duplicate or drop work");
  assert.equal(host.compileRequests.length, 1152);
});

test("E1-03: notebook-scoped plan preparation caps concurrent SQL lookups at eight", async (t) => {
  const lookups = [];
  const host = await createHost("inline", false, false, {
    content: "KaTeX control",
    dataStore: { "presets.json": { version: 3, layers: {}, scoped: [
      { scope: "notebook", target: { kind: "notebook", id: "admission-nb" }, preamble: "#let fromBook = 9" },
    ] } },
    fetch: async (url, request) => {
      assert.equal(url, "/api/query/sql");
      assert.match(request.body, /admission-doc/);
      const json = deferred();
      lookups.push({ ...json, signal: request.signal });
      return { ok: true, json: () => json.promise };
    },
  });
  const location = { data: [{ box: "admission-nb", path: "/doc.sy" }] };
  t.after(() => {
    host.plugin.onunload();
    lookups.forEach(({ resolve }) => resolve(location));
  });
  const wrapper = host.document.createElement("div");
  wrapper.setAttribute("class", "protyle");
  wrapper.setAttribute("data-doc-id", "admission-doc");
  host.document.body.append(wrapper);
  wrapper.append(host.root);
  const nodes = appendScanCandidates(host, 0, Array.from({ length: 9 }, (_, index) => index),
    (index) => `\\t{fromBook + ${index}}`, "inline");
  // The dynamic host event exercises real root scans without the separate static-event warmup.
  host.events.get("loaded-protyle-dynamic")({ detail: { protyle: host.protyle } });
  await waitForScan(() => lookups.length >= 8, "the notebook preflight should start");
  await scanTurn();
  assert.equal(lookups.length, 8, "prepare_render_plan may not start the ninth lookup before admission");
  assert.ok(lookups.every(({ signal }) => signal?.aborted === false));
  assert.equal(host.compileRequests.length, 0);
  lookups[0].resolve(location);
  await waitForScan(() => host.jobs.length >= 1, "the lookup should unblock a scoped render");
  assert.match(host.jobs[0].options.source, /#let fromBook = 9/);
  assert.equal(lookups.length, 8, "resource-free rendering still holds the preflight slot until commit");
  host.jobs[0].resolve(success);
  await waitForScan(() => lookups.length === 9, "settling a scanned render should start the ninth lookup");
  lookups.slice(1).forEach(({ resolve }) => resolve(location));
  let settled = 1;
  await waitForScan(() => {
    while (settled < host.jobs.length) host.jobs[settled++].resolve(success);
    return nodes.every((node) => hasMountedScan(host, node));
  }, "all notebook-scoped candidates should mount");
  assert.equal(host.compileRequests.length, 9);
});

test("E1-03: native registry takeover aborts the superseded scan's private notebook SQL", async (t) => {
  const lookups = [];
  const location = { data: [{ box: "registry-nb", path: "/doc.sy" }] };
  const host = await createHost("block", false, true, { content: "KaTeX control",
    dataStore: { "presets.json": { version: 3, layers: {}, scoped: [
      { scope: "notebook", target: { kind: "notebook", id: "registry-nb" }, preamble: "#let registryvalue = 7" },
    ] } },
    fetch: async (url, request) => {
      assert.equal(url, "/api/query/sql");
      const body = deferred();
      lookups.push({ ...body, signal: request.signal });
      return { ok: true, json: () => body.promise };
    },
  });
  t.after(() => { host.plugin.onunload(); lookups.forEach(({ resolve }) => resolve(location)); });
  const wrapper = host.document.createElement("div");
  wrapper.setAttribute("class", "protyle");
  wrapper.setAttribute("data-doc-id", "registry-doc");
  host.document.body.append(wrapper);
  wrapper.append(host.root);
  host.element.setAttribute("data-content", "\\t{registryvalue}");
  host.events.get("loaded-protyle-dynamic")({ detail: { protyle: host.protyle } });
  await waitForScan(() => lookups.length === 1, "scan is held in private notebook SQL");
  assert.equal(lookups[0].signal?.aborted, false);
  const claimed = host.registryRender({ rootID: "registry-doc", surface: "editor", docMode: "editable" });
  await waitForScan(() => lookups.length === 2, "registry starts its own document lookup");
  assert.equal(lookups[0].signal.aborted, true, "native takeover aborts the private read without waiting for its body");
  lookups[1].resolve(location);
  await waitForJob(host, 1);
  assert.match(host.jobs[0].options.source, /#let registryvalue = 7/);
  await settleJob(host, 0);
  assert.equal(await claimed, true);
  lookups[0].resolve(location);
  await scanTurn();
  assert.equal(host.compileRequests.length, 1, "the old SQL body settles without planning a second compile");
  assert.equal(host.registry().isRendered(host.element), true);
});

test("E1-03: renderer saturation holds eight admitted renders, not just a single busy worker", async (t) => {
  const host = await createHost("inline", false, false, { views: 2, content: "KaTeX control" });
  t.after(() => host.plugin.onunload());
  const source = (name) => `\\t{${name}}`;
  const first = appendScanCandidates(host, 0, [101, 102, 103, 104, 105, 106], source, "inline");
  const second = appendScanCandidates(host, 1, [201, 202, 203, 204, 205, 206], source, "inline");
  host.scanView(0);
  host.scanView(1);
  await waitForScan(() => host.compileRequests.length >= 8 && host.jobs.length >= 1, "eight renderer requests should reach the adapter");
  await scanTurn();
  assert.equal(host.jobs.length, 1, "the worker stub is deliberately stalled on its first job");
  assert.equal(host.compileRequests.length, 8, "the real adapter must not receive the other four requests yet");
  host.jobs[0].resolve(success);
  await waitForScan(() => host.compileRequests.length >= 9 && host.jobs.length >= 2, "one renderer settlement should admit one request");
  await scanTurn();
  assert.equal(host.compileRequests.length, 9, "the remaining seven renders are still in flight");

  let settled = 1;
  await waitForScan(() => {
    while (settled < host.jobs.length) host.jobs[settled++].resolve(success);
    return [...first, ...second].every((node) => hasMountedScan(host, node));
  }, "all remaining renderer requests should mount");
  assert.equal(host.compileRequests.length, 12);
});

test("E1-03: A aborts immediately but latest same-node C waits for A's non-cooperative attachment", async (t) => {
  const files = holdScanAttachments();
  const host = await createHost("block", false, false, { content: "KaTeX control", fetch: files.fetch });
  t.after(() => host.plugin.onunload());
  const node = host.element;
  const observer = observerOfView(host, 0);
  node.setAttribute("data-content", attachmentSource("revision-a"));
  host.scan();
  await waitForScan(() => files.calls.length >= 1, "A attachment must be pending before editing");
  const old = files.calls[0];
  assert.equal(old.signal.aborted, false);

  node.setAttribute("data-content", attachmentSource("revision-b"));
  observer.callback([{ type: "attributes", target: node, addedNodes: [] }]);
  assert.equal(old.signal.aborted, true, "the observer supersedes A synchronously even though its body has not settled");
  node.setAttribute("data-content", attachmentSource("revision-c"));
  host.scan();
  await scanTurn();
  assert.equal(node.isConnected, true);
  assert.equal(files.pending(), 1);
  assert.deepEqual(files.calls.map(({ path }) => path), [attachmentPath("revision-a")],
    "B and C may not start on another free slot while A still owns this element");
  assert.equal(host.compileRequests.length, 0);

  old.reply();
  await waitForScan(() => files.calls.length >= 2, "the latest replacement should start after A settles");
  assert.deepEqual(files.calls.map(({ path }) => path), [attachmentPath("revision-a"), attachmentPath("revision-c")]);
  assert.equal(host.compileRequests.length, 0, "A's late bytes cannot reach a compile and B was coalesced");
  files.calls[1].reply();
  await waitForScan(() => host.jobs.length >= 1, "C should reach the worker after its attachment settles");
  assert.match(host.jobs[0].options.source, /revision-c\.txt/);
  host.jobs[0].resolve(success);
  await waitForScan(() => hasMountedScan(host, node), "only C's SVG should mount");
  assert.equal(host.compileRequests.length, 1);
  assert.equal(files.calls.length, 2);
});

test("E1-03: destroy retires a connected root's active scans and discards its unclaimed queue only", async (t) => {
  const files = holdScanAttachments();
  const host = await createHost("block", false, false, { views: 2, content: "KaTeX control", fetch: files.fetch });
  t.after(() => host.plugin.onunload());
  const oldObserver = observerOfView(host, 0);
  const gone = appendScanCandidates(host, 0, Array.from({ length: 10 }, (_, index) => `destroy-a-${index}`));
  const [survivor] = appendScanCandidates(host, 1, ["destroy-b"]);
  host.scanView(0);
  host.scanView(1);
  await waitForScan(() => files.calls.length >= 8, "destroy must interrupt both active and queued work");
  const active = files.calls.slice();
  assert.equal(active.length, 8);
  assert.ok(active.every(({ path }) => path.includes("destroy-a-")));

  host.destroyView(0);
  assert.equal(host.root.isConnected, true, "destroy event arrives before the host detaches its DOM");
  assert.equal(oldObserver.disconnected, true);
  assert.ok(active.every(({ signal }) => signal.aborted), "destroy must retire all eight admitted operations immediately");
  oldObserver.callback([{ type: "attributes", target: gone.at(-1), addedNodes: [] }]);
  host.fireTimerWithDelay(1500); // startup fallback must also skip the disposed, still-connected root
  await scanTurn();
  assert.equal(files.calls.length, 8, "removed work stays retired, without reclaiming live slots early");

  active[0].reply();
  await waitForScan(() => files.calls.length >= 9, "B's queued work survives even while seven retired reads remain");
  assert.equal(files.calls[8].path, attachmentPath("destroy-b"));
  assert.equal(files.calls[8].signal.aborted, false);
  files.calls[8].reply();
  await waitForScan(() => host.jobs.length >= 1, "B's attachment should reach the worker");
  host.jobs[0].resolve(success);
  await waitForScan(() => hasMountedScan(host, survivor), "B should keep its live presentation");

  active.slice(1).forEach((call) => call.reply());
  await scanTurn();
  assert.equal(files.calls.length, 9, "no unclaimed A candidate or stale observer event may revive the destroyed root");
  assert.equal(host.compileRequests.length, 1, "retired A responses may not compile");
  assert.ok(gone.every((node) => !node.hasAttribute("data-render-typst")));
});

test("E1-03: detached SQL preflight belongs to the root where the queued node was admitted", async (t) => {
  const sql = deferred();
  const lookups = [];
  const location = { data: [{ box: "moving-nb", path: "/doc.sy" }] };
  const host = await createHost("inline", false, false, {
    views: 2,
    content: "KaTeX control",
    dataStore: { "presets.json": { version: 3, layers: {}, scoped: [
      { scope: "notebook", target: { kind: "notebook", id: "moving-nb" }, preamble: "#let fromBook = 9" },
    ] } },
    fetch: async (url, request) => {
      assert.equal(url, "/api/query/sql");
      assert.match(request.body, /moving-doc-b/);
      lookups.push(request.signal);
      return { ok: true, json: () => sql.promise };
    },
  });
  t.after(() => {
    host.plugin.onunload();
    sql.resolve(location);
  });
  const b = host.views[1].root;
  const wrapper = host.document.createElement("div");
  wrapper.setAttribute("class", "protyle");
  wrapper.setAttribute("data-doc-id", "moving-doc-b");
  host.document.body.append(wrapper);
  wrapper.append(b);

  appendScanCandidates(host, 0, Array.from({ length: 8 }, (_, index) => index + 101),
    (index) => `\\t{${index}}`, "inline");
  const [moved] = appendScanCandidates(host, 0, [909], (index) => `\\t{fromBook + ${index}}`, "inline");
  host.scanView(0);
  await waitForScan(() => host.compileRequests.length >= 8 && host.jobs.length >= 1,
    "the first eight renders should leave the ninth candidate queued under A");
  assert.equal(host.compileRequests.length, 8);
  assert.equal(lookups.length, 0);

  // No B scan or observer refreshes queue metadata: admission itself must read the live root.
  b.append(moved);
  host.jobs[0].resolve(success);
  await waitForScan(() => lookups.length > 0, "the next admitted formula should start a private SQL lookup for B");
  assert.equal(lookups.length, 1);
  const [signal] = lookups;
  assert.equal(signal.aborted, false);
  moved.remove();
  assert.equal(moved.isConnected, false, "no live ancestry remains when the destroy events arrive");

  host.destroyView(0);
  assert.equal(signal.aborted, false, "destroying the discovery root A must not cancel preflight admitted under B");
  host.destroyView(1);
  assert.equal(signal.aborted, true, "destroying the admission root B must cancel its detached preflight");
  sql.resolve(location);
  await scanTurn();
  assert.equal(lookups.length, 1);
  assert.equal(host.compileRequests.length, 8, "late SQL from the retired attempt must never reach compilation");
  assert.equal(moved.hasAttribute("data-render-typst"), false);
});

for (const moved of [false, true]) {
  test(`E1-03: registry ${moved ? "replaces a moved" : "joins a live"} same-key pending DOM scan`, async (t) => {
    const host = await createHost("block", false, true, { views: 2, content: "KaTeX control" });
    t.after(() => host.plugin.onunload());
    const [a, b] = host.views;
    for (const [view, docId] of [[a, "claim-a"], [b, "claim-b"]]) {
      const wrapper = host.document.createElement("div");
      wrapper.setAttribute("class", "protyle");
      wrapper.setAttribute("data-doc-id", docId);
      host.document.body.append(wrapper);
      wrapper.append(view.root);
    }
    const node = a.element;
    node.setAttribute("data-content", "\\t{samekey}");
    host.events.get("loaded-protyle-dynamic")({ detail: { protyle: a.protyle } });
    await waitForScan(() => host.jobs.length === 1, "the stock path should start the first render");
    const first = host.jobs[0];
    const originalKey = host.compileRequests[0].key;
    if (moved) b.root.append(node); // No observer update: the registry must validate the live scan fence.
    const claimed = host.registryRenderFor(node, { rootID: moved ? "claim-b" : "claim-a" });
    await scanTurn();
    assert.equal(first.signal.aborted, moved, "only a stale scan should be retired instead of joined");
    let job = first;
    if (moved) {
      await waitForScan(() => host.jobs.length === 2, "B must start its own render despite the matching presentation key");
      assert.equal(host.compileRequests[1].key, originalKey, "the move invalidates the scan fence, not the render key");
      job = host.jobs[1];
    }
    job.resolve(success);
    assert.equal(await claimed, true, "the host must not fall back to KaTeX over the claimed SVG");
    assert.equal(host.compileRequests.length, moved ? 2 : 1);
    assert.equal(host.registry().isRendered(node), true);
    assert.ok(hasMountedScan(host, node));
  });
}

test("E1-03: a reused DOM formula node cannot mount the old formula-scoped preset", async (t) => {
  const dataStore = { "presets.json": { version: 3, layers: {}, scoped: [
    { scope: "formula", target: { kind: "formula", id: "scope-aa" }, preamble: "#let scopevalue = 1" },
    { scope: "formula", target: { kind: "formula", id: "scope-bb" }, preamble: "#let scopevalue = 2" },
  ] } };
  const host = await createHost("block", false, false, { content: "plain KaTeX", dataStore });
  t.after(() => host.plugin.onunload());
  const element = host.element;
  element.setAttribute("data-node-id", "scope-aa");
  element.setAttribute("data-content", "\\t{scopevalue}");
  host.scan();
  await waitForJob(host, 1);
  assert.match(host.jobs[0].options.source, /#let scopevalue = 1\b/);
  element.setAttribute("data-node-id", "scope-bb");
  observerOfView(host, 0).callback([{ type: "attributes", attributeName: "data-node-id", target: element, addedNodes: [] }]);
  assert.equal(host.jobs[0].signal.aborted, true);
  await waitForJob(host, 2);
  assert.match(host.jobs[1].options.source, /#let scopevalue = 2\b/);
  await settleJob(host, 0);
  assert.equal(hasMountedScan(host, element), false);
  await settleJob(host, 1);
  assert.equal(hasMountedScan(host, element), true);
});

test("E1-03: unload retires active and unclaimed scan work across both connected roots", async () => {
  const files = holdScanAttachments();
  const host = await createHost("block", false, false, { views: 2, content: "KaTeX control", fetch: files.fetch });
  const first = appendScanCandidates(host, 0, Array.from({ length: 7 }, (_, index) => `unload-a-${index}`));
  const second = appendScanCandidates(host, 1, ["unload-b-active", "unload-b-queued"]);
  host.scanView(0);
  host.scanView(1);
  const oldObserver = observerOfView(host, 1);
  const oldLoad = host.events.get("loaded-protyle-static");
  try {
    await waitForScan(() => files.calls.length >= 8, "unload fixture must contain active and queued work");
    assert.equal(files.calls.length, 8);
    assert.equal(files.calls[7].path, attachmentPath("unload-b-active"));
    host.plugin.onunload();
    assert.ok(host.views.every(({ root }) => root.isConnected));
    assert.ok(files.calls.every(({ signal }) => signal.aborted), "unload aborts both roots regardless of DOM connectivity");
    assert.equal(host.pendingTimerCount(), 0);

    oldObserver.callback([{ type: "attributes", target: second.at(-1), addedNodes: [] }]);
    oldLoad({ detail: { protyle: host.views[1].protyle } });
    files.calls.forEach((call) => call.reply());
    await scanTurn();
    assert.equal(files.calls.length, 8, "queued work and stale entry points must not restart after stop");
    assert.equal(host.compileRequests.length, 0);
    assert.ok([...first, ...second].every((node) => !node.hasAttribute("data-render-typst")));
  } finally {
    host.plugin.onunload();
  }
});

/**
 * 生产适配器在 index.ts 里没有注入 now，默认捕获 Date.now。冻结全局 Date.now
 * 可以让真实 index/适配器/调度器在测试里推进 aging 时钟，同时不换掉生产默认。
 */
async function withFrozenDateNow(run) {
  const realNow = Date.now;
  let value = 0;
  Date.now = () => value;
  try {
    return await run({
      get: () => value,
      set: (next) => { value = next; },
    });
  } finally {
    Date.now = realNow;
  }
}

for (const display of ["block", "inline"]) {
  test(`${display} registry render reports success only after the committed preview exists`, async () => {
    const host = await createHost(display, false, true);
    assert.equal(host.jobs.length, 1);
    let settled = false;
    const pending = host.registryRender();
    pending.then(() => { settled = true; });
    await Promise.resolve();
    assert.equal(settled, false, "render must stay pending until compilation settles");
    await settleJob(host, 0);
    assert.equal(await pending, true);
    assert.equal(host.registry().isRendered(host.element), true);
    assert.equal(host.shadow().firstElementChild.tagName, "SVG");
    assert.notEqual(host.element.getAttribute("data-render-typst"), null);
  });

  test(`${display} explicit typst compile error commits a visible diagnostic and stays claimed`, async () => {
    const host = await createHost(display, false, true);
    const pending = host.registryRender();
    await settleJob(host, 0, compileError);
    const result = await pending;
    assert.equal(host.jobs[0].signal.aborted, false);
    assert.equal(host.shadow().firstElementChild.getAttribute("data-typst-diagnostic"),
      display === "inline" ? "inline-error" : "compile-error");
    assert.equal(host.registry().isRendered(host.element), true, "a deliberate diagnostic counts as visible output");
    assert.notEqual(host.element.getAttribute("data-render-typst"), null);
    assert.equal(result, true);
  });

  test(`${display} global default compile error declines, cleans its own claim and notifies once`, async () => {
    const host = await createHost(display, false, true, { content: "\\frac{1}{2}", mode: "typst-first", dataStore: { "settings.json": { editor: { renderFailure: "fallback" } } } });
    assert.equal(host.jobs.length, 1);
    assert.equal(host.root.getAttribute("data-typst-math"), "1");
    const pending = host.registryRender();
    await settleJob(host, 0, compileError);
    assert.equal(await pending, false);
    assert.equal(host.element.getAttribute("data-render-typst"), null);
    assert.equal(host.shadow(), null);
    assert.equal(host.element.getAttribute("data-render"), null, "the host drops its claim before the KaTeX fallback");
    assert.equal(host.element.getAttribute("data-typst-katex-fallback"), "1");
    assert.match(host.element.textContent, /host KaTeX/);
    assert.equal(host.element.matches(hiddenSelectorFor(display)), true, "without the exemption the old rule hides KaTeX");
    assert.equal(host.element.matches(exemptHiddenSelectorFor(display)), false, "the fallback node escapes the hide rule");
    assert.equal(host.registry().isRendered(host.element), false);
    assert.equal(host.notices.filter((args) => String(args[0]).includes("KaTeX")).length, 1);

    const retry = host.registryRender();
    assert.equal(await retry, false);
    assert.equal(host.jobs.length, 1, "the failed global-default key must not be recompiled");
    assert.equal(host.notices.filter((args) => String(args[0]).includes("KaTeX")).length, 1, "the fallback notice is document scoped");
  });

  test(`${display} a removed element declines before the late compile result commits`, async () => {
    const host = await createHost(display, false, true);
    const pending = host.registryRender();
    if (display === "block") host.root.remove();
    else host.element.remove();
    await settleJob(host, 0);
    assert.equal(await pending, false);
    if (display === "block") assert.equal(host.element.getAttribute("data-render-typst"), null);
    assert.equal(host.shadow(), null);
  });

  test(`${display} registry context abort cancels the in-flight render and clears the claim`, async () => {
    const host = await createHost(display, false, true);
    const controller = new AbortController();
    const pending = host.registryRender({ signal: controller.signal });
    assert.equal(host.jobs.length, 1);
    controller.abort();
    assert.equal(await pending, false);
    await new Promise(setImmediate);
    assert.equal(host.jobs[0].signal.aborted, true);
    assert.equal(host.element.getAttribute("data-render-typst"), null);
    assert.equal(host.shadow(), null);
  });

  test(`${display} a superseded registry call follows the new result without transient KaTeX`, async () => {
    const host = await createHost(display, false, true);
    const first = host.registryRender();
    assert.equal(host.jobs.length, 1);
    host.element.setAttribute("data-content", "\\t{y}");
    const second = host.registryRender();
    await new Promise(setImmediate);
    assert.equal(host.element.getAttribute("data-render"), "true");
    assert.equal(host.element.getAttribute("data-typst-katex-fallback"), null);
    assert.doesNotMatch(host.element.textContent, /host KaTeX/);
    assert.equal(host.jobs.length, 2);
    await settleJob(host, 1);
    assert.equal(await second, true);
    assert.equal(await first, true);
    assert.equal(host.shadow().firstElementChild.tagName, "SVG");
    assert.match(host.element.getAttribute("data-render-typst"), /y/);
  });

  test(`${display} a superseded registry call still honors fallback for the current source`, async () => {
    const host = await createHost(display, false, true, {
      mode: "typst-first", dataStore: { "settings.json": { editor: { renderFailure: "fallback" } } },
    });
    const first = host.registryRender();
    host.element.setAttribute("data-content", "\\frac{1}{2}");
    const second = host.registryRender();
    await waitForJob(host, 2);
    await settleJob(host, 1, compileError);
    assert.deepEqual(await Promise.all([first, second]), [false, false]);
    assert.equal(host.element.getAttribute("data-typst-katex-fallback"), "1");
    assert.match(host.element.textContent, /host KaTeX/);
  });

  test(`${display} release removes plugin output but keeps the host marker`, async () => {
    const host = await createHost(display, false, true);
    const pending = host.registryRender();
    await settleJob(host, 0);
    assert.equal(await pending, true);
    const rerenders = host.rerenders.length;
    host.registry().release(host.element);
    assert.equal(host.element.getAttribute("data-render-typst"), null);
    assert.equal(host.shadow(), null);
    assert.equal(host.element.getAttribute("data-render"), "true");
    assert.equal(host.rerenders.length, rerenders, "release itself does not re-render");
    assert.equal(host.registry().isRendered(host.element), false);
  });

  test(`${display} unload clears claimed nodes and asks the host to re-render before unregistering`, async () => {
    const host = await createHost(display, false, true);
    const pending = host.registryRender();
    await settleJob(host, 0);
    assert.equal(await pending, true);
    host.plugin.onunload();
    assert.equal(host.registry(), null, "the renderer must be unregistered");
    assert.equal(host.disposed(), true);
    assert.equal(host.element.getAttribute("data-render-typst"), null);
    assert.equal(host.element.getAttribute("data-render"), null);
    assert.equal(host.shadow(), null);
    const rerender = host.rerenders.at(-1);
    assert.equal(rerender.element, host.element);
    assert.equal(rerender.typstState, null);
    assert.equal(rerender.renderState, null);
  });
}

for (const frontend of ["mobile", "browser-mobile"]) {
  test(`${frontend} keeps the stock caret and does not install the desktop editor double-click`, async () => {
    let stockContent, caret;
    const host = await createHost("block", false, true, { frontend, initializeFormula(element, document) {
      stockContent = document.createElement("span");
      caret = document.createElement("span");
      caret.setAttribute("class", "protyle-cursor");
      element.firstElementChild.append(stockContent, caret);
    } });
    const frame = host.element.firstElementChild;
    const pending = host.registryRender();
    await settleJob(host, 0);
    assert.equal(await pending, true);
    assert.equal(host.shadow().firstElementChild.tagName, "SVG");
    assert.equal(frame.children[1], caret, "the native caret stays in place");
    assert.equal(frame.children[0].getAttribute("tabindex"), null);
    assert.equal(frame.children[0].getAttribute("contenteditable"), "false");
    assert.equal(host.listenerCount("open-noneditableblock"), 0);
    assert.equal(host.documentListenerCount("dblclick"), 0);
    assert.equal(host.documentListenerCount("copy"), 0);
    host.registry().release(host.element);
    assert.deepEqual(frame.children, [stockContent, caret]);
    host.plugin.onunload();
  });
}

test("isRendered rejects cloned nodes that carry only the render marker", async () => {
  const host = await createHost("block", false, true);
  const pending = host.registryRender();
  await settleJob(host, 0);
  assert.equal(await pending, true);
  assert.equal(host.registry().isRendered(host.element), true);
  const clone = host.element.cloneNode(true);
  assert.equal(host.registry().isRendered(clone), false, "cloneNode does not copy the shadow root");
  assert.equal(host.registry().isRendered(host.document.createElement("div")), false);
});

test("registry canRender accepts docMode context without a connected wysiwyg", async () => {
  const host = await createHost("block", false, true, { content: "\\frac{1}{2}", mode: "typst-first", dataStore: { "settings.json": { editor: { renderFailure: "fallback" } } } });
  const target = host.detachedElement("block", "x + y");
  assert.equal(host.canRenderFor(target), false, "legacy contexts still require a live wysiwyg");
  assert.equal(host.canRenderFor(target, { docMode: "detached" }), true);
  host.registry().release(target);
  const katexTarget = host.detachedElement("block", "a + b");
  assert.equal(
    host.canRenderFor(katexTarget, { docMode: "detached", docAttributes: { "custom-katexmath": "1" } }),
    false,
  );
});

test("registry canRender prefers docAttribute snapshots over DOM defaults", async () => {
  const katexHost = await createHost("block", false, true, { content: "plain katex source" });
  assert.equal(katexHost.canRenderFor(katexHost.element), false);
  assert.equal(
    katexHost.canRenderFor(katexHost.element, { docAttributes: { "custom-typstmath": "1" } }),
    true,
  );

  const typstHost = await createHost("block", false, true, { content: "\\frac{1}{2}", mode: "typst-first", dataStore: { "settings.json": { editor: { renderFailure: "fallback" } } } });
  assert.equal(typstHost.canRender(), true);
  assert.equal(
    typstHost.canRender({ docAttributes: { "custom-katexmath": "1" } }),
    false,
  );
});

test("detached export-bake surface commits typst output outside the live document", async () => {
  const host = await createHost("block", false, true, { content: "plain katex source" });
  assert.equal(host.jobs.length, 0);
  const target = host.detachedElement("block", "\\t{x^2}");
  const pending = host.registryRenderFor(target, {
    surface: "export-bake",
    docMode: "detached",
    maxWidth: true,
  });
  assert.equal(target.isConnected, false);
  await host.tick();
  assert.equal(host.jobs.length, 1);
  assert.equal(host.jobs[0].signal.aborted, false);
  await settleJob(host, 0);
  assert.equal(await pending, true);
  assert.notEqual(target.getAttribute("data-render-typst"), null);
  const shadow = target.firstElementChild.firstElementChild.shadowRoot;
  assert.equal(shadow.firstElementChild.tagName, "SVG");
  assert.match(shadow.firstElementChild.getAttribute("style"), /max-width:100%/);
});

test("document export-bake takes over typst-math and produces the same themed SVG path as the editor", async () => {
  const host = await createHost("block", false, true, { content: "\\t{x^2}" });
  await host.flush();
  if (host.jobs.length === 1) await settleJob(host, 0);
  const editorSvg = host.shadow().firstElementChild;
  assert.equal(editorSvg.tagName, "SVG");
  assert.equal(host.element.hasAttribute("data-typst-katex-fallback"), false);

  const exported = host.detachedElement("block", "\\t{y^2}");
  const before = host.jobs.length;
  const pending = host.registryRenderFor(exported, { surface: "export-bake", docMode: "detached", maxWidth: true });
  await host.tick();
  assert.equal(host.jobs.length, before + 1);
  host.jobs[before].resolve(success);
  assert.equal(await pending, true);
  assert.notEqual(exported.getAttribute("data-render-typst"), null, "export-bake must be claimed by typst-math");
  assert.equal(exported.hasAttribute("data-typst-katex-fallback"), false);
  assert.equal(exported.firstElementChild.firstElementChild.shadowRoot.firstElementChild.tagName, "SVG");
});

test("two export-bake nodes with the same key share one worker compile", async () => {
  const host = await createHost("block", false, true, { content: "plain katex source" });
  const first = host.detachedElement("block", "\\t{x^2}");
  const second = host.detachedElement("block", "\\t{x^2}");
  const pendingFirst = host.registryRenderFor(first, {
    surface: "export-bake",
    docMode: "detached",
    maxWidth: true,
  });
  const pendingSecond = host.registryRenderFor(second, {
    surface: "export-bake",
    docMode: "detached",
    maxWidth: true,
  });
  await host.tick();
  assert.equal(host.jobs.length, 1, "same key/source must enter the worker once while in flight");
  await settleJob(host, 0);
  assert.equal(await pendingFirst, true);
  assert.equal(await pendingSecond, true);
  assert.equal(host.jobs.length, 1);
  assert.equal(first.firstElementChild.firstElementChild.shadowRoot.firstElementChild.tagName, "SVG");
  assert.equal(second.firstElementChild.firstElementChild.shadowRoot.firstElementChild.tagName, "SVG");
});

test("cancelling one subscriber of a shared compile does not abort the other", async () => {
  const host = await createHost("block", false, true, { content: "plain katex source" });
  const first = host.detachedElement("block", "\\t{x^2}");
  const second = host.detachedElement("block", "\\t{x^2}");
  const controller = new AbortController();
  const pendingFirst = host.registryRenderFor(first, {
    surface: "export-bake",
    docMode: "detached",
    maxWidth: true,
    signal: controller.signal,
  });
  const pendingSecond = host.registryRenderFor(second, {
    surface: "export-bake",
    docMode: "detached",
    maxWidth: true,
  });
  await host.tick();
  assert.equal(host.jobs.length, 1);
  controller.abort();
  assert.equal(await pendingFirst, false);
  assert.equal(host.jobs[0].signal.aborted, false, "the shared worker call must keep running for the other node");
  await settleJob(host, 0);
  assert.equal(await pendingSecond, true);
  assert.equal(host.jobs.length, 1, "the surviving subscriber reuses the shared execution");
  assert.equal(second.firstElementChild.firstElementChild.shadowRoot.firstElementChild.tagName, "SVG");
});

test("destroy-protyle aborts the destroyed view while a shared compile still serves another view", async () => {
  const host = await createHost("block", false, true, { views: 2 });
  const [first, second] = host.views;
  assert.equal(host.jobs.length, 1, "the first view starts the compile");
  const pendingFirst = host.registryRenderFor(first.element, { surface: "editor", docMode: "editable" });
  const pendingSecond = host.registryRenderFor(second.element, { surface: "editor", docMode: "editable" });
  await host.tick();
  assert.equal(host.jobs.length, 1, "two views with the same key share one worker execute");
  const adapter = host.adapters[0];
  assert.equal(adapter.counts.subscriptions, 2, "both views subscribe to the same in-flight job");

  host.destroyView(0);

  assert.equal(host.releaseCalls.includes(first.element), true, "destroy releases the destroyed view's consumer");
  assert.equal(host.releaseCalls.includes(second.element), false, "a live view's consumer must not be released");
  assert.equal(adapter.counts.subscriptions, 1, "destroy cancels exactly the destroyed view's subscription");
  assert.equal(await pendingFirst, false, "the destroyed view declines immediately");
  assert.equal(host.jobs[0].signal.aborted, false, "the shared worker call must keep running for the live view");

  // 真实宿主在 destroy-protyle 后移除该 protyle 的 DOM；否则宿主的 KaTeX 回填变更
  // 还会被观察器当作普通块变更重新扫描（那是另一条已覆盖的恢复路径）。
  first.root.remove();
  await settleJob(host, 0);
  assert.equal(await pendingSecond, true);
  assert.equal(host.jobs.length, 1, "the surviving view reuses the shared execution");
  assert.equal(previewOf(host, second.element).firstElementChild.tagName, "SVG");
  assert.notEqual(second.element.getAttribute("data-render-typst"), null);
  assert.equal(previewOf(host, first.element), null);
  assert.equal(first.element.getAttribute("data-render-typst"), null);
  assert.equal(adapter.counts.subscriptions, 0);
});

test("destroy-protyle releases a disconnected in-flight node and drops its late output", async () => {
  const host = await createHost("block", false, true);
  const pending = host.registryRender();
  assert.equal(host.jobs.length, 1);
  host.element.remove();
  assert.equal(host.element.isConnected, false, "the host detached the node before destroy-protyle");

  host.destroyView(0);

  assert.equal(host.releaseCalls.includes(host.element), true, "a disconnected in-flight node still releases its consumer");
  assert.equal(await pending, false, "the destroyed view declines immediately");
  assert.equal(host.jobs[0].signal.aborted, true, "its in-flight compile is aborted");
  assert.equal(host.adapters[0].counts.subscriptions, 0);

  host.jobs[0].resolve(success);
  await host.jobs[0].promise;
  await new Promise(setImmediate);
  assert.equal(host.shadow(), null, "a late success must not rebuild the destroyed view's preview");
  assert.equal(host.element.getAttribute("data-render-typst"), null);
  assert.equal(host.element.getAttribute("data-typst-layout"), null);
});

test("destroy-protyle releases committed claims of the destroyed view only", async () => {
  const host = await createHost("block", false, true, { views: 2 });
  host.scanView(1);
  await host.tick();
  assert.equal(host.jobs.length, 1);
  await settleJob(host, 0);
  const [first, second] = host.views;
  assert.equal(previewOf(host, first.element).firstElementChild.tagName, "SVG");
  assert.equal(previewOf(host, second.element).firstElementChild.tagName, "SVG");
  host.rerenders.length = 0;

  host.destroyView(0);

  assert.equal(host.releaseCalls.includes(first.element), true);
  assert.equal(host.releaseCalls.includes(second.element), false);
  assert.equal(previewOf(host, first.element), null);
  assert.equal(first.element.getAttribute("data-render-typst"), null);
  assert.equal(previewOf(host, second.element).firstElementChild.tagName, "SVG");
  assert.notEqual(second.element.getAttribute("data-render-typst"), null);
  assert.equal(host.rerenders.length, 0, "destroy must not ask the host to re-render the destroyed node");
  assert.equal(host.adapters[0].counts.subscriptions, 0);
});

test("destroy-protyle releases a committed node virtualized out of the destroyed view", async () => {
  const host = await createHost("block", false, true, { views: 2 });
  host.scanView(1);
  await host.tick();
  await settleJob(host, 0);
  const [first, second] = host.views;
  assert.equal(previewOf(host, first.element).firstElementChild.tagName, "SVG");
  // 懒加载把滚出视口的节点摘出 DOM：连接丢失，但认领与 consumer 仍在。
  first.element.remove();
  assert.equal(first.element.isConnected, false);

  host.destroyView(0);

  assert.equal(host.releaseCalls.includes(first.element), true, "the virtualized node still belongs to the destroyed view");
  assert.equal(host.releaseCalls.includes(second.element), false);
  assert.equal(first.element.getAttribute("data-render-typst"), null);
  assert.equal(previewOf(host, first.element), null);
  assert.equal(previewOf(host, second.element).firstElementChild.tagName, "SVG");
});

test("destroy-protyle leaves detached export-bake renders outside the destroyed protyle alone", async () => {
  const host = await createHost("block", false, true, { content: "plain katex source" });
  const exportTarget = host.detachedElement("block", "\\t{x^2}");
  const pending = host.registryRenderFor(exportTarget, {
    surface: "export-bake",
    docMode: "detached",
    maxWidth: true,
  });
  await host.tick();
  assert.equal(host.jobs.length, 1);

  host.destroyView(0);

  assert.equal(host.releaseCalls.includes(exportTarget), false, "an unrelated detached export must keep its consumer");
  await settleJob(host, 0);
  assert.equal(await pending, true);
  assert.equal(exportTarget.firstElementChild.firstElementChild.shadowRoot.firstElementChild.tagName, "SVG");
});

// E1-03.d3：关闭 A 时 B 的整棵树已经离开文档（宿主迁移中，尚未重新认领）。
// 旧实现把“断连 + 有在途请求”当成属于本次销毁，连 B 的 consumer 一起释放，
// 导致共享编译被 abort、B 重新挂回后不再提交。归属只能看 B 自己的实时根。
test("destroy-protyle keeps a detached view whose shared compile is still in flight", async () => {
  const host = await createHost("block", false, true, { views: 2 });
  const [first, second] = host.views;
  const pendingFirst = host.registryRenderFor(first.element, { surface: "editor", docMode: "editable" });
  const pendingSecond = host.registryRenderFor(second.element, { surface: "editor", docMode: "editable" });
  await host.tick();
  assert.equal(host.jobs.length, 1, "two views with the same key share one worker execute");
  const adapter = host.adapters[0];
  assert.equal(adapter.counts.subscriptions, 2, "both views subscribe to the same in-flight job");

  // 真实关闭顺序：宿主先把 B 整棵树摘出文档（迁移到别的容器，尚未重扫认领），
  // 再把 A 整棵树摘掉，最后派发 destroy-protyle。
  second.root.remove();
  first.root.remove();
  assert.equal(second.element.isConnected, false, "B is detached from the document, not from its own root");
  assert.equal(first.element.isConnected, false, "A's tree is detached before destroy-protyle");

  host.destroyView(0);

  assert.equal(host.releaseCalls.includes(first.element), true, "the destroyed view's own consumer is released");
  assert.equal(
    host.releaseCalls.includes(second.element),
    false,
    "B still lives in its own wysiwyg root and must keep its consumer",
  );
  assert.equal(adapter.counts.subscriptions, 1, "destroy cancels exactly the destroyed view's subscription");
  assert.equal(await pendingFirst, false, "the destroyed view declines immediately");
  assert.equal(host.jobs[0].signal.aborted, false, "B still needs the shared worker call");

  // 宿主把 B 重新挂回文档（依旧没有重新认领），共享编译结算后 B 必须提交。
  host.document.body.append(second.root);
  await settleJob(host, 0);
  assert.equal(await pendingSecond, true, "B survives the unrelated destroy");
  assert.equal(previewOf(host, second.element).firstElementChild.tagName, "SVG");
  assert.notEqual(second.element.getAttribute("data-render-typst"), null, "B keeps its committed claim");
  assert.equal(adapter.counts.subscriptions, 0);
});

// E1-03.d3：节点刚被搬到 B 的 wysiwyg 根、还没重新认领时，认领记录仍指向 A。
// 归属必须以实时最近根为准，否则关闭 A 会清掉已经属于 B 的在途渲染。
test("destroy-protyle gives the live wysiwyg root priority over a stale claim record", async () => {
  const host = await createHost("block", false, true, { views: 2 });
  const [first, second] = host.views;
  const pending = host.registryRenderFor(first.element, { surface: "editor", docMode: "editable" });
  await host.tick();
  const adapter = host.adapters[0];
  assert.equal(host.jobs.length, 1);
  const subscriptions = adapter.counts.subscriptions;
  assert.equal(subscriptions, 2, "the scanned sibling and the registry consumer share the same job");

  second.root.append(first.element);
  assert.equal(first.element.closest(".protyle-wysiwyg"), second.root, "the node now lives in B's root");
  first.root.remove();

  host.destroyView(0);

  assert.equal(host.releaseCalls.includes(first.element), false, "the live root outranks the stale claim record");
  assert.equal(adapter.counts.subscriptions, subscriptions, "the moved node keeps its subscription");
  assert.equal(host.jobs[0].signal.aborted, false);

  await settleJob(host, 0);
  assert.equal(await pending, true, "the moved node still commits");
  assert.equal(previewOf(host, first.element).firstElementChild.tagName, "SVG");
});


test("production surface mapping keeps export-bake at export priority and editor surfaces at visible", async () => {
  const host = await createHost("block", false, true, { content: "plain katex source" });
  assert.equal(host.compileRequests.length, 0, "a KaTeX source must not reach the scheduler");

  const exportTarget = host.detachedElement("block", "\\t{export-node}");
  const exportPending = host.registryRenderFor(exportTarget, {
    surface: "export-bake",
    docMode: "detached",
    maxWidth: true,
  });
  await host.tick();
  assert.equal(host.compileRequests.length, 1);
  assert.equal(host.compileRequests[0].priority, "export", "export-bake must never fall back to visible");
  await settleJob(host, 0);
  assert.equal(await exportPending, true);

  const editorTarget = host.detachedElement("block", "\\t{editor-node}");
  host.root.append(editorTarget);
  const editorPending = host.registryRenderFor(editorTarget, { surface: "editor", docMode: "editable" });
  await host.tick();
  assert.equal(host.compileRequests[1].priority, "visible");
  await settleJob(host, 1);
  assert.equal(await editorPending, true);

  // 宿主 surface 可能带空白/大小写；normalizeRenderSurface 归一化后仍必须是 export。
  const normalizedTarget = host.detachedElement("block", "\\t{normalized-node}");
  const normalizedPending = host.registryRenderFor(normalizedTarget, {
    surface: " EXPORT-BAKE ",
    docMode: "detached",
    maxWidth: true,
  });
  await host.tick();
  assert.equal(host.compileRequests[2].priority, "export");
  await settleJob(host, 2);
  assert.equal(await normalizedPending, true);

  // E1-03.b 未完成项：R4 契约把 export-image/export-window 也列为导出调用面，
  // 但宿主补丁尚未部署，无法证明它们真实经调度器。当前生产映射仍是 visible，
  // 这里只记录现状，不把未证明的表面升级成 export。
  const extraSurfaces = [];
  for (const surfaceName of ["export-image", "export-window"]) {
    const target = host.detachedElement("block", `\\t{${surfaceName}-node}`);
    host.root.append(target);
    const pending = host.registryRenderFor(target, { surface: surfaceName, docMode: "detached" });
    await host.tick();
    extraSurfaces.push({ surfaceName, priority: host.compileRequests.at(-1).priority });
    await settleJob(host, host.jobs.length - 1);
    assert.equal(await pending, true);
  }
  assert.deepEqual(extraSurfaces, [
    { surfaceName: "export-image", priority: "export" },
    { surfaceName: "export-window", priority: "export" },
  ]);

  // 生产映射只使用 export/visible；没有编辑焦点信号时绝不冒充 edit。
  for (const request of host.compileRequests) {
    assert.equal(request.priority === "export" || request.priority === "visible", true);
  }
});

test("a queued export-bake render starts within the aging bound under continuous editor work", async () => {
  await withFrozenDateNow(async (clock) => {
    const host = await createHost("block", false, true, { content: "\\t{active-node}" });
    assert.equal(host.jobs.length, 1, "the initial editor render is the active compile");
    assert.equal(host.compileRequests[0].priority, "visible");

    const exportTarget = host.detachedElement("block", "\\t{export-node}");
    const exportPending = host.registryRenderFor(exportTarget, {
      surface: "export-bake",
      docMode: "detached",
      maxWidth: true,
    });
    const visiblePendings = [];
    for (const index of [0, 1, 2]) {
      const target = host.detachedElement("block", `\\t{editor-${index}}`);
      host.root.append(target);
      visiblePendings.push(host.registryRenderFor(target, { surface: "editor", docMode: "editable" }));
    }
    await host.tick();
    assert.equal(host.jobs.length, 1, "the visible queue must accumulate behind the active compile");
    assert.deepEqual(host.compileRequests.map((request) => request.priority),
      ["visible", "export", "visible", "visible", "visible"]);

    // 持续可见队列：到 aging 边界仍会提交新的新鲜 visible 任务。
    clock.set(15000);
    const fresh = host.detachedElement("block", "\\t{editor-fresh}");
    host.root.append(fresh);
    const freshPending = host.registryRenderFor(fresh, { surface: "editor", docMode: "editable" });
    await host.tick();
    assert.equal(host.jobs.length, 1);

    await settleJob(host, 0);
    assert.equal(host.jobs.length, 2);
    assert.match(host.jobs[1].options.source, /export-node/,
      "at 3 x agingMs the export must overtake the newer visible work");
    assert.equal(clock.get(), 15000, "the export waited exactly the aging bound, not the whole visible backlog");

    await settleJob(host, 1);
    assert.equal(await exportPending, true);
    assert.match(host.jobs[2].options.source, /editor-0/);
    await settleJob(host, 2);
    await settleJob(host, 3);
    assert.match(host.jobs[4].options.source, /editor-2/);
    await settleJob(host, 4);
    assert.match(host.jobs[5].options.source, /editor-fresh/);
    await settleJob(host, 5);
    assert.equal(host.jobs.length, 6);
    const results = await Promise.all([...visiblePendings, freshPending]);
    assert.deepEqual(results, [true, true, true, true]);
  });
});

test("the production output budget fails closed before an oversized SVG commits", async () => {
  const host = await createHost("block", false, true);
  const render = host.registryRender();
  const oversizedSvg = "x".repeat(8 * 1024 * 1024 + 1);
  host.jobs[0].resolve({ kind: "success", svg: oversizedSvg, inlineBaselineEm: 1 });
  await host.jobs[0].promise;
  // 生产组合根把调度器的 output-too-large 当作基础设施失败，宿主 render 返回 false。
  assert.equal(await render, false);
  assert.equal(host.diagnosticsPresented.length, 1);
  assert.equal(host.diagnosticsPresented[0].status, "infrastructure-error");
  assert.match(host.diagnosticsPresented[0].message, /CompileSchedulerAdapterError: output is 8388609 bytes, limit 8388608/);
  assert.equal(host.element.getAttribute("data-render-typst"), null);
  assert.equal(host.element.getAttribute("data-typst-katex-fallback"), "1");
  assert.match(host.element.textContent, /host KaTeX/, "the host fallback owns the node after fail-closed");
  assert.equal(host.element.firstElementChild.firstElementChild.shadowRoot, null, "no oversized preview may stay mounted");
  assert.equal(host.jobs.length, 1, "an oversized SVG must not be retried or committed");
});

test("detached export-bake rendering is refused without the explicit surface", async () => {
  const host = await createHost("block", false, true, { content: "plain katex source" });
  const target = host.detachedElement("block", "\\t{x^2}");
  const pending = host.registryRenderFor(target, { docMode: "detached" });
  await new Promise(setImmediate);
  assert.equal(host.jobs.length, 0);
  assert.equal(await pending, false);
  assert.equal(target.getAttribute("data-render-typst"), null);
});

test("engine decision source enters the render key", async () => {
  const markerHost = await createHost("block", false, true, { content: "x^2", mode: "typst-first", marker: true });
  await settleJob(markerHost, markerHost.jobs.length - 1);
  const markerKey = markerHost.element.getAttribute("data-render-typst");
  assert.notEqual(markerKey, null);

  const defaultHost = await createHost("block", false, true, { content: "x^2", mode: "typst-first" });
  await settleJob(defaultHost, defaultHost.jobs.length - 1);
  const defaultKey = defaultHost.element.getAttribute("data-render-typst");
  assert.notEqual(defaultKey, null);
  assert.notEqual(markerKey, defaultKey, "document marker and global default must not share a render key");
});

test("legacy registry context renders and calls boundaries once after an editable inline commit", async () => {
  const host = await createHost("inline", false, true);
  let boundaries = 0;
  const pending = host.registryRender({
    mathContent: "\\t{x}",
    isBlock: false,
    maxWidth: false,
    applyInlineMathBoundaries: () => { boundaries += 1; },
  });
  await settleJob(host, 0);
  assert.equal(await pending, true);
  assert.equal(boundaries, 1);
});

test("legacy registry context without boundaries still commits", async () => {
  const host = await createHost("inline", false, true);
  const pending = host.registryRender({ mathContent: "\\t{x}", isBlock: false, maxWidth: false });
  await settleJob(host, 0);
  assert.equal(await pending, true);
  assert.equal(host.shadow().firstElementChild.tagName, "SVG");
});

for (const [surfaceName, docMode, expected] of [
  ["editor", "editable", 1],
  ["doc-title", "editable", 1],
  ["table-cell", "editable", 1],
  ["preview", "preview", 0],
  ["editor-readonly", "readonly", 0],
  ["export-bake", "detached", 0],
]) {
  test(`inline boundaries ${expected === 1 ? "run" : "stay silent"} on ${surfaceName}`, async () => {
    // 表面进入渲染键后，扫描路径（推断为 editor）与显式表面不再共用同一在途 job；
    // 这里用不触发扫描的普通源，再显式写入公式源，让断言只观察 registry 路径。
    const host = await createHost("inline", false, true, { content: "plain katex source" });
    assert.equal(host.jobs.length, 0);
    host.element.setAttribute("data-content", "\\t{x}");
    let boundaries = 0;
    const pending = host.registryRender({
      surface: surfaceName,
      docMode,
      applyInlineMathBoundaries: () => { boundaries += 1; },
    });
    await host.tick();
    await settleJob(host, 0);
    assert.equal(await pending, true);
    assert.equal(boundaries, expected);
  });
}

test("inline boundaries are not applied when only the diagnostic was committed", async () => {
  const host = await createHost("inline", false, true);
  let boundaries = 0;
  const pending = host.registryRender({
    surface: "editor",
    docMode: "editable",
    applyInlineMathBoundaries: () => { boundaries += 1; },
  });
  await settleJob(host, 0, compileError);
  assert.equal(await pending, true);
  assert.equal(boundaries, 0);
});

test("mode switch releases claimed nodes before the host re-renders them", async () => {
  const host = await createHost("block", false, true, { content: "\\frac{1}{2}", mode: "typst-first", dataStore: { "settings.json": { editor: { renderFailure: "fallback" } } } });
  assert.equal(host.jobs.length, 1);
  const pending = host.registryRender();
  await settleJob(host, 0);
  assert.equal(await pending, true);
  assert.notEqual(host.element.getAttribute("data-render-typst"), null);
  host.rerenders.length = 0;

  await host.runtimeWindow.__typstNextRenderMode.set("katex-first");

  assert.equal(host.jobs.length, 1, "katex-first must not start a typst compile");
  assert.equal(host.element.getAttribute("data-render-typst"), null);
  assert.equal(host.element.getAttribute("data-render"), null);
  assert.equal(host.shadow(), null);
  assert.equal(host.registry().isRendered(host.element), false);
  const rerender = host.rerenders.at(-1);
  assert.equal(rerender.element, host.element);
  assert.equal(rerender.typstState, null);
  assert.equal(rerender.renderState, null);
});

test("mode switch re-renders typst nodes after release", async () => {
  const host = await createHost("block", false, true);
  const pending = host.registryRender();
  await settleJob(host, 0);
  assert.equal(await pending, true);
  const firstKey = host.element.getAttribute("data-render-typst");
  host.rerenders.length = 0;

  await host.runtimeWindow.__typstNextRenderMode.set("typst-first");

  assert.equal(host.rerenders.at(-1).element, host.element);
  assert.equal(host.jobs.length, 1, "the released node must be rebuilt from the existing render cache");
  assert.notEqual(host.element.getAttribute("data-render-typst"), null);
  assert.equal(host.shadow().firstElementChild.tagName, "SVG");
  assert.equal(host.element.getAttribute("data-render-typst"), firstKey);
});

test("registry render declines before compile when the element is already detached", async () => {
  const host = await createHost("block", false, true, { content: "plain source" });
  assert.equal(host.jobs.length, 0);
  host.element.setAttribute("data-content", "\\t{x}");
  host.root.remove();
  const pending = host.registryRender();
  assert.equal(await pending, false);
  assert.equal(host.jobs.length, 0);
  assert.equal(host.element.getAttribute("data-render-typst"), null);
});

for (const display of ["block", "inline"]) {
  test(`${display} scan-only global fallback hands the node to host KaTeX and blocks the key`, async () => {
    const host = await createHost(display, false, true, { content: "\\frac{1}{2}", mode: "typst-first", dataStore: { "settings.json": { editor: { renderFailure: "fallback" } } } });
    assert.equal(host.jobs.length, 1);
    await settleJob(host, 0, compileError);
    const rerender = host.rerenders.at(-1);
    assert.equal(rerender.element, host.element);
    assert.equal(rerender.typstState, null);
    assert.equal(rerender.renderState, null);
    assert.equal(host.element.getAttribute("data-render-typst"), null);
    assert.equal(host.shadow(), null);
    assert.equal(host.element.getAttribute("data-typst-katex-fallback"), "1");
    assert.match(host.element.textContent, /host KaTeX/);
    assert.equal(host.element.matches(exemptHiddenSelectorFor(display)), false);
    assert.equal(host.notices.filter((args) => String(args[0]).includes("KaTeX")).length, 1);
    assert.equal(host.canRender(), false, "the fallback render key stays on KaTeX");
    assert.equal(host.element.getAttribute("data-typst-katex-fallback"), "1", "a blocked key keeps the exemption");
    host.scan();
    await new Promise(setImmediate);
    assert.equal(host.jobs.length, 1, "a blocked key must not compile again");
    assert.equal(host.element.getAttribute("data-typst-katex-fallback"), "1", "scan retries keep the exemption");
    assert.equal(host.notices.filter((args) => String(args[0]).includes("KaTeX")).length, 1, "scan retries do not repeat the notice");
    host.element.setAttribute("data-content", "\\t{x}");
    assert.equal(host.canRender(), true, "a new render key may claim the node again");
    assert.equal(host.element.getAttribute("data-typst-katex-fallback"), null, "re-claiming clears the exemption");
  });
}

for (const display of ["block", "inline"]) {
  test(`${display} host release keeps the exemption for the KaTeX fallback it just wrote`, async () => {
    const host = await createHost(display, false, true, { content: "\\frac{1}{2}", mode: "typst-first", dataStore: { "settings.json": { editor: { renderFailure: "fallback" } } } });
    await settleJob(host, 0, compileError);
    assert.equal(host.element.getAttribute("data-typst-katex-fallback"), "1");
    host.registry().release(host.element);
    assert.equal(host.element.getAttribute("data-typst-katex-fallback"), "1", "release after render=false must not hide the fallback");
  });

  test(`${display} release then rescan then unload does not leave the exemption behind`, async () => {
    const host = await createHost(display, false, true, { content: "\\frac{1}{2}", mode: "typst-first", dataStore: { "settings.json": { editor: { renderFailure: "fallback" } } } });
    const pending = host.registryRender();
    await settleJob(host, 0, compileError);
    assert.equal(await pending, false);
    assert.equal(host.element.getAttribute("data-typst-katex-fallback"), "1", "the host release keeps the exemption");
    host.scan();
    await new Promise(setImmediate);
    assert.equal(host.element.getAttribute("data-typst-katex-fallback"), "1", "the blocked rescan re-registers the exemption");
    host.plugin.onunload();
    assert.equal(host.element.getAttribute("data-typst-katex-fallback"), null);
    assert.equal(host.element.getAttribute("data-render"), null);
  });

  test(`${display} infrastructure error falls back to visible KaTeX and a retry clears the exemption`, async () => {
    const host = await createHost(display, false, true);
    host.root.setAttribute("data-typst-math", "1");
    const pending = host.registryRender();
    assert.equal(host.jobs.length, 1);
    const failure = new Error("worker exploded");
    host.jobs[0].reject(failure);
    await assert.rejects(host.jobs[0].promise, /worker exploded/);
    assert.equal(await pending, false);
    await new Promise(setImmediate);
    assert.equal(host.element.getAttribute("data-typst-katex-fallback"), "1");
    assert.match(host.element.textContent, /host KaTeX/);
    assert.equal(host.element.matches(hiddenSelectorFor(display)), true, "without the exemption the fallback would be hidden");
    assert.equal(host.element.matches(exemptHiddenSelectorFor(display)), false);

    host.scan();
    await host.tick();
    assert.equal(host.jobs.length, 2, "the retry may compile again");
    await settleJob(host, 1);
    assert.equal(host.element.getAttribute("data-typst-katex-fallback"), null, "a successful retry clears the exemption");
    assert.equal(host.shadow().firstElementChild.tagName, "SVG");
  });

  test(`${display} katex fallback exemption is cleared by a mode switch and restored on the way back`, async () => {
    const host = await createHost(display, false, true, { content: "\\frac{1}{2}", mode: "typst-first", dataStore: { "settings.json": { editor: { renderFailure: "fallback" } } } });
    await settleJob(host, 0, compileError);
    assert.equal(host.element.getAttribute("data-typst-katex-fallback"), "1");
    await host.runtimeWindow.__typstNextRenderMode.set("katex-first");
    assert.equal(host.element.getAttribute("data-typst-katex-fallback"), null);
    assert.equal(host.element.getAttribute("data-render"), null);
    assert.equal(host.rerenders.at(-1).element, host.element);
    assert.equal(host.rerenders.at(-1).typstState, null);

    await host.runtimeWindow.__typstNextRenderMode.set("typst-first");
    await host.flush();
    assert.equal(host.element.getAttribute("data-typst-katex-fallback"), "1", "the blocked key stays on KaTeX after a round trip");
    assert.equal(host.element.matches(exemptHiddenSelectorFor(display)), false);
    assert.equal(host.jobs.length, 1, "the blocked key must not compile after a round trip");
  });

  test(`${display} katex fallback exemption is cleared on unload`, async () => {
    const host = await createHost(display, false, true, { content: "\\frac{1}{2}", mode: "typst-first", dataStore: { "settings.json": { editor: { renderFailure: "fallback" } } } });
    await settleJob(host, 0, compileError);
    assert.equal(host.element.getAttribute("data-typst-katex-fallback"), "1");
    host.plugin.onunload();
    assert.equal(host.element.getAttribute("data-typst-katex-fallback"), null);
    assert.equal(host.element.getAttribute("data-render"), null);
    assert.equal(host.registry(), null);
  });
}

for (const action of ["mode", "unload"]) {
  test(`API-only patched Web restores native KaTeX on ${action}`, async () => {
    const host = await createHost("block", false, true, { content: "a+b", mode: "typst-first" });
    delete host.runtimeWindow.Protyle;
    const calls = [];
    host.hostMathApi.mathRender = function (...args) {
      assert.equal(this, host.hostMathApi);
      calls.push(args);
      const [element] = args;
      assert.equal(element.getAttribute("data-render"), null);
      assert.equal(element.getAttribute("data-render-typst"), null);
      writeHostKatex(host.document, element);
      return Promise.resolve();
    };
    const pending = host.registryRender();
    await settleJob(host, 0);
    assert.equal(await pending, true);
    assert.equal(host.shadow().firstElementChild.tagName, "SVG");
    if (action === "mode") await host.runtimeWindow.__typstNextRenderMode.set("katex-first");
    else host.plugin.onunload();
    assert.deepEqual(calls, [[host.element]], "plain restoration uses the native plugin API even without a global Protyle");
    assert.equal(host.shadow(), null);
    assert.match(host.element.textContent, /host KaTeX/);
  });
}

test("a rebuilt registry block without a cached SVG replays the host document decision once", async (t) => {
  const host = await createHost("block", false, true, { content: hopitalSource });
  t.after(() => host.plugin.onunload());
  const context = { surface: "editor", docMode: "editable", rootID: "docA",
    docAttributes: { "custom-typstmath": "1" } };
  const writes = t.mock.method(cache.StringLruCache.prototype, "set");
  const pending = host.registryRenderFor(host.element, context);
  await waitForJob(host, 1);
  await settleJob(host, 0);
  assert.equal(await pending, true);
  writes.mock.calls[0].this.clear();
  host.element.setAttribute("data-render", "true");
  delete host.runtimeWindow.Protyle;
  const replays = [];
  host.hostMathApi.mathRender = (element, cdn, maxWidth, options) => {
    assert.equal(element.getAttribute("data-render"), null);
    assert.deepEqual({ ...options }, context);
    element.setAttribute("data-render", "true");
    replays.push(host.registryRenderFor(element, { ...options, maxWidth }));
  };
  const { frame, cursor } = rebuildMathFrame(host.element);
  await host.flush();
  assert.equal(replays.length, 1);
  await waitForJob(host, 2);
  await settleJob(host, 1);
  assert.equal(await replays[0], true);
  assert.equal(host.shadow()?.firstElementChild?.tagName, "SVG");
  assert.equal(frame.children.at(-1) === cursor, true);
  assert.equal(replays.length, 1);
});

test("switching into a rebuilt host frame replays only the completed owned claim with a fresh context", async () => {
  const host = await createHost("block", false, true, { content: "a+b", views: 2 });
  const [first, other] = host.views;
  const context = { surface: "editor", docMode: "editable", rootID: "docA", maxWidth: true,
    docAttributes: { "custom-typstmath": "1" } };
  const signal = new AbortController();
  const pending = host.registryRenderFor(first.element, { ...context, signal: signal.signal });
  await waitForJob(host, 1);
  await settleJob(host, 0);
  assert.equal(await pending, true);
  const marker = first.element.getAttribute("data-render-typst");
  first.element.setAttribute("data-render", "true");
  other.element.setAttribute("data-render", "true");
  other.element.setAttribute("data-render-typst", marker); // Copied marker is not ownership.
  delete host.runtimeWindow.Protyle;
  const replays = [];
  host.hostMathApi.mathRender = (element, cdn, maxWidth, options) => {
    assert.equal(element.getAttribute("data-render"), null);
    element.setAttribute("data-render", "true");
    replays.push({ element, cdn, maxWidth, options, promise: host.registryRenderFor(element, { ...options, maxWidth }) });
  };
  const show = (view) => host.events.get("switch-protyle")({ detail: { protyle: view.protyle } });
  show(other);
  show(first);
  assert.equal(replays.length, 0, "foreign markers and intact owned previews must not be replayed");
  first.element.firstElementChild.replaceChildren(host.document.createElement("span"));
  assert.equal(first.element.getAttribute("data-render-typst"), marker);
  show(other);
  assert.equal(replays.length, 0, "switches do not sweep other tabs");
  show(first);
  assert.equal(replays.length, 1);
  assert.equal(replays[0].element, first.element);
  assert.equal(replays[0].cdn, undefined);
  assert.equal(replays[0].maxWidth, true);
  assert.deepEqual({ ...replays[0].options }, { surface: "editor", docMode: "editable", rootID: "docA", docAttributes: context.docAttributes });
  await new Promise(setImmediate);
  if (host.jobs.length === 2) await settleJob(host, 1);
  assert.equal(await replays[0].promise, true);
  show(first);
  assert.equal(replays.length, 1, "repaired preview does not replay again");
  assert.equal(host.shadow()?.firstElementChild?.tagName, "SVG");
});

test("unload disposes once and preserves foreign window APIs, listeners and host nodes", async () => {
  const host = await createHost("block", false, true);
  const pending = host.registryRender();
  await settleJob(host, 0);
  assert.equal(await pending, true);
  assert.equal(host.styleCount(), 1, "the owned style is installed while loaded");
  assert.equal(host.observerDisconnects().length, 0);
  assert.equal(host.pendingTimerCount(), 1, "the initial rescan timer is owned while loaded");

  const foreignApi = { get: () => "katex-first", set: async () => undefined };
  host.runtimeWindow.__typstNextRenderMode = foreignApi;
  let foreignLoadCalls = 0;
  let foreignDestroyCalls = 0;
  host.plugin.eventBus.on("loaded-protyle-static", () => { foreignLoadCalls += 1; });
  host.plugin.eventBus.on("destroy-protyle", () => { foreignDestroyCalls += 1; });
  const hostOwned = host.document.createElement("div");
  hostOwned.setAttribute("data-render", "true");
  hostOwned.setAttribute("class", "host-owned");
  host.document.body.append(hostOwned);
  assert.equal(host.listenerCount("loaded-protyle-static"), 2, "plugin + foreign listener");
  assert.equal(host.listenerCount("destroy-protyle"), 2);

  const rerendersBefore = host.rerenders.length;
  host.plugin.onunload();
  assert.equal(
    host.disposeCount(),
    1,
    "VM fake service has no Worker: this proves service.dispose() only, not Worker termination",
  );
  assert.equal(host.unregistered(), 1);
  assert.equal(host.editor.disposals, 1);
  assert.equal(host.sessionListenerCount(), 0);
  assert.equal(host.pendingTimerCount(), 0);
  assert.equal(host.styleCount(), 0);
  assert.equal(host.observerDisconnects().length, 1, "the protyle observer is disconnected");
  assert.equal(host.observerDisconnects()[0].disconnected, true);
  assert.equal(host.listenerCount("loaded-protyle-static"), 1, "only the foreign listener remains");
  assert.equal(host.listenerCount("destroy-protyle"), 1, "only the foreign listener remains");
  assert.equal(host.listenerCount("open-noneditableblock"), 0);
  assert.equal(host.runtimeWindow.__typstNextRenderMode, foreignApi);
  assert.equal(hostOwned.getAttribute("data-render"), "true", "unclaimed host markers are untouched");
  assert.equal(host.element.getAttribute("data-render-typst"), null);
  assert.equal(host.shadow(), null);
  assert.ok(host.rerenders.length > rerendersBefore, "unload deliberately asks the host to restore KaTeX");
  assert.equal(host.rerenders.at(-1).element, host.element);

  // 同名宿主监听器仍正常分发；插件自己的监听器已精确退订。
  host.events.get("loaded-protyle-static")({ detail: { protyle: host.protyle } });
  host.events.get("destroy-protyle")({ detail: { protyle: host.protyle } });
  assert.equal(foreignLoadCalls, 1);
  assert.equal(foreignDestroyCalls, 1);

  const counts = [
    host.disposeCount(),
    host.unregistered(),
    host.editor.disposals,
    host.observerDisconnects().length,
    host.listenerCount("loaded-protyle-static"),
    host.pendingTimerCount(),
  ];
  host.plugin.onunload();
  assert.deepEqual(
    [
      host.disposeCount(),
      host.unregistered(),
      host.editor.disposals,
      host.observerDisconnects().length,
      host.listenerCount("loaded-protyle-static"),
      host.pendingTimerCount(),
    ],
    counts,
    "a second unload is a no-op and must not dispose or unregister again",
  );
  assert.equal(host.disposeCount(), 1);
});

test("100 entry lifecycles release scheduler work, timers and subscriptions after 1000 dispatches", async () => {
  for (let round = 0; round < 100; round++) {
    const host = await createHost("block", false, true, { content: "x" });
    const scheduler = host.adapters[0];
    assert.equal(host.jobs.length, 0, "start from an unclaimed KaTeX source");
    for (let request = 0; request < 10; request++) {
      host.element.setAttribute("data-content", `\\t{x + ${round * 10 + request + 1}}`);
      const rendered = host.registryRender();
      await new Promise(setImmediate);
      assert.equal(host.jobs.length, request + 1, `${round}/${request} unique dispatch`);
      if (request < 9) {
        await settleJob(host, request);
        assert.equal(await rendered, true);
        assert.equal(scheduler.counts.subscriptions, 0);
      } else {
        assert.equal(scheduler.counts.subscriptions, 1);
        host.plugin.onunload();
        assert.equal(await rendered, false);
        // Deliberately deliver the uncooperative fake service's terminal reply
        // after the production entry has retired its render and subscriptions.
        await settleJob(host, request);
      }
    }
    const { active, queued, subscriptions } = scheduler.counts;
    assert.deepEqual({ active, queued, subscriptions }, { active: 0, queued: 0, subscriptions: 0 });
    assert.equal(host.pendingTimerCount(), 0);
    assert.equal(host.sessionListenerCount(), 0);
    assert.equal(host.listenerCount("destroy-protyle"), 0);
    assert.equal(host.styleCount(), 0);
    assert.equal(host.disposeCount(), 1);
    assert.equal(host.element.getAttribute("data-render-typst"), null);
    assert.equal(host.shadow(), null);
  }
});

test("unload removes the render mode API still owned by the plugin", async () => {
  const host = await createHost("block", false, true, { content: "plain katex source" });
  const modeApi = host.runtimeWindow.__typstNextRenderMode;
  assert.equal(typeof modeApi?.get, "function");
  assert.equal(Object.hasOwn(host.runtimeWindow, "__typstNextRenderMode"), true);

  host.plugin.onunload();
  host.plugin.onunload();

  assert.equal(Object.hasOwn(host.runtimeWindow, "__typstNextRenderMode"), false);
  assert.equal(host.disposeCount(), 1);
});

test("unload settles queued and in-flight renders without commits or new timers", async () => {
  const host = await createHost("block", false, true, { views: 2 });
  assert.equal(host.jobs.length, 1, "the first view owns the active compile slot");
  host.views[1].element.setAttribute("data-content", "\\t{y}");
  host.scanView(1);
  await host.tick();
  assert.equal(host.jobs.length, 1, "the second view is queued in the scheduler, not executed");

  const timersBefore = host.timerLog().length;
  host.plugin.onunload();
  const afterUnloadTimers = host.timerLog().slice(timersBefore);
  assert.ok(
    afterUnloadTimers.every((entry) => entry.type === "clear"),
    "unload only clears owned timers, it never schedules new ones",
  );
  assert.equal(host.pendingTimerCount(), 0);
  assert.equal(host.disposeCount(), 1);
  assert.equal(host.sessionListenerCount(), 0);
  assert.equal(host.styleCount(), 0);

  // 在途任务迟到回包不得提交、打标或重新排队。
  const jobsAfterUnload = host.jobs.length;
  host.jobs[0].resolve(success);
  await host.jobs[0].promise;
  await new Promise(setImmediate);
  assert.equal(host.jobs.length, jobsAfterUnload, "no queued compile starts after unload");
  assert.equal(host.shadow(), null);
  assert.equal(host.views[1].element.getAttribute("data-render-typst"), null);
  assert.equal(host.views[1].element.getAttribute("data-typst-katex-fallback"), null);
  assert.ok(
    host.timerLog().slice(timersBefore).every((entry) => entry.type === "clear"),
    "a late result must not schedule the registry retry timer",
  );
});

test("late success after unload releases the external abort listener without re-marking", async () => {
  const host = await createHost("block", false, true);
  const abortListeners = { added: 0, removed: 0 };
  const externalSignal = {
    aborted: false,
    addEventListener: () => { abortListeners.added += 1; },
    removeEventListener: () => { abortListeners.removed += 1; },
  };
  const pending = host.registryRender({ signal: externalSignal });
  assert.equal(abortListeners.added, 1);
  const timersBefore = host.timerLog().length;
  host.plugin.onunload();
  assert.equal(host.disposeCount(), 1);
  assert.equal(abortListeners.removed, 0, "the in-flight render still owns its listener");

  host.jobs[0].resolve(success);
  await host.jobs[0].promise;
  assert.equal(await pending, false);
  await new Promise(setImmediate);
  assert.equal(abortListeners.removed, 1, "the late result releases the external abort listener");
  assert.equal(host.element.getAttribute("data-render-typst"), null);
  assert.equal(host.element.getAttribute("data-typst-katex-fallback"), null);
  assert.equal(host.shadow(), null);
  assert.ok(host.timerLog().slice(timersBefore).every((entry) => entry.type === "clear"));
});

test("unload aborts the in-flight compile and a later rejection cannot resurrect the render", async () => {
  const host = await createHost("block", false, true);
  const pending = host.registryRender();
  const timersBefore = host.timerLog().length;
  host.plugin.onunload();
  assert.equal(host.jobs[0].signal.aborted, true, "release_claim aborts the in-flight request");
  // fake service 在 abort 时已用 cancelled 结算；迟到的 reject 不得重新进入提交路径。
  host.jobs[0].reject(new Error("late worker explosion"));
  assert.equal(await pending, false);
  await new Promise(setImmediate);
  assert.equal(host.element.getAttribute("data-render-typst"), null);
  assert.equal(host.element.getAttribute("data-typst-katex-fallback"), null);
  assert.equal(host.shadow(), null, "no diagnostic preview may be reconstructed after unload");
  assert.ok(
    host.timerLog().slice(timersBefore).every((entry) => entry.type === "clear"),
    "an unloaded in-flight failure must not arrange a retry",
  );
  assert.equal(host.disposeCount(), 1);
});

test("canRender refuses ai-message surfaces and b3-typography containers", async () => {
  const host = await createHost("inline", false, true, { content: "plain katex source" });
  assert.equal(host.jobs.length, 0);
  assert.equal(host.canRenderFor(host.element, { surface: "ai-message" }), false);
  let boundaries = 0;
  assert.equal(
    await host.registryRenderFor(host.element, {
      surface: "ai-message",
      docMode: "readonly",
      applyInlineMathBoundaries: () => { boundaries += 1; },
    }),
    false,
  );
  assert.equal(boundaries, 0, "a refused surface never reaches boundary injection");
  assert.equal(host.jobs.length, 0, "a refused surface never compiles");

  const typography = host.document.createElement("div");
  typography.setAttribute("class", "b3-typography");
  const assistant = host.detachedElement("inline", "\\t{x}");
  typography.append(assistant);
  assert.equal(host.canRenderFor(assistant), false, "the assistant container is not claimed");
  assert.equal(await host.registryRenderFor(assistant), false);
  assert.equal(host.jobs.length, 0, "refused surfaces never compile");
});

test("R4 inline boundary injection requires both claim-time and current host editability", async t => {
  for (const [label, access, nowReadonly, count] of [
    ["readonly reconciled during compile", "editable", true, 0],
    ["editable throughout", "editable", false, 1],
    ["readonly claim does not become an editable lease", "readonly", false, 0],
  ]) await t.test(label, async () => {
    const host = await createHost("inline", false, true, {content:"ordinary non-claim"});
    try {
      host.element.setAttribute("data-content","\\t{x+29}");
      let boundaries=0;
      const pending=host.registryRender({surface:"editor",docMode:access,applyInlineMathBoundaries:()=>{boundaries++;}});
      await waitForJob(host,1);
      host.root.setAttribute("data-readonly",nowReadonly?"true":"false");
      await settleJob(host,0);
      assert.equal(await pending,true,"mode transition must not remove the formula paint");
      assert.equal(boundaries,count);
      assert.ok(host.shadow()?.querySelector("svg"));
    } finally {host.plugin.onunload();}
  });
});

test("R4 query embed honors matching source preview context without inheriting outer document modes", async () => {
  const source = "20261129210000-srccase", outer = "20261129210000-outcase";
  const host = await createHost("inline", false, true, {content:"outer-text",docId:outer});
  try {
    host.element.remove();
    host.root.setAttribute("custom-typstmath","1");
    const block=host.document.createElement("div");
    block.setAttribute("data-type","NodeBlockQueryEmbed");
    const projected=host.document.createElement("div");
    projected.setAttribute("class","protyle-wysiwyg__embed");
    projected.setAttribute("data-root-id",source);
    const target=host.detachedElement("inline","a+13");
    target.setAttribute("data-subtype","math");
    projected.append(target);
    block.append(projected);
    host.root.append(block);
    const preview={surface:"preview",docMode:"preview",rootID:source};
    assert.equal(host.canRenderFor(target,{...preview, docAttributes:{}}),false,"empty source overrides must not borrow outer Typst");
    assert.equal(host.canRenderFor(target,{...preview, docAttributes:{"custom-katexmath":"1"}}),false,"a source KaTeX override in a Typst outer pane must remain KaTeX");
    assert.equal(host.canRenderFor(target,{surface:"editor",docMode:"editable",rootID:outer,docAttributes:{"custom-typstmath":"1"}}),false);
    assert.equal(host.canRenderFor(target,{...preview,rootID:outer,docAttributes:{"custom-typstmath":"1"}}),false);
    assert.equal(host.canRenderFor(target,{...preview,docAttributes:{"custom-typstmath":"1"}}),true);
    const plain=host.detachedElement("inline","b+19");
    host.root.append(plain);
    assert.equal(host.canRenderFor(plain),true,"ordinary editor keeps its document override");
    plain.remove();
    host.scan();
    await host.flush();
    assert.equal(host.jobs.length,0,"observer must leave projected host choice alone");
    const prefixed=host.detachedElement("inline","\\t{x+17}");
    projected.append(prefixed);
    assert.equal(host.canRenderFor(prefixed,{...preview,docAttributes:{"custom-katexmath":"1"}}),true,"literal formula intent remains strongest");
    let boundaries=0;
    const options={...preview,docAttributes:{"custom-typstmath":"1"},applyInlineMathBoundaries:()=>{boundaries++;}};
    const painted=host.registryRenderFor(target,options);
    await waitForJob(host,1);
    await settleJob(host,0);
    assert.equal(await painted,true);
    const paint=target.querySelector("[data-typst-preview]");
    assert.ok(paint?.shadowRoot?.querySelector("svg"));
    assert.equal(paint.getAttribute("tabindex"),null,"read-only projection does not expose the editor keyboard role");
    assert.equal(boundaries,0);
    const stale=host.registry().render({element:prefixed,...options});
    await waitForJob(host,2);
    projected.setAttribute("data-root-id","20261129210000-movcase");
    await settleJob(host,1);
    assert.equal(await stale,false);
    assert.equal(prefixed.getAttribute("data-render-typst"),null,"old source projection must not commit after wrapper retarget");
  } finally {host.plugin.onunload();}
});

function makeNativePreview(host, rootID = "native-preview-doc") {
  const owner = host.document.createElement("div");
  owner.setAttribute("class", "protyle");
  owner.setAttribute("data-node-id", rootID);
  const pane = host.document.createElement("div");
  pane.setAttribute("class", "protyle-preview");
  const toolbar = host.document.createElement("div");
  toolbar.setAttribute("class", "protyle-preview__action");
  const content = host.document.createElement("div");
  content.setAttribute("class", "b3-typography");
  pane.append(toolbar, content);
  owner.append(pane);
  host.document.body.append(owner);
  return { owner, pane, content, options: { surface: "preview", docMode: "preview", rootID } };
}

for (const kind of ["inline", "block"]) {
  test(`native connected ${kind} preview claims, commits and restores read-only output`, async () => {
    const host = await createHost(kind, false, true, { content: "plain editor control" });
    const preview = makeNativePreview(host);
    const target = host.detachedElement(kind, "a+b");
    target.setAttribute("data-subtype", "math");
    preview.content.append(target);
    host.root.remove(); // Only the preview participates in the mode-switch assertions.
    await host.runtimeWindow.__typstNextRenderMode.set("typst-first");
    const options = { ...preview.options, docAttributes: {} };
    let boundaries = 0;
    const calls = [];
    host.hostMathApi.mathRender = (element, cdn, maxWidth, callerOptions) => {
      const context = { element, ...callerOptions, maxWidth, signal: new AbortController().signal,
        applyInlineMathBoundaries: () => { boundaries += 1; } };
      const renderer = host.registry();
      const call = { callerOptions, maxWidth, claimed: renderer?.canRender(context) === true };
      calls.push(call);
      element.setAttribute("data-render", "true");
      if (!call.claimed) {
        writeHostKatex(host.document, element);
        return Promise.resolve(false);
      }
      call.result = renderer.render(context);
      return call.result;
    };
    const render = host.hostMathApi.mathRender(target, undefined, true, options);
    await waitForJob(host, 1);
    await settleJob(host, 0);
    assert.equal(await render, true);
    const holder = kind === "block" ? target.firstElementChild : target;
    const container = holder.querySelector("[data-typst-preview]");
    assert.equal(container.shadowRoot.firstElementChild.tagName, "SVG");
    for (const attr of ["tabindex", "role", "aria-label"]) assert.equal(container.getAttribute(attr), null);
    assert.equal(boundaries, 0);
    assert.equal(host.registry().isRendered(target), true);
    if (kind === "inline") {
      const editEvent = { target, key: "Enter", ctrlKey: true, metaKey: false,
        preventDefault: () => assert.fail("preview must not intercept formula edit gestures"),
        stopPropagation: () => assert.fail("preview must not stop native gestures") };
      host.emitDocument("keydown", editEvent);
      host.emitDocument("dblclick", editEvent);
    }

    await host.runtimeWindow.__typstNextRenderMode.set("katex-first");
    assert.equal(calls.at(-1).claimed, false);
    assert.equal(target.getAttribute("data-render-typst"), null);
    assert.ok(holder.querySelector(".katex"));
    await host.runtimeWindow.__typstNextRenderMode.set("typst-first");
    await host.flush();
    assert.equal(calls.at(-1).claimed, true);
    assert.equal(await calls.at(-1).result, true);
    assert.equal(host.registry().isRendered(target), true);
    host.plugin.onunload();
    for (const call of calls.slice(1)) {
      assert.deepEqual({ ...call.callerOptions }, options);
      assert.equal(call.maxWidth, true);
    }
    assert.equal(calls.at(-1).claimed, false);
    assert.equal(target.getAttribute("data-render-typst"), null);
    assert.equal(holder.querySelector("[data-typst-preview]"), null);
    assert.ok(holder.querySelector(".katex"));
    assert.equal(boundaries, 0);
  });
}

test("native preview rejects lookalikes and an in-flight pane replacement", async () => {
  const host = await createHost("inline", false, true, { content: "plain editor control" });
  const preview = makeNativePreview(host);
  const node = host.detachedElement("inline", "\\t{a+b}");
  preview.content.append(node);
  const renderer = host.registry();
  const context = { element: node, ...preview.options };
  assert.equal(renderer.canRender({ ...context, rootID: "some-other-doc" }), false);
  assert.equal(renderer.canRender({ ...context, surface: "ai-message" }), false);
  assert.equal(renderer.canRender({ ...context, docMode: undefined }), false);
  const lookalike = host.document.createElement("div");
  lookalike.setAttribute("class", "b3-typography agent-chat__body");
  preview.content.append(lookalike);
  lookalike.append(node);
  assert.equal(renderer.canRender(context), false);
  lookalike.setAttribute("class", "b3-typography");
  assert.equal(renderer.canRender(context), false);
  preview.content.append(node);
  assert.equal(renderer.canRender(context), true);
  const render = renderer.render(context);
  await waitForJob(host, 1);
  const replacement = host.document.createElement("div");
  replacement.setAttribute("class", "b3-typography");
  preview.pane.replaceChildren(replacement);
  replacement.append(node);
  assert.equal(node.isConnected, true, "replacement is connected but is not the admitted pane content");
  await settleJob(host, 0);
  assert.equal(await render, false);
  assert.equal(node.getAttribute("data-render-typst"), null);
  assert.equal(node.querySelector("[data-typst-preview]"), null);
});

test("cache key binds runtime asset identity and the presentation context", async () => {
  const host = await createHost("block", false, true);
  assert.equal(host.jobs.length, 1);
  const created = host.keyContexts.at(-1);
  assert.ok(created);
  assert.ok(created.key.startsWith(cache.compileContextKeyPrefix));
  const key = created.context;
  assert.equal(key.keyKind, "math-render");
  assert.equal(key.surface, "editor");
  assert.equal(key.maxWidth, false);
  assert.equal(key.templateVersion, "template-v1");
  assert.equal(key.preambleVersion, templates.cjkTextRule);
  assert.equal(key.presetVersion, "preset-v1");
  assert.equal(key.preset.textSizePt, 13);
  assert.equal(key.themeVersion, "typst-color-v2");
  assert.equal(key.theme.glyphFillVariable, "--typst-math-fill");
  assert.equal(key.theme.application, "before-cache-serialization");
  assert.equal(key.postprocessVersion, "svg-ink-v1-static-safe");
  assert.equal(key.output, "svg");
  assert.equal(key.assets.sdkVersion, host.assetIdentity.sdkVersion);
  assert.equal(key.assets.compilerSha256, host.assetIdentity.compilerSha256);
  assert.equal(key.assets.rendererSha256, host.assetIdentity.rendererSha256);
  assert.equal(key.assets.fontDigest, host.assetIdentity.fontDigest);
  assert.equal(key.assets.resourceLockDigest, host.assetIdentity.resourceLockDigest);
  assert.equal(key.assets.fontAssetCount, 1);
  assert.equal(key.assets.lockedAssetCount, 3);
  assert.equal(host.element.getAttribute("data-render-typst"), created.key);
});

test("export-bake maxWidth does not satisfy the editor cache entry", async () => {
  const host = await createHost("block", false, true, { content: "plain katex source" });
  assert.equal(host.jobs.length, 0);

  const exportTarget = host.detachedElement("block", "\\t{x^2}");
  const exportPending = host.registryRenderFor(exportTarget, {
    surface: "export-bake",
    docMode: "detached",
    maxWidth: true,
  });
  await host.tick();
  assert.equal(host.jobs.length, 1);
  await settleJob(host, 0);
  assert.equal(await exportPending, true);
  const exportKey = exportTarget.getAttribute("data-render-typst");
  const exportShadow = exportTarget.firstElementChild.firstElementChild.shadowRoot;
  assert.match(exportShadow.firstElementChild.getAttribute("style"), /max-width:100%/);

  host.element.setAttribute("data-content", "\\t{x^2}");
  const editorPending = host.registryRender({ surface: "editor", docMode: "editable", maxWidth: false });
  await host.tick();
  assert.equal(host.jobs.length, 2, "editor must not reuse the export-bake maxWidth entry");
  await settleJob(host, 1);
  assert.equal(await editorPending, true);
  const editorKey = host.element.getAttribute("data-render-typst");
  assert.notEqual(editorKey, exportKey);
  assert.doesNotMatch(host.shadow().firstElementChild.getAttribute("style") ?? "", /max-width:100%/);

  host.registry().release(host.element);
  const editorRepeat = host.registryRender({ surface: "editor", docMode: "editable", maxWidth: false });
  await new Promise(setImmediate);
  assert.equal(host.jobs.length, 2, "the editor context must hit its own entry");
  assert.equal(await editorRepeat, true);

  host.registry().release(exportTarget);
  const exportRepeat = host.registryRenderFor(exportTarget, {
    surface: "export-bake",
    docMode: "detached",
    maxWidth: true,
  });
  await new Promise(setImmediate);
  assert.equal(host.jobs.length, 2, "the export-bake context must hit its own entry");
  assert.equal(await exportRepeat, true);
  const repeatedShadow = exportTarget.firstElementChild.firstElementChild.shadowRoot;
  assert.match(repeatedShadow.firstElementChild.getAttribute("style"), /max-width:100%/);
});

test("maxWidth false and true use separate editor cache entries", async () => {
  const host = await createHost("block", false, true, { content: "\\t{x^2}" });
  assert.equal(host.jobs.length, 1);
  await settleJob(host, 0);

  host.registry().release(host.element);
  const wide = host.registryRender({ surface: "editor", maxWidth: true });
  await host.tick();
  assert.equal(host.jobs.length, 2, "a maxWidth change must not reuse the narrow entry");
  await settleJob(host, 1);
  assert.equal(await wide, true);
  assert.match(host.shadow().firstElementChild.getAttribute("style") ?? "", /max-width:100%/);

  host.registry().release(host.element);
  const narrow = host.registryRender({ surface: "editor", maxWidth: false });
  assert.equal(await narrow, true);
  assert.equal(host.jobs.length, 2, "the narrow entry was cached before the wide render");
  assert.doesNotMatch(host.shadow().firstElementChild.getAttribute("style") ?? "", /max-width:100%/);
});

for (const timeoutCode of ["compile-timeout", "initialization-timeout"]) {
  test(`entry retries one ${timeoutCode} on the visible path and commits the retried output`, async () => {
    const host = await createHost("inline");
    assert.equal(host.jobs.length, 1);
    host.jobs[0].reject(new TypstCompileServiceError(timeoutCode, "worker timeout"));
    await new Promise(setImmediate);
    await host.tick();
    assert.equal(host.jobs.length, 2, "the visible path must re-queue exactly once");
    await settleJob(host, 1);
    assert.equal(host.shadow().firstElementChild.tagName, "SVG");
    assert.notEqual(host.element.getAttribute("data-render-typst"), null);
  });
}

test("entry gives up after one retried visible timeout without looping", async () => {
  const host = await createHost("inline");
  assert.equal(host.jobs.length, 1);
  host.jobs[0].reject(new TypstCompileServiceError("compile-timeout", "worker timeout"));
  await new Promise(setImmediate);
  await host.tick();
  assert.equal(host.jobs.length, 2);
  host.jobs[1].reject(new TypstCompileServiceError("compile-timeout", "worker timeout"));
  await new Promise(setImmediate);
  await host.flush();
  assert.equal(host.jobs.length, 2, "the retry budget is one, not an unbounded loop");
  assert.equal(host.element.getAttribute("data-typst-katex-fallback"), "1");
  assert.equal(host.element.getAttribute("data-render-typst"), null);
});

test("entry does not retry an export-priority compile timeout", async () => {
  const host = await createHost("block", false, true, { content: "plain katex source" });
  const target = host.detachedElement("block", "\\t{x^2}");
  const pending = host.registryRenderFor(target, {
    surface: "export-bake",
    docMode: "detached",
    maxWidth: true,
  });
  await host.tick();
  assert.equal(host.jobs.length, 1);
  host.jobs[0].reject(new TypstCompileServiceError("compile-timeout", "worker timeout"));
  await new Promise(setImmediate);
  await host.flush();
  assert.equal(host.jobs.length, 1, "export priority must fail fast, not re-queue");
  assert.equal(await pending, false);
  assert.equal(target.getAttribute("data-render-typst"), null);
});

test("entry resets the scheduler only for unrecoverable worker sessions", async () => {
  const recoverable = await createHost("inline");
  recoverable.emitSession({
    type: "session-closed", generation: 1, reason: "rotated", recoverable: true,
  });
  await recoverable.tick();
  recoverable.jobs[0].resolve(success);
  await new Promise(setImmediate);
  await recoverable.flush();
  assert.equal(recoverable.jobs.length, 1, "a recoverable restart must not requeue the visible compile");
  assert.equal(recoverable.shadow().firstElementChild.tagName, "SVG");
  assert.notEqual(recoverable.element.getAttribute("data-render-typst"), null);

  const unrecoverable = await createHost("inline");
  unrecoverable.emitSession({
    type: "session-closed", generation: 1, reason: "initialization-failed", recoverable: false,
  });
  await new Promise(setImmediate);
  await new Promise(setImmediate);
  // reset 取消在途请求：旧代际结果不提交，节点回到未认领状态。
  assert.equal(unrecoverable.element.getAttribute("data-render-typst"), null);
  assert.equal(
    unrecoverable.shadow()?.firstElementChild?.getAttribute("data-typst-diagnostic") ?? null,
    null,
  );
  // 新代际仍可继续工作：下一次扫描用新的 generation 重新入队并提交。
  unrecoverable.element.setAttribute("data-content", "\\t{y}");
  unrecoverable.document.mutations.push({ type: "attributes", target: unrecoverable.element });
  await unrecoverable.flush();
  await unrecoverable.tick();
  assert.equal(unrecoverable.jobs.length, 2, "the new generation must accept fresh work");
  await settleJob(unrecoverable, 1);
  assert.equal(unrecoverable.shadow().firstElementChild.tagName, "SVG");
});



// ── 组合根行为测试（E3 复核指出「五条用户路径零行为用例」，这里是开始） ──────────────
// 与上面的静态正则断言不同：这些用例真的调用插件入口、真的观察写入与编译请求。

const pngBytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);

const bytesResponse = (bytes) => ({
  ok: true,
  status: 200,
  headers: { get: () => null },
  arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
});

/** 等待 job 出现（资源分支是异步的：先读文件再进调度器，flush 不等它）。 */
const waitForJob = async (host, expected = 1, rounds = 40) => {
  for (let i = 0; i < rounds; i += 1) {
    if (host.jobs.length >= expected) return;
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
};


/** 真实 ustar + gzip：让"非法包"用例能通过下载与解包，真正落到校验分支。 */
const tarEntry = (path, content) => {
  const data = Buffer.from(content, "utf8");
  const header = Buffer.alloc(512, 0);
  header.write(path.slice(0, 100), 0, "utf8");
  header.write("0000644", 100);
  header.write("0000000", 108);
  header.write("0000000", 116);
  header.write(data.length.toString(8).padStart(11, "0"), 124);
  header.write("00000000000", 136);
  header.write("        ", 148);
  header.write("0", 156);
  header.write("ustar\0", 257);
  header.write("00", 263);
  let sum = 0;
  for (const byte of header) sum += byte;
  header.write(sum.toString(8).padStart(6, "0") + "\0 ", 148);
  return Buffer.concat([header, data, Buffer.alloc((512 - (data.length % 512)) % 512, 0)]);
};
const makePackageGz = (name, version, source="#let f(x) = x\n") => new Uint8Array(gzipSync(Buffer.concat([
  tarEntry("typst.toml", `[package]\nname = "${name}"\nversion = "${version}"\nentrypoint = "lib.typ"\n`),
  tarEntry("lib.typ", source),
  Buffer.alloc(1024, 0),
])));
const sha256Of = (bytes) => createHash("sha256").update(bytes).digest("hex");

test("行为：公式引用资源时，宿主把字节与摘要随编译请求下发（E3-03）", async () => {
  const fetched = [];
  const host = await createHost("block", true, false, {
    content: '\\traw{ #image("assets/a.png") }',
    fetch: async (url, init) => {
      fetched.push({ url: String(url), body: init?.body });
      return bytesResponse(pngBytes);
    },
  });
  // 用 harness 既有的扫描入口触发渲染（资源加载在渲染路径里）
  host.scan();
  await host.flush();
  await waitForJob(host, 1);

  if (fetched.length === 0) {
    const src = String(host.jobs[0]?.options?.source ?? "");
    const hooks = host.runtimeWindow.__typstNextResources;
    console.error("[debug] lastCheck:", JSON.stringify(hooks ? hooks.lastCheck() : null), "| lastMissing:", JSON.stringify(hooks ? hooks.lastMissing() : null));
  }
  assert.ok(fetched.some((call) => call.url === "/api/file/getFile"), `必须请求内核文件接口（fetched=${JSON.stringify(fetched.map((c) => c.url))}, jobs=${host.jobs.length}）`);
  const body = JSON.parse(fetched.find((call) => call.url === "/api/file/getFile").body);
  assert.equal(body.path, "data/assets/a.png", "路径必须映射到 data/ 前缀");

  const job = host.jobs.at(-1);
  assert.ok(job, "必须发起编译");
  assert.equal(job.options.resources?.length, 1, "资源必须随请求下发");
  assert.equal(job.options.resources[0].path, "assets/a.png", "VFS 路径保持公式里的写法");
  assert.equal(job.options.resources[0].bytes.byteLength, pngBytes.byteLength);
  assert.match(job.options.resources[0].sha256, /^[0-9a-f]{64}$/, "必须带真实 SHA-256");
});

test('module dependency owners are importer-relative; child byte changes reach the Worker manifest', async () => {
  const run=async child=>{
    const paths=[];
    const contents=new Map([
      ['data/books/folder/parts/entry.typ','#import "child.typ": value\n#let output = value'],
      ['data/books/folder/parts/child.typ',`#let value = [${child}]\n#let rows = csv("local.csv")`],
      ['data/books/folder/parts/local.csv','cell,amount\nX,1'],
      ['data/books/folder/plain.typ','#image("not-a-dependency.svg")'],
    ]);
    const content='\\traw{#import "parts/entry.typ": output\n#let inert = read("plain.typ")\n#output}';
    const host=await createHost('block',true,false,{content,docId:'projectFixture',fetch:async(url,init)=>{
      if(url==='/api/query/sql')return {ok:true,json:async()=>({data:[{box:'books',path:'/folder/project.sy'}]})};
      if(url!=='/api/file/getFile')throw Error('unexpected route');
      const path=JSON.parse(init.body).path;
      paths.push(path);
      const value=contents.get(path);
      return value===undefined ? {ok:false,status:404} : bytesResponse(new TextEncoder().encode(value));
    }});
    await host.flush();await waitForJob(host,1);
    const job=host.jobs[0];
    const mounted=Array.from(job.options.resources??[],x=>[x.path,x.sha256]);
    assert.deepEqual(paths,['data/books/folder/parts/entry.typ','data/books/folder/plain.typ','data/books/folder/parts/child.typ','data/books/folder/parts/local.csv']);
    assert.deepEqual(mounted.map(([path])=>path),['parts/entry.typ','plain.typ','parts/child.typ','parts/local.csv']);
    return mounted;
  };
  const before=await run('alpha'),after=await run('bravo');
  assert.deepEqual(before.filter(([path])=>path!=='parts/child.typ'),after.filter(([path])=>path!=='parts/child.typ'));
  assert.notEqual(before[2][1],after[2][1]);
});

test('portable export reuses captured graph bytes but rejects changes in fresh nested dependencies', async () => {
  const reads=[];
  let capturePlan;
  const rows=new Map([
    ['data/book/sub/parts/module.typ','#import "submodule.typ": value'],
    ['data/book/sub/parts/submodule.typ','#let value = csv("data.csv").first().first()'],
    ['data/book/sub/parts/data.csv','45'],
  ]);
  const host=await createHost('block',false,false,{captureExportPlan:plan=>{capturePlan=plan;},fetch:async(url,init)=>{
    if(String(url).endsWith('/api/query/sql')) return new Response(JSON.stringify({code:0,data:[{box:'book',path:'/sub/doc.sy'}]}));
    assert.match(String(url),/\/api\/file\/getFile$/);
    assert.equal(init.redirect,'error');
    const path=JSON.parse(init.body).path;
    reads.push(path);
    return rows.has(path) ? new Response(rows.get(path)) : new Response('not found',{status:404});
  }});
  assert.equal(typeof capturePlan,'function');
  host.runtimeWindow.location={origin:'http://test'};
  const check=new AbortController().signal;
  const plan=await capturePlan({snapshot:{docId:'doc'},issues:[]},{},check);
  const a=await plan.prepare({id:'a',display:'block',source:'\\traw{#import "parts/module.typ": value\n#value}'},check);
  const b=await plan.prepare({id:'b',display:'block',source:'\\traw{#import "parts/module.typ": value\n#value + 1}'},check);
  assert.notEqual(a.key,b.key);
  const onePass=[...rows.keys()];
  assert.deepEqual(reads,onePass);
  await plan.assertCurrent(check);
  assert.deepEqual(reads,[...onePass,...onePass]);
  rows.set(onePass[2],'70');
  await assert.rejects(plan.assertCurrent(check),error=>error.code==='stale');
  assert.deepEqual(reads,[...onePass,...onePass,...onePass]);
  rows.delete(onePass[2]);
  await assert.rejects(plan.assertCurrent(check),error=>error.code==='stale');
});

test('E3-09: export rejects a warmed shared attachment mismatch but accepts a document-local shadow', {timeout:5000}, async t => {
  // The two valid RGB8 1x1 images from the task-91 reproduction. Equal size
  // keeps the disagreement in content, not a length or budget failure.
  const png = [
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAAD0lEQVR4AQEEAPv/ANElMgLzASnSUYCXAAAAAElFTkSuQmCC',
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAAD0lEQVR4AQEEAPv/ABRizgHSAUW80xl5AAAAAElFTkSuQmCC',
  ].map(value=>Buffer.from(value,'base64'));
  const hashes = png.map(sha256Of);
  assert.equal(png[0].length,png[1].length);
  assert.notEqual(hashes[0],hashes[1]);
  const pixel = bytes => {
    assert.equal(bytes.toString('ascii',37,41),'IDAT');
    return inflateSync(bytes.subarray(41,41+bytes.readUInt32BE(33))).subarray(1).toString('hex');
  };
  const colors = ['d12532','1462ce'];
  assert.deepEqual(png.map(pixel),colors);

  // Tiny fixture DOM: match known serialized trees while running both real SVG sanitizers.
  const svgNs = 'http://www.w3.org/2000/svg', htmlNs = 'http://www.w3.org/1999/xhtml';
  function node(namespaceURI,localName,attrs={},childNodes=[]) {
    const values = new Map(Object.entries(attrs));
    return {nodeType:1,namespaceURI,localName,childNodes,
      get attributes(){return [...values].map(([name,value])=>({name,value}));},
      getAttribute:name=>values.get(name)??null, hasAttribute:name=>values.has(name),
      setAttribute:(name,value)=>values.set(name,value), appendChild:child=>childNodes.push(child)};
  }
  const escape = value=>value.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('"','&quot;');
  const serialize = n => n.nodeType===3 ? escape(n.data) :
    `<${n.localName}${n.attributes.map(({name,value})=>` ${name}="${escape(value)}"`).join('')}>${
      n.childNodes.map(serialize).join('')}</${n.localName}>`;
  const parse = new Map();
  const xml = n => {const value=serialize(n);parse.set(value,n);return value;};
  const install = (name,value) => {
    const previous=Object.getOwnPropertyDescriptor(globalThis,name);
    Object.defineProperty(globalThis,name,{value,configurable:true});
    t.after(()=>previous ? Object.defineProperty(globalThis,name,previous) : delete globalThis[name]);
  };
  install('DOMParser',class {
    parseFromString(value){
      const documentElement=parse.get(value);
      assert.ok(documentElement,'only fixture SVG trees may be parsed');
      return {documentElement,childNodes:[documentElement],implementation:{createDocument:(ns,tag)=>({
        documentElement:node(ns,tag),createElementNS:node,createTextNode:data=>({nodeType:3,data}),
      })}};
    }
  });
  install('XMLSerializer',class {serializeToString(n){return xml(n);}});

  const docId='20261203000000-synth01', box='20261203000000-synth02', origin='http://test';
  const asset='assets/e309-shared.png', canonical=`data/${asset}`, local=`data/${box}/blank/${asset}`;
  const previewRoute='/api/export/preview', attrsRoute='/api/attr/getBlockAttrs', sqlRoute='/api/query/sql', fileRoute='/api/file/getFile';
  let exporter, stage, scenario, page, preview;
  const reads=[], faults=[];
  const json = data=>Response.json({code:0,data});
  const image = bytes=>new Response(bytes,{headers:{'content-type':'image/png'}});
  async function fetchFixture(input,init) {
    const url=new URL(input,origin);
    const route=url.pathname;
    if (!scenario && /^\/plugins\/test-plugin\/font-(?:coverage|manifest)\.json$/.test(route)) return new Response(null,{status:404});
    try {
      assert.ok(scenario);
      assert.equal(String(input),`${origin}${route}`);
      const body=init.body===undefined ? undefined : JSON.parse(init.body);
      reads.push([stage,init.method,route,body?.path ?? body?.id ?? body?.stmt]);
      if (route===`/${asset}`) return image(scenario.placeholder==='raster' ? Buffer.from('not a PNG') : png[scenario.raster]);
      if (route===fileRoute) {
        assert.equal(body.path,scenario.shadow ? local : canonical);
        return image(png[scenario.graph]);
      }
      if (route===sqlRoute) return json([{box,path:`/blank/${docId}.sy`}]);
      if (route===previewRoute) return json({html:preview});
      if (route===attrsRoute) {
        if (stage==='verify' && scenario.reject==='AbortError') exporter.cancel();
        return json({});
      }
      assert.fail(`unexpected synthetic export route: ${route}`);
    } catch (error) {faults.push(error);throw error;}
  }
  t.mock.method(globalThis,'fetch',fetchFixture);
  const host=await createHost('block',false,false,{docId,emptyView:true,fetch:fetchFixture,captureExporter:value=>{exporter=value;},
    onCompile(job){
      if (scenario.placeholder==='formula') {job.resolve(compileError);return;}
      const color=pixel(Buffer.from(job.options.resources[0].bytes));
      job.resolve({kind:'success',svg:xml(node(svgNs,'svg',{viewBox:'0 0 1 1'},[
        node(svgNs,'rect',{width:'1',height:'1',fill:`#${color}`}),
      ])),inlineBaselineEm:null});
    }});
  t.after(()=>host.plugin.onunload());
  assert.ok(exporter);
  assert.equal(host.jobs.length,0);
  host.runtimeWindow.location={origin};
  install('window',host.runtimeWindow);
  const createElement=host.document.createElement;
  host.document.createElement=tag=>tag!=='template' ? createElement(tag) : {
    set innerHTML(value){assert.equal(value,preview);},content:{get childNodes(){return page;}},
  };
  host.document.importNode=n=>n; // Production sanitizers create fresh, unshared fixture trees.

  const keys=[];
  for (const run of [
    {label:'A/A cold HTML', graph:0,raster:0,fresh:true},
    {label:'A/B warm HTML', graph:0,raster:1,reject:'FormulaExportFailure'},
    {label:'A/B warm ZIP', graph:0,raster:1,format:'compact',reject:'FormulaExportFailure'},
    {label:'A/B cancelled at final readback', graph:0,raster:1,format:'compact',reject:'AbortError'},
    {label:'B/B clean HTML', graph:1,raster:1,fresh:true},
    {label:'A/B with a document-local shadow', graph:0,raster:1,fresh:true,shadow:true},
    {label:'A/A warm HTML with warning', graph:0,raster:0,warn:true},
    {label:'A/B warm HTML with warning', graph:0,raster:1,warn:true,reject:'FormulaExportFailure'},
    {label:'A/B warm ZIP with warning', graph:0,raster:1,warn:true,format:'compact',reject:'FormulaExportFailure'},
    {label:'A/B with a formula placeholder', graph:0,raster:1,fresh:true,placeholder:'formula'},
    {label:'A/B with a rejected raster', graph:0,raster:1,placeholder:'raster'},
  ]) {
    scenario=run;
    // Use a different VFS path for the shared file to exercise the canonical
    // join. For the shadow, the literal *does* equal the HTML path.
    const mount=run.shadow ? asset : canonical;
    const source=`\\traw{#image("${mount}")${run.placeholder==='formula' ? ' /* compile error fixture */' : ''}}`;
    // Unexpected math children are reported on f-1 without changing the SVG source or its cache key.
    const mathChildren=run.warn ? [node(htmlNs,'span')] : [];
    page=[node(htmlNs,'div',{'data-subtype':'math','data-content':source},mathChildren),
      node(htmlNs,'img',{src:asset,alt:'shared attachment'})];
    preview=page.map(serialize).join('');
    const start=reads.length, jobs=host.jobs.length, requests=host.compileRequests.length, contexts=host.keyContexts.length;
    const pending=exporter.run(docId,'Attachment fixture',run.format??'portable',progress=>{stage=progress.stage;});
    if (run.reject) {
      await assert.rejects(pending,run.reject==='AbortError' ? {name:'AbortError'} :
        {name:'FormulaExportFailure',code:'stale',message:'stale'},run.label);
    } else {
      const output=await pending;
      const formulaFailed=run.placeholder==='formula', rasterFailed=run.placeholder==='raster';
      assert.equal(output.report.rendered,Number(Boolean(run.fresh) && !formulaFailed),run.label);
      assert.equal(output.report.cachedOrRepeated,Number(!run.fresh),run.label);
      assert.equal(output.report.exportedFormulas,Number(!formulaFailed),run.label);
      assert.deepEqual(output.report.failures,run.warn ? [{id:'f-1',code:'unexpected-math-content'}] :
        formulaFailed ? [{id:'f-1',code:'compile'}] : rasterFailed ? [{id:'asset-1',code:'attachment-unavailable'}] : [],run.label);
      const html=await output.blob.text();
      const embedded = mime=>html.match(new RegExp(`src="data:${mime};base64,([^"]+)"`))?.[1];
      const raster=embedded('image/png'), svg=embedded('image/svg\\+xml');
      if (rasterFailed) {
        assert.equal(raster,undefined,run.label);
        assert.match(html,/Image unavailable/,run.label);
      } else assert.deepEqual(Buffer.from(raster,'base64'),png[run.raster],run.label);
      if (formulaFailed) {
        assert.equal(svg,undefined,run.label);
        assert.match(html,/Formula unavailable/,run.label);
      } else assert.ok(Buffer.from(svg,'base64').toString().includes(`fill="#${colors[run.graph]}"`),run.label);
      for (const privateValue of [local,...hashes]) assert.ok(!html.includes(privateValue),run.label);
    }
    const expectedDocReads = phase=>[[phase,'POST',previewRoute,docId],[phase,'POST',attrsRoute,docId]];
    const expectedGraphReads = phase=>[[phase,'POST',sqlRoute,`SELECT path, box FROM blocks WHERE id = '${docId}' LIMIT 1`],
      [phase,'POST',fileRoute,run.shadow ? local : canonical]];
    assert.deepEqual(faults,[],run.label);
    assert.deepEqual(reads.slice(start),[...expectedDocReads('read'),...expectedGraphReads('compile'),
      ['assemble','GET',`/${asset}`,undefined],...expectedGraphReads('verify'),['verify','GET',`/${asset}`,undefined],
      ...expectedDocReads('verify')],run.label);
    assert.equal(exporter.active,false,run.label);
    assert.equal(host.jobs.length-jobs,Number(Boolean(run.fresh)),run.label);
    assert.equal(host.compileRequests.length-requests,Number(Boolean(run.fresh)),run.label);
    const exportKeys=host.keyContexts.slice(contexts).filter(({context})=>context.surface==='document-export' && context.output==='static-svg-v1');
    assert.equal(exportKeys.length,1,run.label);
    const key=sha256Of(exportKeys[0].key);
    if (run.warn) assert.equal(key,keys[0],run.label);
    keys.push(key);
    if (run.fresh) {
      const [input]=host.jobs.at(-1).options.resources;
      assert.equal(host.jobs.at(-1).options.resources.length,1,run.label);
      assert.equal(host.compileRequests.at(-1).key,key,run.label);
      assert.equal(input.path,mount,run.label);
      assert.equal(input.sha256,hashes[run.graph],run.label);
      assert.deepEqual(Buffer.from(input.bytes),png[run.graph],run.label);
    }
  }
  for (const warm of keys.slice(1,4)) assert.equal(warm,keys[0]);
  assert.notEqual(keys[4],keys[0],'B/B must compile under a different digest key');
});

test('missing module child never falls back to an unrelated workspace-root file', async () => {
  const paths=[];
  const host=await createHost('block',true,false,{content:'\\traw{#import "parts/main.typ": value\n#value}',fetch:async(url,init)=>{
    if(url!=='/api/file/getFile')throw Error('unexpected route');
    const path=JSON.parse(init.body).path;
    paths.push(path);
    if(path==='data/parts/main.typ')return bytesResponse(new TextEncoder().encode('#import "maybe.typ": value'));
    if(path==='data/maybe.typ')return bytesResponse(new TextEncoder().encode('#let value = [unrelated]'));
    return {ok:false,status:404};
  }});
  await host.flush();await waitForJob(host,1);
  assert.deepEqual(paths,['data/parts/main.typ','data/parts/maybe.typ']);
  assert.deepEqual(Array.from(host.jobs[0].options.resources,entry=>entry.path),['parts/main.typ']);
});

test('resource loader never reads comment, quoted or raw-example filenames', async () => {
  const requests=[];
  const content=['\\traw{','// #read("comment.txt")','/* #image("comment.png") */',
    '#let message = "#read(\\"narrative.txt\\")"','`#read("example.txt")`',
    '#image(/* local asset */ "assets/visible.png", width: 10pt)','}'].join('\n');
  const host=await createHost('block',true,false,{content,fetch:async (url,init)=>{
    if(url==='/api/file/getFile'){
      requests.push(JSON.parse(init.body).path);
      return bytesResponse(new Uint8Array([1,2,3]));
    }
    throw Error('unexpected fetch');
  }});
  await host.flush();await waitForJob(host,1);
  assert.deepEqual(requests,['data/assets/visible.png']);
  assert.deepEqual(host.jobs.at(-1).options.resources.map(entry=>entry.path),['assets/visible.png']);
});

test("行为：内核返回错误 JSON 时按缺失处理，且合法 JSON 资源不被误判（E3-03）", async () => {
  const host = await createHost("block", true, false, {
    content: '\\traw{ #let d = json("assets/data.json"); [#d.k] }',
    fetch: async () => bytesResponse(new TextEncoder().encode('{"k":1}')),
  });
  host.scan();
  await host.flush();
  await waitForJob(host, 1);
  const job = host.jobs.at(-1);
  assert.ok(job, "必须发起编译");
  assert.equal(job.options.resources?.length, 1, "合法 JSON 资源必须被下发（修复前会被当缺失）");
});

test("行为：设置面板保存预设会真的写 presets.json，且保留其它层（E3-01）", async () => {
  const host = await createHost("block", false, false, {
    debug: true,
    dataStore: { "presets.json": { version: 2, layers: { builtin: { preamble: "#let b = 1", macros: {} } } } },
  });
  const saved = await host.runtimeWindow.__typstNextSettings.savePresets("#let g = 2", "m = 3");
  assert.equal(saved.ok, true);
  const writes = host.dataWrites().filter(([name]) => name === "presets.json");
  assert.equal(writes.length, 1, "必须写一次 presets.json");
  // 落盘的是 JSON 字符串（宿主 saveData 的入参形态）；解析后再断言内容。
  const rawWritten = writes[0][1];
  const payload = typeof rawWritten === "string" ? JSON.parse(rawWritten) : rawWritten;
  assert.ok(payload.version >= 2, `schema 版本应 >= 2，实际 ${payload.version}`);
  assert.equal(payload.layers.builtin.preamble, "#let b = 1", "其它层必须保留");
  assert.equal(payload.layers.global.preamble, "#let g = 2", "global 层写入新 preamble");
  assert.deepEqual(payload.layers.global.macros, { m: "3" }, "宏也要落盘");
});

test('settings confirmation skips unchanged presets and tells the user if save is not confirmed', async () => {
  const host=await createHost('block',false,false,{presetFault:'receipt',dataStore:{'presets.json':{version:3,layers:{global:{preamble:'#let g = 1'}}}}});
  const setting=host.plugin.setting;
  assert.ok(setting);
  setting.confirm();
  await host.flush();
  assert.equal(host.dataWrites().filter(([name])=>name==='presets.json').length,0);
  const field=setting.items.find(({actionElement})=>actionElement.id==='typst-preset-preamble').actionElement;
  field.value='#let g = 32';
  setting.confirm();
  await host.flush();
  assert.equal(host.dataWrites().filter(([name])=>name==='presets.json').length,1);
  assert.ok(host.notices.some(([message])=>String(message).includes('宿主未确认保存')));
  assert.equal(field.value,'#let g = 32');
});

test("a healthy startup says nothing to the user", async (t) => {
  // Notices are only useful if they stay rare. A clean host with no saved data must
  // not produce any — noise is how users learn to ignore real warnings.
  const host = await createHost("block", false, false, {});
  t.after(() => host.plugin.onunload());
  await host.flush();
  assert.deepEqual(host.notices, []);
});

test("an unreadable package registry stops loading and tells the user", async (t) => {
  // Packages affect compilation, so an unreadable registry must not look like "no
  // packages installed". Before the notice-channel fix this message never reached
  // the user at all (it was looked up on globalThis).
  const host = await createHost("block", false, false, { dataStore: { "packages.json": "not a registry" } });
  t.after(() => host.plugin.onunload());
  await host.flush();
  assert.equal(host.notices.some(([message]) => String(message).includes("包注册表")), true, JSON.stringify(host.notices));
  assert.equal(host.dataWrites().filter(([key]) => key === "packages.json").length, 0, "an unreadable registry must not be rewritten");
});

test("an unusable render mode in settings is reported instead of silently switching engines", async (t) => {
  // A settings file whose `mode` cannot be honoured would otherwise change how every
  // formula renders with no explanation. The file must also stay untouched.
  const host = await createHost("block", false, false, { dataStore: { "settings.json": { mode: "somenewmode" } } });
  t.after(() => host.plugin.onunload());
  await host.flush();
  assert.equal(host.notices.some(([message]) => String(message).includes("渲染档位无法识别")), true, JSON.stringify(host.notices));
  assert.equal(host.dataWrites().filter(([key]) => key === "settings.json").length, 0, "an unusable setting must not be rewritten");
});

test("an unreadable font registry is reported instead of looking empty", async (t) => {
  // Imported fonts live in fonts.json. If that file cannot be parsed, the list would
  // simply look empty; the user must be told the file was not read and will not be
  // overwritten, otherwise the only visible fact is "my fonts are gone".
  const host = await createHost("block", false, false, { dataStore: { "fonts.json": "not a registry" } });
  t.after(() => host.plugin.onunload());
  await host.flush();
  assert.equal(host.notices.some(([message]) => String(message).includes("字体注册表无法识别")), true);
  assert.equal(host.dataWrites().filter(([key]) => key === "fonts.json").length, 0, "an unreadable registry must not be rewritten");
});

test("a preset document from a newer version is ignored at startup and never overwritten", async (t) => {
  // This is the downgrade scenario: an older plugin meets a document written by a
  // newer one. It must warn, keep working with defaults, and refuse to write — the
  // user's presets stay recoverable from the file (or from a backup).
  const future = '{"version":99,"layers":{"global":{"preamble":"#let future = 1"}}}';
  const host = await createHost("block", false, false, { dataStore: { "presets.json": future } });
  t.after(() => host.plugin.onunload());
  await host.flush();
  assert.equal(host.dataWrites().filter(([key]) => key === "presets.json").length, 0, "startup must not rewrite the file");
  // The migration notice belongs in the settings banner, not in a startup toast.
  assert.equal(host.notices.some(([message]) => String(message).includes("不会") && String(message).includes("覆盖")), false, "no startup toast");
  const setting = host.plugin.setting;
  const banner = setting.items.find(({ actionElement }) => actionElement.getAttribute("data-typst-preset-banner") === "1").actionElement;
  assert.equal(banner.getAttribute("style").includes("display:flex"), true);
  assert.match(banner.textContent, /迁移|migration/);
  const field = setting.items.find(({ actionElement }) => actionElement.id === "typst-preset-preamble").actionElement;
  field.value = "#let mine = 2";
  setting.confirm();
  await host.flush();
  assert.equal(host.dataWrites().filter(([key]) => key === "presets.json").length, 0, "a save must refuse to overwrite a newer document");
  assert.equal(host.notices.some(([message]) => String(message).includes("未覆盖") || String(message).includes("not overwritten")), true);
});

test("a new workspace with SiYuan's empty loadData result needs no preset migration", async (t) => {
  const host = await createHost("block", false, false, { dataStore: { "presets.json": "" } });
  t.after(() => host.plugin.onunload());
  assert.equal(host.plugin.setting.items.some(({ actionElement }) => actionElement.getAttribute("data-typst-preset-banner") === "1"), false);
  assert.equal(host.dataWrites().some(([key]) => key === "presets.json"), false);
});

test("force migration backs up unrecognized presets and dismisses the settings banner", async (t) => {
  const future = '{"version":99,"layers":{"global":{"preamble":"#let future = 1"}}}';
  const host = await createHost("block", false, false, { dataStore: { "presets.json": future } });
  t.after(() => host.plugin.onunload());
  await host.flush();
  const banner = host.plugin.setting.items.find(({ actionElement }) => actionElement.getAttribute("data-typst-preset-banner") === "1").actionElement;
  assert.equal(banner.getAttribute("style").includes("display:flex"), true);
  const button = findInTree(banner, (node) => node.tagName === "BUTTON")[0];
  button.listeners.find((entry) => entry.type === "click").listener();
  for (let i = 0; i < 5; i += 1) await new Promise(setImmediate);
  const writes = host.dataWrites();
  const backup = writes.find(([name]) => name.startsWith("presets.force-backup-"));
  assert.ok(backup, "old presets must be backed up before reset");
  const presets = writes.find(([name]) => name === "presets.json");
  assert.ok(presets, "force migration writes a current-schema presets.json");
  assert.equal(JSON.parse(presets[1]).version, 4);
  assert.equal(banner.getAttribute("style").includes("display:none"), true, "banner dismisses after force migration");
});

test("行为：预设无法迁移时拒绝保存，不覆盖原文件（E3-01 数据丢失防线）", async (t) => {
  const file = "presets.json";
  const original = '{\n  "version": 99,\n  "layers": {}\n}\n';
  const host = await createHost("block", false, false, { debug: true, dataStore: { [file]: original } });
  t.after(() => host.plugin.onunload());
  await host.flush();
  assert.deepEqual(host.dataWrites(), [], "cold boot must not write an unknown schema");
  assert.equal(await host.plugin.loadData(file), original);

  const saved = await host.runtimeWindow.__typstNextSettings.savePresets("#let g = 1", "");
  assert.equal(saved.ok, false, "未知版本必须拒绝");
  assert.match(String(saved.reason), /预设版本或格式不受支持；未覆盖/);
  assert.deepEqual(host.dataWrites(), [], "拒绝时绝不能写盘");
  assert.equal(await host.plugin.loadData(file), original, "refusal preserves the original text");
});

test("行为：包版本非法时拒绝安装且不落盘（E3-04 高危防线）", async () => {
  const host = await createHost("block", false, false, {
    debug: true,
    fetch: async () => bytesResponse(new Uint8Array([1, 2, 3])),
  });
  const result = await host.runtimeWindow.__typstNextPackages.install({
    namespace: "preview", name: "demo", version: "1.0", url: "https://example.invalid/x.tar.gz", sha256: "a".repeat(64),
  });
  assert.equal(result.ok, false);
  assert.equal(host.dataWrites().filter(([name]) => name === "packages.json").length, 0, "非法条目绝不能落盘");
});

test("行为：导入字体写入 fonts.json，且家族名并入字体栈（E3-05）", async () => {
  const host = await createHost("block", false, false, { debug: true });
  const fonts = host.runtimeWindow.__typstNextFonts;
  assert.ok(fonts, "调试钩子必须存在");
  const bytes=await readFile(new URL('../../public/fonts/InriaSerif-Regular.ttf',import.meta.url));
  const base64 = bytes.toString("base64");
  const family=fontsTtf.readFontFamilyName(bytes);
  assert.equal(family,'Inria Serif');
  const imported = await fonts.importFont("Renamed.ttf", base64);
  assert.equal(imported.ok, true);
  const writes = host.dataWrites().filter(([name]) => name === "fonts.json");
  assert.equal(writes.length, 1, "必须写 fonts.json");
  assert.equal(writes[0][1].fonts[0].fileName, "Renamed.ttf");
  assert.equal(writes[0][1].fonts[0].family, family);
  assert.equal(fonts.imported().includes(family), true);
  assert.equal(fonts.families().includes(family),false,'the current compiler world is unchanged until reload');
  const reloaded=await createHost('block',false,false,{debug:true,dataStore:{'fonts.json':writes[0][1]}});
  assert.equal(reloaded.runtimeWindow.__typstNextFonts.families().includes(family),true);
  assert.equal(reloaded.compileServiceOptions.extraFonts[0].sha256,sha256Of(bytes));
});

test("行为：重复导入同名文件被拒绝且不重复写盘（E3-05）", async () => {
  const host = await createHost("block", false, false, { debug: true });
  const fonts = host.runtimeWindow.__typstNextFonts;
  const base64=(await readFile(new URL('../../public/fonts/InriaSerif-Regular.ttf',import.meta.url))).toString('base64');
  assert.equal((await fonts.importFont("dup.ttf", base64)).ok, true);
  const second = await fonts.importFont("dup.ttf", base64);
  assert.equal(second.ok, false);
  assert.match(String(second.reason), /已经导入过/);
  assert.equal(host.dataWrites().filter(([name]) => name === "fonts.json").length, 1, "被拒绝的导入不得写盘");
});

test('font settings reject oversized data before reading and only publish an entire verified batch',async t=>{
  const host=await createHost('block',false,false,{debug:true});t.after(()=>host.plugin.onunload());
  const action=host.plugin.setting.items.find(x=>x.actionElement?.id==='typst-font-import').actionElement;
  const input=findInTree(action,x=>x.tagName==='INPUT')[0];
  const writes=()=>host.dataWrites().filter(([key])=>key==='fonts.json');
  const change=async files=>{
    input.files=files;input.listeners.find(row=>row.type==='change').listener();
    for(let retry=0;input.disabled&&retry<250;retry++)await new Promise(resolve=>setTimeout(resolve,4));
    assert.equal(input.disabled,false);
  };
  let read=false;
  await change([{name:'Oversize.ttf',size:16*1024*1024+1,arrayBuffer(){read=true;throw Error('too large');}}]);
  assert.equal(read,false);assert.equal(writes().length,0);
  const a=await readFile(new URL('../../public/fonts/InriaSerif-Regular.ttf',import.meta.url));
  const b=await readFile(new URL('../../public/fonts/Roboto-Regular.ttf',import.meta.url));
  const f=new File([a],'one.ttf');
  await change([f,new File([Uint8Array.of(0,1)],'invalid.otf')]);
  assert.equal(writes().length,0);assert.doesNotMatch(action.textContent,/Inria Serif/);
  await change([f,new File([b],'two.ttf')]);
  assert.equal(writes().length,1);assert.equal(writes()[0][1].fonts.length,2);
  assert.match(action.textContent,/Inria Serif/);assert.match(action.textContent,/Roboto/);
  assert.equal(host.compileServiceOptions.extraFonts,undefined);
});

test('font change cannot replace newer private storage or publish a rejected or unverified receipt',async t=>{
  const bytes=await readFile(new URL('../../public/fonts/InriaSerif-Regular.ttf',import.meta.url));
  const base64=bytes.toString('base64');
  const newer={fonts:[{fileName:'Existing.ttf',base64,family:'Inria Serif'}]};
  for(const scenario of ['stale','receipt','readback']){
    let reads=0;
    const host=await createHost('block',false,false,{debug:true,fontFault:scenario==='stale'?undefined:scenario,
      privateRead:file=>{
        if(file==='fonts'&&++reads>1&&scenario==='stale')return Response.json(newer);
      }});
    t.after(()=>host.plugin.onunload());
    const fonts=host.runtimeWindow.__typstNextFonts;
    const result=await fonts.importFont('Renamed.ttf',base64);
    assert.equal(result.ok,false);
    assert.match(result.reason,scenario==='stale'?/外部更改/:scenario==='receipt'?/内核未确认/:/字体注册表回读不一致/);
    assert.equal(fonts.imported().length,0);
    assert.equal(host.dataWrites().filter(([key])=>key==='fonts.json').length,scenario==='stale'?0:1);
  }
});

for (const missing of [false, true]) {
  test(`E3-05: last font removal with ${missing ? 'HTTP 202 missing' : 'present empty'} readback`, async t => {
    const bytes = await readFile(new URL('../../public/fonts/InriaSerif-Regular.ttf', import.meta.url));
    const fileName = 'Last.ttf', family = 'Inria Serif', digest = sha256Of(bytes);
    const reads = [];
    let coverageFetches = 0;
    let host;
    const writes = () => host.dataWrites().filter(([name]) => name === 'fonts.json');
    host = await createHost('block', false, false, {
      debug: true,
      content: 'KaTeX control before warming',
      dataStore: { 'fonts.json': { fonts: [{ fileName, family, base64: bytes.toString('base64') }] } },
      // This fault acknowledges with code:0 without updating the fake backing store.
      fontFault: missing ? 'readback' : undefined,
      privateRead: file => {
        if (file !== 'fonts') return;
        const phase = host === undefined ? 'startup' : writes().length === 0 ? 'preflight' : 'readback';
        reads.push(phase);
        if (phase === 'readback' && missing) return new Response('{"code":404,"msg":"missing"}', { status: 202 });
      },
      fetch: async url => {
        if (!String(url).includes('/font-coverage.json')) throw Error(`unexpected URL ${url}`);
        coverageFetches += 1;
        return Response.json({ version: 1, families: { 'Libertinus Serif': { ranges: [[0x41, 0x5a]] } } });
      },
    });
    t.after(() => host.plugin.onunload());
    const fonts = host.runtimeWindow.__typstNextFonts;
    const action = host.plugin.setting.items.find(item => item.actionElement?.id === 'typst-font-import').actionElement;
    const row = () => findInTree(action, element => element.getAttribute('data-font') === fileName)[0];
    const bootFamilies = fonts.families();
    assert.equal(bootFamilies.at(-1), family);
    assert.deepEqual(host.compileServiceOptions.extraFonts.map(font => font.sha256), [digest]);
    assert.deepEqual(fonts.imported(), [family]);
    assert.deepEqual(reads, ['startup']);
    assert.equal(host.jobs.length, 0);
    assert.equal(coverageFetches, 0);

    const oldRow = row();
    oldRow.firstElementChild.listeners.find(({ type }) => type === 'click').listener();
    await host.flush();
    assert.deepEqual(writes(), [['fonts.json', { fonts: [] }]], 'attempt exactly one empty write');
    assert.deepEqual(reads, ['startup', 'preflight', 'readback']);
    if (missing) {
      assert.equal(host.notices.at(-1)?.[0], notifications.formatNotification(i18nModule.t("index.fontRemoveFailed", { reason: "字体注册表回读不一致" })));
      assert.equal(row(), oldRow, 'keep the same settings row');
      assert.deepEqual(fonts.imported(), [family]);
      assert.deepEqual(await fonts.removeFont(fileName), {
        ok: false, reason: '保存失败：无法核对字体列表，原文件已保留。请重新加载插件。',
      });
      assert.equal(writes().length, 1);
      assert.equal(reads.length, 3, 'invalid baseline must block the next save before preflight');
    } else {
      assert.equal(host.notices.at(-1)?.[0], notifications.formatNotification(i18nModule.t("index.fontRemoved", {file:fileName})));
      assert.equal(row(), undefined);
      assert.match(action.textContent, /尚未导入字体/);
      assert.deepEqual(fonts.imported(), []);
    }

    assert.deepEqual(fonts.families(), bootFamilies, 'keep the active fallback order until reload');
    assert.equal(host.jobs.length, 0, 'removal does not warm the compiler');
    assert.equal(coverageFetches, 0, 'removal does not warm the fallback coverage index');
    assert.deepEqual(await fonts.check('Aé酉'), { ok: true, missing: ['酉'] }, 'boot font still supplies é');
    host.element.setAttribute('data-content', '\\traw{x}');
    host.scan();
    await waitForJob(host, 1);
    assert.deepEqual(host.jobs[0].serviceOptions.extraFonts.map(font => font.sha256), [digest]);
    assert.equal(host.keyContexts.at(-1)?.context?.fontStackFingerprint, JSON.stringify(['math', bootFamilies, [digest]]));
    await settleJob(host, 0);
  });
}

test("行为：清空预设（preamble 与宏都为空）会移除 global 层，但保留 builtin（E3-01 重置）", async () => {
  const host = await createHost("block", false, false, {
    debug: true,
    dataStore: {
      "presets.json": {
        version: 2,
        layers: {
          builtin: { preamble: "#let b = 1", macros: {} },
          global: { preamble: "#let g = 2", macros: { m: "3" } },
        },
      },
    },
  });
  const saved = await host.runtimeWindow.__typstNextSettings.savePresets("", "");
  assert.equal(saved.ok, true);
  const writes = host.dataWrites().filter(([name]) => name === "presets.json");
  const payload = typeof writes.at(-1)[1] === "string" ? JSON.parse(writes.at(-1)[1]) : writes.at(-1)[1];
  assert.deepEqual(Object.keys(payload.layers).sort(), ["builtin"], "global 层必须被移除而不是留空层");
  assert.equal(payload.layers.builtin.preamble, "#let b = 1");
});

test("行为：缺字检查用覆盖索引判断，未知家族不误报（E3-05）", async () => {
  const coverage = {
    version: 1,
    families: {
      "Latin Only": { ranges: [[0x41, 0x5a]] },
    },
  };
  const fetched = [];
  const host = await createHost("block", false, false, {
    debug: true,
    fetch: async (url) => {
      fetched.push(String(url));
      if (String(url).includes("font-coverage.json")) {
        const text = JSON.stringify(coverage);
        const bytes = new TextEncoder().encode(text);
        return {
          ok: true, status: 200, headers: { get: () => null },
          text: async () => text,
          arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
        };
      }
      return { ok: false, status: 404, headers: { get: () => null }, arrayBuffer: async () => new ArrayBuffer(0) };
    },
  });
  const fonts = host.runtimeWindow.__typstNextFonts;
  const checked = await fonts.check("A酉");
  assert.equal(checked.ok, true);
  // 默认字体栈（Libertinus/Noto）不在这个索引里 → 视为未知，不误报
  assert.deepEqual(checked.missing, []);
  assert.ok(fetched.some((url) => url.includes("font-coverage.json")), "必须请求覆盖索引");
});

test('concurrent cold font checks share the in-flight index and await its readback', async () => {
  const result=deferred();
  let fetches=0;
  const host=await createHost('block',false,false,{debug:true,fetch:async url=>{
    if (!String(url).includes('font-coverage.json')) throw Error('unexpected URL');
    fetches++;
    return result.promise;
  }});
  const fonts=host.runtimeWindow.__typstNextFonts;
  let early=0;
  const both=Promise.all([fonts.check('A').then(v=>{early++;return v;}),fonts.check('B').then(v=>{early++;return v;})]);
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(early,0);
  assert.equal(fetches,1);
  result.resolve(new Response(JSON.stringify({version:1,families:{'Latin Only':{ranges:[[65,90]]}}})));
  assert.deepEqual((await both).map(v=>v.ok),[true,true]);
});

test("行为：非法版本在**校验分支**被拒（能通过下载与解包的夹具）", async () => {
  // 关键：夹具是真实 tar.gz 且摘要正确，所以失败不可能来自下载/解包 —— 必须来自落盘前校验。
  const gz = makePackageGz("demo", "1.0.0");
  const host = await createHost("block", false, false, {
    debug: true,
    fetch: async () => ({
      ok: true, status: 200, redirected: false, url: "https://example.test/x.tar.gz",
      headers: { get: (n) => (String(n).toLowerCase() === "content-length" ? String(gz.byteLength) : null) },
      text: async () => "",
      body: new ReadableStream({start(controller){controller.enqueue(gz);controller.close();}}),
    }),
  });
  const result = await host.runtimeWindow.__typstNextPackages.install({
    namespace: "preview", name: "demo", version: "1.0", // 故意非 semver
    url: "https://example.test/x.tar.gz", sha256: sha256Of(gz),
  });
  assert.equal(result.ok, false);
  assert.equal(result.reason, "invalid-package", `必须在校验分支失败，实际：${JSON.stringify(result)}`);
  assert.equal(host.dataWrites().filter(([name]) => name === "packages.json").length, 0, "非法条目绝不能落盘");
});

test("行为：合法包安装成功并落盘（对照组，证明上面的用例不会因别的原因变红）", async () => {
  const gz = makePackageGz("demo", "1.0.0");
  const host = await createHost("block", false, false, {
    debug: true,
    fetch: async () => ({
      ok: true, status: 200, redirected: false, url: "https://example.test/x.tar.gz",
      headers: { get: (n) => (String(n).toLowerCase() === "content-length" ? String(gz.byteLength) : null) },
      text: async () => "",
      body: new ReadableStream({start(controller){controller.enqueue(gz);controller.close();}}),
    }),
  });
  const result = await host.runtimeWindow.__typstNextPackages.install({
    namespace: "preview", name: "demo", version: "1.0.0",
    url: "https://example.test/x.tar.gz", sha256: sha256Of(gz),
  });
  assert.equal(result.ok, true, JSON.stringify(result));
  assert.equal(result.entrypoint, "lib.typ");
  const writes = host.dataWrites().filter(([name]) => name === "packages.json");
  assert.equal(writes.length, 1);
  assert.equal(writes[0][1].packages[0].name, "demo");
});

test('package settings installs a user-selected locked File without any download', async()=>{
  const gz=makePackageGz('demo','1.0.0');
  let requests=0;
  const host=await createHost('block',false,false,{fetch:async()=>{requests++;throw Error('local archive must not fetch');}});
  const initialRequests=requests;
  const action=host.plugin.setting.items.find(x=>x.actionElement?.id==='typst-package-install')?.actionElement;
  assert.ok(action);
  const file=action.querySelector('[data-local-typst-archive]');
  const button=action.querySelector('[data-local-typst-install]');
  assert.ok(file&&button);
  const setInput=(pattern,value)=>{findInTree(action,x=>pattern.test(x.getAttribute?.('placeholder')??''))[0].value=value;};
  setInput(/包名/,'demo');setInput(/版本/,'1.0.0');setInput(/SHA-256/,sha256Of(gz));
  file.files=[new File([gz],'chosen.tgz')];
  const completed=async()=>{
    for(let retry=0;button.disabled&&retry<100;retry++)await new Promise(resolve=>setTimeout(resolve,5));
    assert.equal(button.disabled,false);
  };
  clickIn(action,x=>x===button);
  await completed();
  assert.match(action.textContent,/本地包已登记/);
  let saved=host.dataWrites().filter(([name])=>name==='packages.json');
  assert.equal(saved.length,1);
  assert.equal(saved[0][1].packages[0].archiveSha256,sha256Of(gz));
  setInput(/版本/,'1.0.1');
  clickIn(action,x=>x===button);
  await completed();
  assert.equal(requests,initialRequests);
  saved=host.dataWrites().filter(([name])=>name==='packages.json');
  assert.equal(saved.length,1,'a correct pin of the wrong version never writes');
  assert.match(action.textContent,/精确版本/);
  const changed=makePackageGz('demo','1.0.0','#let f(x) = x + 1');
  setInput(/版本/,'1.0.0');setInput(/SHA-256/,sha256Of(changed));file.files=[new File([changed],'changed.tgz')];
  clickIn(action,x=>x===button);await completed();
  assert.match(action.textContent,/不同归档锁/);
  assert.equal(host.dataWrites().filter(([name])=>name==='packages.json').length,1);
  assert.equal(requests,initialRequests);
});

test('package download review cannot fetch until the unchanged source, identity and pin are explicitly confirmed',async t=>{
  const gz=makePackageGz('reviewpkg','1.0.0'), pin=sha256Of(gz), requests=[];
  const url='https://fixture.test/reviewpkg-1.0.0.tar.gz';
  let offline=true;
  const host=await createHost('block',false,false,{fetch:async(target,init)=>{
    requests.push(String(target));assert.equal(String(target),url);assert.equal(init.redirect,'error');
    if(offline) throw Error('offline sentinel');
    return new Response(gz);
  }});
  t.after(()=>host.plugin.onunload());
  const box=host.plugin.setting.items.find(x=>x.actionElement?.id==='typst-package-install').actionElement;
  const button=selector=>box.querySelector(selector);
  const review=button('[data-url-typst-install]'),confirm=button('[data-confirm-typst-download]'),cancel=button('[data-cancel-typst-download]');
  const field=pattern=>findInTree(box,x=>pattern.test(x.getAttribute?.('placeholder')??''))[0];
  field(/包名/).value='reviewpkg';field(/版本/).value='1.0.0';field(/SHA-256/).value=pin;
  const address=field(/包归档地址/);
  const writes=()=>host.dataWrites().filter(([file])=>file==='packages.json');
  const baseline=requests.length;
  const click=control=>clickIn(box,x=>x===control);
  for(const invalid of ['http://fixture.test/pkg.tar.gz','https://user:secret@fixture.test/pkg.tar.gz',`${url}#fragment`]){
    address.value=invalid;click(review);click(confirm);
    assert.match(box.textContent,/远程地址须为 HTTPS/);
  }
  address.value=url;click(review);
  assert.equal(confirm.parentElement.hidden,false);
  for(const value of [url,'@preview/reviewpkg:1.0.0',pin,'全局','不会自动下载依赖'])assert.ok(box.textContent.includes(value));
  assert.equal(requests.length,baseline);assert.equal(writes().length,0);
  click(cancel);click(confirm);
  assert.equal(confirm.parentElement.hidden,true);assert.equal(requests.length,baseline);assert.equal(writes().length,0);
  click(review);address.value='https://different.test/redirect.tar.gz';click(confirm);
  assert.match(box.textContent,/重新查看/);assert.equal(requests.length,baseline);assert.equal(writes().length,0);
  address.value=url;click(review);click(confirm);click(confirm);
  await waitForScan(()=>!review.disabled,'offline download completion');
  assert.deepEqual(requests.slice(baseline),[url]);assert.equal(writes().length,0);assert.match(box.textContent,/离线时可选择已校验的本地/);
  offline=false;click(review);assert.equal(requests.length,baseline+1);
  click(confirm);click(confirm);
  await waitForScan(()=>!review.disabled,'locked download completion');
  assert.deepEqual(requests.slice(baseline),[url,url]);assert.equal(writes().length,1);assert.equal(writes()[0][1].packages[0].archiveSha256,pin);
});

for(const source of ['file','url'])test(`package settings binds ${source} install to the explicitly verified document`,async t=>{
  const target='20261129182053-file001',focused='20261129182053-file002';
  const gz=makePackageGz('bydoc','1.0.0');
  const idRow={id:target,root_id:target,type:'d'};
  let replies=[],requests=[];
  const host=await createHost('block',false,false,{docId:focused,fetch:async(url,init)=>{
    if(String(url)==='/api/query/sql'){
      assert.match(JSON.parse(init.body).stmt,new RegExp(`id = '${target}' AND type = 'd'`));
      assert.equal(init.redirect,'error');assert.equal(init.cache,'no-store');
      requests.push('verify');
      return new Response(JSON.stringify(replies.shift()));
    }
    if(String(url)==='https://fixture.test/bydoc.tar.gz'){
      requests.push('archive');assert.equal(init.redirect,'error');return new Response(gz);
    }
    throw Error('unexpected request');
  }});
  t.after(()=>host.plugin.onunload());
  const setup=host.plugin.setting.items.find(x=>x.actionElement?.id==='typst-package-install')?.actionElement;
  assert.ok(setup);
  const scope=setup.querySelector('[data-typst-package-scope]'),owner=setup.querySelector('[data-typst-package-document]');
  const button=setup.querySelector(source==='file'?'[data-local-typst-install]':'[data-url-typst-install]');
  const file=setup.querySelector('[data-local-typst-archive]');
  assert.equal(scope.value,'global');assert.equal(owner.disabled,true);
  scope.value='document';
  const fill=(pattern,value)=>{findInTree(setup,x=>pattern.test(x.getAttribute?.('placeholder')??''))[0].value=value;};
  fill(/包名/,'bydoc');fill(/版本/,'1.0.0');fill(/SHA-256/,sha256Of(gz));fill(/包归档地址/,'https://fixture.test/bydoc.tar.gz');
  file.files=[new File([gz],'chosen.tgz')];
  const cycle=async()=>{
    clickIn(setup,x=>x===button);
    const proceed=source==='file'?button:setup.querySelector('[data-confirm-typst-download]');
    clickIn(setup,x=>x===proceed);clickIn(setup,x=>x===proceed);
    for(let retry=0;button.disabled&&retry<200;retry++)await new Promise(resolve=>setTimeout(resolve,5));
    assert.equal(Boolean(button.disabled),false);
  };
  const writes=()=>host.dataWrites().filter(([key])=>key==='packages.json');
  owner.value='not a document';await cycle();
  assert.deepEqual(requests,[]);assert.equal(writes().length,0);
  owner.value=target;
  replies=[{code:0,data:[{...idRow,root_id:focused}]}];await cycle();
  assert.deepEqual(requests,['verify']);assert.equal(writes().length,0);
  assert.match(setup.textContent,/未确认目标文档/);
  const expected=source==='file'?['verify','verify']:['verify','archive','verify'];
  requests=[];replies=[{code:0,data:[idRow]},{code:0,data:[]}];await cycle();
  assert.deepEqual(requests,expected);assert.equal(writes().length,0);
  requests=[];replies=[{code:0,data:[idRow]},{code:0,data:[idRow]}];await cycle();
  assert.deepEqual(requests,expected);assert.equal(writes().length,1);
  const record=writes()[0][1].packages[0];
  assert.equal(record.documentId,target);assert.equal(record.digestVersion,2);
  assert.notEqual(record.documentId,focused);
  assert.ok(setup.textContent.includes(`文档：${target}`));
  assert.doesNotMatch(setup.textContent, /Document:/);
  assert.deepEqual(await packagesIntegrity.verifyStoredPackageIntegrity(record,async bytes=>sha256Of(bytes)),{ok:true});
});

test("行为：packages.json 里的坏条目在**加载侧**被丢弃并告警（不让全插件瘫痪）", async () => {
  const host = await createHost("block", false, false, {
    debug: true,
    dataStore: {
      "packages.json": {
        packages: [
          { namespace: "preview", name: "good", version: "1.0.0", files: [{ path: "lib.typ", base64: "AAAA" }] },
          { namespace: "preview", name: "bad", version: "1.0", files: [{ path: "lib.typ", base64: "AAAA" }] },
        ],
      },
    },
  });
  const installed = host.runtimeWindow.__typstNextPackages?.installed?.() ?? [];
  assert.deepEqual(installed, ["good@1.0.0"], "坏条目必须被丢弃，好条目保留");
});

test("行为：切换渲染档位时 settings.json 合并写，保留 fonts（语义断言，不是文本形状）", async () => {
  const host = await createHost("block", false, false, {
    debug: true,
    dataStore: { "settings.json": { mode: "katex-first", fonts: ["My Font"], somethingElse: 42 } },
  });
  await host.runtimeWindow.__typstNextRenderMode.set("typst-first");
  const writes = host.dataWrites().filter(([name]) => name === "settings.json");
  assert.equal(writes.length, 1, "必须写一次 settings.json");
  const payload = writes[0][1];
  assert.equal(payload.mode, "typst-first", "档位已更新");
  assert.deepEqual(payload.fonts, ["My Font"], "字体栈必须保留（此前会被整文件覆盖丢掉）");
  assert.equal(payload.somethingElse, 42, "其它未知字段也必须保留");
});

test('settings writes never merge from an unconfirmed read or an unacknowledged receipt', async () => {
  for (const scenario of ['forbidden','receipt','readback','invalid']) {
    const host = await createHost('block', false, false, { debug: true,
      settingsFault: scenario === 'receipt' ? 'receipt' : undefined,
      privateRead: (file, count) => {
        if (file !== 'settings') return undefined;
        if (scenario === 'forbidden') return new Response('{"code":403,"msg":"denied"}', { status: 403 });
        if (scenario === 'invalid') return new Response('"not an object"');
        if (scenario === 'readback' && count > 1) return Response.json({ mode: 'katex-first' });
        return Response.json({ mode: 'katex-first', fonts: ['Keep Me'], other: 7 });
      } });
    assert.equal(await host.runtimeWindow.__typstNextRenderMode.get(), 'katex-first');
    await host.runtimeWindow.__typstNextRenderMode.set('typst-first');
    assert.equal(await host.runtimeWindow.__typstNextRenderMode.get(), 'katex-first', `${scenario}: mode must not change without a confirmed write`);
    const attempts = host.dataWrites().filter(([name]) => name === 'settings.json').length;
    assert.equal(attempts, scenario === 'receipt' || scenario === 'readback' ? 1 : 0,
      `${scenario}: only a write whose receipt/readback is then rejected may have been attempted`);
    assert.match(host.notices.at(-1)[0], /渲染档位未切换/);
  }
});

test('font stack save merges settings, keeps the current world in sync and re-renders claimed formulas', async () => {
  const host = await createHost('block', true, false, { debug: true, content: '\\traw{ x }',
    dataStore: { 'settings.json': { mode: 'katex-first', other: 5 } } });
  host.scan();
  await host.flush();
  await waitForJob(host, 1);
  await settleJob(host, 0);
  const before = JSON.stringify(host.keyContexts.at(-1)?.context?.fontStackFingerprint);
  const action = host.plugin.setting.items.find((item) => item.actionElement?.id === 'typst-font-stack').actionElement;
  const input = findInTree(action, (node) => node.tagName === 'INPUT')[0];
  const save = findInTree(action, (node) => node.tagName === 'BUTTON')[0];
  const write = async (value) => {
    input.value = value;
    save.listeners.find((row) => row.type === 'click').listener();
    for (let round = 0; save.disabled && round < 100; round += 1) await new Promise((resolve) => setTimeout(resolve, 5));
  };
  await write(' Inria Serif , , Inria Serif, Roboto ');
  const writes = host.dataWrites().filter(([name]) => name === 'settings.json');
  assert.equal(writes.length, 1);
  assert.deepEqual(writes[0][1].fonts, ['Inria Serif', 'Roboto'], 'trim, drop blanks and duplicates');
  assert.equal(writes[0][1].mode, 'katex-first', 'the mode field must survive the font write');
  assert.equal(writes[0][1].other, 5);
  assert.ok(host.runtimeWindow.__typstNextFonts.families().includes('Inria Serif'));
  await host.flush();
  await waitForJob(host, 2);
  await settleJob(host, 1);
  const after = JSON.stringify(host.keyContexts.at(-1)?.context?.fontStackFingerprint);
  assert.notEqual(after, before, 'a changed stack must produce a different render key');
  assert.equal(host.jobs.length, 2, 'the claimed formula must be recompiled, not left on the old stack');
  assert.match(action.textContent, /Inria Serif → Roboto/);
  assert.doesNotMatch(action.textContent, /重新加载/);
  await write(Array.from({ length: 17 }, (_, index) => `F${index}`).join(','));
  assert.equal(host.dataWrites().filter(([name]) => name === 'settings.json').length, 1, 'an invalid stack is rejected before writing');
  assert.match(action.textContent, /最多 16 个字体/);
  await write('Bad\u0000Name');
  assert.equal(host.dataWrites().filter(([name]) => name === 'settings.json').length, 1);
  assert.match(action.textContent, /控制字符/);
  host.plugin.onunload();
});

test("行为：预置 fonts.json 时从实际字体恢复家族，并与 settings.fonts 组合", async () => {
  const fontBase64=(await readFile(new URL('../../public/fonts/InriaSerif-Regular.ttf',import.meta.url))).toString('base64');
  const host = await createHost("block", false, false, {
    debug: true,
    dataStore: {
      "fonts.json": { fonts: [{ fileName: "My.ttf", base64: fontBase64, family: "Imported One" }] },
      "settings.json": { mode: "katex-first", fonts: ["Configured Font"] },
    },
  });
  const families = host.runtimeWindow.__typstNextFonts.families();
  assert.ok(families.includes("Inria Serif"), `真实家族必须在栈里，实际：${JSON.stringify(families)}`);
  assert.equal(families.includes("Imported One"),false,'historical filename aliases are not font metadata');
  assert.equal(host.dataWrites().filter(([file])=>file==='fonts.json').length,0,'startup must not rewrite a legacy record');
  assert.ok(families.includes("Configured Font"), `settings.fonts 也必须保留，实际：${JSON.stringify(families)}`);
});

test("行为：仅在 preamble 里被引用的宏也进渲染键（否则改宏值不重编译）", async () => {
  const host = await createHost("block", true, false, {
    debug: true,
    content: "\\traw{ x + 1 }",
    dataStore: { "presets.json": { version: 2, layers: { global: { preamble: "#set text(size: base-size)", macros: { "base-size": "11pt" } } } } },
  });
  host.scan();
  await host.flush();
  await waitForJob(host, 1);
  const contexts = host.keyContexts.map((entry) => entry.context);
  const target = contexts.at(-1);
  assert.ok(target, "必须创建一个渲染键");
  const macrosInKey = JSON.stringify(target.presetMacros ?? []);
  assert.match(macrosInKey, /base-size=11pt/, `preamble 引用的宏必须进键，实际：${macrosInKey}`);
});

test('font world keys bind every face, including earlier faces from the same real family',async t=>{
  const load=file=>readFile(new URL(`../../public/fonts/InriaSerif-${file}.ttf`,import.meta.url));
  const [regular,bold,italic]=await Promise.all(['Regular','Bold','Italic'].map(load));
  for(const face of [regular,bold,italic])assert.equal(fontsTtf.readFontFamilyName(face),'Inria Serif');
  const open=async (face,keepSecond)=>{
    const records=[{fileName:'First.ttf',base64:face.toString('base64'),family:'old alias'}];
    if(keepSecond)records.push({fileName:'Second.ttf',base64:italic.toString('base64'),family:'old alias'});
    const host=await createHost('block',true,false,{content:'\\traw{x}',dataStore:{'fonts.json':{fonts:records}}});
    t.after(()=>host.plugin.onunload());host.scan();await host.flush();await waitForJob(host,1);
    const context=host.keyContexts.at(-1)?.context;
    assert.ok(context?.fontStackFingerprint);
    await settleJob(host,0);
    return context.fontStackFingerprint;
  };
  const first=await open(regular,true), changed=await open(bold,true), removed=await open(regular,false);
  assert.notEqual(first,changed,'changing only the earlier face cannot keep the same key');
  assert.notEqual(first,removed,'removing a face cannot keep the same key');
  assert.deepEqual(JSON.parse(first)[2],[sha256Of(regular),sha256Of(italic)]);
  assert.deepEqual(JSON.parse(changed)[2],[sha256Of(bold),sha256Of(italic)]);
});

test("行为：文档作用域预设只影响该文档（用真实编译源码证明隔离）", async () => {
  const presets = {
    version: 3,
    layers: { global: { preamble: "#let g = 1", macros: {} } },
    scoped: [{ scope: "document", target: { kind: "document", id: "docA" }, preamble: "#let onlyA = 2" }],
  };
  const renderFor = async (docId) => {
    const host = await createHost("block", true, false, {
      debug: true,
      content: "\\traw{ x }",
      dataStore: { "presets.json": presets },
      ...(docId === null ? {} : { docId }),
    });
    host.scan();
    await host.flush();
    await waitForJob(host, 1);
    return String(host.jobs.at(-1)?.options?.source ?? "");
  };

  const sourceA = await renderFor("docA");
  const sourceB = await renderFor(null);

  assert.match(sourceA, /onlyA/, `docA 里的公式必须带上文档层内容，实际：${JSON.stringify(sourceA.slice(0, 120))}`);
  assert.doesNotMatch(sourceB, /onlyA/, "其它文档绝不能看到 docA 的文档层（互不污染）");
  assert.match(sourceA, /#let g = 1/, "全局层两边都应生效");
  assert.match(sourceB, /#let g = 1/, "全局层两边都应生效");
});

test("行为：远程/绝对路径引用不发起请求，并给出『被安全策略拒绝』提示（E3-03）", async () => {
  const fetched = [];
  const host = await createHost("block", true, false, {
    debug: true,
    content: '\\traw{ #image("https://evil.example/x.png") }',
    fetch: async (url) => { fetched.push(String(url)); throw new Error("不应发起请求"); },
  });
  host.scan();
  await host.flush();
  await waitForJob(host, 1);
  assert.equal(
    fetched.filter((url) => url.includes("evil.example")).length,
    0,
    "远程引用绝不能发起网络请求",
  );
  assert.equal(fetched.filter((url) => url === "/api/file/getFile").length, 0, "远程引用也不应去读内核文件");
  const rejectedNotice = host.notices.find((args) => String(args[0]).includes("被安全策略拒绝"));
  assert.ok(rejectedNotice, `必须提示『被安全策略拒绝』，实际 notices：${JSON.stringify(host.notices.map((a) => String(a[0])))}`);
});

test("行为：引用内核内部目录（data/.siyuan/…）不发请求也不进 VFS，并单独提示（E3-03 越权边界）", async () => {
  const fetched = [];
  const host = await createHost("block", true, false, {
    debug: true,
    content: '\\traw{ #image("data/.siyuan/conf/conf.json") }',
    fetch: async (url, init) => {
      fetched.push({ url: String(url), body: init?.body });
      return { ok: true, status: 200, headers: { get: () => null }, arrayBuffer: async () => new ArrayBuffer(0) };
    },
  });
  host.scan();
  await host.flush();
  await waitForJob(host, 1);
  assert.equal(
    fetched.filter((call) => String(call.body ?? "").includes(".siyuan")).length,
    0,
    "内核内部路径绝不能被读进编译器",
  );
  const job = host.jobs.at(-1);
  assert.equal(job.options.resources?.length ?? 0, 0, "被拒的资源不得进 VFS");
  const notice = host.notices.find((args) => String(args[0]).includes("内核内部目录"));
  assert.ok(notice, `必须单独提示『内核内部目录』，实际：${JSON.stringify(host.notices.map((a) => String(a[0])))}`);
});

for (const registry of [false, true]) {
  for (const update of ["save", "reload"]) {
    test(`E1-02: ${registry ? "registry" : "stock"} preset ${update} refreshes only affected formulas`, async () => {
      const affectedDoc = "preset-affected-doc";
      const unaffectedDoc = "preset-unaffected-doc";
      const presetFile = (n) => ({
        version: 3,
        layers: { global: { preamble: "", macros: { presetvalue: "1" } } },
        scoped: [{ scope: "document", target: { kind: "document", id: affectedDoc }, preamble: `#let scopedvalue = ${n}` }],
      });
      const dataStore = { "presets.json": presetFile(1) };
      const host = await createHost("block", false, registry, {
        content: "KaTeX control before warming", debug: true, views: 2, docId: unaffectedDoc, dataStore,
      });
      const [affected, unaffected] = host.views;
      const initialSource = "\\t{presetvalue + scopedvalue + 101}";
      affected.element.setAttribute("data-content", initialSource);
      unaffected.element.setAttribute("data-content", "\\t{303}");
      if (!registry) affected.root.parentElement.setAttribute("data-doc-id", affectedDoc);

      const calls = [];
      const signal = new AbortController();
      // Frozen Web exposes only ProtyleMethod. Keep the other case on the legacy global.
      const registryAdapter = update === "reload" ? host.hostMathApi : host.runtimeWindow.Protyle;
      const context = {
        surface: "preview", rootID: affectedDoc, docMode: "preview",
        docAttributes: { "custom-typstmath": "1" },
      };
      if (registry) {
        // Patched host: skip marked nodes, read live content, consult canRender, claim and
        // release/fall back on false. The refresh must enter through this host boundary.
        if (update === "reload") delete host.runtimeWindow.Protyle;
        registryAdapter.mathRender = (target, cdn, maxWidth, options) => {
          const renderState = target.getAttribute("data-render");
          const call = { target, cdn, renderState, maxWidth, options, wasRendered: host.registry().isRendered(target) };
          calls.push(call);
          if (renderState === "true") return;
          const renderContext = {
            ...options, maxWidth, isBlock: target.tagName === "DIV", mathContent: target.getAttribute("data-content") ?? "",
          };
          if (!host.canRenderFor(target, renderContext)) {
            target.setAttribute("data-render", "true");
            writeHostKatex(host.document, target);
            return Promise.resolve();
          }
          target.setAttribute("data-render", "true");
          call.pending = Promise.resolve().then(() => host.registryRenderFor(target, renderContext));
          return call.pending.then(() => undefined);
        };
      }
      const warm = async (index, expectedSource) => {
        const { element } = host.views[index];
        const pending = registry
          ? registryAdapter.mathRender(element, undefined, true, {
            ...context, rootID: index === 0 ? affectedDoc : unaffectedDoc, signal: signal.signal,
          })
          : host.scanView(index);
        await waitForJob(host, index + 1);
        assert.match(host.jobs[index].options.source, expectedSource);
        await settleJob(host, index);
        if (registry) {
          await pending;
          assert.equal(await calls.at(-1).pending, true);
        }
      };
      await warm(0, /#let presetvalue = 1\n#let scopedvalue = 1\b/);
      await warm(1, /303/);
      const key = ({ element }) => element.getAttribute("data-render-typst");
      const oldKey = key(affected);
      const controlKey = key(unaffected);
      assert.ok(oldKey && controlKey && oldKey !== controlKey);
      const controlOutput = unaffected.element.firstElementChild.firstElementChild;
      const compileCount = host.compileRequests.length;
      if (registry) {
        assert.equal(host.registry().isRendered(affected.element), true);
        assert.equal(host.registry().isRendered(unaffected.element), true);
        signal.abort(); // A later host call must not inherit a completed call's signal.
        calls.length = 0;
      }

      if (update === "save") {
        const result = await host.runtimeWindow.__typstNextSettings.savePresets("", "presetvalue = 2");
        assert.equal(result.ok, true);
        const [write] = host.dataWrites().filter(([name]) => name === "presets.json");
        assert.equal(JSON.parse(write[1]).layers.global.macros.presetvalue, "2");
      } else {
        // No observer notification or manual render: native mathRender must use current data-content.
        affected.element.setAttribute("data-content", "\\t{presetvalue + scopedvalue + 202}");
        dataStore["presets.json"] = presetFile(2);
        await host.runtimeWindow.__typstNextPresets.reload();
      }

      await host.flush();
      assert.equal(host.jobs.length, 3, "preset update must dispatch exactly one affected job without a manual render");
      const nextSource = host.jobs[2].options.source;
      assert.match(nextSource, update === "save"
        ? /#let presetvalue = 2\n#let scopedvalue = 1\b/
        : /#let presetvalue = 1\n#let scopedvalue = 2\b/);
      assert.match(nextSource, update === "save" ? /\+ 101\b/ : /\+ 202\b/);
      if (update === "reload") assert.doesNotMatch(nextSource, /\+ 101\b/);
      if (registry) {
        assert.equal(calls.length, 1, "only the affected claim re-enters host mathRender");
        const [call] = calls;
        assert.equal(call.target, affected.element);
        assert.equal(call.cdn, undefined, "let the native host use its default CDN");
        assert.equal(call.renderState, null, "host must be able to reclaim after data-render is cleared");
        assert.equal(call.wasRendered, false, "the host boundary must not see stale output as current");
        assert.equal(call.maxWidth, true);
        assert.deepEqual(call.options, context, "host options retain authoritative context, not source or signal");
        assert.equal(host.registry().isRendered(affected.element), false, "old SVG is not the pending render's output");
        assert.equal(host.registry().isRendered(unaffected.element), true);
      }
      await settleJob(host, 2);
      if (registry) {
        assert.equal(await calls[0].pending, true);
        assert.equal(affected.element.getAttribute("data-render"), "true");
        assert.equal(host.registry().isRendered(affected.element), true);
      }
      assert.notEqual(key(affected), oldKey);
      assert.equal(key(unaffected), controlKey);
      assert.equal(unaffected.element.firstElementChild.firstElementChild, controlOutput);
      assert.equal(host.jobs.length, 3);
      assert.equal(host.compileRequests.length, compileCount + 1, "the unaffected control does not even re-enter compilation");
    });
  }
}

for (const firstOwner of ["stock scan", "registry"]) {
  test(`E1-02: preset refresh reaches a registry claim joined to a pending ${firstOwner}`, async () => {
    const host = await createHost("block", false, true, {
      content: firstOwner === "stock scan" ? "\\t{x}" : "KaTeX control", debug: true,
    });
    let first;
    if (firstOwner === "registry") {
      host.element.setAttribute("data-content", "\\t{x}");
      first = host.registryRender();
    }
    await waitForJob(host, 1);
    const joined = host.registryRender();
    await host.tick();
    assert.equal(host.jobs.length, 1, "same-key registry claim must join the pending render");
    await settleJob(host, 0);
    if (first !== undefined) assert.equal(await first, true);
    assert.equal(await joined, true);
    assert.equal(host.registry().isRendered(host.element), true);
    const oldKey = host.element.getAttribute("data-render-typst");
    assert.ok(oldKey);

    const reclaims = [];
    host.runtimeWindow.Protyle.mathRender = (element, _cdn, maxWidth, options) => {
      assert.equal(element, host.element);
      assert.equal(element.getAttribute("data-render"), null);
      assert.equal(host.registry().isRendered(element), false);
      const context = { ...options, maxWidth };
      assert.equal(host.canRender(context), true);
      const rendered = Promise.resolve().then(() => host.registryRender(context));
      reclaims.push(rendered);
      return rendered;
    };
    assert.equal((await host.runtimeWindow.__typstNextSettings.savePresets("#let newvalue = 2", "")).ok, true);
    await waitForJob(host, 2);
    assert.equal(reclaims.length, 1);
    assert.match(host.jobs[1].options.source, /#let newvalue = 2/);
    await settleJob(host, 1);
    assert.equal(await reclaims[0], true);
    assert.equal(host.registry().isRendered(host.element), true);
    assert.notEqual(host.element.getAttribute("data-render-typst"), oldKey);
    assert.equal(host.jobs.length, 2);
  });
}

test("E1-02: concurrent document-relative preamble reads do not share incompatible jobs or presentations", async () => {
  const requests = [];
  const body = (text) => new TextEncoder().encode(text).buffer;
  let folderA = "A";
  const host = await createHost("block", false, true, {
    content: "host katex control",
    dataStore: { "presets.json": { version: 3, layers: { global: {
      preamble: '#let data = read("same.txt")',
      macros: {},
    } } } },
    fetch: async (url, req) => {
      const parsed = JSON.parse(String(req?.body ?? "{}"));
      if (url === "/api/query/sql") {
        const folder = parsed.stmt.includes("docA") ? folderA : "B";
        return { ok: true, json: async () => ({ data: [{ path: `/${folder}/doc.sy`, box: "nb" }] }) };
      }
      assert.equal(url, "/api/file/getFile");
      requests.push(parsed.path);
      const values = { "data/nb/A/same.txt": "one", "data/nb/B/same.txt": "two", "data/nb/Moved/same.txt": "new" };
      assert.ok(Object.hasOwn(values, parsed.path));
      return { ok: true, arrayBuffer: async () => body(values[parsed.path]) };
    },
  });
  const first = host.detachedElement("block", "\\t{ data }");
  const second = host.detachedElement("block", "\\t{ data }");
  const opts = { surface: "export-bake", docMode: "detached" };
  const a = host.registryRenderFor(first, { ...opts, rootID: "docA" });
  const b = host.registryRenderFor(second, { ...opts, rootID: "docB" });
  await waitForJob(host, 1);
  const payloads = [];
  const firstJob = host.jobs[0];
  assert.match(firstJob.options.source, /read\("same\.txt"\)/);
  payloads.push(new TextDecoder().decode(firstJob.options.resources[0].bytes));
  await settleJob(host, 0);
  await waitForJob(host, 2);
  payloads.push(new TextDecoder().decode(host.jobs[1].options.resources[0].bytes));
  await settleJob(host, 1);
  assert.deepEqual((await Promise.all([a, b])), [true, true]);
  assert.deepEqual(payloads.sort(), ["one", "two"]);
  assert.deepEqual(requests.sort(), ["data/nb/A/same.txt", "data/nb/B/same.txt"], "keying and compilation must use the same single read");
  assert.notEqual(first.getAttribute("data-render-typst"), second.getAttribute("data-render-typst"));
  const again = host.detachedElement("block", "\\t{ data }");
  assert.equal(await host.registryRenderFor(again, { ...opts, rootID: "docA" }), true);
  assert.equal(host.jobs.length, 2, "exact A snapshot reuses the correct presentation");
  assert.equal(again.getAttribute("data-render-typst"), first.getAttribute("data-render-typst"));
  folderA = "Moved";
  const moved = host.registryRenderFor(again, { ...opts, rootID: "docA" });
  await waitForJob(host, 3);
  assert.equal(requests.at(-1), "data/nb/Moved/same.txt");
  assert.equal(new TextDecoder().decode(host.jobs[2].options.resources[0].bytes), "new");
  await settleJob(host, 2);
  assert.equal(await moved, true);
  assert.notEqual(again.getAttribute("data-render-typst"), first.getAttribute("data-render-typst"));
});

for (const boundary of ["stalled-read", "stalled-compile"]) {
  test(`E1-02: same node uses the latest resource snapshot across a ${boundary}`, async () => {
    let releaseRead;
    const oldBytes = new Promise((resolve) => { releaseRead = resolve; });
    let signalRead;
    const readStarted = new Promise((resolve) => { signalRead = resolve; });
    const calls = [];
    const body = (text) => new TextEncoder().encode(text).buffer;
    let version = "old";
    const host = await createHost("block", false, true, {
      content: "host katex control",
      fetch: async (url, req) => {
        const parsed = JSON.parse(String(req.body));
        if (url === "/api/query/sql") {
          const folder = parsed.stmt.includes("docA") ? "A" : "B";
          return { ok: true, json: async () => ({ data: [{ path: `/${folder}/doc.sy`, box: "nb" }] }) };
        }
        assert.equal(url, "/api/file/getFile");
        calls.push(parsed.path);
        const captured = version;
        return { ok: true, arrayBuffer: () => {
          if (captured === "old") {
            signalRead();
            if (boundary === "stalled-read") return oldBytes;
          }
          return Promise.resolve(body(captured));
        } };
      },
    });
    const node = host.detachedElement("block", '\\traw{#read("same.txt")}');
    const opts = { surface: "export-bake", docMode: "detached" };
    const abortOld = new AbortController();
    const old = host.registryRenderFor(node, { ...opts, rootID: "docA", signal: abortOld.signal });
    const compileOld = boundary === "stalled-compile";
    if (compileOld) await waitForJob(host, 1);
    else await readStarted;
    version = "new";
    // Read race stays in one document; compile race also changes authoritative root.
    const current = host.registryRenderFor(node, { ...opts, rootID: compileOld ? "docB" : "docA" });
    abortOld.abort(); // Must not invalidate the newer render.
    if (compileOld) await settleJob(host, 0, compileError);
    const currentJobCount = compileOld ? 2 : 1;
    await waitForJob(host, currentJobCount);
    assert.equal(new TextDecoder().decode(host.jobs[currentJobCount - 1].options.resources[0].bytes), "new");
    await settleJob(host, currentJobCount - 1);
    assert.equal(await current, true);
    const latestKey = node.getAttribute("data-render-typst");
    releaseRead(body("old"));
    assert.equal(await old, true, "a stale registry call must not trigger native fallback over the latest output");
    assert.equal(node.getAttribute("data-render-typst"), latestKey);
    assert.equal(node.firstElementChild.firstElementChild.shadowRoot.firstElementChild.tagName, "SVG");
    assert.deepEqual(calls, ["data/nb/A/same.txt", `data/nb/${compileOld ? "B" : "A"}/same.txt`]);
    assert.equal(host.jobs.length, currentJobCount);
  });
}

test("E1-02: a fresh revision does not join a stale directory query after a move", async () => {
  let releaseLocation;
  const oldLocation = new Promise((resolve) => { releaseLocation = resolve; });
  let signalSql;
  const firstSql = new Promise((resolve) => { signalSql = resolve; });
  let queries = 0;
  const paths = [];
  const host = await createHost("block", false, true, {
    content: "host katex control",
    fetch: async (url, req) => {
      if (url === "/api/query/sql") {
        assert.match(req.body, /docMoved/);
        if (++queries === 1) {
          signalSql();
          return { ok: true, json: () => oldLocation };
        }
        return { ok: true, json: async () => ({ data: [{ path: "/new/doc.sy", box: "nb" }] }) };
      }
      const path = JSON.parse(req.body).path;
      paths.push(path);
      return { ok: true, arrayBuffer: async () => new TextEncoder().encode(path).buffer };
    },
  });
  const node = host.detachedElement("block", '\\traw{#read("same.txt")}');
  const opts = { surface: "export-bake", docMode: "detached", rootID: "docMoved" };
  const old = host.registryRenderFor(node, opts);
  await firstSql;
  const moved = host.registryRenderFor(node, opts);
  await waitForJob(host, 1);
  assert.deepEqual(paths, ["data/nb/new/same.txt"]);
  await settleJob(host, 0);
  assert.equal(await moved, true);
  releaseLocation({ data: [{ path: "/old/doc.sy", box: "nb" }] });
  assert.equal(await old, true);
  assert.deepEqual(paths, ["data/nb/new/same.txt"], "cancelled lookup cannot read an old directory or clobber visible output");
  assert.equal(host.jobs.length, 1);
});

test("E1-02: inline resource revisions never identify the retained old SVG as the pending result", async () => {
  let bytes = "old";
  const host = await createHost("inline", true, true, {
    content: "host katex control",
    fetch: async () => ({ ok: true, arrayBuffer: async () => new TextEncoder().encode(bytes).buffer }),
  });
  const node = host.detachedElement("inline", '\\traw{#read("same.txt")}');
  const opts = { surface: "export-bake", docMode: "detached" };
  const first = host.registryRenderFor(node, opts);
  await waitForJob(host, 1);
  await settleJob(host, 0);
  assert.equal(await first, true);
  const shadow = node.firstElementChild.shadowRoot;
  const oldSvg = shadow.firstElementChild;
  assert.equal(host.registry().isRendered(node), true);
  bytes = "new";
  const outdated = host.registryRenderFor(node, opts);
  await waitForJob(host, 2);
  assert.equal(shadow.firstElementChild, oldSvg, "retain a safe last-good while compiling");
  assert.equal(host.registry().isRendered(node), false, "the retained SVG is not a commit for the new snapshot");
  const latest = host.registryRenderFor(node, opts);
  await waitForJob(host, 3);
  assert.equal(host.jobs[1].signal.aborted, true);
  await settleJob(host, 2);
  assert.equal(await latest, true);
  assert.equal(await outdated, true);
  assert.notEqual(shadow.firstElementChild, oldSvg);
  assert.equal(host.registry().isRendered(node), true);
});

test("E1-02: detached authoritative root selects document and notebook preamble before reading", async () => {
  const paths = [];
  const host = await createHost("inline", false, true, {
    content: "host katex control",
    dataStore: { "presets.json": { version: 3, layers: {}, scoped: [
      { scope: "notebook", target: { kind: "notebook", id: "nbA" }, preamble: '#let fromBook = 9' },
      { scope: "document", target: { kind: "document", id: "docA" }, preamble: '#let payload = read("local.txt")' },
      { scope: "document", target: { kind: "document", id: "docB" }, preamble: '#let wrongDocument = 1' },
    ] } },
    fetch: async (url, req) => {
      const parsed = JSON.parse(String(req.body));
      if (url === "/api/query/sql") {
        assert.match(parsed.stmt, /docA/);
        return { ok: true, json: async () => ({ data: [{ path: "/A/doc.sy", box: "nbA" }] }) };
      }
      assert.equal(url, "/api/file/getFile");
      paths.push(parsed.path);
      return { ok: true, arrayBuffer: async () => new TextEncoder().encode("A-only").buffer };
    },
  });
  const node = host.detachedElement("inline", "\\t{ payload }");
  const pending = host.registryRenderFor(node, { surface: "export-bake", docMode: "detached", rootID: "docA" });
  await waitForJob(host, 1);
  const job = host.jobs[0];
  assert.match(job.options.source, /fromBook = 9/);
  assert.match(job.options.source, /read\("local\.txt"\)/);
  assert.doesNotMatch(job.options.source, /wrongDocument/);
  assert.equal(new TextDecoder().decode(job.options.resources[0].bytes), "A-only");
  assert.deepEqual(paths, ["data/nbA/A/local.txt"]);
  await settleJob(host, 0);
  assert.equal(await pending, true);
});

test("E1-02: reserved Worker source cannot be mounted because of an inert comment", async () => {
  const fetched = [];
  const host = await createHost("block", true, true, {
    content: "host katex control",
    fetch: async (url, req) => {
      fetched.push({ url, path: JSON.parse(req.body).path });
      // Existing file; if passed through the Worker would correctly refuse that manifest.
      return { ok: true, arrayBuffer: async () => new TextEncoder().encode("workspace sentinel").buffer };
    },
  });
  const node = host.detachedElement("block", '\\traw{// read("./job-0.typ")\n#rect(width: 9pt, height: 4pt)}');
  const render = host.registryRenderFor(node, { surface: "export-bake", docMode: "detached" });
  await waitForJob(host, 1);
  assert.match(host.jobs[0].options.source, /\/\/ read\("\.\/job-0\.typ"\)/);
  assert.deepEqual(fetched, []);
  assert.deepEqual(Array.from(host.jobs[0].options.resources ?? []), []);
  await settleJob(host, 0);
  assert.equal(await render, true);
});

test("E1-02: inline resource change, deletion and exact restore use the correct presentation", async () => {
  let value = "red";
  const host = await createHost("inline", true, true, {
    content: "host katex control",
    fetch: async (url) => {
      assert.equal(url, "/api/file/getFile");
      return { ok: value !== null, arrayBuffer: async () => new TextEncoder().encode(value).buffer };
    },
  });
  const target = host.detachedElement("inline", '\\traw{#read("same.txt")}');
  const opts = { surface: "export-bake", docMode: "detached" };
  const original = host.registryRenderFor(target, opts);
  await waitForJob(host, 1);
  await settleJob(host, 0);
  assert.equal(await original, true);
  const originalKey = target.getAttribute("data-render-typst");
  value = "tan";
  const changed = host.registryRenderFor(target, opts);
  await waitForJob(host, 2);
  assert.equal(new TextDecoder().decode(host.jobs[1].options.resources[0].bytes), "tan");
  await settleJob(host, 1);
  assert.equal(await changed, true);
  assert.notEqual(target.getAttribute("data-render-typst"), originalKey);
  value = null;
  const missing = host.registryRenderFor(target, opts);
  await waitForJob(host, 3);
  assert.equal(host.jobs[2].options.resources.length, 0);
  await settleJob(host, 2, compileError);
  assert.equal(await missing, true, "explicit Typst presents a compile diagnostic, not a wrong cached success");
  value = "red";
  assert.equal(await host.registryRenderFor(target, opts), true);
  assert.equal(target.getAttribute("data-render-typst"), originalKey);
  assert.equal(host.jobs.length, 3, "restored bytes may reuse the original exact presentation");
});

test("行为：文档相对解析优先命中文档目录，未命中再退回工作区根（E3-03）", async () => {
  const requested = [];
  const host = await createHost("block", true, false, {
    debug: true,
    content: '\\traw{ #image("data.csv") }',
    docId: "docSub",
    fetch: async (url, init) => {
      if (String(url) === "/api/query/sql") {
        const row = { path: "/probe/sub-doc.sy", box: "nb1" };
        const body = Buffer.from(new TextEncoder().encode(JSON.stringify({ data: [row] })));
        return { ok: true, status: 200, headers: { get: () => null }, text: async () => body.toString(), json: async () => ({ data: [row] }), arrayBuffer: async () => body.buffer.slice(body.byteOffset, body.byteOffset + body.byteLength) };
      }
      requested.push(JSON.parse(String(init?.body ?? "{}")).path);
      // 文档目录里有 data.csv，工作区根没有
      if (String(init?.body ?? "").includes("nb1/probe/data.csv")) {
        const bytes = new TextEncoder().encode("a,1");
        return { ok: true, status: 200, headers: { get: () => null }, arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) };
      }
      const err = new TextEncoder().encode('{"code":404,"msg":"not found"}');
      return { ok: true, status: 200, headers: { get: () => null }, arrayBuffer: async () => err.buffer.slice(err.byteOffset, err.byteOffset + err.byteLength) };
    },
  });
  // 创建期可能已渲染过一次：只断言**本次扫描**产生的请求
  const marker = requested.length;
  host.scan();
  await host.flush();
  await waitForJob(host, 1);
  const during = requested.slice(marker).filter((path) => typeof path === "string");
  assert.ok(during.includes("data/nb1/probe/data.csv"), `必须尝试文档目录候选，实际：${JSON.stringify(during)}`);
  assert.equal(during[0], "data/nb1/probe/data.csv", `文档目录候选必须优先于工作区根，实际：${JSON.stringify(during)}`);
  const job = host.jobs.at(-1);
  assert.equal(job.options.resources?.length, 1);
  // VFS 路径必须是**公式里写的引用**（Typst 相对主文件目录解析），不是解析后的工作区路径。
  assert.equal(job.options.resources[0].path, "data.csv", "VFS 路径应为引用本身");
});

// ── 第三轮复核指出的"不变红"空档：三条必须能被变异打红的用例 ──────────────────

test("行为：有效导入字体通过 Worker 协议，无效历史字体不会破坏公式认领（E3-05）", async () => {
  const font=await readFile(new URL('../../public/fonts/InriaSerif-Regular.ttf',import.meta.url));
  const base64=font.toString('base64');
  const host = await createHost("block", true, false, {
    dataStore: { "fonts.json": { fonts: [
      { fileName: "Fixture.ttf", base64, family: "old alias" },
      { fileName: "Broken.ttf", base64:"AQIDBA==", family: "fake" },
      { fileName: "Fixture #2%.ttf", base64, family: "old alias" },
    ] } },
  });
  const { extraFonts, pluginName, trustedOrigin, assetBaseUrl } = host.compileServiceOptions;
  // The fake renderer does not validate initialization; the production protocol does.
  const absBaseUrl = new URL(assetBaseUrl, trustedOrigin).href;
  const checked = validateMainMessage({
    protocolVersion: 1, kind: "initialize", workerInstanceId: "font-fixture", generation: 1,
    engine: host.assetIdentity, assetBaseUrl: absBaseUrl,
    budgets: { maxSourceBytes: 262144, maxOutputBytes: 8388608, maxResources: 512,
      maxResourceBytes: 67108864, maxTotalResourceBytes: 134217728 },
    ...(extraFonts === undefined ? {} : { extraFonts }),
  }, { trustedOrigin, trustedPluginName: pluginName, assetBaseUrl: absBaseUrl });
  assert.equal(checked.ok, true, checked.detail);
  assert.equal(checked.message.extraFonts?.length, 2, "fonts must not be disabled to avoid initialization failure");
  assert.equal(host.dataWrites().filter(([file])=>file==='fonts.json').length,0,'preserve the broken file for explicit removal');
  const expectedBytes = Uint8Array.from(font);
  for (const entry of checked.message.extraFonts) {
    assert.deepEqual(new Uint8Array(entry.payload.bytes), expectedBytes);
    assert.equal(entry.sha256, createHash("sha256").update(expectedBytes).digest("hex"));
  }
  await waitForJob(host, 1);
  await settleJob(host, 0);
  assert.equal(host.shadow()?.firstElementChild?.tagName, "SVG");
});

test("E6-02: cold v3 boot, explicit global save, and cold v4 readback preserve document scope", async (t) => {
  const file = "presets.json";
  const docId = "preset-upgrade-doc";
  const formula = "globalterm + globalfactor + scopedterm + scopedfactor";
  const scoped = {
    scope: "document", target: { kind: "document", id: docId },
    preamble: "#let scopedterm = 5", macros: { scopedfactor: "7" },
  };
  const before = { preamble: "#let globalterm = 1", macros: { globalfactor: "2" } };
  const after = { preamble: "#let globalterm = 9", macros: { globalfactor: "3" } };
  const original = JSON.stringify({ version: 3, layers: { global: before }, scoped: [scoped] }, null, 2) + "\n";
  const boot = (stored) => createHost("block", false, false, {
    debug: true, docId, content: `\\t{${formula}}`, dataStore: { [file]: stored },
  });
  const observeActive = async (host, jobCount, global) => {
    await waitForJob(host, jobCount);
    const source = host.jobs[jobCount - 1].options.source;
    await settleJob(host, jobCount - 1);
    assert.equal(host.jobs.length, jobCount);
    assert.deepEqual(host.runtimeWindow.__typstNextSettings.state(), global);
    const { context, selected } = host.runtimeWindow.__typstNextPresets.contextOf(host.element);
    assert.equal(context.documentId, docId);
    assert.deepEqual(selected, [
      { scope: "global", target: null },
      { scope: scoped.scope, target: scoped.target },
    ]);
    const lines = source.split("\n");
    assert.deepEqual(lines.filter((line) => /^#let (globalterm|globalfactor|scopedterm|scopedfactor) = /.test(line)).sort(), [
      `#let globalfactor = ${global.macros.globalfactor}`, global.preamble,
      "#let scopedfactor = 7", scoped.preamble,
    ]);
    assert.ok(lines.includes(`$ ${formula} $`));
    return { source, context, selected };
  };

  const first = await boot(original);
  let persisted, savedInput;
  try {
    const originalInput = await observeActive(first, 1, before);
    assert.deepEqual(first.dataWrites(), [], "cold v3 boot must not write");
    assert.equal(await first.plugin.loadData(file), original);

    const result = await first.runtimeWindow.__typstNextSettings.savePresets(after.preamble, "globalfactor = 3");
    assert.equal(result.ok, true, result.reason);
    persisted = await first.plugin.loadData(file);
    assert.equal(typeof persisted, "string");
    assert.deepEqual(JSON.parse(persisted), { version: 4, layers: { global: after }, scoped: [scoped] });
    savedInput = await observeActive(first, 2, after);
    assert.notEqual(savedInput.source, originalInput.source);
    assert.deepEqual(first.dataWrites(), [[file, persisted]], "exactly one saveData write reached the fake store");
  } finally {
    first.plugin.onunload();
  }

  // Carry only the fake store's readback across the boundary, not its VM, DOM, or compile cache.
  const reopened = await boot(persisted);
  t.after(() => reopened.plugin.onunload());
  assert.notEqual(reopened.plugin, first.plugin);
  assert.deepEqual(await observeActive(reopened, 1, after), savedInput);
  assert.deepEqual(reopened.dataWrites(), [], "cold v4 boot must not write");
  assert.equal(await reopened.plugin.loadData(file), persisted);
});

test('global preset save keeps scoped mutations made after startup and refuses a stale global', async () => {
  const dataStore={'presets.json':{version:3,layers:{global:{preamble:'#let g = 1'}},scoped:[{scope:'document',target:{kind:'document',id:'docA'},preamble:'#let h = 1'}]}};
  const host=await createHost('block',false,false,{debug:true,dataStore});
  dataStore['presets.json'].scoped=[{scope:'document',target:{kind:'document',id:'docB'},preamble:'#let h = 8'}];
  const result=await host.runtimeWindow.__typstNextSettings.savePresets('#let g = 2','');
  assert.equal(result.ok,true);
  const written=JSON.parse(host.dataWrites().find(([name])=>name==='presets.json')[1]);
  assert.deepEqual(written.scoped,dataStore['presets.json'].scoped);
  const conflict=await createHost('block',false,false,{debug:true,dataStore});
  dataStore['presets.json'].layers.global.preamble='#let g = 3';
  assert.match((await conflict.runtimeWindow.__typstNextSettings.savePresets('#let g = 4','')).reason,/全局预设已在别处改变/);
  assert.deepEqual(conflict.dataWrites().filter(([name])=>name==='presets.json'),[]);
});

async function openFormulaScopedPresetDialog(host, formulaId) {
  const create=host.document.createElement.bind(host.document);
  host.document.createElement=tag=>{
    const node=create(tag);
    node.showModal=()=>{node.open=true;};
    node.focus=()=>{host.document.activeElement=node;};
    node.fire=type=>{for(const entry of node.listeners??[])if(entry.type===type)entry.listener({preventDefault(){}});};
    return node;
  };
  const menu=[];
  host.events.get('click-blockicon')({detail:{menu:{addItem:x=>menu.push(x)},blockElements:[host.element]}});
  const entry=menu.find(x=>String(x.label).includes('编辑作用域预设'));
  assert.ok(entry);
  entry.click();
  await host.flush();
  const modal=host.document.body.querySelector('[data-scoped-preset-dialog]');
  assert.ok(modal?.open);
  const q=e=>modal.querySelector(e);
  const select=q('[data-scoped-preset-scope]');
  assert.deepEqual(select.children.map(e=>e.value),['notebook','document','formula']);
  select.value='formula';select.fire('change');
  assert.equal(q('[data-scoped-preset-target]').textContent,formulaId);
  return {modal,q,save:q('[data-scoped-preset-action="save"]')};
}

test('formula scoped preset menu saves and resets only the selected host-bound slice', async () => {
  const docId='20261130012300-doc1111', formulaId='20261130012300-math111', bookId='20261130012300-book111';
  const dataStore={'presets.json':{version:4,layers:{global:{macros:{Value:'1'},processor:'my-processor'}}}};
  const host=await createHost('block',false,false,{debug:true,docId,dataStore,fetch:async url=>{
    if(url==='/api/query/sql')return new Response(JSON.stringify({code:0,data:[{box:bookId,path:`/${docId}.sy`}]}));
    throw Error('unexpected URL');
  }});
  host.element.setAttribute('data-node-id',formulaId);
  const {modal,q,save}=await openFormulaScopedPresetDialog(host,formulaId);
  const macros=q('[data-scoped-preset-macros]');
  macros.value='Value = 9';save.fire('click');
  await host.flush();
  const writes=()=>host.dataWrites().filter(([name])=>name==='presets.json');
  assert.equal(writes().length,1);
  assert.match(q('[role="status"]').textContent,/已保存并回读/);
  assert.deepEqual(JSON.parse(writes()[0][1]).scoped,[{scope:'formula',target:{kind:'formula',id:formulaId},macros:{Value:'9'}}]);
  q('[data-scoped-preset-action="clear"]').fire('click');
  assert.equal(writes().length,1,'clear is draft-only');
  save.fire('click');
  await host.flush();
  assert.equal(writes().length,2);
  assert.match(q('[role="status"]').textContent,/已保存并回读/);
  assert.deepEqual(JSON.parse(writes()[1][1]),dataStore['presets.json']);
  q('[data-scoped-preset-action="close"]').fire('click');
  assert.equal(modal.isConnected,false);
});

test('a confirmed normalized reset is the basis of the next preset save', async () => {
  const host=await createHost('block',false,false,{debug:true,dataStore:{'presets.json':{version:3,layers:{global:{preamble:'#let g = 1'}}}}});
  const api=host.runtimeWindow.__typstNextSettings;
  assert.equal((await api.savePresets('  \n  ','')).ok,true);
  assert.equal(api.state().preamble,'');
  assert.equal((await api.savePresets('#let g = 9','')).ok,true);
  assert.equal(api.state().preamble,'#let g = 9');
});

test('preset host error or mismatched reread does not update runtime global state', async () => {
  for(const presetFault of ['receipt','readback']){
    const host=await createHost('block',false,false,{debug:true,presetFault,dataStore:{'presets.json':{version:3,layers:{global:{preamble:'#let g = 1'}}}}});
    const api=host.runtimeWindow.__typstNextSettings;
    const result=await api.savePresets('#let g = 9','');
    assert.equal(result.ok,false);
    assert.match(result.reason, presetFault==='receipt'?/宿主未确认保存/:/回读与保存内容不符/);
    assert.equal(api.state().preamble,'#let g = 1');
    assert.equal(host.dataWrites().filter(([name])=>name==='presets.json').length,1);
  }
});

for (const lane of ['global','scoped']) {
  for (const scenario of ['missing readback','present empty readback','missing first-save baseline']) {
    test(`${lane} preset save: ${scenario}`, async t => {
      const docId='20261130012300-doc1111', formulaId='20261130012300-math111', bookId='20261130012300-book111';
      const target={kind:'formula',id:formulaId};
      const draft={preamble:'#let preset-processor(eq) = box(eq)',processor:'preset-processor'};
      const payload=lane==='global' ? {version:4,layers:{global:draft}} :
        {version:4,layers:{},scoped:[{scope:'formula',target,...draft}]};
      const first=scenario==='missing first-save baseline';
      const missingReadback=scenario==='missing readback';
      const reads=[];
      let host;
      const writes=()=>host.dataWrites().filter(([name])=>name==='presets.json');
      host=await createHost('block',false,false,{
        debug:true,docId,content:'KaTeX control before warming',dataStore:first?{}:{'presets.json':payload},
        // This fault returns code:0 without updating the fake backing store.
        presetFault:missingReadback?'readback':undefined,
        privateRead:file=>{
          if(file!=='presets')return;
          const afterWrite=writes().length>0;
          reads.push(afterWrite?'readback':'baseline');
          if(afterWrite&&missingReadback) return new Response('{"code":404,"msg":"missing"}',{status:202});
        },
        fetch:async url=>{
          if(url==='/api/query/sql')return Response.json({code:0,data:[{box:bookId,path:`/${docId}.sy`}]});
          throw Error(`unexpected URL ${url}`);
        },
      });
      t.after(()=>host.plugin.onunload());
      host.element.setAttribute('data-node-id',formulaId);
      host.element.setAttribute('data-content','\\t{ x + 1 }');
      host.scan();
      await waitForJob(host,1);
      assert.equal(host.jobs[0].options.source.includes('=> preset-processor('),!first);
      await settleJob(host,0);
      const key=()=>host.element.getAttribute('data-render-typst');
      const active=()=>({state:host.runtimeWindow.__typstNextSettings.state(),
        context:host.runtimeWindow.__typstNextPresets.contextOf(host.element)});
      const before=active(), oldKey=key(), oldSvg=host.shadow().firstElementChild;
      const rerenderCount=host.rerenders.length;
      assert.ok(oldKey);
      assert.equal(oldSvg.tagName,'SVG');
      let status;
      if(lane==='global'){
        const setting=host.plugin.setting;
        const field=id=>{
          for(const {actionElement} of setting.items){
            const found=findInTree(actionElement,node=>node.id===id);
            if(found.length>0)return found[0];
          }
          return undefined;
        };
        // The same callback also replays render mode; skip that independent path.
        field('typst-mode-select').value='';
        field('typst-preset-preamble').value=first?'#let first-preset = 1':'';
        field('typst-preset-processor').value='';
        status=()=>host.notices.map(([message])=>message).join('\n');
        setting.confirm();
      }else{
        const {q,save}=await openFormulaScopedPresetDialog(host,formulaId);
        if(first)q('[data-scoped-preset-preamble]').value='#let first-preset = 1';
        else q('[data-scoped-preset-action="clear"]').fire('click');
        status=()=>q('[role="status"]').textContent;
        save.fire('click');
      }
      await host.flush();
      assert.equal(writes().length,1,'exactly one save attempt');
      assert.deepEqual(reads,lane==='global'?['baseline','readback']:['baseline','baseline','readback']);
      if(!first) assert.deepEqual(JSON.parse(writes()[0][1]),{version:4,layers:{}});
      if(missingReadback){
        assert.deepEqual({status:status(),
          active:active(),jobs:host.jobs.length,rerenders:host.rerenders.length},
        {status:lane==='global'?notifications.formatNotification(i18nModule.t('index.save-readback-differs-rendering-unchanged')):'回读不一致，当前渲染不变。',active:before,jobs:1,rerenders:rerenderCount});
        assert.equal(key(),oldKey);
        assert.equal(host.shadow().firstElementChild,oldSvg);
      }else{
        assert.match(status(),lane==='global'?/预设已保存/:/已保存并回读/);
        await waitForJob(host,2);
        const source=host.jobs[1].options.source;
        assert.doesNotMatch(source,/preset-processor/);
        assert.equal(source.includes('#let first-preset = 1'),first);
        await settleJob(host,1);
        assert.notEqual(key(),oldKey);
      }
    });
  }
}

test("行为：文档目录缺该文件时退回到工作区根（根回退必须被覆盖）", async () => {
  const requested = [];
  const host = await createHost("block", true, false, {
    debug: true,
    content: '\\traw{ #image("only-at-root.png") }',
    docId: "docSub2",
    fetch: async (url, init) => {
      if (String(url) === "/api/query/sql") {
        const row = { path: "/sub/doc.sy", box: "nb1" };
        return { ok: true, status: 200, headers: { get: () => null }, text: async () => "", json: async () => ({ data: [row] }) };
      }
      const body = JSON.parse(String(init?.body ?? "{}"));
      requested.push(body.path);
      // 文档目录里没有；工作区根有
      if (body.path === "data/only-at-root.png") {
        const bytes = new TextEncoder().encode("PNGDATA");
        return { ok: true, status: 200, headers: { get: () => null }, arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) };
      }
      // 文档目录候选：内核"文件不存在"也返回 200 + JSON 错误（历史回归点）
      const err = new TextEncoder().encode('{"code":404,"msg":"not found"}');
      return { ok: true, status: 200, headers: { get: () => null }, arrayBuffer: async () => err.buffer.slice(err.byteOffset, err.byteOffset + err.byteLength) };
    },
  });
  const marker = requested.length;
  host.scan();
  await host.flush();
  await waitForJob(host, 1);
  const during = requested.slice(marker);
  assert.ok(during.includes("data/nb1/sub/only-at-root.png"), `必须先试文档目录，实际：${JSON.stringify(during)}`);
  assert.ok(during.includes("data/only-at-root.png"), `必须退化到工作区根，实际：${JSON.stringify(during)}`);
  assert.equal(during.indexOf("data/nb1/sub/only-at-root.png") < during.indexOf("data/only-at-root.png"), true, "顺序必须文档目录优先");
  const job = host.jobs.at(-1);
  assert.equal(job.options.resources?.length, 1, "根命中后必须把资源带进 VFS");
  assert.equal(job.options.resources[0].path, "only-at-root.png");
});

test("行为：缺字检查使用已载入字体的真实字形，不相信旧覆盖字段", async () => {
  const font=await readFile(new URL('../../public/fonts/InriaSerif-Regular.ttf',import.meta.url));
  assert.equal(fontsTtf.readFontCoverage(font).codepoints.has(0xe9),true);
  assert.equal(fontsTtf.readFontCoverage(font).codepoints.has(0x9149),false);
  const host = await createHost("block", true, false, {
    debug: true,
    content: "\\traw{ x }",
    dataStore: {
      // 只含拉丁的索引：U+9149 不在任何随包字体里
      "font-coverage.json": undefined,
      "fonts.json": { fonts: [{ fileName: "CJK.ttf", family: "MyCJK", base64:font.toString('base64'),ranges:[[0x4e00,0x9fff]] }] },
    },
    fetch: async (url) => {
      if (String(url).includes("font-coverage.json")) {
        // 索引里只给"默认字体栈里的两个家族"覆盖拉丁；U+9149（酉）不被任何随包字体覆盖
        const text = JSON.stringify({
          version: 1,
          families: {
            "Libertinus Serif": { ranges: [[0x41, 0x5a], [0x61, 0x7a]] },
            "Noto Serif CJK SC": { ranges: [[0x41, 0x5a], [0x61, 0x7a]] },
          },
        });
        const bytes = new TextEncoder().encode(text);
        return { ok: true, status: 200, headers: { get: () => null }, text: async () => text, arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) };
      }
      throw new Error(`unexpected fetch ${String(url)}`);
    },
  });
  const fonts = host.runtimeWindow.__typstNextFonts;
  const checked = await fonts.check("Aé酉");
  assert.equal(checked.ok,true);
  assert.deepEqual(checked.missing, ["酉"], 'real imported coverage supplies é but cannot hide a missing 酉');
});

test("行为：不同文档的渲染键必须不同（作用域预设进键，避免跨文档串味）", async () => {
  const presets = {
    version: 3,
    layers: { global: { preamble: "#let g = 1", macros: {} } },
    scoped: [{ scope: "document", target: { kind: "document", id: "docA" }, preamble: "#let onlyA = 2" }],
  };
  const keyOf = async (docId) => {
    const host = await createHost("block", true, false, {
      debug: true,
      content: "\\traw{ same source }",
      dataStore: { "presets.json": presets },
      ...(docId === null ? {} : { docId }),
    });
    host.scan();
    await host.flush();
    await waitForJob(host, 1);
    const context = host.keyContexts.at(-1)?.context ?? {};
    return { key: host.jobs.at(-1) ? host.element.getAttribute("data-render-typst") : null, preamble: context.presetPreamble };
  };
  const a = await keyOf("docA");
  const b = await keyOf("docB");
  assert.match(String(a.preamble), /onlyA/, `docA 的键必须含文档层，实际：${JSON.stringify(a.preamble)}`);
  assert.doesNotMatch(String(b.preamble), /onlyA/, `docB 的键不能含 docA 的层（否则跨文档串味），实际：${JSON.stringify(b.preamble)}`);
  assert.notEqual(a.preamble, b.preamble, "两个文档的预设身份必须不同");
});

test('preset processor participates in the render key and scoped opt-out removes the compiled hook', async () => {
  const content='\\t{ x + 1 }';
  const check=async (globalProcessor,localProcessor)=>{
    const host=await createHost('block',true,false,{content,docId:'doc-processor',dataStore:{
      'presets.json':{version:4,layers:{global:{preamble:'#let decorate-eq(eq) = box(eq)',processor:globalProcessor}},
        scoped:[{scope:'document',target:{kind:'document',id:'doc-processor'},processor:localProcessor}]},
    }});
    await host.flush(); await waitForJob(host,1);
    return {key:host.keyContexts.at(-1).key,source:host.jobs.at(-1).options.source};
  };
  const [enabled,disabled,legacy]=await Promise.all([check('decorate-eq',undefined),check('decorate-eq',null),check(undefined,undefined)]);
  assert.match(enabled.source,/#show math\.equation: _processor-equation => decorate-eq\(_processor-equation\)/);
  assert.doesNotMatch(disabled.source,/_processor-equation/);
  assert.notEqual(disabled.key,enabled.key);
  assert.deepEqual(disabled,legacy);
});

test('render cache and injected program share only that formula’s transitive preset dependencies', async () => {
  const compileCase=async (content,base,unused)=>{
    const host=await createHost('block',true,false,{debug:true,content:`\\t{ ${content} }`,docId:'macroDoc',dataStore:{
      'presets.json':{version:3,layers:{global:{macros:{Main:'Child + 1',Child:'Base + 1',Base:'1',Unused:unused}}},
        scoped:[{scope:'document',target:{kind:'document',id:'macroDoc'},macros:{Base:base}}]},
    }});
    host.scan(); await host.flush(); await waitForJob(host,1);
    const {key,context}=host.keyContexts.findLast(x=>x.context.presetPreamble!==undefined);
    return {key,macros:[...context.presetMacros],source:host.jobs.at(-1).options.source};
  };
  const [a,b,c,plainA,plainB]=await Promise.all([
    compileCase('Main + 4','2','42'),compileCase('Main + 4','8','42'),compileCase('Main + 4','2','54'),
    compileCase('x + 4','2','42'),compileCase('x + 4','8','54'),
  ]);
  assert.deepEqual(a.macros,['Base=2','Child=Base + 1','Main=Child + 1']);
  assert.match(a.source,/#let Base = 2\n#let Child = Base \+ 1\n#let Main = Child \+ 1/);
  assert.notEqual(a.key,b.key);
  assert.deepEqual(a,c,'unreferenced macro changes neither program nor key');
  assert.deepEqual(plainA,plainB,'formula independent of all macros stays stable');
});

test("行为：笔记本层预设按 SQL 的 box 生效（notebookId 可达）", async () => {
  const presets = {
    version: 3,
    layers: { global: { preamble: "#let g = 1", macros: {} } },
    scoped: [{ scope: "notebook", target: { kind: "notebook", id: "nbX" }, preamble: "#let onlyNb = 2" }],
  };
  const renderWithBox = async (box) => {
    const host = await createHost("block", true, false, {
      debug: true,
      content: "\\traw{ nb }",
      docId: "docNb",
      dataStore: { "presets.json": presets },
      fetch: async (url) => {
        if (String(url) === "/api/query/sql") {
          const row = { path: "/docNb.sy", box };
          return { ok: true, status: 200, headers: { get: () => null }, text: async () => "", json: async () => ({ data: [row] }) };
        }
        throw new Error(`unexpected fetch ${String(url)}`);
      },
    });
    // 与生产路径同一个解析函数（事件处理器与调试钩子共用 resolve_doc_location）
    await host.runtimeWindow.__typstNextPresets.warm(host.element);
    host.scan();
    await host.flush();
    // 预热（SQL 解析文档位置）后会重扫一次：轮询直到源码体现作用域层或超时
    let source = "";
    for (let attempt = 0; attempt < 40; attempt += 1) {
      await new Promise((resolve) => setTimeout(resolve, 5));
      source = String(host.jobs.at(-1)?.options?.source ?? "");
      if (source.includes("onlyNb")) break;
    }
    return { source, context: host.runtimeWindow.__typstNextPresets.contextOf(host.element) };
  };

  const insideNb = await renderWithBox("nbX");
  assert.equal(insideNb.context.context.notebookId, "nbX", `context 必须带 notebookId，实际：${JSON.stringify(insideNb.context.context)}`);
  assert.match(insideNb.source, /onlyNb/, `笔记本层必须生效，实际源码：${JSON.stringify(insideNb.source.slice(0, 140))}`);

  const otherNb = await renderWithBox("nbY");
  assert.doesNotMatch(otherNb.source, /onlyNb/, "别的笔记本不能拿到 nbX 的笔记本层");
});

const lockedPackage = async (name,version,extras={}) => {
  const files=[{path:'lib.typ',base64:'I2xldCBtYXJrID0gMQ=='}];
  const sha256=await packagesIntegrity.computePackageDigest({name,version},files,
    async bytes=>createHash("sha256").update(bytes).digest("hex"));
  return {namespace:'preview',name,version,files,sha256,...extras};
};

test('worker only receives acknowledged digests from the validated startup snapshot; registry is not rewritten',async()=>{
  const global=await lockedPackage('safe-global','1.0.0');
  const scoped=await lockedPackage('private-scope','1.0.1',{documentId:'docA'});
  const malformedScope=await lockedPackage('malformed-scope','1.0.1',{documentId:null});
  const corrupt=await lockedPackage('corrupt','1.0.0',{sha256:'0'.repeat(64)});
  const legacy=await lockedPackage('legacy','1.0.0',{sha256:''});
  const duplicate=await lockedPackage('dup','1.0.0');
  const state={packages:[global,scoped,malformedScope,corrupt,legacy,duplicate,{...duplicate}]};
  const before=JSON.stringify(state);
  const host=await createHost('block',false,false,{debug:true,dataStore:{'packages.json':state}});
  assert.deepEqual(Array.from(host.compileServiceOptions.extraPackages, p=>[p.namespace,p.name,p.version]),[['preview','safe-global','1.0.0']]);
  assert.deepEqual(host.dataWrites().filter(([name])=>name==='packages.json'),[]);
  assert.equal(JSON.stringify(state),before);
  const ui=host.runtimeWindow.__typstNextPackages;
  const denied=await ui.uninstall('safe-global','1.0.0');
  assert.equal(denied.ok,false,'explicit writes would otherwise discard quarantined records');
  assert.deepEqual(host.dataWrites().filter(([name])=>name==='packages.json'),[]);
});

const boundRecord=async (binding,files)=>({ ...binding,digestVersion:2,files,
  sha256:await packagesIntegrity.computeBoundPackageDigest(binding,files,async bytes=>sha256Of(bytes)),
});

test('a private registry record with a lost owner cannot be injected as a global package',async t=>{
  const global=await lockedPackage('safe-global','1.0.0');
  const owner='20261129182053-file001';
  const fields={namespace:'preview',name:'private',version:'1.0.0',archiveSha256:'2'.repeat(64)};
  const locked=await boundRecord({...fields,documentId:owner},global.files);
  const {documentId,...orphan}=locked;
  const old=await lockedPackage('old-locked','1.0.0',{archiveSha256:'3'.repeat(64)});
  const state={packages:[global,orphan,old]};
  const host=await createHost('block',false,false,{docId:owner,debug:true,dataStore:{'packages.json':state}});
  t.after(()=>host.plugin.onunload());
  assert.deepEqual(Array.from(host.compileServiceOptions.extraPackages,p=>p.name),['safe-global']);
  assert.deepEqual(host.dataWrites().filter(([file])=>file==='packages.json'),[]);
  assert.match(host.notices.map(n=>String(n[0])).join('\n'),/无法确认 1 个旧包属于/);
  assert.deepEqual(state.packages,[global,orphan,old]);
});

for(const display of ['block','inline'])test(`same ${display} source uses the document-owned copy of one exact package`,async()=>{
  const docA='20261129182053-file001',docB='20261129182053-file002',docC='20261129182053-file003';
  const make=async(id,mark)=>{
    const files=[{path:'lib.typ',base64:Buffer.from(`#let mark = ${mark}`).toString('base64')}];
    return boundRecord({namespace:'preview',name:'samepkg',version:'1.0.0',archiveSha256:sha256Of(Buffer.from(mark)),...(id?{documentId:id}:{})},files);
  };
  const packages=await Promise.all([make(null,'30'),make(docA,'12'),make(docB,'25')]);
  const host=await createHost(display,false,true,{debug:true,views:3,docId:docA,content:'\\traw{#import "@preview/samepkg:1.0.0": mark\n#mark}',dataStore:{'packages.json':{packages}}});
  const views=host.views;
  for(const [i,view] of views.entries()){
    const owner=[docA,docB,docC][i];
    view.root.parentElement.setAttribute('data-doc-id',owner);
    view.protyle.block={rootID:owner};
  }
  const cycle=views.map((view,i)=>host.registryRenderFor(view.element,{rootID:[docA,docB,docC][i]}));
  await new Promise(setImmediate);
  // Existing scheduler may serialize jobs; settle each before checking the next.
  for(let i=0;i<3;i++){
    assert.ok(host.jobs[i],`job ${i} needs its own scope key and compile`);
    await settleJob(host,i);
  }
  assert.deepEqual(await Promise.all(cycle),[true,true,true]);
  const payload=job=>new TextDecoder().decode(job.serviceOptions.extraPackages[0].files[0].bytes);
  assert.deepEqual(host.jobs.map(payload).sort(),['#let mark = 12','#let mark = 25','#let mark = 30']);
  assert.equal(new Set(host.jobs.map(job=>job.options.source)).size,1);
  const cached=views.map(view=>host.registryRenderFor(view.element));
  assert.deepEqual(await Promise.all(cached),[true,true,true]);
  assert.equal(host.jobs.length,3);
  const old=views[0].element;
  const wrapper=views[0].root.parentElement;
  assert.equal(host.registry().isRendered(old),true);
  wrapper.removeAttribute('data-doc-id');
  assert.equal(host.registry().isRendered(old),false,'saved rootID cannot replace missing live ownership');
  assert.equal(host.runtimeWindow.__typstNextExport.read(old),null);
  wrapper.setAttribute('data-doc-id',docB);
  assert.equal(host.registry().isRendered(old),false,'old committed output is not valid for the new owner');
  assert.equal(host.runtimeWindow.__typstNextExport.read(old),null,'old committed output is not exportable');
  wrapper.setAttribute('data-doc-id',docA);
  old.setAttribute('data-content','\\traw{#import "@preview/samepkg:1.0.0": mark\n#(mark + 1)}');
  const late=host.registryRenderFor(old);
  await new Promise(setImmediate);
  assert.equal(payload(host.jobs[3]),'#let mark = 12');
  views[0].root.parentElement.setAttribute('data-doc-id',docB);
  await settleJob(host,3);
  assert.equal(await late,false,'an old owner cannot commit after the same node moved');
  host.plugin.onunload();
});

test("PNG download fences a held encode after a same-route render commits on the owned element", async (t) => {
  const docId = "20261204000000-pngtest";
  const packageSource = "#let mark = 7";
  const files = [{ path: "lib.typ", base64: Buffer.from(packageSource).toString("base64") }];
  const record = await boundRecord({ namespace: "preview", name: "png-fixture", version: "1.0.0",
    archiveSha256: sha256Of(Buffer.from(packageSource)), documentId: docId }, files);
  const source = (n) => `\\traw{#import "@preview/png-fixture:1.0.0": mark\n#(mark + ${n})}`;
  const objectUrls = new Map(), urlBlobs = [], anchors = [], downloads = [], encodes = [], svgs = [];
  const markup = (label) => `<svg viewBox="0 0 22 11" data-fixture="${label}"></svg>`;
  const host = await createHost("block", false, true, {
    debug: true, docId, content: source(1), dataStore: { "packages.json": { packages: [record] } },
    // These shims are lexical to this entry VM; rasterizePng and triggerDownload stay real.
    exportGlobals: {
      URL: class extends URL {
        static createObjectURL(blob) {
          const url = `blob:synthetic-png-fence-${urlBlobs.push(blob)}`;
          objectUrls.set(url, blob);
          return url;
        }
        static revokeObjectURL(url) { objectUrls.delete(url); }
      },
      Image: class {
        set src(url) {
          this.input = objectUrls.get(url);
          this.onload();
        }
      },
      XMLSerializer: class {
        serializeToString(node) { return markup(node.getAttribute("data-fixture")); }
      },
      getComputedStyle: () => ({ getPropertyValue: () => "" }),
    },
  });
  t.after(() => {
    for (const { callback } of encodes.splice(0)) callback(null);
    t.mock.restoreAll();
    host.plugin.onunload();
  });
  const { document, element } = host;
  const createElement = document.createElement;
  t.mock.method(document, "createElement", (tag) => {
    if (tag === "canvas") {
      let draw;
      return {
        getContext: (type) => {
          assert.equal(type, "2d");
          return { drawImage: (image, ...rect) => { draw = { input: image.input, rect }; } };
        },
        toBlob: (callback, type) => encodes.push({ callback, type, draw }),
      };
    }
    const node = createElement(tag);
    if (tag === "svg") {
      node.setAttribute("viewBox", "0 0 22 11");
      node.setAttribute("data-fixture", ["A", "B"][svgs.length]);
      svgs.push(node);
    }
    if (tag === "a") {
      anchors.push(node);
      node.click = () => {
        assert.equal(node.parentElement, document.body);
        downloads.push({ blob: objectUrls.get(node.href), fileName: node.download });
      };
    }
    return node;
  });

  const startRender = async (index) => {
    const committed = host.registryRenderFor(element, { rootID: docId });
    await new Promise(setImmediate); // let the real scheduler dispatch the deferred fake worker job
    assert.equal(host.jobs.length, index + 1);
    const job = host.jobs[index];
    assert.match(job.options.source, /#import "@preview\/png-fixture:1\.0\.0": mark/);
    assert.ok(job.options.source.includes(`#(mark + ${index + 1})`));
    return { job, committed };
  };
  const a = await startRender(0);
  const scopedPackages = a.job.serviceOptions.extraPackages;
  assert.deepEqual(Array.from(scopedPackages, (pkg) => [pkg.name, new TextDecoder().decode(pkg.files[0].bytes)]),
    [["png-fixture", packageSource]]);
  a.job.resolve(success);
  assert.equal(await a.committed, true);
  assert.equal(host.shadow().querySelector("svg"), svgs[0]);
  const keyA = element.getAttribute("data-render-typst");
  assert.ok(keyA);

  const api = host.runtimeWindow.__typstNextExport;
  const svgA = svgExport.buildExportSvg(markup("A"));
  assert.equal(api.read(element)?.svg, svgA);
  const fileNameA = svgExport.exportFileName(svgA, "png");
  const pngA = new Blob(["synthetic encoded A"], { type: "image/png" });
  const startDownloadA = async () => {
    // The explicit debug hook calls the production download_export_png in this same call.
    const pending = api.downloadPng(element);
    await Promise.resolve(); // fake Image loads synchronously; rasterizer resumes to hold toBlob
    assert.equal(encodes.length, 1, "must reach the real rasterizer's encode callback before changing source");
    const [encode] = encodes;
    assert.equal(encode.type, "image/png");
    assert.deepEqual(encode.draw.rect, [0, 0, 66, 33]);
    assert.equal(await encode.draw.input.text(), svgExport.buildExportSvg(svgA, { scale: 3 }));
    return { pending, encode };
  };
  const releaseA = () => encodes.shift().callback(pngA);

  const unchanged = await startDownloadA();
  releaseA();
  assert.deepEqual(await unchanged.pending, { ok: true, fileName: fileNameA, blob: pngA });
  assert.equal(anchors.length, 1);
  assert.equal(downloads.length, 1);
  assert.equal(downloads[0].blob, pngA, "fake sink receives the exact encoder Blob");
  assert.equal(downloads[0].fileName, fileNameA);
  assert.equal(anchors[0].parentElement, null);
  assert.equal(objectUrls.size, 0);

  // Install fresh render provenance through the renderer, not just by editing data-content.
  // Keep the element, document owner, and package route unchanged.
  const late = await startDownloadA();
  element.setAttribute("data-content", source(2));
  const b = await startRender(1);
  assert.equal(b.job.serviceOptions, a.job.serviceOptions, "B must use the same document package worker route");
  b.job.resolve(success);
  assert.equal(await b.committed, true);
  assert.equal(element.closest(".protyle")?.getAttribute("data-doc-id"), docId);
  assert.equal(host.registry().isRendered(element), true);
  const keyB = element.getAttribute("data-render-typst");
  assert.ok(keyB);
  assert.notEqual(keyB, keyA);
  const svgB = svgExport.buildExportSvg(markup("B"));
  assert.notEqual(svgs[1], svgs[0]);
  assert.equal(host.shadow().querySelector("svg"), svgs[1]);
  assert.equal(api.read(element)?.svg, svgB, "B is mounted and exportable; ownership did not go stale");
  assert.notEqual(svgExport.exportFileName(svgB, "png"), fileNameA);

  assert.deepEqual(encodes, [late.encode], "A's encode remains held until after B commits");
  releaseA();
  assert.deepEqual(await late.pending, { ok: false, reason: "png-unavailable" });
  assert.equal(anchors.length, 1, "late A must not create another fake download anchor");
  assert.equal(downloads.length, 1, "late A must not reach the fake sink");
  assert.deepEqual(urlBlobs.filter((blob) => blob.type === "image/png"), [pngA], "only the control got a PNG URL");
  assert.equal(objectUrls.size, 0);
  assert.deepEqual(host.dataWrites(), []);
});

test('portable document export keys and compile jobs use captured package owner instead of focused view',async()=>{
  const docA='20261129182053-file001',docB='20261129182053-file002';
  const files=[{path:'lib.typ',base64:Buffer.from('#let mark = 7').toString('base64')}];
  const record=await boundRecord({namespace:'preview',name:'samepkg',version:'1.0.0',archiveSha256:'a'.repeat(64),documentId:docA},files);
  let capturePlan;
  const host=await createHost('block',false,false,{docId:docB,captureExportPlan:plan=>{capturePlan=plan;},
    dataStore:{'packages.json':{packages:[record]}}});
  const check=new AbortController().signal;
  const entry={id:'a',display:'block',source:'\\traw{#import "@preview/samepkg:1.0.0": mark\n#mark}'};
  const make=async id=>(await capturePlan({snapshot:{docId:id},issues:[]},{},check)).prepare(entry,check);
  const a=await make(docA),b=await make(docB);
  assert.notEqual(a.key,b.key);
  await new Promise(setImmediate);
  for(let i=0;i<host.jobs.length;i++)await settleJob(host,i);
  const first=host.jobs.length;
  // A failed package still proves routing without coupling the fixture to SVG layout.
  for(const [i,plan] of [a,b].entries()){
    const done=assert.rejects(plan.render(check),error=>error.code==='compile');
    await new Promise(setImmediate);
    assert.ok(host.jobs[first+i]);
    await settleJob(host,first+i,{kind:'compile-error',outcome:{kind:'compile-error',diagnostics:[]}});
    await done;
  }
  assert.equal(host.jobs[first].serviceOptions.extraPackages[0].name,'samepkg');
  assert.equal(host.jobs[first+1].serviceOptions.extraPackages,undefined);
  host.plugin.onunload();
});

test('install refuses missing exact dependency, then bootstraps the locked pair and protects its child', async()=>{
  const parent=makePackageGz('parentpkg','1.0.0','#import "@preview/childpkg:2.0.0": value\n#let output = value');
  const child=makePackageGz('childpkg','2.0.0','#let value = 25');
  const sourceByName=new Map([['parent',parent],['child',child]]);
  const host=await createHost('block',false,false,{debug:true,fetch:async url=>{
    const archive=sourceByName.get(String(url).split('/').pop());
    if(!archive)throw Error('unexpected remote request');
    return new Response(archive);
  }});
  const api=host.runtimeWindow.__typstNextPackages;
  const parentInput={name:'parentpkg',version:'1.0.0',url:'https://example.test/parent',sha256:sha256Of(parent)};
  const childInput={name:'childpkg',version:'2.0.0',url:'https://example.test/child',sha256:sha256Of(child)};
  const saved=()=>host.dataWrites().filter(([name])=>name==='packages.json');
  assert.equal((await api.install(parentInput)).reason,'dependency-lock');
  assert.equal(saved().length,0);
  assert.equal((await api.install(childInput)).ok,true);
  assert.equal((await api.install(parentInput)).ok,true);
  assert.equal(saved().length,2);
  assert.match((await api.uninstall('childpkg','2.0.0')).detail,/仍有已锁定的包依赖此版本/);
  assert.equal(saved().length,2);
  const both=JSON.parse(JSON.stringify(saved()[1][1]));
  const cold=await createHost('block',false,false,{dataStore:{'packages.json':both}});
  assert.deepEqual(Array.from(cold.compileServiceOptions.extraPackages,x=>x.name),['childpkg','parentpkg']);
  const missingChild=await createHost('block',false,false,{dataStore:{'packages.json':{packages:both.packages.slice(1)}}});
  assert.equal(missingChild.compileServiceOptions.extraPackages,undefined);
});

test('private consumers prevent loss of their last exact dependency across registry changes and restart',async t=>{
  const owner='20261129182053-file001';
  const child=makePackageGz('childpkg','1.0.0','#let value = 25');
  const parent=makePackageGz('parentpkg','1.0.0','#import "@preview/childpkg:1.0.0": value');
  const inputs=new Map([['childpkg',child],['parentpkg',parent]]);
  const draft=await createHost('block',false,false,{debug:true,fetch:async url=>new Response(inputs.get(String(url).split('/').pop()))});
  t.after(()=>draft.plugin.onunload());
  const request=(name,documentId)=>({name,version:'1.0.0',url:`https://example.test/${name}`,sha256:sha256Of(inputs.get(name)),...(documentId?{documentId}:{})});
  const api=draft.runtimeWindow.__typstNextPackages;
  assert.equal((await api.install(request('childpkg'))).ok,true);
  assert.equal((await api.install(request('parentpkg',owner))).ok,true);
  const writes=host=>host.dataWrites().filter(([file])=>file==='packages.json');
  assert.equal(writes(draft).length,2);
  const blocked=await api.uninstall('childpkg','1.0.0');
  assert.match(blocked.detail,/缺少已锁定依赖：preview\/childpkg@1\.0\.0/);
  assert.equal(writes(draft).length,2);
  assert.equal((await api.install(request('childpkg',owner))).ok,true);
  assert.equal((await api.uninstall('childpkg','1.0.0')).ok,true,'private exact child keeps its own world closed');
  const disk=JSON.parse(JSON.stringify(writes(draft).at(-1)[1]));
  assert.ok(disk.packages.every(record=>record.digestVersion===2&&record.documentId===owner));
  const after=await createHost('block',false,false,{debug:true,dataStore:{'packages.json':disk}});
  t.after(()=>after.plugin.onunload());
  const reopened=after.runtimeWindow.__typstNextPackages;
  assert.equal((await reopened.uninstall('childpkg','1.0.0','preview',owner)).ok,false);
  assert.equal(writes(after).length,0);
  assert.equal((await reopened.uninstall('parentpkg','1.0.0','preview',owner)).ok,true);
  assert.equal((await reopened.uninstall('childpkg','1.0.0','preview',owner)).ok,true);
  assert.deepEqual(writes(after).at(-1)[1].packages,[]);
});

test('confirmed missing package registry enables first install even with a host cached empty string',async t=>{
  const gz=makePackageGz('first','1.0.0');
  const reads=[];let downloads=0;
  const host=await createHost('block',false,false,{debug:true,cachedPackageValue:'',
    observePrivateRead:(file,init)=>{if(file==='packages'){assert.equal(init.cache,'no-store');reads.push(file);}},
    fetch:async url=>{assert.equal(String(url),'https://example.test/first');downloads++;return new Response(gz);}});
  t.after(()=>host.plugin.onunload());
  const api=host.runtimeWindow.__typstNextPackages;
  const input={name:'first',version:'1.0.0',url:'https://example.test/first',sha256:sha256Of(gz)};
  assert.equal(reads.length,1);
  assert.equal((await api.install({...input,sha256:'0'.repeat(64)})).reason,'digest-mismatch');
  assert.equal(host.dataWrites().filter(([key])=>key==='packages.json').length,0);
  assert.equal((await api.install(input)).ok,true);
  assert.equal(downloads,2);assert.equal(reads.length,3);
  assert.equal(host.dataWrites().filter(([key])=>key==='packages.json').length,1);
});

test('unconfirmed registry cannot bootstrap from host cache or authorize overwrite',async t=>{
  const cached={packages:[await lockedPackage('stale','1.0.0')]};
  for(const [status,body] of [[200,'{"code":404,"msg":"looks missing but is file content"}'],[200,'{"packages":'],[200,'null'],
    [202,'{"code":-1,"msg":"unconfirmed"}'],[403,'{"code":403,"msg":"forbidden"}']]){
    const host=await createHost('block',false,false,{debug:true,cachedPackageValue:cached,
      privateRead:file=>file==='packages'?new Response(body,{status}):undefined});
    t.after(()=>host.plugin.onunload());
    assert.equal(host.compileServiceOptions.extraPackages,undefined);
    assert.equal((await host.runtimeWindow.__typstNextPackages.install({name:'new',version:'1.0.0',url:'https://example.test/new',sha256:'0'.repeat(64)})).reason,'registry-unverified');
    assert.equal(host.dataWrites().filter(([key])=>key==='packages.json').length,0);
  }
});

test('package writes use fresh storage and do not publish on stale state or a mismatched receipt',async()=>{
  const record=await lockedPackage('stable','1.0.0');
  const newRecord=await lockedPackage('elsewhere','2.0.0');
  const writes=host=>host.dataWrites().filter(([name])=>name==='packages.json');
  const dataStore={'packages.json':{packages:[record]}};
  const changed=await createHost('block',false,false,{debug:true,dataStore});
  dataStore['packages.json']={packages:[record,newRecord]};
  const failed=await changed.runtimeWindow.__typstNextPackages.uninstall('stable','1.0.0');
  assert.match(failed.detail,/包注册表已变化/);
  assert.deepEqual(writes(changed),[]);
  for(const packageFault of ['receipt','readback']){
    const verify=[];
    const h=await createHost('block',false,false,{debug:true,packageFault,dataStore:{'packages.json':{packages:[record]}},
      observePrivateRead:(file,init)=>{if(file==='packages'){assert.equal(init.cache,'no-store');verify.push(file);}}});
    const api=h.runtimeWindow.__typstNextPackages;
    const result=await api.uninstall('stable','1.0.0');
    assert.match(result.detail, packageFault==='receipt'?/write not acknowledged/:/包注册表回读不一致/);
    assert.deepEqual(api.installed(),['stable@1.0.0']);
    assert.equal(verify.length,packageFault==='receipt'?2:3); // includes authoritative startup read
    assert.equal(writes(h).length,1);
    const retry=await api.uninstall('stable','1.0.0');
    assert.equal(retry.ok,false);assert.equal(writes(h).length,1);
  }
});

const scopedPackageRemovalFixture=async()=>{
  const owner='20261129182053-file001';
  const files=[{path:'lib.typ',base64:Buffer.from('#let mark = 17').toString('base64')}];
  const record=await boundRecord({namespace:'preview',name:'retirepkg',version:'1.0.0',archiveSha256:'4'.repeat(64),documentId:owner},files);
  const source='\\traw{#import "@preview/retirepkg:1.0.0": mark\n#mark}';
  return {owner,record,source};
};

test('package settings uninstall verifies the scoped write and drops the package on the next plugin startup',async t=>{
  const {owner,record,source}=await scopedPackageRemovalFixture();
  const reads=[];
  const before=await createHost('block',false,true,{docId:owner,content:source,
    dataStore:{'packages.json':{packages:[record]}},observePrivateRead:(name,init)=>{
      if(name==='packages'){assert.equal(init.cache,'no-store');reads.push(name);}
    }});
  t.after(()=>before.plugin.onunload());
  const pending=before.registryRender({rootID:owner});
  await waitForJob(before,1);
  assert.equal(before.jobs[0].serviceOptions.extraPackages[0].name,'retirepkg');
  const settings=before.plugin.setting.items.find(item=>item.actionElement?.id==='typst-package-install').actionElement;
  const row=settings.querySelector('[data-package="retirepkg@1.0.0"]');
  assert.ok(row);assert.match(row.textContent,new RegExp(owner));
  clickIn(row,node=>node.tagName==='BUTTON'&&node.textContent==='卸载');
  await waitForScan(()=>settings.textContent.includes('已卸载；重新加载页面后生效'),'uninstall UI completion');
  assert.equal(settings.querySelector('[data-package="retirepkg@1.0.0"]'),null);
  const writes=before.dataWrites().filter(([name])=>name==='packages.json');
  assert.equal(writes.length,1);assert.equal(reads.length,3,'startup, pre-write and fresh post-write reads');
  assert.equal(JSON.stringify(writes[0][1]),'{"packages":[]}');
  before.plugin.onunload();
  await settleJob(before,0);
  assert.equal(await pending,false,'a late worker cannot re-claim the unloaded view');
  assert.equal(before.element.querySelector('[data-typst-preview]'),null);

  const after=await createHost('block',false,true,{docId:owner,content:source,dataStore:{'packages.json':writes[0][1]}});
  t.after(()=>after.plugin.onunload());
  const next=after.registryRender({rootID:owner});
  await waitForJob(after,1);
  assert.equal(after.jobs[0].serviceOptions.extraPackages,undefined);
  // The test host observes the real dispatch, not the WASM missing-package result.
  await settleJob(after,0);
  await next;
  assert.equal(after.dataWrites().filter(([name])=>name==='packages.json').length,0);
});

test('package settings uninstall rejects a missing readback for the last scoped package',async t=>{
  const {owner,record,source}=await scopedPackageRemovalFixture();
  let reads=0;
  const receipts=[];
  const host=await createHost('block',false,true,{debug:true,docId:owner,content:source,
    dataStore:{'packages.json':{packages:[record]}},packageFault:'readback',
    observePrivateRead:(file,init)=>{
      if(file==='packages'){assert.equal(init.cache,'no-store');reads++;}
    },
    // Startup and preflight use the present fixture. Only the first post-save read reports missing.
    privateRead:file=>file==='packages'&&reads===3&&receipts.length===1
      ? new Response('{"code":404,"msg":"missing"}',{status:202}) : undefined,
  });
  t.after(()=>host.plugin.onunload());
  const writes=()=>host.dataWrites().filter(([file])=>file==='packages.json');
  const saveData=host.plugin.saveData;
  host.plugin.saveData=async (file,state)=>{
    const receipt=await saveData(file,state);
    if(file==='packages.json')receipts.push({reads,code:receipt.code});
    return receipt;
  };
  assert.equal(reads,1,'one startup read');
  assert.deepEqual(writes(),[]);

  const spec=`${record.name}@${record.version}`;
  const settings=host.plugin.setting.items.find(item=>item.actionElement?.id==='typst-package-install').actionElement;
  const row=()=>settings.querySelector(`[data-package="${spec}"]`);
  const originalRow=row();
  assert.equal(originalRow?.textContent,`${record.namespace}/${spec} · 文档：${owner}`);
  const packages=host.runtimeWindow.__typstNextPackages;
  const checkPackageDispatch=job=>assert.deepEqual(job?.serviceOptions.extraPackages?.map(pkg=>({
    namespace:pkg.namespace,name:pkg.name,version:pkg.version,
    files:pkg.files.map(file=>({path:file.path,base64:Buffer.from(file.bytes).toString('base64')})),
  })),[{namespace:record.namespace,name:record.name,version:record.version,files:record.files}]);
  const render=host.registryRender({rootID:owner});
  await waitForJob(host,1);
  checkPackageDispatch(host.jobs[0]);
  await settleJob(host,0);
  assert.equal(await render,true);
  const mounted=host.shadow()?.querySelector('svg');
  assert.ok(mounted,'the owner has a mounted SVG before removal');

  for(const failure of [
    '包注册表回读不一致',
    '包列表含未确认条目，未覆盖原文件',
  ]){
    clickIn(row(),node=>node.tagName==='BUTTON'&&node.textContent==='卸载');
    await host.flush();
    assert.ok(settings.children.some(child=>child.textContent===`卸载失败：写入 packages.json 失败：${failure}`),settings.textContent);
    assert.equal(row(),originalRow);
    assert.equal(row().textContent,`${record.namespace}/${spec} · 文档：${owner}`);
    assert.deepEqual(packages.installed(),[spec]);
    assert.deepEqual(packages.visibleFor(owner).selection.visible,[{name:record.name,version:record.version,documentId:owner}]);
    assert.deepEqual(packages.visibleFor(null).selection.visible,[]);
    assert.deepEqual(receipts,[{reads:2,code:0}],'one code-0 save after preflight');
    assert.deepEqual(writes(),[['packages.json',{packages:[]}]]);
    assert.equal(reads,3,'startup, preflight, and readback only; retry cannot reach storage');
    assert.equal(host.shadow()?.querySelector('svg'),mounted);
    assert.equal(host.registry().isRendered(host.element),true);
    assert.equal(host.compileRequests.length,1,'neither removal attempt recompiles the view');
    assert.equal(host.jobs.length,1);
  }

  host.element.setAttribute('data-content',source.replace(/#mark}$/, '#(mark + 1)}'));
  const next=host.registryRender({rootID:owner});
  await waitForJob(host,2);
  checkPackageDispatch(host.jobs[1]);
  await settleJob(host,1);
  assert.equal(await next,true,'a fresh compile in the same startup still gets the exact scoped bytes');
});

test('global package removal does not remove same-spec scoped registrations',async()=>{
  const global=await lockedPackage('shared','1.0.0');
  const scoped={...global,documentId:'docA'};
  const alternate=await lockedPackage('shared','2.0.0');
  const host=await createHost('block',false,false,{debug:true,dataStore:{'packages.json':{packages:[global,scoped,alternate]}}});
  const result=await host.runtimeWindow.__typstNextPackages.uninstall('shared','1.0.0');
  assert.equal(result.ok,true);
  const writes=host.dataWrites().filter(([name])=>name==='packages.json');
  assert.equal(writes.length,1);
  assert.deepEqual(JSON.parse(JSON.stringify(writes[0][1])).packages,[scoped,alternate]);
});

test("作用域选择模型不等于 Worker 运行时可见性（E3-04）", async () => {
  const host = await createHost("block", false, false, {
    debug: true,
    dataStore: {
      "packages.json": {
        packages: [
          { namespace: "preview", name: "cetz", version: "1.0.0", files: [{ path: "lib.typ", base64: "AAAA" }] },
          { namespace: "preview", name: "cetz", version: "2.0.0", documentId: "docA", files: [{ path: "lib.typ", base64: "BBBB" }] },
        ],
      },
    },
  });
  const pkgs = host.runtimeWindow.__typstNextPackages;
  const forA = pkgs.visibleFor("docA");
  assert.equal(forA.selection.ok, true);
  assert.deepEqual(forA.selection.visible.map((r) => `${r.name}@${r.version}`), ["cetz@2.0.0"], "docA 必须用文档级版本");
  assert.match(forA.text, /被覆盖：cetz@1\.0\.0/);

  const forB = pkgs.visibleFor("docB");
  assert.deepEqual(forB.selection.visible.map((r) => `${r.name}@${r.version}`), ["cetz@1.0.0"], "docB 必须仍用全局版本（互不污染）");
});

test('code preview keeps document package worlds separate and refuses stale SVG and PNG',async t=>{
  const docA='20261129182053-file001',docB='20261129182053-file002';
  const make=async (documentId,mark)=>boundRecord({namespace:'preview',name:'codepkg',version:'1.0.0',archiveSha256:sha256Of(Buffer.from(mark)),documentId},
    [{path:'lib.typ',base64:Buffer.from(`#let mark = ${mark}`).toString('base64')}]);
  const packages=await Promise.all([make(docA,'12'),make(docB,'25')]);
  const host=await createHost('block',false,true,{debug:true,docId:docA,views:2,content:'a+b',dataStore:{'packages.json':{packages}}});
  t.after(()=>host.plugin.onunload());
  const setup=(i,id)=>{
    const {root,protyle}=host.views[i];
    root.parentElement.setAttribute('data-doc-id',id);
    protyle.block={rootID:id};
    host.scanView(i);
    const block=host.document.createElement('div');block.setAttribute('class','code-block');
    block.setAttribute('data-type','NodeCodeBlock');block.setAttribute('data-node-id',`20261129182053-code00${i}`);
    const lang=host.document.createElement('span');lang.setAttribute('class','protyle-action__language');lang.textContent='typst';
    const source=host.document.createElement('div');source.setAttribute('class','hljs');source.textContent='#import "@preview/codepkg:1.0.0": mark\n#mark';
    block.append(lang,source);root.append(block);
    return {root,block,lang,source};
  };
  const a=setup(0,docA),b=setup(1,docB);
  const selector='[data-typst-block-preview]';
  const toggle=view=>host.emitDocument('click',{target:view.lang});
  toggle(a);toggle(b);
  await new Promise(setImmediate);
  const jobOptions=job=>new TextDecoder().decode(job.serviceOptions.extraPackages[0].files[0].bytes);
  assert.equal(jobOptions(host.jobs[0]),'#let mark = 12');
  await settleJob(host,0);
  assert.deepEqual(host.jobs.map(jobOptions),['#let mark = 12','#let mark = 25']);
  assert.equal(host.jobs[0].options.source,host.jobs[1].options.source);
  assert.equal(a.block.querySelector(selector).shadowRoot.querySelector('svg').tagName,'SVG');
  a.root.parentElement.setAttribute('data-doc-id',docB);
  const api=host.runtimeWindow.__typstNextTypstBlock;
  assert.equal(api.exportSvg(a.block).reason,'no-preview');
  assert.equal((await api.exportPng(a.block)).reason,'png-unavailable');
  // Scope change causes refresh to join B's identical in-flight request, not A's output.
  host.document.mutations.push({type:'attributes',attributeName:'data-doc-id',target:a.root.parentElement});
  await host.flush();
  assert.equal(a.block.querySelector(selector).shadowRoot.querySelector('svg'),null);
  assert.equal(host.jobs.length,2);
  await settleJob(host,1);
  assert.equal(a.block.querySelector(selector).shadowRoot.querySelector('svg').tagName,'SVG');
  assert.equal(b.block.querySelector(selector).shadowRoot.querySelector('svg').tagName,'SVG');
  const late=api.render(a.block);await new Promise(setImmediate);
  assert.equal(jobOptions(host.jobs[2]),'#let mark = 25');
  toggle(a);await late;
  assert.equal(host.jobs[2].signal.aborted,true);
  assert.equal(a.block.querySelector(selector),null);
  assert.equal(b.block.querySelector(selector).shadowRoot.querySelector('svg').tagName,'SVG','cancel must not clear a sibling');
  host.destroyView(1);
  assert.equal(b.block.querySelector(selector),null);
});

test('Typst code blocks expose infrastructure errors and guard stale copy with an acknowledged clipboard result',async t=>{
  const copied=[];
  let resolveCopy,rejectCopy;
  const host=await createHost('block',false,false,{debug:true,navigator:{clipboard:{writeText(value){
    copied.push(value);return new Promise((resolve,reject)=>{resolveCopy=resolve;rejectCopy=reject;});
  }}}});
  t.after(()=>host.plugin.onunload());
  const {root}=host.views[0];
  const block=host.document.createElement('div');block.setAttribute('class','code-block');block.setAttribute('data-type','NodeCodeBlock');block.setAttribute('data-node-id','20261127114812-852w6ku');
  const lang=host.document.createElement('span');lang.setAttribute('class','protyle-action__language');lang.textContent='typst';
  const code=host.document.createElement('div');code.setAttribute('class','hljs');code.textContent='one';
  block.append(lang,code);root.append(block);host.scan();
  const copy=()=>{
    const menuItems=[];
    host.events.get('click-blockicon')({detail:{menu:{addItem:item=>menuItems.push(item)},blockElements:[block]}});
    return menuItems.find(x=>x.label.includes('复制 Typst 代码块源码')).click;
  };
  const stale=copy();code.textContent='two';stale();
  assert.deepEqual(copied,[]);assert.match(host.notices.at(-1)[0],/已变化/);
  copy()();assert.deepEqual(copied,['two']);assert.ok(!host.notices.some(x=>/已复制代码块/.test(x[0])));
  rejectCopy(new Error('clipboard denied'));await new Promise(setImmediate);
  assert.match(host.notices.at(-1)[0],/复制失败.*clipboard denied/);
  copy()();resolveCopy();await new Promise(setImmediate);
  assert.match(host.notices.at(-1)[0],/已复制代码块源码/);
  host.emitDocument('click',{target:lang});await waitForJob(host,1);
  host.jobs[0].reject(new Error('document spans 2 pages'));
  await new Promise(setImmediate);await host.flush();
  assert.match(host.diagnosticsPresented.at(-1).message,/document spans 2 pages/);
  assert.equal(host.runtimeWindow.__typstNextTypstBlock.exportSvg(block).reason,'no-preview');
  const detached=copy();block.remove();detached();assert.deepEqual(copied,['two','two']);
});

test("行为：typst 代码块的右键菜单只给代码块入口，且不碰数学菜单（E3-06）", async () => {
  const host = await createHost("block", false, false, { debug: true });
  const menuItems = [];
  const menu = { addItem: (item) => menuItems.push(item) };
  // 按真机 DOM 形状构造代码块
  const codeBlock = host.document.createElement("div");
  codeBlock.setAttribute("class", "code-block");
  codeBlock.setAttribute("data-type", "NodeCodeBlock");
  codeBlock.setAttribute("data-node-id", "20261127114812-852w6ku");
  const lang = host.document.createElement("span");
  lang.setAttribute("class", "protyle-action__language");
  lang.textContent = "typst";
  const code = host.document.createElement("div");
  code.setAttribute("class", "hljs");
  code.textContent = "#let hello = 1\n";
  codeBlock.append(lang, code);

  const emitMenu = (elements) => {
    const listener = host.events.get("click-blockicon");
    assert.equal(typeof listener, "function", "必须注册 click-blockicon 监听");
    listener({ detail: { menu, blockElements: elements } });
  };

  emitMenu([codeBlock]);
  const labels = menuItems.map((item) => item.label);
  assert.ok(labels.some((label) => /复制 Typst 代码块源码/.test(label)), `必须有复制源码项，实际：${JSON.stringify(labels)}`);
  assert.ok(labels.some((label) => /下载代码块 SVG/.test(label)), `必须有 SVG 导出项，实际：${JSON.stringify(labels)}`);
  assert.ok(labels.some((label) => /下载代码块 PNG/.test(label)), `必须有 PNG 导出项，实际：${JSON.stringify(labels)}`);

  // 非 typst 语言的代码块：不应出现该菜单项
  menuItems.length = 0;
  lang.textContent = "rust";
  emitMenu([codeBlock]);
  assert.equal(menuItems.filter((item) => /Typst 代码块/.test(item.label)).length, 0, "rust 代码块不能被当成 typst");

  // 数学块走原有菜单（这里只断言不会误加代码块项）
  menuItems.length = 0;
  emitMenu([host.element]);
  assert.equal(menuItems.filter((item) => /Typst 代码块/.test(item.label)).length, 0, "数学块不应出现代码块菜单项");
});

test('a pre-v2 scoped record that cannot be verified fails that document instead of falling back to the global version',async t=>{
  const docA='20261129182053-file001';
  const global=await lockedPackage('legacy','1.0.0');
  // Pre-v2 shape: an owner and content, but no archive lock or content digest.
  const legacy={namespace:'preview',name:'legacy',version:'1.0.0',documentId:docA,
    files:[{path:'lib.typ',base64:Buffer.from('#let mark = 9').toString('base64')}]};
  const host=await createHost('block',false,true,{debug:true,docId:docA,
    content:'\\traw{#import "@preview/legacy:1.0.0": mark}',
    dataStore:{'packages.json':{packages:[global,legacy]}}});
  t.after(()=>host.plugin.onunload());
  host.scan();
  await host.flush();
  // The global copy may stay loaded for the shared compiler, but this document's
  // route must fail closed: no compile is dispatched under the global package.
  assert.equal(host.jobs.length,0,'an unverifiable document scope must not compile with another scope\'s bytes');
  const shown=JSON.stringify(host.diagnosticsPresented);
  assert.match(shown,/unverifiable/i);
});


test("preset backup: export downloads the canonical presets document without writing", async (t) => {
  const stored = '{"version":4,"layers":{"global":{"preamble":"#let g = 1"}}}';
  const host = await createHost("block", false, false, { debug: true, dataStore: { "presets.json": stored } });
  t.after(() => host.plugin.onunload());
  const action = host.plugin.setting.items.find((item) => item.actionElement?.id === "typst-preset-backup").actionElement;
  const buttons = findInTree(action, (node) => node.tagName === "BUTTON");
  const exportButton = buttons.find((node) => node.getAttribute("data-preset-backup") === "export");
  const downloads = [];
  const document = host.document;
  const createElement = document.createElement;
  t.mock.method(document, "createElement", (tag) => {
    const node = createElement(tag);
    if (tag === "a") node.click = () => downloads.push({ href: node.href, name: node.download });
    return node;
  });
  exportButton.listeners.find((row) => row.type === "click").listener();
  await host.flush();
  assert.equal(downloads.length, 1, "exactly one download is requested");
  assert.match(downloads[0].name, /^presets-backup-.*\.json$/);
  assert.equal(host.dataWrites().filter(([key]) => key === "presets.json").length, 0, "export never writes");
  const status = findInTree(action, (node) => node.getAttribute("role") === "status")[0];
  assert.match(status.textContent, /已请求下载备份/);
});

test("preset backup: a refused restore reports the reason and leaves presets untouched", async (t) => {
  const stored = '{"version":4,"layers":{"global":{"preamble":"#let g = 1"}}}';
  const host = await createHost("block", false, false, { debug: true, dataStore: { "presets.json": stored } });
  t.after(() => host.plugin.onunload());
  const action = host.plugin.setting.items.find((item) => item.actionElement?.id === "typst-preset-backup").actionElement;
  const input = findInTree(action, (node) => node.getAttribute("data-preset-backup-file") === "1")[0];
  const file = (text) => ({ name: "backup.json", async arrayBuffer() { return new TextEncoder().encode(text).buffer; } });
  for (const [text, pattern] of [
    ['{"version":4,"layers":{}}', /没有任何预设层|no preset layers/],
    ["not json", /不是有效的 JSON/],
    ['{"version":99,"layers":{}}', /版本或结构不受支持/],
  ]) {
    input.files = [file(text)];
    input.listeners.find((row) => row.type === "change").listener();
    await host.flush();
    assert.equal(host.dataWrites().filter(([key]) => key === "presets.json").length, 0, `no write for ${text}`);
    const status = findInTree(action, (node) => node.getAttribute("role") === "status")[0];
    assert.match(status.textContent, pattern);
  }
});

test("preset backup: a valid restore writes, reads back and updates the visible fields", async (t) => {
  const stored = '{"version":4,"layers":{"global":{"preamble":"#let g = 1"}}}';
  const host = await createHost("block", false, false, { debug: true, dataStore: { "presets.json": stored } });
  t.after(() => host.plugin.onunload());
  const action = host.plugin.setting.items.find((item) => item.actionElement?.id === "typst-preset-backup").actionElement;
  const input = findInTree(action, (node) => node.getAttribute("data-preset-backup-file") === "1")[0];
  const backup = '{"version":4,"layers":{"global":{"preamble":"#let restored = 2","macros":{"m":"7"}}}}';
  input.files = [{ name: "backup.json", async arrayBuffer() { return new TextEncoder().encode(backup).buffer; } }];
  input.listeners.find((row) => row.type === "change").listener();
  await host.flush();
  assert.equal(host.dataWrites().filter(([key]) => key === "presets.json").length, 1, "a restore writes once");
  const field = (id) => host.plugin.setting.items.find((item) => item.actionElement?.id === id).actionElement;
  assert.equal(field("typst-preset-preamble").value, "#let restored = 2", "the visible form follows the restored state");
  assert.equal(field("typst-preset-macros").value, "m = 7");
  const status = findInTree(action, (node) => node.getAttribute("role") === "status")[0];
  assert.match(status.textContent, /已恢复 1 个作用域/);
});


test("empty Typst math renders the placeholder without scheduling a worker compile", async (t) => {
  for (const display of ["block", "inline"]) {
    const host = await createHost(display, false, false, { content: "\\t{}" });
    t.after(() => host.plugin.onunload());
    await host.flush();
    await host.tick();
    assert.equal(host.jobs.length, 0, `${display}: empty source must not compile`);
    const output = host.shadow()?.firstElementChild;
    assert.equal(output?.getAttribute("data-typst-empty-formula"), "1", `${display}: placeholder is mounted`);
    assert.equal(host.element.getAttribute("data-typst-empty-output"), "1");
    assert.equal(host.element.getAttribute("data-typst-katex-fallback"), null);
    host.plugin.onunload();
  }
});

test("a trailing newline after the t-wrapper still renders (Shift+Enter then finish)", async (t) => {
  const host = await createHost("block", false, false, { content: "\\t{x}\n\n" });
  t.after(() => host.plugin.onunload());
  await host.flush();
  assert.equal(host.jobs.length, 1, "the wrapper must still be recognised after trailing whitespace");
  host.jobs[0].resolve(success);
  await host.jobs[0].promise;
  await host.flush();
  assert.equal(host.shadow().firstElementChild.tagName, "SVG");
  host.plugin.onunload();
});

test("registry empty page info keeps the claim and does not write an empty KaTeX holder", async (t) => {
  const host = await createHost("block", false, true);
  t.after(() => host.plugin.onunload());
  await host.flush();
  const pending = host.registryRender();
  await host.tick();
  assert.equal(host.jobs.length, 1);
  host.jobs[0].reject(new TypstCompileServiceError("invalid-page-info", "renderer page info must expose finite positive point sizes"));
  await host.jobs[0].promise.catch(() => undefined);
  assert.equal(await pending, true, "registry paints instead of declining into KaTeX");
  await host.flush();
  assert.equal(host.element.querySelector(".katex"), null);
  assert.equal(host.element.getAttribute("data-typst-katex-fallback"), null);
  assert.equal(host.shadow()?.firstElementChild?.getAttribute("data-typst-empty-formula"), "1");
  const key = host.element.getAttribute("data-render-typst");
  host.element.setAttribute("data-content", "\\t{x}");
  host.document.mutations.push({ type: "attributes", target: host.element });
  await host.flush();
  await host.tick();
  assert.equal(host.jobs.length, 1, "same rendering key must reuse the negative cache");
  assert.equal(host.element.getAttribute("data-render-typst"), key);
  host.plugin.onunload();
});

test("registry keeps last-good for an unclosed source while editing instead of falling back to KaTeX", async (t) => {
  const host = await createHost("block", false, true);
  t.after(() => host.plugin.onunload());
  await host.flush();
  const first = host.registryRender();
  await host.tick();
  host.jobs[0].resolve(success);
  assert.equal(await first, true);
  await host.flush();
  assert.equal(host.shadow().firstElementChild.tagName, "SVG");
  const key = host.element.getAttribute("data-render-typst");

  host.element.setAttribute("data-editing", "true");
  host.element.setAttribute("data-content", "\\t{");
  const partial = host.registryRender();
  assert.equal(await partial, true, "a claimed formula must not decline into KaTeX for a half-open source");
  await host.flush();
  assert.equal(host.element.querySelector(".katex"), null);
  assert.equal(host.element.getAttribute("data-typst-katex-fallback"), null);
  assert.equal(host.shadow().firstElementChild.tagName, "SVG");
  assert.equal(host.element.getAttribute("data-render-typst"), key, "the last-good key is retained");
  host.plugin.onunload();
});

test("ghost restores the last-good SVG after a host repaint even when a new key is in flight", async (t) => {
  const host = await createHost("block", false, true);
  t.after(() => host.plugin.onunload());
  await host.flush();
  const first = host.registryRender();
  await host.tick();
  host.jobs[0].resolve(success);
  await first;
  await host.flush();
  const lastGood = host.shadow().firstElementChild;

  host.element.setAttribute("data-editing", "true");
  host.element.setAttribute("data-content", "\\t{y}");
  const next = host.registryRender();
  await host.tick();
  assert.equal(host.jobs.length, 2, "live rendering starts a new compile");

  const parent = host.element.firstElementChild;
  const removed = parent.firstElementChild;
  const katex = host.document.createElement("span");
  katex.setAttribute("class", "katex");
  parent.replaceChildren(katex);
  host.document.mutations.push({ type: "childList", target: parent, addedNodes: [katex], removedNodes: [removed] });
  await host.flush();
  assert.equal(host.shadow()?.firstElementChild?.tagName, "SVG", "last-good is restored from its own key");
  assert.equal(host.shadow()?.firstElementChild?.outerHTML, lastGood.outerHTML);

  host.jobs[1].resolve(compileError);
  await next;
  await host.flush();
  assert.equal(host.element.getAttribute("data-typst-ghost"), "1");
  assert.equal(host.shadow().firstElementChild.tagName, "SVG");
  host.plugin.onunload();
});

test("warning-only last-good removed by a host repaint falls back to a placeholder, never blank", async (t) => {
  const host = await createHost("block", false, true);
  t.after(() => host.plugin.onunload());
  await host.flush();
  const first = host.registryRender();
  await host.tick();
  host.jobs[0].resolve({ ...success, diagnostics: [{ severity: "warning", message: "warn only" }] });
  await first;
  await host.flush();

  host.element.setAttribute("data-editing", "true");
  host.element.setAttribute("data-content", "\\t{y}");
  // Host repaint removes the warning-only SVG before the new compile rejects with empty output.
  const parent = host.element.firstElementChild;
  const removed = parent.firstElementChild;
  const katex = host.document.createElement("span");
  katex.setAttribute("class", "katex");
  parent.replaceChildren(katex);
  host.document.mutations.push({ type: "childList", target: parent, addedNodes: [katex], removedNodes: [removed] });
  const pending = host.registryRender();
  await host.tick();
  host.jobs[1].reject(new TypstCompileServiceError("invalid-page-info", "renderer page info must expose positive point sizes"));
  await host.jobs[1].promise.catch(() => undefined);
  assert.equal(await pending, true);
  await host.flush();
  assert.equal(host.element.querySelector(".katex"), null);
  assert.equal(host.shadow()?.firstElementChild?.tagName?.toLowerCase(), "svg", "cached warning SVG is remounted");
  assert.equal(host.element.getAttribute("data-typst-ghost"), "1", "warning-only last-good still ghosts");
  host.plugin.onunload();
});

test("empty output with last-good is not locked by the empty-output negative cache", async (t) => {
  const host = await createHost("block", false, true);
  t.after(() => host.plugin.onunload());
  await host.flush();
  const first = host.registryRender();
  await host.tick();
  host.jobs[0].resolve(success);
  await first;
  await host.flush();
  const goodKey = host.element.getAttribute("data-render-typst");

  host.element.setAttribute("data-editing", "true");
  host.element.setAttribute("data-content", "\\t{y}");
  const emptyPending = host.registryRender();
  await host.tick();
  host.jobs[1].reject(new TypstCompileServiceError("invalid-page-info", "renderer page info must expose finite positive point sizes"));
  await host.jobs[1].promise.catch(() => undefined);
  assert.equal(await emptyPending, true);
  await host.flush();
  assert.equal(host.element.getAttribute("data-typst-ghost"), "1");
  assert.equal(host.element.getAttribute("data-typst-empty-output"), null, "old SVG must not be cached as empty output");

  host.element.removeAttribute("data-editing");
  host.document.mutations.push({ type: "attributes", target: host.element, attributeName: "data-editing" });
  await host.flush();
  await waitForJob(host, 2 + 1, 60);
  assert.ok(host.jobs.length >= 3, "closing the editor retries the final source");
  host.plugin.onunload();
});

test("registry multipage presentation failure shows a diagnostic instead of an empty KaTeX holder", async (t) => {
  const host = await createHost("block", false, true);
  t.after(() => host.plugin.onunload());
  await host.flush();
  const pending = host.registryRender();
  await host.tick();
  assert.equal(host.jobs.length, 1);
  host.jobs[0].reject(new TypstCompileServiceError("unsupported-multipage", "document spans 2 pages; preview renders single page only"));
  await host.jobs[0].promise.catch(() => undefined);
  assert.equal(await pending, true);
  await host.flush();
  assert.equal(host.element.querySelector(".katex"), null);
  assert.equal(host.element.getAttribute("data-typst-katex-fallback"), null);
  const output = host.shadow()?.firstElementChild;
  assert.ok(output?.getAttribute("data-typst-diagnostic"), "the reason must be visible");
  host.plugin.onunload();
});

test("invalid page info keeps a placeholder instead of falling back to an empty KaTeX holder", async (t) => {
  const host = await createHost("block");
  t.after(() => host.plugin.onunload());
  await host.flush();
  assert.equal(host.jobs.length, 1);
  host.jobs[0].reject(new TypstCompileServiceError("invalid-page-info", "renderer page info must expose finite positive point sizes"));
  await assert.rejects(host.jobs[0].promise, /page info/);
  await host.flush();
  assert.equal(host.element.getAttribute("data-typst-katex-fallback"), null, "empty output must not trigger KaTeX fallback");
  assert.notEqual(host.element.getAttribute("data-render-typst"), null, "the claim survives so the node is not blank");
  assert.equal(host.shadow()?.firstElementChild?.getAttribute("data-typst-empty-formula"), "1");

  // Same source: the negative result is reused, not retried forever.
  host.element.setAttribute("data-content", "\\t{x}");
  host.document.mutations.push({ type: "attributes", target: host.element });
  await host.flush();
  await host.tick();
  assert.equal(host.jobs.length, 1, "same key must not recompile the known-empty output");

  // A different source still gets a fresh attempt.
  host.element.setAttribute("data-content", "\\t{y}");
  host.document.mutations.push({ type: "attributes", target: host.element });
  await host.flush();
  await waitForJob(host, 2);
  assert.equal(host.jobs.length, 2);
  host.jobs[1].resolve(success);
  await host.jobs[1].promise;
  await host.flush();
  assert.equal(host.shadow().firstElementChild.tagName, "SVG");
  host.plugin.onunload();
});

test("editing renders live: success replaces the preview immediately without waiting for close", async (t) => {
  const host = await createHost("block");
  t.after(() => host.plugin.onunload());
  await host.flush();
  host.jobs[0].resolve(success);
  await host.jobs[0].promise;
  await host.flush();
  assert.equal(host.shadow().firstElementChild.tagName, "SVG");

  host.element.setAttribute("data-editing", "true");
  host.element.setAttribute("data-content", "\\t{y}");
  host.document.mutations.push({ type: "attributes", target: host.element, attributeName: "data-editing" });
  host.document.mutations.push({ type: "attributes", target: host.element, attributeName: "data-content" });
  await host.flush();
  await host.tick();
  assert.equal(host.jobs.length, 2, "editing must start a new render");
  host.jobs[1].resolve(success);
  await host.jobs[1].promise;
  await host.flush();
  assert.equal(host.shadow().firstElementChild.tagName, "SVG", "the new success is shown while still editing");
  assert.equal(host.element.getAttribute("data-typst-ghost"), null);
  host.plugin.onunload();
});

test("default policy is ghost: an editing compile error greys last-good and never blanks the block", async (t) => {
  const host = await createHost("block");
  t.after(() => host.plugin.onunload());
  await host.flush();
  host.jobs[0].resolve(success);
  await host.jobs[0].promise;
  await host.flush();
  assert.equal(host.shadow().firstElementChild.tagName, "SVG");

  host.element.setAttribute("data-editing", "true");
  host.element.setAttribute("data-content", "\\t{y}");
  host.document.mutations.push({ type: "attributes", target: host.element, attributeName: "data-content" });
  await host.flush();
  await host.tick();
  assert.equal(host.jobs.length, 2, "editing must compile live");
  host.jobs[1].resolve(compileError);
  await host.jobs[1].promise;
  await host.flush();

  assert.equal(host.element.getAttribute("data-typst-ghost"), "1", "failure while editing uses grey last-good");
  assert.equal(host.shadow()?.firstElementChild?.tagName, "SVG", "the last good SVG is not replaced by an empty holder");
  assert.equal(host.element.getAttribute("data-typst-katex-fallback"), null);

  host.element.removeAttribute("data-editing");
  host.document.mutations.push({ type: "attributes", target: host.element, attributeName: "data-editing" });
  await host.flush();
  await waitForJob(host, 3, 40);
  host.jobs[2].resolve(compileError);
  await host.jobs[2].promise;
  await host.flush();
  assert.equal(host.element.getAttribute("data-typst-ghost"), null, "after close the final error is visible");
  const finalOutput = host.shadow()?.firstElementChild;
  assert.ok(finalOutput?.getAttribute("data-typst-diagnostic"), "a visible diagnostic remains after close");
  host.plugin.onunload();
});

test("ghost policy keeps the last good SVG while editing and presents the error after close", async (t) => {
  const host = await createHost("block", false, false, {
    dataStore: { "settings.json": { editor: { renderFailure: "ghost" } } },
  });
  t.after(() => host.plugin.onunload());
  await host.flush();
  host.jobs[0].resolve(success);
  await host.jobs[0].promise;
  await host.flush();
  const lastGood = host.shadow().firstElementChild;
  assert.equal(lastGood.tagName, "SVG");

  // 新的源开始编译后编辑器才打开：失败必须保留 last-good 并置灰，而不是挂诊断。
  host.element.setAttribute("data-content", "\\t{y}");
  host.document.mutations.push({ type: "attributes", target: host.element, attributeName: "data-content" });
  await host.flush();
  await waitForJob(host, 2);
  host.element.setAttribute("data-editing", "true");
  host.document.mutations.push({ type: "attributes", target: host.element, attributeName: "data-editing" });
  await host.flush();
  host.jobs[1].resolve(compileError);
  await host.jobs[1].promise;
  await host.flush();
  assert.equal(host.element.getAttribute("data-typst-ghost"), "1", "last-good is marked as ghost");
  assert.equal(host.shadow().firstElementChild, lastGood, "the previous SVG is kept");
  assert.equal(host.shadow().querySelector("[data-typst-diagnostic]"), null, "no diagnostic panel replaces the formula");
  assert.equal(host.element.getAttribute("data-typst-katex-fallback"), null, "ghost never falls back to KaTeX");

  // 关闭编辑器：清余辉、重扫最终源，错误按 immediate 呈现。
  host.element.removeAttribute("data-editing");
  host.document.mutations.push({ type: "attributes", target: host.element, attributeName: "data-editing" });
  await host.flush();
  await waitForJob(host, 3, 60);
  host.jobs[2].resolve(compileError);
  await host.jobs[2].promise;
  await host.flush();
  assert.equal(host.element.getAttribute("data-typst-ghost"), null, "closing the editor clears the ghost mark");
  assert.equal(host.shadow().querySelectorAll("[data-typst-diagnostic]").at(-1)?.getAttribute("data-typst-diagnostic"), "compile-error");
  host.plugin.onunload();
});

test("ghost policy without a last good rendering presents the error immediately", async (t) => {
  const host = await createHost("block", false, false, {
    dataStore: { "settings.json": { editor: { renderFailure: "ghost" } } },
  });
  t.after(() => host.plugin.onunload());
  await host.flush();
  host.jobs[0].resolve(compileError);
  await host.jobs[0].promise;
  await host.flush();
  assert.equal(host.element.getAttribute("data-typst-ghost"), null, "there is nothing to keep grey");
  assert.equal(host.shadow().querySelectorAll("[data-typst-diagnostic]").at(-1)?.getAttribute("data-typst-diagnostic"), "compile-error");
  host.plugin.onunload();
});

test("fallback policy does not mask explicit Typst errors behind KaTeX parse errors", async (t) => {
  const host = await createHost("block", false, false, {
    dataStore: { "settings.json": { editor: { renderFailure: "fallback" } } },
  });
  t.after(() => host.plugin.onunload());
  await host.flush();
  assert.equal(host.jobs.length, 1);
  // 默认内容是 `\t{x}`，属于显式 Typst：KaTeX 无法解析，回退只会掩盖真实诊断。
  host.jobs[0].resolve(compileError);
  await host.jobs[0].promise;
  await host.flush();
  assert.equal(host.element.getAttribute("data-typst-katex-fallback"), null, "explicit Typst keeps its diagnostic");
  assert.equal(host.shadow().querySelectorAll("[data-typst-diagnostic]").at(-1)?.getAttribute("data-typst-diagnostic"), "compile-error");
  host.plugin.onunload();
});

test("fallback policy still falls back for non-explicit sources that may be LaTeX", async (t) => {
  const host = await createHost("block", false, false, {
    content: "\\frac{1}{2}", mode: "typst-first",
    dataStore: { "settings.json": { editor: { renderFailure: "fallback" } } },
  });
  t.after(() => host.plugin.onunload());
  await host.flush();
  assert.equal(host.jobs.length, 1);
  host.jobs[0].resolve(compileError);
  await host.jobs[0].promise;
  await host.flush();
  assert.equal(host.element.getAttribute("data-typst-katex-fallback"), "1");
  assert.equal(host.rerenders.length, 1);
  host.plugin.onunload();
});

test("native syntax check compiles the uncommitted draft and drops aborted work", async () => {
  const host = await createHost("block", false, false, { content: "a+b" });
  try {
    const check = host.editor.options.assistance.validate;
    const controller = new AbortController();
    const pending = check(host.element, "𝛼 + missing", controller.signal);
    await waitForJob(host);
    const source = host.jobs[0].options.source;
    assert.ok(source.includes("𝛼 + missing"));
    const lines = source.slice(0, source.indexOf("missing")).split("\n");
    const row = lines.length - 1, col = Array.from(lines.at(-1)).length;
    await settleJob(host, 0, { kind: "compile-error", outcome: {
      status: "compile-error", errorCount: 1, diagnostics: [{
        severity:"error", message:"unknown variable: missing", path:"/project/.jobs/job-0.typ",
        package:null, range:`${row}:${col}-${row}:${col + 7}`,
      }],
    }});
    assert.equal((await pending)[0].userRange, "1:5-1:12");
    const superseded = check(host.element, "other", controller.signal);
    controller.abort();
    assert.equal(await superseded, null);
    assert.equal(host.jobs.length, 1);
    assert.equal(host.element.getAttribute("data-content"), "a+b");
  } finally { host.plugin.onunload(); }
});

for (const phase of ["fonts", "packages", "settings.json", "presets.json"]) {
  test("unloading during startup cancels registration at " + phase, async () => {
    let plugin, interrupted = false;
    const interrupt = name => {
      if (phase !== name) return;
      interrupted = true;
      plugin.onunload();
    };
    const host = await createHost("block", false, true, {
      emptyView: true, beforeLoad: value => { plugin = value; },
      observePrivateRead: interrupt, observeLoadData: interrupt,
    });
    assert.ok(interrupted);
    plugin.onunload();
    assert.equal(host.events.size, 0);
    assert.equal(host.styleCount(), 0);
    assert.equal(host.storageListenerCount(), 0);
    assert.ok(!host.registry());
    assert.ok(host.compileServiceOptions === undefined || host.disposed());
    assert.equal(host.runtimeWindow.__typstNextPresets, undefined);
  });
}

test("unload removes owned debug APIs and preserves replacements", async () => {
  const host = await createHost("block", false, true, { debug: true, emptyView: true });
  const win = host.runtimeWindow;
  const keys = Object.keys(win).filter(name => name.startsWith("__typstNext") || name === "__typstErrors");
  assert.ok(keys.includes("__typstNextExport") && keys.includes("__typstNextPresets"));
  const replacement = {};
  win.__typstNextFonts = replacement;
  host.plugin.onunload();
  for (const name of keys) assert.equal(win[name], name === "__typstNextFonts" ? replacement : undefined, name);
});

const exportGlobals = {
  URL, getComputedStyle: () => ({ getPropertyValue: () => "" }),
  XMLSerializer: class {
    serializeToString(svg) {
      assert.equal(svg.tagName, "SVG");
      return '<svg viewBox="' + svg.getAttribute("viewBox") + '"></svg>';
    }
  },
};

for (const display of ["block", "inline"]) {
  test(display + " cannot revive a prior document's SVG on empty output", async t => {
    const docA = "20261129182053-file001", docB = "20261129182053-file002";
    const packages = await Promise.all([docA, docB].map((documentId, i) => {
      const files = [{ path: "lib.typ", base64: Buffer.from("#let mark = " + i).toString("base64") }];
      return boundRecord({ namespace: "preview", name: "samepkg", version: "1.0.0",
        archiveSha256: sha256Of(Buffer.from(documentId)), documentId }, files);
    }));
    const host = await createHost(display, false, true, { debug: true, docId: docA, exportGlobals,
      content: '\\traw{#import "@preview/samepkg:1.0.0": mark\n#mark}', dataStore: { "packages.json": { packages } } });
    t.after(() => host.plugin.onunload());
    const first = host.registryRender({ rootID: docA });
    await new Promise(setImmediate);
    await settleJob(host, 0);
    assert.equal(await first, true);
    assert.equal(host.shadow().firstElementChild.tagName, "SVG");
    host.root.parentElement.setAttribute("data-doc-id", docB);
    const second = host.registryRender({ rootID: docB });
    await new Promise(setImmediate);
    host.jobs[1].reject(new TypstCompileServiceError("invalid-page-info", "renderer page info must expose positive point sizes"));
    assert.equal(await second, true);
    assert.equal(host.element.getAttribute("data-typst-ghost"), null);
    assert.notEqual(host.shadow().firstElementChild.tagName, "SVG");
    assert.equal(host.runtimeWindow.__typstNextExport.read(host.element), null);
  });

  test(display + " cold light preview is recognized and exported without replacing MathML", async t => {
    const host = await createHost(display, false, true, { debug: true, exportGlobals,
      dataStore: { "settings.json": { lightMath: "on" } } });
    t.after(() => host.plugin.onunload());
    assert.equal(await host.registryRender(), true);
    assert.equal(host.jobs.length, 0);
    const math = host.shadow().firstElementChild;
    assert.equal(math.tagName, "MATH");
    assert.equal(host.registry().isRendered(host.element), true);
    const api = host.runtimeWindow.__typstNextExport;
    const exported = api.read(host.element);
    await new Promise(setImmediate);
    assert.equal(host.jobs.length, 1);
    await settleJob(host, 0);
    assert.equal((await exported).width, 22);
    assert.equal(host.shadow().firstElementChild, math);
    const stale = api.read(host.element);
    host.element.setAttribute("data-content", "\\t{y}");
    await new Promise(setImmediate);
    if (host.jobs.length === 2) await settleJob(host, 1);
    assert.equal(await stale, null, "an edit during export invalidates the result");
    assert.equal(await api.read(host.element), null);
    host.registry().release(host.element);
    assert.equal(host.element.getAttribute("data-typst-engine"), null);
  });

  test(display + " empty formula glyph cannot be exported", async t => {
    const host = await createHost(display, false, true, { content: "\\t{}", debug: true, exportGlobals });
    t.after(() => host.plugin.onunload());
    await host.registryRender();
    assert.equal(host.jobs.length, 0);
    assert.equal(host.runtimeWindow.__typstNextExport.read(host.element), null);
    assert.equal((await host.runtimeWindow.__typstNextExport.downloadPng(host.element)).ok, false);
  });
}

test("light rendering preserves custom preset semantics on cold and repeated requests", async t => {
  let loads = 0;
  const host = await createHost("block", false, true, {
    lightLoader: () => { ++loads; return import("typlet/mathml"); },
    dataStore: { "settings.json": { lightMath: "on" }, "presets.json": { version: 4,
      layers: { global: { preamble: "#let decorate-eq(eq) = [YYY]", processor: "decorate-eq" } } } },
  });
  t.after(() => host.plugin.onunload());
  const render = host.registryRender();
  await new Promise(setImmediate);
  assert.match(host.jobs[0].options.source, /decorate-eq/);
  await settleJob(host, 0);
  assert.equal(await render, true);
  assert.equal(await host.registryRender(), true);
  assert.equal(host.shadow().firstElementChild.tagName, "SVG");
  assert.equal(loads, 0);
});

test("a stalled light module only delays the first eligible render until timeout", async t => {
  const host = await createHost("block", false, true, { lightLoader: () => new Promise(() => {}),
    dataStore: { "settings.json": { lightMath: "on" } } });
  t.after(() => host.plugin.onunload());
  const render = host.registryRender();
  await new Promise(setImmediate);
  assert.equal(host.jobs.length, 0);
  host.fireTimerWithDelay(1800);
  await new Promise(setImmediate);
  await settleJob(host, 0);
  assert.equal(await render, true);
  host.plugin.onunload();
  assert.equal(host.pendingTimerCount(), 0);
});

test("a new load supersedes startup while the first font read is pending", async t => {
  let plugin, replacement;
  const host = await createHost("block", false, true, {
    emptyView: true, beforeLoad: value => { plugin = value; },
    observePrivateRead: name => {
      if (name === "fonts" && !replacement) {
        plugin.onunload();
        replacement = plugin.onload();
      }
    },
  });
  t.after(() => host.plugin.onunload());
  assert.ok(replacement);
  await replacement;
  assert.equal(host.storageListenerCount(), 1);
  assert.equal(host.styleCount(), 1);
  assert.equal(host.listenerCount("loaded-protyle-static"), 1);
  assert.ok(host.registry());
  host.plugin.onunload();
  assert.equal(host.storageListenerCount(), 0);
  assert.equal(host.styleCount(), 0);
  assert.equal(host.events.size, 0);
});

test("a late light module cannot register a preview after unload", async () => {
  let resolve;
  const loading = new Promise(done => { resolve = done; });
  const host = await createHost("block", false, true, { lightLoader: () => loading,
    dataStore: { "settings.json": { lightMath: "on" } } });
  const render = host.registryRender();
  await new Promise(setImmediate);
  host.plugin.onunload();
  assert.equal(await render, false);
  resolve(await import("typlet/mathml"));
  await new Promise(setImmediate);
  assert.equal(host.pendingTimerCount(), 0);
  assert.equal(host.jobs.length, 0);
  assert.equal(host.element.getAttribute("data-typst-engine"), null);
});

test("startup rescan of unchanged MathML does not cancel its in-flight image export", async t => {
  const host = await createHost("block", false, false, { debug: true, exportGlobals,
    lightLoader: async () => import("typlet/mathml"),
    dataStore: { "settings.json": { lightMath: "on" } } });
  t.after(() => host.plugin.onunload());
  await import("typlet/mathml");
  await host.flush();
  const math = host.shadow().firstElementChild;
  assert.equal(math.tagName, "MATH");
  const pending = host.runtimeWindow.__typstNextExport.read(host.element);
  await new Promise(setImmediate);
  assert.equal(host.jobs.length, 1);
  host.fireTimerWithDelay(1500);
  await host.flush();
  assert.equal(host.shadow().firstElementChild, math);
  await settleJob(host, 0);
  assert.equal((await pending)?.width, 22);
});

test("native hover matches decoded multiline alignment only against the current preview", async t => {
  const text = "2I_2 \\\\\narrow.r.double I_2 &= integral x dif x";
  const host = await createHost("block", false, false, {
    mode: "typst-first", content: text.replace("&", "&amp;").replace("\n", "\r\n"),
  });
  t.after(() => host.plugin.onunload());
  await settleJob(host, 0);
  const hover = host.editor.options.hover(host.element);
  const output = host.shadow().firstElementChild;
  assert.equal(output.tagName, "SVG");
  assert.equal(hover.previewHost, host.shadow());
  assert.equal(hover.preview(text), output);
  assert.equal(hover.preview(text + " + 1"), null);
  host.element.setAttribute("data-typst-ghost", "1");
  assert.equal(hover.preview(text), null);
});

test("equation inset loads in em, follows settings confirmation and is removed on unload", async () => {
  for (const [saved, initial] of [[undefined, 2], ["5em", 2], [3.5, 3.5], [-2, 0], [9, 8]]) {
    const props = new Map();
    const inset = () => props.get("--typst-equation-inset");
    const host = await createHost("block", false, false, {
      dataStore: { "settings.json": { mode: "katex-first", myKey: 42, equationInsetEm: saved } },
      initializeFormula(_, doc) {
        doc.documentElement = doc.createElement("html");
        doc.documentElement.style = {
          setProperty: (name, value) => props.set(name, value),
          removeProperty: name => props.delete(name),
        };
      },
    });
    try {
      const setting = host.plugin.setting;
      const input = setting.items.find(item => item.title === "公式编号右侧留白（em）").actionElement;
      const change = value => { input.value = value; input.onchange(); };
      assert.equal(input.value, String(initial));
      assert.equal(inset(), initial + "em");
      if (saved === undefined) {
        change("4.5");
        assert.equal(inset(), "2em");
        setting.cancel();
        assert.equal(input.value, "2");
        assert.equal(host.dataWrites().length, 0);
        for (const [value, expected] of [["9", 8], ["-1", 0], ["1.5", 1.5]]) {
          change(value);
          await setting.confirm();
          const result = host.dataWrites().filter(([file]) => file === "settings.json").at(-1)[1];
          assert.equal(result.equationInsetEm, expected);
          assert.equal(result.myKey, 42);
          assert.equal(result.referenceTemplate, undefined, "do not freeze the localized default");
          assert.equal(input.value, String(expected));
          assert.equal(inset(), expected + "em");
        }
      }
    } finally {
      host.plugin.onunload();
    }
    assert.equal(inset(), undefined);
  }
});

test('reference format validates and commits through the settings draft, while cancel restores the preview', async t => {
  const host = await createHost("block", false, false, {dataStore:{"settings.json":{mode:"katex-first", myKey:42}}});
  t.after(() => host.plugin.onunload());
  const setting = host.plugin.setting;
  const editor = setting.items.find(item=>item.title==="默认公式引用格式").actionElement;
  const input = editor.querySelector("input");
  const output = editor.querySelector("output");
  const change = value => { input.value = value; input.oninput(); };
  assert.equal(input.value,"式 {number}");
  change("Eq. {number}");
  assert.equal(output.textContent, "Eq. (1)");
  setting.cancel();
  assert.equal(input.value,"式 {number}");
  assert.equal(output.textContent,"式 (1)");
  change("{bad}");
  await setting.confirm();
  assert.equal(host.dataWrites().filter(([file])=>file==="settings.json").length,0);
  change("参见式 [{value}]");
  await setting.confirm();
  const settings = host.dataWrites().filter(([file])=>file==="settings.json").at(-1)[1];
  assert.equal(settings.referenceTemplate,"参见式 [{value}]");
  assert.equal(settings.myKey,42);
});

test("late KaTeX after editing a reference cannot replace the selectable source or project errors", async t => {
  const host = await createHost("block");
  t.after(() => host.plugin.onunload());
  const {element, document} = host;
  const root = preview.ensureRenderPreview(element, "block", {isCurrent:()=>true,signal:{aborted:false}});
  const svg = document.createElement("svg");
  preview.replacePreviewOutput(root, svg);
  const container = element.querySelector('[data-typst-preview]');
  const source = container.firstElementChild;
  const slot = root.children.at(-1);
  assert.equal(source.getAttribute("slot"), "typst-selection");
  assert.equal(slot.getAttribute("name"), source.getAttribute("slot"));
  container.classList.add("ft__error");
  container.replaceChildren(document.createElement("span"));
  assert.equal(preview.isOwnedPreviewMutation({type:"childList",target:container}),true);
  assert.equal(container.classList.contains("ft__error"), false);
  assert.equal(container.firstElementChild, source);
  assert.equal(root.firstElementChild, svg);
});

test("saved animation multiplier is shared by CSS and the editor and removed on unload", async () => {
  const props = new Map();
  const host = await createHost("block", false, false, {
    dataStore: { "settings.json": { editor: { motionFactor: 0.375 } } },
    initializeFormula(_, doc) {
      doc.documentElement = doc.createElement("html");
      doc.documentElement.style = {
        setProperty: (name, value) => props.set(name, value),
        getPropertyValue: name => props.get(name) ?? "",
        removeProperty: name => props.delete(name),
      };
    },
  });
  try {
    const {motionDuration} = await import("../../src/editor/motion.ts");
    assert.equal(props.get("--typst-motion-factor"), "0.375");
    assert.equal(motionDuration(180, { document:host.document }), 67.5);
  } finally { host.plugin.onunload(); }
  assert.equal(props.has("--typst-motion-factor"), false);
});
